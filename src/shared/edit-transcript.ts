/**
 * 逐句稿纠错 & 文本删剪(Descript-style text-based cutting):
 * 1. ASR 错字纠错:改完句子文本后,该句词级时间轴按字符视觉宽度占比重建。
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
const WORD_CHAR_RE = /[\p{L}\p{M}\p{N}'’\-]/u;

/** 把编辑后的句子切成卡拉OK词单元:CJK 单字、latin 词、标点附着前词。 */
export function tokenizeForWords(text: string): string[] {
  const tokens: string[] = [];
  let latin = "";
  const flushLatin = (): void => {
    if (latin) {
      tokens.push(latin);
      latin = "";
    }
  };
  for (const ch of Array.from(text)) {
    if (!CJK_RE.test(ch) && WORD_CHAR_RE.test(ch)) {
      latin += ch;
      continue;
    }
    flushLatin();
    if (/\s/.test(ch)) continue;
    if (CJK_RE.test(ch)) {
      tokens.push(ch);
    } else if (tokens.length > 0) {
      tokens[tokens.length - 1] += ch; // 标点附着前词(与 ASR 词形一致)
    } else {
      tokens.push(ch);
    }
  }
  flushLatin();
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
  const tokens = tokenizeForWords(text);
  const dur = Math.max(0, endSec - startSec);
  if (tokens.length === 0 || dur <= 0) return [];
  const weights = tokens.map(tokenWeight);
  const total = weights.reduce((a, b) => a + b, 0);
  const out: TranscriptWord[] = [];
  let t = startSec;
  for (let i = 0; i < tokens.length; i++) {
    const end = i === tokens.length - 1 ? endSec : t + (dur * weights[i]) / total;
    out.push({ text: tokens[i], startSec: t, endSec: end, timingSource: "edited" });
    t = end;
  }
  return out;
}

/**
 * 改一句的文本:替换 text 并重建该句 words,其余句原样。空文本视为
 * 误操作,返回原 transcript 不变。
 */
export function editSegmentText(transcript: Transcript, segmentId: number, newText: string): Transcript {
  const text = newText.trim();
  if (!text || transcript.segments.find((s) => s.id === segmentId)?.text === text) return transcript;
  return {
    ...transcript,
    segments: transcript.segments.map((seg) =>
      seg.id === segmentId
        ? { ...seg, text, words: rebuildWords(text, seg.startSec, seg.endSec) }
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
