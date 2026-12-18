/**
 * Jump-cut planning: remove intra-clip silences so exported clips have the
 * tight rhythm of a human edit instead of the slack of a machine cut.
 *
 * Input: the clip's words (absolute source time). Silence = the gap between
 * consecutive words above a threshold. Output: the kept source segments plus
 * the same words remapped onto the compressed output timeline (for captions).
 * Pure functions — ffmpeg execution lives in cut.ts.
 */
import type { TranscriptWord } from "../shared/api-types";
import { mergeExcludedRanges } from "../shared/edit-transcript";
import { peakInRange, type PeakTrack } from "./audio-peaks";
import { hasSpeechInRange, speechAnchorBounds, type SpeechActivitySpan } from "./speech-activity";

export interface KeptSegment {
  /** Absolute source time. */
  startSec: number;
  endSec: number;
}

export interface JumpCutOptions {
  /**
   * Audio peak track for the clip. When present, a word gap is only cut if
   * the region that would be removed is actually quiet — laughter, applause
   * and BGM stings carry no words but must survive.
   */
  peaks?: PeakTrack;
  /** Peak (0..1) above which a gap counts as "not silent" (~-28dBFS). */
  silenceThreshold?: number;
  /**
   * Spans that must be cut regardless of gaps or loudness — filler words and
   * stutters are audible speech, so neither the gap rule nor the silence gate
   * would ever remove them on their own.
   */
  forceCutSpans?: KeptSegment[];
  /** Word-gap cut threshold; pass Infinity to disable gap cuts entirely. */
  gapThresholdSec?: number;
  /**
   * 禁删区间(绝对源时间):情绪事件(笑声/怒吼/掌声峰)前后的停顿是节目
   * 效果——抖包袱前的憋、爆发后的余韵——删掉它们等于删掉喜剧节奏。
   * 待删空隙与任一禁删区间相交时,这个 gap 不剪(仅约束 gap 剪,不影响
   * forceCutSpans——语气词/重录/拼接是明确要删的内容)。
   */
  protectedSpans?: KeptSegment[];
  /**
   * 保留呼吸口(v0.14):每个 gap 剪口在语音尾部多留这么多秒的自然停顿——
   * 长停顿照剪,但剪完不是无缝贴死,句间还有一口气。跳剪「过瘦」是 AI 味
   * 的来源之一(真人剪辑会给呼吸留空)。0/缺省 = 历史紧凑节奏不变。
   */
  breathPadSec?: number;
  /**
   * Trusted VAD spans. A nominally word-free/quiet gap is retained when this
   * independent local signal still detects speech (for example an ASR miss).
   */
  speechSpans?: SpeechActivitySpan[];
  /**
   * Descript-style text-based cutting: source-absolute ranges struck through
   * by the editor. Guarded against adjacent kept words and optional VAD tails
   * so deleting a phrase never clips the neighboring spoken word.
   */
  excludedRanges?: KeptSegment[];
  /** Safety margin (seconds) preserved on adjacent kept word edges when applying `excludedRanges`. */
  excludedGuardPadSec?: number;
}

/** Default safety padding around adjacent kept words when cutting struck-through text. */
export const EXCLUDED_GUARD_PAD_SEC = 0.04;
const EXCLUDED_ADJACENT_WINDOW_SEC = 0.35;
const EXCLUDED_VAD_TAIL_CAP_SEC = 0.12;

function vadSpanForWord(spans: SpeechActivitySpan[] | undefined, word: TranscriptWord): SpeechActivitySpan | undefined {
  if (!spans || spans.length === 0) return undefined;
  let best: SpeechActivitySpan | undefined;
  let bestOverlap = 0;
  for (const s of spans) {
    const overlap = Math.min(s.endSec, word.endSec) - Math.max(s.startSec, word.startSec);
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = s;
    }
  }
  return bestOverlap >= 0.02 ? best : undefined;
}

/**
 * Guard text-based exclusion ranges against immediately adjacent kept words
 * (and optional VAD phoneme tails/onsets) so removing struck-through text never
 * clips the boundary of a surviving word.
 */
export function guardExcludedRanges(
  excludedRanges: KeptSegment[],
  keptWords: TranscriptWord[],
  options: { speechSpans?: SpeechActivitySpan[]; guardPadSec?: number } = {}
): KeptSegment[] {
  const merged = mergeExcludedRanges(excludedRanges);
  if (merged.length === 0) return [];
  const pad = Math.max(0, options.guardPadSec ?? EXCLUDED_GUARD_PAD_SEC);
  const sortedWords = [...keptWords]
    .filter((w) => w.endSec > w.startSec)
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  const guarded: KeptSegment[] = [];
  for (const raw of merged) {
    let start = raw.startSec;
    let end = raw.endSec;

    // Guard left edge against the nearest preceding kept word
    let prevWord: TranscriptWord | undefined;
    for (let i = sortedWords.length - 1; i >= 0; i--) {
      const w = sortedWords[i];
      if (w.startSec < raw.startSec && w.endSec <= raw.endSec) {
        prevWord = w;
        break;
      }
    }
    if (prevWord && raw.startSec - prevWord.endSec <= EXCLUDED_ADJACENT_WINDOW_SEC) {
      let leftFloor = prevWord.endSec + pad;
      const vad = vadSpanForWord(options.speechSpans, prevWord);
      if (vad && vad.endSec > prevWord.endSec && vad.endSec < raw.endSec) {
        leftFloor = Math.max(leftFloor, Math.min(vad.endSec + 0.02, prevWord.endSec + EXCLUDED_VAD_TAIL_CAP_SEC));
      }
      start = Math.max(start, leftFloor);
    }

    // Guard right edge against the nearest following kept word
    let nextWord: TranscriptWord | undefined;
    for (let i = 0; i < sortedWords.length; i++) {
      const w = sortedWords[i];
      if (w.endSec > raw.endSec && w.startSec >= raw.startSec) {
        nextWord = w;
        break;
      }
    }
    if (nextWord && nextWord.startSec - raw.endSec <= EXCLUDED_ADJACENT_WINDOW_SEC) {
      let rightCeil = nextWord.startSec - pad;
      const vad = vadSpanForWord(options.speechSpans, nextWord);
      if (vad && vad.startSec < nextWord.startSec && vad.startSec > raw.startSec) {
        rightCeil = Math.min(rightCeil, Math.max(vad.startSec - 0.02, nextWord.startSec - EXCLUDED_VAD_TAIL_CAP_SEC));
      }
      end = Math.min(end, rightCeil);
    }

    if (end > start + 1e-3) {
      guarded.push({ startSec: start, endSec: end });
    }
  }
  return guarded;
}

/** Subtract cut spans from kept segments (interval difference). Pure. */
export function subtractSpans(segments: KeptSegment[], spans: KeptSegment[], minKeepSec = 0.12): KeptSegment[] {
  if (spans.length === 0) return segments;
  const out: KeptSegment[] = [];
  for (const seg of segments) {
    let pieces: KeptSegment[] = [{ ...seg }];
    for (const span of spans) {
      const next: KeptSegment[] = [];
      for (const p of pieces) {
        if (span.endSec <= p.startSec || span.startSec >= p.endSec) {
          next.push(p);
          continue;
        }
        if (span.startSec > p.startSec) next.push({ startSec: p.startSec, endSec: span.startSec });
        if (span.endSec < p.endSec) next.push({ startSec: span.endSec, endSec: p.endSec });
      }
      pieces = next;
    }
    out.push(...pieces.filter((p) => p.endSec - p.startSec >= minKeepSec));
  }
  return out;
}

export interface JumpCutPlan {
  segments: KeptSegment[];
  /** Words shifted onto the output timeline (t=0 at clip start). */
  words: TranscriptWord[];
  /**
   * Output-time positions where a splice happened (segment 2+ starts).
   * Caption line breaking must break here — the silence that used to separate
   * these sentences no longer exists on the compressed timeline.
   */
  breaks: number[];
  /** Total seconds removed. */
  removedSec: number;
  /** Output duration (sum of kept segments). */
  durationSec: number;
  /** Gaps that would have been removed but trusted speech evidence retained. */
  speechProtectedGaps?: number;
}

/** Word gaps longer than this get cut. */
const GAP_THRESHOLD_SEC = 0.6;
/** 「保留呼吸口」的默认留白量(加在语音尾部 PAD_AFTER 之上)。 */
export const BREATH_PAD_SEC = 0.25;
/** Breathing room kept around speech on both sides of a cut. */
const PAD_BEFORE_SEC = 0.12;
const PAD_AFTER_SEC = 0.18;
/** Lead-in / tail padding at the clip boundaries. */
const LEAD_IN_SEC = 0.15;
const TAIL_SEC = 0.3;
/** Default peak above which a gap is loud enough to keep (~-28dBFS). */
const SILENCE_PEAK_THRESHOLD = 0.04;
/** Splices removing less than this are churn, not rhythm — fill them back. */
const MIN_CUT_SEC = 0.2;

/** Merge kept segments whose separating cut is too short to be worth a splice. */
export function mergeShortCuts(segments: KeptSegment[], minCutSec = MIN_CUT_SEC): KeptSegment[] {
  if (segments.length < 2) return segments;
  const out: KeptSegment[] = [{ ...segments[0] }];
  for (let i = 1; i < segments.length; i++) {
    const prev = out[out.length - 1];
    if (segments[i].startSec - prev.endSec < minCutSec) {
      prev.endSec = Math.max(prev.endSec, segments[i].endSec);
    } else {
      out.push({ ...segments[i] });
    }
  }
  return out;
}

export function computeJumpCut(
  words: TranscriptWord[],
  clipStartSec: number,
  clipEndSec: number,
  options: JumpCutOptions = {}
): JumpCutPlan {
  const {
    peaks,
    silenceThreshold = SILENCE_PEAK_THRESHOLD,
    forceCutSpans = [],
    gapThresholdSec = GAP_THRESHOLD_SEC,
    protectedSpans = [],
    breathPadSec = 0,
    speechSpans,
    excludedRanges = [],
    excludedGuardPadSec,
  } = options;
  // 呼吸口加在语音尾部:剪掉的区间相应缩短,句尾多留一口气
  const padAfter = PAD_AFTER_SEC + Math.max(0, breathPadSec);
  const rawInClip = words.filter((w) => w.endSec > clipStartSec && w.startSec < clipEndSec);

  // Derive additional exclusion spans from words directly flagged `excluded: true`.
  const wordExcludedSpans: KeptSegment[] = [];
  for (const w of rawInClip) {
    if (w.excluded === true) {
      wordExcludedSpans.push({ startSec: w.startSec, endSec: w.endSec });
    }
  }
  const combinedExcluded = mergeExcludedRanges([...excludedRanges, ...wordExcludedSpans]);
  const inClip =
    combinedExcluded.length === 0
      ? rawInClip
      : rawInClip.filter((w) => {
          if (w.excluded === true) return false;
          const mid = (w.startSec + w.endSec) / 2;
          return !combinedExcluded.some((r) => mid >= r.startSec && mid <= r.endSec);
        });
  const guardedExcluded =
    combinedExcluded.length > 0
      ? guardExcludedRanges(combinedExcluded, inClip, { speechSpans, guardPadSec: excludedGuardPadSec })
      : [];
  const allForceCutSpans =
    guardedExcluded.length > 0
      ? [...forceCutSpans, ...guardedExcluded].sort((a, b) => a.startSec - b.startSec)
      : forceCutSpans;

  if (inClip.length === 0) {
    const full = [{ startSec: clipStartSec, endSec: clipEndSec }];
    const kept = allForceCutSpans.length > 0 ? subtractSpans(full, allForceCutSpans) : full;
    const durationSec = kept.reduce((acc, s) => acc + (s.endSec - s.startSec), 0);
    return {
      segments: kept,
      words: [],
      breaks: kept.length > 1 ? kept.slice(0, -1).reduce<number[]>((acc, s) => [...acc, (acc.at(-1) ?? 0) + (s.endSec - s.startSec)], []) : [],
      removedSec: Math.max(0, clipEndSec - clipStartSec - durationSec),
      durationSec,
      ...(speechSpans !== undefined ? { speechProtectedGaps: 0 } : {}),
    };
  }

  let segments: KeptSegment[] = [];
  let speechProtectedGaps = 0;
  const speechAnchors = speechSpans ? speechAnchorBounds(speechSpans, inClip) : {};
  const speechStart = speechAnchors.startSec === undefined ? Infinity : speechAnchors.startSec - 0.08;
  let segStart = Math.max(clipStartSec, Math.min(inClip[0].startSec - LEAD_IN_SEC, speechStart));
  let prevEnd = inClip[0].endSec;
  for (let i = 1; i < inClip.length; i++) {
    const w = inClip[i];
    const gap = w.startSec - prevEnd;
    if (gap > gapThresholdSec) {
      // AND gate: the removed span must be word-free AND acoustically quiet.
      const removedFrom = prevEnd + padAfter;
      const removedTo = w.startSec - PAD_BEFORE_SEC;
      const quiet =
        !peaks || removedTo <= removedFrom || peakInRange(peaks, removedFrom, removedTo) < silenceThreshold;
      // 情绪守卫:待删空隙撞上禁删区间(情绪事件 ±保护半径)就不剪
      const protectedGap = protectedSpans.some((p) => p.startSec < removedTo && p.endSec > removedFrom);
      const speechProtected = speechSpans !== undefined && hasSpeechInRange(speechSpans, removedFrom, removedTo);
      if (quiet && !protectedGap && speechProtected) speechProtectedGaps++;
      if (quiet && !protectedGap && !speechProtected) {
        segments.push({ startSec: segStart, endSec: Math.min(prevEnd + padAfter, clipEndSec) });
        segStart = Math.max(w.startSec - PAD_BEFORE_SEC, prevEnd + padAfter);
      }
    }
    prevEnd = Math.max(prevEnd, w.endSec);
  }
  const speechEnd = speechAnchors.endSec === undefined ? -Infinity : speechAnchors.endSec + 0.12;
  segments.push({ startSec: segStart, endSec: Math.min(Math.max(prevEnd + TAIL_SEC, speechEnd), clipEndSec) });
  // merge first, subtract after — a forced cut (filler ≈0.15s) must never be
  // "filled back" by the short-cut smoothing pass
  segments = mergeShortCuts(segments);
  segments = subtractSpans(segments, allForceCutSpans);

  const durationSec = segments.reduce((acc, s) => acc + (s.endSec - s.startSec), 0);
  const removedSec = clipEndSec - clipStartSec - durationSec;

  // Remap words onto the compressed output timeline.
  const remapped: TranscriptWord[] = [];
  const breaks: number[] = [];
  let outOffset = 0;
  for (let si = 0; si < segments.length; si++) {
    const seg = segments[si];
    if (si > 0) breaks.push(outOffset);
    for (const w of inClip) {
      if (w.startSec >= seg.startSec - 1e-6 && w.startSec < seg.endSec) {
        remapped.push({
          text: w.text,
          startSec: outOffset + (w.startSec - seg.startSec),
          endSec: outOffset + Math.min(w.endSec, seg.endSec) - seg.startSec,
          // 说话人标注跟着词走——丢了它,压缩时间轴上的字幕就没法按人上色/打标签
          ...(w.speaker !== undefined ? { speaker: w.speaker } : {}),
          ...(w.timingSource !== undefined ? { timingSource: w.timingSource } : {}),
        });
      }
    }
    outOffset += seg.endSec - seg.startSec;
  }
  return {
    segments, words: remapped, breaks, removedSec, durationSec,
    ...(speechSpans !== undefined ? { speechProtectedGaps } : {}),
  };
}
