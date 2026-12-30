/**
 * 逐句稿纠错 & 文本删剪(Descript-style text-based cutting):
 * 1. ASR 错字纠错:保留未改词的时间与停顿,仅在改动区间内重排。
 * 2. 文本划删(strike-through):按句或按词范围标记 `excluded`,自动汇总合并成
 *    源片绝对时间 `[startSec, endSec]` 剔除区间 `excludedRanges`,交给跳剪/切割
 *    管线做词边界+VAD 守卫的安全硬切。全部纯函数,可完整单测。
 */
import type { Transcript, TranscriptWord } from "./api-types";

export interface ExcludedRange {
  startSec: number;
  endSec: number;
}

const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const WORD_CHAR_RE = /[\p{L}\p{M}\p{N}'’-]/u;
const OPEN_PUNCT_RE = /[\p{Ps}\p{Pi}¿¡]/u;

/** CJK 按字、拉丁文按词。左引号和开括号随下一个词，句末标点随前词。 */
export function tokenizeForWords(text: string): string[] {
  const tokens: string[] = [];
  let prefix = "";
  let latin = "";
  const emit = (token: string): void => {
    tokens.push(prefix + token);
    prefix = "";
  };
  const flushLatin = (): void => {
    if (latin) {
      emit(latin);
      latin = "";
    }
  };
  const chars = Array.from(text);
  for (const [i, ch] of chars.entries()) {
    // A straight quote at a word boundary opens a quotation. An apostrophe
    // inside a word (it's, I’m) stays part of that word.
    const opensQuote = /["'＂＇]/.test(ch) && !latin && (i === 0 || /\s/.test(chars[i - 1]) || !!prefix);
    if (OPEN_PUNCT_RE.test(ch) || opensQuote) {
      flushLatin();
      prefix += ch;
      continue;
    }
    if (!CJK_RE.test(ch) && WORD_CHAR_RE.test(ch) && (latin || !/['’]/.test(ch))) {
      latin += ch;
      continue;
    }
    flushLatin();
    if (/\s/.test(ch)) continue;
    if (prefix || CJK_RE.test(ch) || !tokens.length) emit(ch);
    else tokens[tokens.length - 1] += ch;
  }
  flushLatin();
  if (prefix) tokens.push(prefix);
  return tokens;
}

/** 视觉宽度:CJK=2,latin/数字=1,其余(标点)=0.5——时间分配的权重。 */
function tokenWeight(token: string): number {
  let w = 0;
  for (const ch of Array.from(token)) {
    w += CJK_RE.test(ch) ? 2 : WORD_CHAR_RE.test(ch) ? 1 : 0.5;
  }
  return Math.max(0.5, w);
}

/** 按权重把 [startSec, endSec] 均匀分给各词(首尾对齐,无缝无重叠)。 */
export function rebuildWords(text: string, startSec: number, endSec: number): TranscriptWord[] {
  return distributeTokens(tokenizeForWords(text), startSec, endSec);
}

function distributeTokens(tokens: string[], startSec: number, endSec: number): TranscriptWord[] {
  const dur = Math.max(0, endSec - startSec);
  if (tokens.length === 0 || dur <= 0) return [];
  const weights = tokens.map(tokenWeight);
  const total = weights.reduce((a, b) => a + b, 0);
  const out: TranscriptWord[] = [];
  let t = startSec;
  let cumulative = 0;
  for (let i = 0; i < tokens.length; i++) {
    // Measure from the same origin so a tiny gap never accumulates negative time.
    cumulative += weights[i];
    const end = i === tokens.length - 1 ? endSec : Math.min(endSec, startSec + dur * (cumulative / total));
    out.push({ text: tokens[i], startSec: t, endSec: end, timingSource: "edited" });
    t = end;
  }
  return out;
}

/** Anchor on unchanged ASR words, including engines which group several CJK
 * characters in a single timed word. Never distribute a replacement over the
 * silence before its first original word or after its last original word. */
export function alignEdit(words: TranscriptWord[], text: string, start: number, end: number): TranscriptWord[] {
  const tokens = tokenizeForWords(text);
  if (!words.length) return distributeTokens(tokens, start, end);
  const old = words.map((word) => tokenizeForWords(word.text));
  const matches = (i: number, j: number) =>
    old[i].length > 0 && old[i].every((token, offset) => token === tokens[j + offset]);
  const result: TranscriptWord[] = [];
  let from = 0;
  let first = 0;

  function replaceUntil(to: number, last: number) {
    const changed = tokens.slice(first, last);
    if (!changed.length) return;
    if (to - from === changed.length) {
      changed.forEach((token, i) => result.push({ ...words[from + i], text: token, timingSource: "edited" }));
      return;
    }
    const a = from < to ? words[from].startSec : (words[from - 1]?.endSec ?? start);
    const b = from < to ? words[to - 1].endSec : (words[to]?.startSec ?? end);
    // An insertion between touching words has no measured speech interval.
    // Keep it at the shared boundary instead of borrowing either word's time.
    const next: TranscriptWord[] = b > a ? distributeTokens(changed, a, b)
      : changed.map((token) => ({ text: token, startSec: a, endSec: a, timingSource: "edited" }));
    const source = words.slice(from, to);
    const excluded = source.length > 0 && source.every((w) => w.excluded);
    const speaker = source.every((w) => w.speaker === source[0].speaker) ? source[0]?.speaker : undefined;
    for (const { text, startSec, endSec } of next) {
      // Keep the same key order as imported anchors for byte-stable CLI JSON.
      result.push({ text, startSec, endSec, ...(speaker !== undefined ? { speaker } : {}),
        timingSource: "edited", ...(excluded ? { excluded: true } : {}) });
    }
  }

  function anchor(i: number, j: number) {
    replaceUntil(i, j);
    result.push(words[i]);
    from = i + 1;
    first = j + old[i].length;
  }

  // Trim common ends before building a bounded longest-common-subsequence table.
  while (from < old.length && matches(from, first)) anchor(from, first);
  let to = old.length;
  let last = tokens.length;
  while (to > from && last - old[to - 1].length >= first && matches(to - 1, last - old[to - 1].length)) {
    last -= old[--to].length;
  }
  const width = last - first + 1;
  const size = (to - from + 1) * width;
  if (size <= 1_000_000) {
    const scores = new Uint32Array(size);
    const base = from * width + first;
    for (let i = to - 1; i >= from; i--) {
      for (let j = last - 1; j >= first; j--) {
        const k = i * width + j - base;
        const n = old[i].length;
        scores[k] = Math.max(scores[k + width], scores[k + 1],
          j + n <= last && matches(i, j) ? n + scores[k + width + n] : 0);
      }
    }
    for (let i = from, j = first; i < to && j < last;) {
      const k = i * width + j - base;
      const n = old[i].length;
      if (j + n <= last && matches(i, j) && scores[k] === n + scores[k + width + n]) {
        anchor(i, j);
        i++;
        j += n;
      } else if (scores[k + width] >= scores[k + 1]) i++;
      else j++;
    }
  } else {
    // Very long pasted segments: linear-space monotone anchors, no quadratic allocation.
    const positions = new Map<string, number[]>();
    for (let j = last - 1; j >= first; j--) {
      if (!positions.has(tokens[j])) positions.set(tokens[j], []);
      positions.get(tokens[j])!.push(j);
    }
    for (let i = from; i < to; i++) {
      const slots = positions.get(old[i][0]);
      while (slots?.length && slots[slots.length - 1] < first) slots.pop();
      const j = slots?.at(-1);
      if (j !== undefined && j + old[i].length <= last && matches(i, j)) anchor(i, j);
    }
  }
  replaceUntil(to, last);
  return result.concat(words.slice(to));
}

/** Empty edits are ignored. */
export function editSegmentText(transcript: Transcript, segmentId: number, newText: string): Transcript {
  const text = newText.trim();
  const target = transcript.segments.find((s) => s.id === segmentId);
  if (!target || !text || target.text === text) return transcript;
  return {
    ...transcript,
    segments: transcript.segments.map((seg) =>
      seg.id === segmentId
        ? { ...seg, text, words: alignEdit(seg.words, text, seg.startSec, seg.endSec) }
        : seg
    ),
  };
}

/**
 * Toggle (or explicitly set) strike-through exclusion on an entire transcript segment.
 * Keeps `seg.excluded` and every `seg.words[i].excluded` in sync; immutable.
 */
export function toggleSegmentExcluded(
  transcript: Transcript,
  segmentId: number,
  excluded?: boolean
): Transcript {
  const target = transcript.segments.find((s) => s.id === segmentId);
  if (!target) return transcript;
  const currentlyExcluded =
    target.excluded === true || (target.words.length > 0 && target.words.every((w) => w.excluded === true));
  const nextExcluded = excluded !== undefined ? excluded : !currentlyExcluded;
  if (
    Boolean(target.excluded) === nextExcluded &&
    target.words.every((w) => Boolean(w.excluded) === nextExcluded)
  ) {
    return transcript;
  }
  return {
    ...transcript,
    segments: transcript.segments.map((seg) => {
      if (seg.id !== segmentId) return seg;
      const nextWords = seg.words.map((w) => {
        if (nextExcluded) return { ...w, excluded: true };
        const rest = { ...w };
        delete rest.excluded;
        return rest;
      });
      if (nextExcluded) {
        return { ...seg, excluded: true, words: nextWords };
      }
      const restSeg = { ...seg, words: nextWords };
      delete restSeg.excluded;
      return restSeg;
    }),
  };
}

/**
 * Toggle (or explicitly set) strike-through exclusion on an inclusive word index range
 * `[startWordIdx, endWordIdx]` inside a segment. Automatically sets `seg.excluded`
 * when every word in the segment is excluded.
 */
export function toggleWordRangeExcluded(
  transcript: Transcript,
  segmentId: number,
  startWordIdx: number,
  endWordIdx: number,
  excluded?: boolean
): Transcript {
  const target = transcript.segments.find((s) => s.id === segmentId);
  if (!target || target.words.length === 0) return transcript;
  const lo = Math.max(0, Math.min(target.words.length - 1, Math.min(startWordIdx, endWordIdx)));
  const hi = Math.max(0, Math.min(target.words.length - 1, Math.max(startWordIdx, endWordIdx)));

  const slice = target.words.slice(lo, hi + 1);
  const nextExcluded = excluded !== undefined ? excluded : slice.some((w) => w.excluded !== true);

  let changed = false;
  const nextWords = target.words.map((w, idx) => {
    if (idx < lo || idx > hi) return w;
    if (Boolean(w.excluded) === nextExcluded) return w;
    changed = true;
    if (nextExcluded) return { ...w, excluded: true };
    const rest = { ...w };
    delete rest.excluded;
    return rest;
  });

  const allExcluded = nextWords.length > 0 && nextWords.every((w) => w.excluded === true);
  if (!changed && Boolean(target.excluded) === allExcluded) return transcript;

  return {
    ...transcript,
    segments: transcript.segments.map((seg) => {
      if (seg.id !== segmentId) return seg;
      if (allExcluded) return { ...seg, excluded: true, words: nextWords };
      const restSeg = { ...seg, words: nextWords };
      delete restSeg.excluded;
      return restSeg;
    }),
  };
}

/**
 * Merge overlapping or near-adjacent `[startSec, endSec]` ranges cleanly.
 * Pure helper shared by transcript text-cutting and jump-cut planning.
 */
export function mergeExcludedRanges(ranges: ExcludedRange[], mergeGapSec = 0.05): ExcludedRange[] {
  const valid = ranges
    .filter((r) => Number.isFinite(r.startSec) && Number.isFinite(r.endSec) && r.endSec > r.startSec)
    .map((r) => ({ startSec: Math.max(0, r.startSec), endSec: r.endSec }))
    .filter((r) => r.endSec > r.startSec)
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  const out: ExcludedRange[] = [];
  for (const r of valid) {
    const prev = out[out.length - 1];
    if (prev && r.startSec <= prev.endSec + Math.max(0, mergeGapSec)) {
      prev.endSec = Math.max(prev.endSec, r.endSec);
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

/**
 * Derive merged source-absolute `[startSec, endSec]` exclusion ranges from all
 * struck-through segments and words in a transcript.
 */
export function computeExcludedRanges(
  transcript: Transcript,
  options: { mergeGapSec?: number; clipRange?: { startSec: number; endSec: number } } = {}
): ExcludedRange[] {
  const { mergeGapSec = 0.05, clipRange } = options;
  const raw: ExcludedRange[] = [];

  for (const seg of transcript.segments) {
    const allWordsExcluded = seg.words.length > 0 && seg.words.every((w) => w.excluded === true);
    if (seg.excluded === true || allWordsExcluded) {
      raw.push({ startSec: seg.startSec, endSec: seg.endSec });
      continue;
    }
    let runStart: number | null = null;
    let runEnd: number | null = null;
    for (const w of seg.words) {
      if (w.excluded === true) {
        if (runStart === null) {
          runStart = w.startSec;
          runEnd = w.endSec;
        } else {
          runEnd = Math.max(runEnd!, w.endSec);
        }
      } else if (runStart !== null && runEnd !== null) {
        raw.push({ startSec: runStart, endSec: runEnd });
        runStart = null;
        runEnd = null;
      }
    }
    if (runStart !== null && runEnd !== null) {
      raw.push({ startSec: runStart, endSec: runEnd });
    }
  }

  const clamped = clipRange
    ? raw.map((r) => ({
        startSec: Math.max(clipRange.startSec, r.startSec),
        endSec: Math.min(clipRange.endSec, r.endSec),
      }))
    : raw;

  return mergeExcludedRanges(clamped, mergeGapSec);
}

/** Return all non-excluded words from a transcript in source order. */
export function activeTranscriptWords(transcript: Transcript): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  for (const seg of transcript.segments) {
    if (seg.excluded === true) continue;
    for (const w of seg.words) {
      if (w.excluded !== true) out.push(w);
    }
  }
  return out;
}
