/**
 * Text-Driven Multi-Cam Ripple Editor & NLE/CutStudio Exporters (`src/shared/multicam-edit.ts`).
 *
 * Implements Descript-style document editing across synchronized multi-cam timelines:
 *   1. `compileMultiCamRippleEdit(plan, transcriptWords, deletedWordIds, options)`
 *      - Deletes specified words, pre-excluded words, or detected bilingual fillers
 *        (`um`, `uh`, `like`, `嗯`, `啊`, `那个`, ...).
 *      - Computes deterministic rippled multi-cam keep ranges, slices and re-times
 *        every camera angle's `sourceInMs`/`sourceOutMs` (applying GCC-PHAT offsets).
 *      - Re-times primary & secondary bilingual captions onto the collapsed timeline.
 *      - Calculates exact `savedMs` and attaches audio micro-crossfade splice specs
 *        (`crossfadeMs`, default 25ms) to prevent audible clicks at edit points.
 *   2. `exportMultiCamCutBridgePatch(compiled, options)`
 *      - Emits portable non-destructive `cutbridge.timeline-patch.v1` JSON preserving
 *        all camera tracks (`V1`, `V2`, `V3` + master audio `A1`) with zero host path leaks.
 *   3. `exportMultiCamCutStudioBundle(compiled, options)`
 *      - Emits portable non-destructive `cutstudio.project.v1` JSON preserving all
 *        camera tracks (`V1`, `V2`, `V3` + master audio `A1`) with zero host path leaks.
 */
import type { Transcript } from "./api-types";
import {
  normalizeSpeakerId,
  type MultiCamCutReason,
  type MultiCamDirectorPlan,
} from "./multicam-director";
import { sanitizePortableMediaFilename, type MultiCamAngleRole } from "./multicam-sync";

export const DEFAULT_CROSSFADE_MS = 25;
export const DEFAULT_MERGE_GAP_MS = 80;
export const DEFAULT_CUT_PADDING_MS = 15;

export const DEFAULT_ENGLISH_FILLERS = new Set([
  "um",
  "uh",
  "umm",
  "uhh",
  "erm",
  "er",
  "ah",
  "ahh",
  "hmm",
  "like",
  "you know",
]);

export const DEFAULT_CHINESE_FILLERS = new Set([
  "嗯",
  "呃",
  "啊",
  "那个",
  "就是",
  "就是说",
  "然后呢",
  "哎",
  "诶",
  "唔",
]);

export interface MultiCamTranscriptWord {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  speakerId?: string;
  segmentId?: number | string;
  isFiller?: boolean;
  excluded?: boolean;
  secondaryText?: string;
}

export interface BilingualCaptionCue {
  id: string;
  startMs: number;
  endMs: number;
  speakerId: string | null;
  primaryText: string;
  secondaryText: string;
}

export interface MultiCamCutoutSpan {
  index: number;
  masterInMs: number;
  masterOutMs: number;
  durationMs: number;
  deletedWordIds: string[];
  deletedText: string;
}

export interface MultiCamKeepRange {
  index: number;
  masterInMs: number;
  masterOutMs: number;
  rippledInMs: number;
  rippledOutMs: number;
  durationMs: number;
}

export interface MultiCamAudioSplice {
  spliceIndex: number;
  atRippledMs: number;
  deletedMasterStartMs: number;
  deletedMasterEndMs: number;
  removedMs: number;
  crossfadeMs: number;
  curve: "tri" | "qsin" | "exp";
}

export interface MultiCamAngleSourceSlice {
  angleId: string;
  trackLabel: string;
  role: MultiCamAngleRole;
  mediaFile: string;
  offsetMs: number;
  sourceInMs: number;
  sourceOutMs: number;
}

export interface RippledMultiCamSegment {
  id: string;
  index: number;
  keepRangeIndex: number;
  angleId: string;
  angleLabel: string;
  speakerId: string | null;
  reason: MultiCamCutReason;
  timelineInMs: number;
  timelineOutMs: number;
  durationMs: number;
  masterInMs: number;
  masterOutMs: number;
  sourceInMs: number;
  sourceOutMs: number;
  allAngles: MultiCamAngleSourceSlice[];
}

export interface CompileMultiCamRippleOptions {
  /** Automatically mark built-in EN/ZH filler words for deletion (default false). */
  autoCutFillers?: boolean;
  /** Custom filler words to add alongside built-in fillers. */
  extraFillerWords?: string[];
  /** Additional explicit master-timeline ranges [startMs, endMs] to cut out. */
  deletedRangesMs?: Array<{ startMs: number; endMs: number }>;
  /** Audio micro-crossfade duration at ripple splices in ms (default 25). */
  crossfadeMs?: number;
  /** Audio crossfade curve shape (default "tri"). */
  crossfadeCurve?: "tri" | "qsin" | "exp";
  /** Merge adjacent cutouts separated by less than this gap in ms (default 80). */
  mergeGapMs?: number;
  /** Optional safety trim inset from deleted word edges in ms (default 0). */
  edgePaddingMs?: number;
  /** Optional secondary-language cues on original master timeline for bilingual caption re-timing. */
  secondaryCues?: Array<{ startMs: number; endMs: number; text: string }>;
}

export interface CompiledMultiCamEdit {
  schema: "hotclip.multicam-edit.v1";
  originalDurationMs: number;
  rippledDurationMs: number;
  savedMs: number;
  crossfadeMs: number;
  crossfadeCurve: "tri" | "qsin" | "exp";
  angles: MultiCamDirectorPlan["angles"];
  cutouts: MultiCamCutoutSpan[];
  keepRanges: MultiCamKeepRange[];
  segments: RippledMultiCamSegment[];
  audioSplices: MultiCamAudioSplice[];
  deletedWordIds: string[];
  deletedWordCount: number;
  keptWords: Array<
    MultiCamTranscriptWord & {
      rippledStartMs: number;
      rippledEndMs: number;
    }
  >;
  bilingualCaptions: BilingualCaptionCue[];
}

/** Strip surrounding punctuation & whitespace for filler comparison. */
function normalizeTokenForFiller(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/^[\s.,!?;:'"()[\]{}，。！？；：、（）【】《》“”‘’—…-]+/g, "")
    .replace(/[\s.,!?;:'"()[\]{}，。！？；：、（）【】《》“”‘’—…-]+$/g, "");
}

/** Detect whether a word token is a spoken filler (`um`, `uh`, `like`, `嗯`, `啊`, `那个`, ...). */
export function isMultiCamFillerWord(text: string, extraFillers?: ReadonlySet<string>): boolean {
  const norm = normalizeTokenForFiller(text);
  if (!norm) return false;
  if (DEFAULT_ENGLISH_FILLERS.has(norm) || DEFAULT_CHINESE_FILLERS.has(norm)) return true;
  if (extraFillers && extraFillers.has(norm)) return true;
  return false;
}

/** Extract flat `MultiCamTranscriptWord[]` from a HotClip `Transcript`. */
export function transcriptToMultiCamWords(
  transcript: Transcript,
  speakerMap?: Record<string, string>
): MultiCamTranscriptWord[] {
  const words: MultiCamTranscriptWord[] = [];
  let seq = 0;
  for (const seg of transcript.segments) {
    const segSpeakerRaw = seg.speaker !== undefined ? String(seg.speaker) : "0";
    const segSpeaker = speakerMap?.[segSpeakerRaw] ?? normalizeSpeakerId(seg.speaker ?? 0);
    if (Array.isArray(seg.words) && seg.words.length > 0) {
      for (const w of seg.words) {
        const wSpeakerRaw = w.speaker !== undefined ? String(w.speaker) : segSpeakerRaw;
        const speakerId = speakerMap?.[wSpeakerRaw] ?? (w.speaker !== undefined ? normalizeSpeakerId(w.speaker) : segSpeaker);
        seq++;
        words.push({
          id: `w-${String(seq).padStart(4, "0")}`,
          text: w.text,
          startMs: Math.round(w.startSec * 1000),
          endMs: Math.round(w.endSec * 1000),
          speakerId,
          segmentId: seg.id,
          isFiller: isMultiCamFillerWord(w.text),
          excluded: Boolean(seg.excluded || w.excluded),
        });
      }
    } else if (seg.text.trim()) {
      seq++;
      words.push({
        id: `w-${String(seq).padStart(4, "0")}`,
        text: seg.text.trim(),
        startMs: Math.round(seg.startSec * 1000),
        endMs: Math.round(seg.endSec * 1000),
        speakerId: segSpeaker,
        segmentId: seg.id,
        isFiller: isMultiCamFillerWord(seg.text),
        excluded: Boolean(seg.excluded),
      });
    }
  }
  return words;
}

/** Map a master-timeline timestamp onto the collapsed rippled timeline. */
function mapMasterTimeToRippled(masterMs: number, keepRanges: MultiCamKeepRange[]): number | null {
  for (const kr of keepRanges) {
    if (masterMs >= kr.masterInMs && masterMs <= kr.masterOutMs) {
      return Math.round(kr.rippledInMs + (masterMs - kr.masterInMs));
    }
  }
  return null;
}

/** Compute synced source [in, out] for a given angle covering master [masterInMs, masterOutMs]. */
function projectAngleSourceRange(
  angle: MultiCamDirectorPlan["angles"][number],
  masterInMs: number,
  masterOutMs: number
): { sourceInMs: number; sourceOutMs: number } {
  const durationMs = Math.max(0, masterOutMs - masterInMs);
  const rawIn = masterInMs + angle.offsetMs;
  const rawOut = masterOutMs + angle.offsetMs;
  if (rawIn >= 0) {
    const sourceInMs = Number(rawIn.toFixed(2));
    const sourceOutMs = Number(Math.max(sourceInMs, rawOut).toFixed(2));
    return { sourceInMs, sourceOutMs };
  }
  // When an angle started recording after master t=0 (negative offset), clamp in=0 and preserve duration
  const sourceInMs = 0;
  const maxAvailable = angle.durationMs > 0 ? angle.durationMs : durationMs;
  const sourceOutMs = Number(Math.min(maxAvailable, Math.max(0, durationMs)).toFixed(2));
  return { sourceInMs, sourceOutMs };
}

/** Group re-timed kept words into clean bilingual captions per speaker turn / sentence span. */
function buildRippledBilingualCaptions(
  keptWords: Array<MultiCamTranscriptWord & { rippledStartMs: number; rippledEndMs: number }>,
  keepRanges: MultiCamKeepRange[],
  secondaryCues: Array<{ startMs: number; endMs: number; text: string }>
): BilingualCaptionCue[] {
  if (keptWords.length === 0) return [];

  const groups: Array<{
    speakerId: string | null;
    startMs: number;
    endMs: number;
    masterStartMs: number;
    masterEndMs: number;
    tokens: string[];
    inlineSecondary: string[];
  }> = [];

  for (const w of keptWords) {
    const prev = groups[groups.length - 1];
    const speaker = w.speakerId ?? null;
    const sameSpeaker = prev && prev.speakerId === speaker;
    const gapMs = prev ? w.rippledStartMs - prev.endMs : Infinity;
    const spanMs = prev ? w.rippledEndMs - prev.startMs : 0;
    const tooLong = prev && (prev.tokens.length >= 14 || spanMs > 4500);

    if (prev && sameSpeaker && gapMs <= 900 && !tooLong) {
      prev.endMs = Math.max(prev.endMs, w.rippledEndMs);
      prev.masterEndMs = Math.max(prev.masterEndMs, w.endMs);
      prev.tokens.push(w.text);
      if (w.secondaryText && !prev.inlineSecondary.includes(w.secondaryText)) {
        prev.inlineSecondary.push(w.secondaryText);
      }
    } else {
      groups.push({
        speakerId: speaker,
        startMs: w.rippledStartMs,
        endMs: Math.max(w.rippledStartMs + 120, w.rippledEndMs),
        masterStartMs: w.startMs,
        masterEndMs: w.endMs,
        tokens: [w.text],
        inlineSecondary: w.secondaryText ? [w.secondaryText] : [],
      });
    }
  }

  return groups.map((g, idx) => {
    // Join tokens smartly: no extra space between adjacent CJK characters
    let primaryText = "";
    for (const token of g.tokens) {
      const clean = token.trim();
      if (!clean) continue;
      if (!primaryText) {
        primaryText = clean;
      } else {
        const lastChar = primaryText[primaryText.length - 1];
        const firstChar = clean[0];
        const bothCjk = /[\p{Script=Han}]/u.test(lastChar) && /[\p{Script=Han}]/u.test(firstChar);
        const leadingPunct = /^[.,!?;:，。！？；：、)]/.test(firstChar);
        primaryText += bothCjk || leadingPunct ? clean : ` ${clean}`;
      }
    }

    // Match secondary cues overlapping this master span
    let secondaryText = g.inlineSecondary.join(" ").trim();
    if (!secondaryText && secondaryCues.length > 0) {
      const matched = secondaryCues
        .filter((cue) => cue.endMs > g.masterStartMs && cue.startMs < g.masterEndMs)
        .filter((cue) => {
          // Only keep cues that still have overlap with at least one keep range
          return keepRanges.some((kr) => kr.masterOutMs > cue.startMs && kr.masterInMs < cue.endMs);
        })
        .map((cue) => cue.text.trim())
        .filter(Boolean);
      secondaryText = [...new Set(matched)].join(" ");
    }

    return {
      id: `cap-${String(idx + 1).padStart(3, "0")}`,
      startMs: g.startMs,
      endMs: g.endMs,
      speakerId: g.speakerId,
      primaryText,
      secondaryText,
    };
  });
}

/**
 * Compile a text-driven multi-cam ripple edit from an Auto-Director plan,
 * timed transcript words, and deleted word IDs (or auto-detected fillers).
 */
export function compileMultiCamRippleEdit(
  plan: MultiCamDirectorPlan,
  transcriptWords: MultiCamTranscriptWord[],
  deletedWordIds: Iterable<string> = [],
  options: CompileMultiCamRippleOptions = {}
): CompiledMultiCamEdit {
  const originalDurationMs = Math.max(0, Math.round(plan.totalDurationMs));
  const requestedCrossfadeMs = Math.max(0, Math.min(250, Math.round(options.crossfadeMs ?? DEFAULT_CROSSFADE_MS)));
  const crossfadeCurve = options.crossfadeCurve ?? "tri";
  const mergeGapMs = Math.max(0, Math.round(options.mergeGapMs ?? DEFAULT_MERGE_GAP_MS));
  const edgePaddingMs = Math.max(0, Math.round(options.edgePaddingMs ?? 0));

  const extraFillers = new Set((options.extraFillerWords ?? []).map(normalizeTokenForFiller).filter(Boolean));
  const explicitDeleteSet = new Set<string>(deletedWordIds);

  // Determine final set of deleted words
  const resolvedDeletedIds = new Set<string>();
  const rawCutouts: Array<{ startMs: number; endMs: number; wordIds: string[]; texts: string[] }> = [];

  for (const w of transcriptWords) {
    const startMs = Math.max(0, Math.min(originalDurationMs, Math.round(w.startMs)));
    const endMs = Math.max(startMs, Math.min(originalDurationMs, Math.round(w.endMs)));
    const isFiller = w.isFiller ?? isMultiCamFillerWord(w.text, extraFillers);
    const shouldDelete =
      explicitDeleteSet.has(w.id) ||
      w.excluded === true ||
      (options.autoCutFillers === true && isFiller);

    if (shouldDelete) {
      resolvedDeletedIds.add(w.id);
      const cutStart = Math.max(0, startMs + edgePaddingMs);
      const cutEnd = Math.min(originalDurationMs, endMs - edgePaddingMs);
      if (cutEnd > cutStart) {
        rawCutouts.push({
          startMs: cutStart,
          endMs: cutEnd,
          wordIds: [w.id],
          texts: [w.text],
        });
      }
    }
  }

  for (const extraRange of options.deletedRangesMs ?? []) {
    const startMs = Math.max(0, Math.min(originalDurationMs, Math.round(extraRange.startMs)));
    const endMs = Math.max(startMs, Math.min(originalDurationMs, Math.round(extraRange.endMs)));
    if (endMs > startMs) {
      rawCutouts.push({ startMs, endMs, wordIds: [], texts: [] });
    }
  }

  // Sort & merge overlapping / near-adjacent cutout spans
  rawCutouts.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const cutouts: MultiCamCutoutSpan[] = [];
  for (const c of rawCutouts) {
    const prev = cutouts[cutouts.length - 1];
    if (prev && c.startMs <= prev.masterOutMs + mergeGapMs) {
      prev.masterOutMs = Math.max(prev.masterOutMs, c.endMs);
      prev.durationMs = prev.masterOutMs - prev.masterInMs;
      prev.deletedWordIds.push(...c.wordIds);
      if (c.texts.length > 0) {
        prev.deletedText = [prev.deletedText, ...c.texts].filter(Boolean).join(" ");
      }
    } else {
      cutouts.push({
        index: cutouts.length,
        masterInMs: c.startMs,
        masterOutMs: c.endMs,
        durationMs: c.endMs - c.startMs,
        deletedWordIds: [...c.wordIds],
        deletedText: c.texts.join(" "),
      });
    }
  }

  // Compute complementary keep ranges on master timeline and assign collapsed rippled timestamps
  const keepRanges: MultiCamKeepRange[] = [];
  let masterCursor = 0;
  let rippledCursor = 0;

  for (const cut of cutouts) {
    if (cut.masterInMs > masterCursor) {
      const dur = cut.masterInMs - masterCursor;
      keepRanges.push({
        index: keepRanges.length,
        masterInMs: masterCursor,
        masterOutMs: cut.masterInMs,
        rippledInMs: rippledCursor,
        rippledOutMs: rippledCursor + dur,
        durationMs: dur,
      });
      rippledCursor += dur;
    }
    masterCursor = Math.max(masterCursor, cut.masterOutMs);
  }
  if (masterCursor < originalDurationMs) {
    const dur = originalDurationMs - masterCursor;
    keepRanges.push({
      index: keepRanges.length,
      masterInMs: masterCursor,
      masterOutMs: originalDurationMs,
      rippledInMs: rippledCursor,
      rippledOutMs: rippledCursor + dur,
      durationMs: dur,
    });
    rippledCursor += dur;
  }

  // Build audio micro-crossfade splice specs between consecutive non-contiguous keep ranges
  const audioSplices: MultiCamAudioSplice[] = [];
  for (let i = 0; i < keepRanges.length - 1; i++) {
    const left = keepRanges[i];
    const right = keepRanges[i + 1];
    const removedMs = Math.max(0, right.masterInMs - left.masterOutMs);
    if (removedMs <= 0) continue;
    const maxSafeCrossfade = Math.floor(Math.min(left.durationMs / 3, right.durationMs / 3, removedMs));
    const effectiveCrossfadeMs = Math.max(0, Math.min(requestedCrossfadeMs, maxSafeCrossfade));
    audioSplices.push({
      spliceIndex: audioSplices.length,
      atRippledMs: left.rippledOutMs,
      deletedMasterStartMs: left.masterOutMs,
      deletedMasterEndMs: right.masterInMs,
      removedMs,
      crossfadeMs: effectiveCrossfadeMs,
      curve: crossfadeCurve,
    });
  }

  // Intersect director segments with keep ranges and re-time all angles
  const angleById = new Map(plan.angles.map((a) => [a.id, a]));
  const segments: RippledMultiCamSegment[] = [];

  for (const kr of keepRanges) {
    for (const seg of plan.segments) {
      const a = Math.max(seg.timelineInMs, kr.masterInMs);
      const b = Math.min(seg.timelineOutMs, kr.masterOutMs);
      if (b <= a) continue;
      const dur = Math.round(b - a);
      if (dur <= 0) continue;

      const timelineInMs = Math.round(kr.rippledInMs + (a - kr.masterInMs));
      const timelineOutMs = timelineInMs + dur;
      const activeAngle = angleById.get(seg.angleId) ?? plan.angles[0];
      const activeProj = projectAngleSourceRange(activeAngle, a, b);

      const allAngles: MultiCamAngleSourceSlice[] = plan.angles.map((angle, trackIdx) => {
        const proj = projectAngleSourceRange(angle, a, b);
        return {
          angleId: angle.id,
          trackLabel: `V${trackIdx + 1}`,
          role: angle.role,
          mediaFile: sanitizePortableMediaFilename(angle.mediaFile ?? angle.filePath, `${angle.id.toLowerCase()}.mp4`),
          offsetMs: angle.offsetMs,
          sourceInMs: proj.sourceInMs,
          sourceOutMs: proj.sourceOutMs,
        };
      });

      segments.push({
        id: `rcut-${String(segments.length + 1).padStart(3, "0")}`,
        index: segments.length,
        keepRangeIndex: kr.index,
        angleId: seg.angleId,
        angleLabel: seg.angleLabel,
        speakerId: seg.speakerId,
        reason: seg.reason,
        timelineInMs,
        timelineOutMs,
        durationMs: dur,
        masterInMs: Math.round(a),
        masterOutMs: Math.round(b),
        sourceInMs: activeProj.sourceInMs,
        sourceOutMs: activeProj.sourceOutMs,
        allAngles,
      });
    }
  }

  // Re-time kept transcript words onto the collapsed rippled timeline
  const keptWords: Array<MultiCamTranscriptWord & { rippledStartMs: number; rippledEndMs: number }> = [];
  for (const w of transcriptWords) {
    if (resolvedDeletedIds.has(w.id)) continue;
    const startMs = Math.max(0, Math.min(originalDurationMs, Math.round(w.startMs)));
    const endMs = Math.max(startMs, Math.min(originalDurationMs, Math.round(w.endMs)));
    // Find keep range containing word midpoint (or largest overlap)
    let bestKr: MultiCamKeepRange | null = null;
    let bestOverlap = 0;
    for (const kr of keepRanges) {
      const ov = Math.min(endMs, kr.masterOutMs) - Math.max(startMs, kr.masterInMs);
      if (ov > bestOverlap) {
        bestOverlap = ov;
        bestKr = kr;
      }
    }
    if (!bestKr) continue;
    const clampedIn = Math.max(startMs, bestKr.masterInMs);
    const clampedOut = Math.min(endMs, bestKr.masterOutMs);
    const rStart = mapMasterTimeToRippled(clampedIn, keepRanges);
    const rEnd = mapMasterTimeToRippled(clampedOut, keepRanges);
    if (rStart === null || rEnd === null) continue;
    keptWords.push({
      ...w,
      excluded: false,
      rippledStartMs: rStart,
      rippledEndMs: Math.max(rStart, rEnd),
    });
  }

  const bilingualCaptions = buildRippledBilingualCaptions(keptWords, keepRanges, options.secondaryCues ?? []);
  const rippledDurationMs = Math.round(rippledCursor);
  const savedMs = Math.max(0, originalDurationMs - rippledDurationMs);

  return {
    schema: "hotclip.multicam-edit.v1",
    originalDurationMs,
    rippledDurationMs,
    savedMs,
    crossfadeMs: requestedCrossfadeMs,
    crossfadeCurve,
    angles: plan.angles.map((a, idx) => ({
      ...a,
      mediaFile: sanitizePortableMediaFilename(a.mediaFile ?? a.filePath, `${a.id.toLowerCase()}-${idx + 1}.mp4`),
    })),
    cutouts,
    keepRanges,
    segments,
    audioSplices,
    deletedWordIds: [...resolvedDeletedIds],
    deletedWordCount: resolvedDeletedIds.size,
    keptWords,
    bilingualCaptions,
  };
}

// ---------------------------------------------------------------------------
// Portable CutBridge Timeline Patch v1 & CutStudio Project v1 Exporters
// (Zero host absolute path leakage!)
// ---------------------------------------------------------------------------

export interface MultiCamExportOptions {
  title?: string;
  titleZh?: string;
  fps?: number;
  width?: number;
  height?: number;
  masterAudioFile?: string;
  createdAt?: string;
  hotclipVersion?: string;
}

export interface MultiCamCutBridgePatchV1 {
  schema: "cutbridge.timeline-patch.v1";
  patchId: string;
  description: string;
  descriptionZh: string;
  source: string;
  baseTimeline: {
    name: string;
    totalFrames: number;
    fps: { num: number; den: number; dropFrame: boolean };
  };
  operations: Array<
    | {
        op: "split_at";
        frame: number;
        trackId: string;
        tracks: Array<"video" | "audio" | "subtitle">;
        reason: string;
      }
    | {
        op: "ripple_delete";
        startFrame: number;
        endFrame: number;
        tracks: Array<"video" | "audio" | "subtitle">;
        rippleMarkers: boolean;
        reason: string;
      }
    | {
        op: "replace_shot";
        clipId: string;
        trackId: string;
        sourcePath: string;
        name: string;
        sourceInFrame: number;
        sourceOutFrame: number;
        durationFrames: number;
        fit: "keep-duration";
        mediaType: "video";
        reason: string;
      }
  >;
  metadata: {
    multicam: {
      originalDurationMs: number;
      rippledDurationMs: number;
      savedMs: number;
      crossfadeMs: number;
      tracks: Array<{
        trackId: string;
        kind: "video" | "audio";
        angleId: string;
        label: string;
        role: MultiCamAngleRole | "master_audio";
        mediaFile: string;
        offsetMs: number;
        confidence: number;
        clips: Array<{
          clipId: string;
          timelineInFrame: number;
          timelineOutFrame: number;
          sourceInFrame: number;
          sourceOutFrame: number;
          activeInProgram: boolean;
        }>;
      }>;
      audioSplices: MultiCamAudioSplice[];
    };
  };
}

export interface MultiCamCutStudioProjectV1 {
  schema: "cutstudio.project.v1";
  projectId: string;
  title: string;
  titleZh: string;
  premise: string;
  premiseZh: string;
  createdAt: string;
  timeline: {
    name: string;
    fps: { num: number; den: number; dropFrame: boolean };
    width: number;
    height: number;
    totalFrames: number;
    v1: Array<{
      id: string;
      shotIndex: number;
      name: string;
      nameZh: string;
      sourcePath: string;
      startFrame: number;
      durationFrames: number;
      sourceInFrame: number;
      engine: "hotclip";
      colorTag: string;
      accentHex: string;
      visualPrompt: string;
      qcFlags: string[];
      notes: string;
    }>;
    v2: Array<{
      id: string;
      name: string;
      nameZh: string;
      startFrame: number;
      durationFrames: number;
      engine: "beatdeck";
      overlayType: "beat-lower-third";
    }>;
    dubTracks: Array<{
      id: string;
      name: string;
      language: string;
      active: boolean;
      slots: Array<{
        id: string;
        dialogueId: string;
        speaker: string;
        language: string;
        text: string;
        startFrame: number;
        durationFrames: number;
        sourcePath: string;
        fitRatio: number;
        fitStatus: "green";
      }>;
    }>;
    activeDubTrackId: string;
    subtitles: Array<{
      id: string;
      startFrame: number;
      durationFrames: number;
      primaryText: string;
      secondaryText: string;
      opticalWrapped: boolean;
      maxCharsPerLine: number;
    }>;
    qcFindings: [];
    provenance: [];
  };
  multicamTracks: {
    schema: "hotclip.multicam-tracks.v1";
    savedMs: number;
    crossfadeMs: number;
    videoTracks: Array<{
      trackId: string;
      angleId: string;
      label: string;
      role: MultiCamAngleRole;
      speakerId?: string;
      mediaFile: string;
      offsetMs: number;
      confidence: number;
      segments: Array<{
        segmentId: string;
        timelineInFrame: number;
        timelineOutFrame: number;
        sourceInFrame: number;
        sourceOutFrame: number;
        activeInProgram: boolean;
      }>;
    }>;
    masterAudioTrack: {
      trackId: "A1";
      label: string;
      mediaFile: string;
      keepRanges: Array<{
        index: number;
        timelineInFrame: number;
        timelineOutFrame: number;
        sourceInFrame: number;
        sourceOutFrame: number;
      }>;
      splices: MultiCamAudioSplice[];
    };
  };
  history: [];
  redoStack: [];
}

function msToFrames(ms: number, fps: number): number {
  return Math.max(0, Math.round((ms / 1000) * fps));
}

const ANGLE_COLOR_TAGS: Record<number, { colorTag: string; accentHex: string }> = {
  0: { colorTag: "amber", accentHex: "#FF5722" },
  1: { colorTag: "teal", accentHex: "#14B8A6" },
  2: { colorTag: "gold", accentHex: "#F59E0B" },
  3: { colorTag: "sky", accentHex: "#0EA5E9" },
  4: { colorTag: "emerald", accentHex: "#22C55E" },
  5: { colorTag: "rose", accentHex: "#F43F5E" },
};

/**
 * Export a non-destructive multi-track `cutbridge.timeline-patch.v1` JSON payload.
 * Preserves all camera tracks (`V1`, `V2`, `V3` + master audio `A1`) with zero host path leakage.
 */
export function exportMultiCamCutBridgePatch(
  compiled: CompiledMultiCamEdit,
  options: MultiCamExportOptions = {}
): MultiCamCutBridgePatchV1 {
  const fps = Math.max(10, Math.min(120, Math.round(options.fps ?? 30)));
  const title = options.title?.trim() || "HotClip Multi-Cam Podcast Edit";
  const titleZh = options.titleZh?.trim() || "HotClip 多机位播客粗剪";
  const totalBaseFrames = msToFrames(compiled.originalDurationMs, fps);
  const version = options.hotclipVersion ?? "0.44.0";

  const operations: MultiCamCutBridgePatchV1["operations"] = [];

  // 1. Emit ripple_delete ops high-to-low so sequential application preserves frame coordinates
  const cutoutsDescending = [...compiled.cutouts].sort((a, b) => b.masterInMs - a.masterInMs);
  for (const cut of cutoutsDescending) {
    const startFrame = msToFrames(cut.masterInMs, fps);
    const endFrame = Math.max(startFrame + 1, msToFrames(cut.masterOutMs, fps));
    operations.push({
      op: "ripple_delete",
      startFrame,
      endFrame,
      tracks: ["video", "audio", "subtitle"],
      rippleMarkers: true,
      reason: cut.deletedText
        ? `Text-driven ripple cut: "${cut.deletedText}" (-${cut.durationMs}ms)`
        : `Text-driven ripple cut (-${cut.durationMs}ms)`,
    });
  }

  // 2. Emit split_at + replace_shot ops along the rippled program switch timeline
  for (let i = 0; i < compiled.segments.length; i++) {
    const seg = compiled.segments[i];
    const startFrame = msToFrames(seg.timelineInMs, fps);
    const endFrame = Math.max(startFrame + 1, msToFrames(seg.timelineOutMs, fps));
    const sourceInFrame = msToFrames(seg.sourceInMs, fps);
    const sourceOutFrame = Math.max(sourceInFrame + 1, msToFrames(seg.sourceOutMs, fps));
    const angle = compiled.angles.find((a) => a.id === seg.angleId) ?? compiled.angles[0];
    const portableFile = sanitizePortableMediaFilename(angle?.mediaFile ?? angle?.filePath, `${seg.angleId.toLowerCase()}.mp4`);

    if (i > 0 && startFrame > 0) {
      operations.push({
        op: "split_at",
        frame: startFrame,
        trackId: "V1",
        tracks: ["video"],
        reason: `Auto-Director switch -> ${seg.angleId} (${seg.reason})`,
      });
    }

    operations.push({
      op: "replace_shot",
      clipId: seg.id,
      trackId: "V1",
      sourcePath: portableFile,
      name: `${seg.angleLabel} · ${seg.reason}`,
      sourceInFrame,
      sourceOutFrame,
      durationFrames: Math.max(1, endFrame - startFrame),
      fit: "keep-duration",
      mediaType: "video",
      reason: `Active camera ${seg.angleId} (${seg.reason})`,
    });
  }

  // 3. Preserve ALL synchronized camera tracks (V1, V2, V3...) + master audio A1
  const videoTracks: MultiCamCutBridgePatchV1["metadata"]["multicam"]["tracks"] = compiled.angles.map((angle, idx) => {
    const trackId = `V${idx + 1}`;
    const portableFile = sanitizePortableMediaFilename(angle.mediaFile ?? angle.filePath, `${angle.id.toLowerCase()}-${idx + 1}.mp4`);
    return {
      trackId,
      kind: "video",
      angleId: angle.id,
      label: angle.label,
      role: angle.role,
      mediaFile: portableFile,
      offsetMs: angle.offsetMs,
      confidence: angle.confidence,
      clips: compiled.segments.map((seg) => {
        const slice = seg.allAngles.find((s) => s.angleId === angle.id);
        const tIn = msToFrames(seg.timelineInMs, fps);
        const tOut = Math.max(tIn + 1, msToFrames(seg.timelineOutMs, fps));
        const sIn = msToFrames(slice?.sourceInMs ?? seg.sourceInMs, fps);
        const sOut = Math.max(sIn + 1, msToFrames(slice?.sourceOutMs ?? seg.sourceOutMs, fps));
        return {
          clipId: `${trackId.toLowerCase()}-${seg.id}`,
          timelineInFrame: tIn,
          timelineOutFrame: tOut,
          sourceInFrame: sIn,
          sourceOutFrame: sOut,
          activeInProgram: seg.angleId === angle.id,
        };
      }),
    };
  });

  const masterAudioFile = sanitizePortableMediaFilename(
    options.masterAudioFile ?? compiled.angles[0]?.mediaFile ?? compiled.angles[0]?.filePath,
    "master-audio.wav"
  );
  const masterAudioTrack: MultiCamCutBridgePatchV1["metadata"]["multicam"]["tracks"][number] = {
    trackId: "A1",
    kind: "audio",
    angleId: compiled.angles[0]?.id ?? "CAM_A",
    label: "Master Program Audio",
    role: "master_audio",
    mediaFile: masterAudioFile,
    offsetMs: 0,
    confidence: 1,
    clips: compiled.keepRanges.map((kr) => ({
      clipId: `a1-keep-${String(kr.index + 1).padStart(3, "0")}`,
      timelineInFrame: msToFrames(kr.rippledInMs, fps),
      timelineOutFrame: Math.max(msToFrames(kr.rippledInMs, fps) + 1, msToFrames(kr.rippledOutMs, fps)),
      sourceInFrame: msToFrames(kr.masterInMs, fps),
      sourceOutFrame: Math.max(msToFrames(kr.masterInMs, fps) + 1, msToFrames(kr.masterOutMs, fps)),
      activeInProgram: true,
    })),
  };

  return {
    schema: "cutbridge.timeline-patch.v1",
    patchId: `hotclip-multicam-${totalBaseFrames}f-${compiled.segments.length}cuts`,
    description: `${title}: ${compiled.angles.length} angles synced, ${compiled.cutouts.length} ripple cuts (-${compiled.savedMs}ms), ${compiled.segments.length} program segments`,
    descriptionZh: `${titleZh}：${compiled.angles.length} 机位同步，文本删剪 ${compiled.cutouts.length} 处（省 ${compiled.savedMs}ms），${compiled.segments.length} 段切机`,
    source: `hotclip@${version}`,
    baseTimeline: {
      name: title,
      totalFrames: totalBaseFrames,
      fps: { num: fps, den: 1, dropFrame: false },
    },
    operations,
    metadata: {
      multicam: {
        originalDurationMs: compiled.originalDurationMs,
        rippledDurationMs: compiled.rippledDurationMs,
        savedMs: compiled.savedMs,
        crossfadeMs: compiled.crossfadeMs,
        tracks: [...videoTracks, masterAudioTrack],
        audioSplices: compiled.audioSplices,
      },
    },
  };
}

/**
 * Export a non-destructive multi-track `cutstudio.project.v1` JSON bundle.
 * Preserves switched program V1, all camera tracks (`V1`, `V2`, `V3`), master audio `A1`,
 * and re-timed bilingual subtitles with zero host absolute path leakage.
 */
export function exportMultiCamCutStudioBundle(
  compiled: CompiledMultiCamEdit,
  options: MultiCamExportOptions = {}
): MultiCamCutStudioProjectV1 {
  const fps = Math.max(10, Math.min(120, Math.round(options.fps ?? 30)));
  const width = Math.max(320, Math.round(options.width ?? 1920));
  const height = Math.max(240, Math.round(options.height ?? 1080));
  const title = options.title?.trim() || "HotClip Multi-Cam Podcast Edit";
  const titleZh = options.titleZh?.trim() || "HotClip 多机位播客精剪工程";
  const createdAt = options.createdAt ?? "2027-01-02T00:00:00.000Z";
  const totalFrames = msToFrames(compiled.rippledDurationMs, fps);

  const angleIndexMap = new Map(compiled.angles.map((a, idx) => [a.id, idx]));

  const v1 = compiled.segments.map((seg, idx) => {
    const angleIdx = angleIndexMap.get(seg.angleId) ?? 0;
    const angle = compiled.angles[angleIdx] ?? compiled.angles[0];
    const palette = ANGLE_COLOR_TAGS[angleIdx % 6] ?? ANGLE_COLOR_TAGS[0];
    const portableFile = sanitizePortableMediaFilename(angle?.mediaFile ?? angle?.filePath, `${seg.angleId.toLowerCase()}.mp4`);
    const startFrame = msToFrames(seg.timelineInMs, fps);
    const durationFrames = Math.max(1, msToFrames(seg.durationMs, fps));
    const sourceInFrame = msToFrames(seg.sourceInMs, fps);

    return {
      id: seg.id,
      shotIndex: idx + 1,
      name: `${seg.angleLabel} (${seg.reason})`,
      nameZh: `${seg.angleLabel} · ${seg.reason}`,
      sourcePath: portableFile,
      startFrame,
      durationFrames,
      sourceInFrame,
      engine: "hotclip" as const,
      colorTag: palette.colorTag,
      accentHex: palette.accentHex,
      visualPrompt: `Multi-cam switch to ${seg.angleId} (${seg.reason})`,
      qcFlags: [],
      notes: `angle=${seg.angleId}; reason=${seg.reason}; offsetMs=${angle?.offsetMs ?? 0}`,
    };
  });

  const masterAudioFile = sanitizePortableMediaFilename(
    options.masterAudioFile ?? compiled.angles[0]?.mediaFile ?? compiled.angles[0]?.filePath,
    "master-audio.wav"
  );

  const subtitles = compiled.bilingualCaptions.map((cap) => {
    const startFrame = msToFrames(cap.startMs, fps);
    const durationFrames = Math.max(1, msToFrames(cap.endMs - cap.startMs, fps));
    return {
      id: cap.id,
      startFrame,
      durationFrames,
      primaryText: cap.primaryText,
      secondaryText: cap.secondaryText,
      opticalWrapped: true,
      maxCharsPerLine: width >= height ? 38 : 18,
    };
  });

  const dubSlots = compiled.bilingualCaptions.map((cap, idx) => {
    const startFrame = msToFrames(cap.startMs, fps);
    const durationFrames = Math.max(1, msToFrames(cap.endMs - cap.startMs, fps));
    return {
      id: `slot-${String(idx + 1).padStart(3, "0")}`,
      dialogueId: cap.id,
      speaker: cap.speakerId ?? "SPK_01",
      language: "zh-CN",
      text: cap.primaryText,
      startFrame,
      durationFrames,
      sourcePath: masterAudioFile,
      fitRatio: 1,
      fitStatus: "green" as const,
    };
  });

  const videoTracks = compiled.angles.map((angle, idx) => {
    const trackId = `V${idx + 1}`;
    const portableFile = sanitizePortableMediaFilename(angle.mediaFile ?? angle.filePath, `${angle.id.toLowerCase()}-${idx + 1}.mp4`);
    return {
      trackId,
      angleId: angle.id,
      label: angle.label,
      role: angle.role,
      ...(angle.speakerId ? { speakerId: angle.speakerId } : {}),
      mediaFile: portableFile,
      offsetMs: angle.offsetMs,
      confidence: angle.confidence,
      segments: compiled.segments.map((seg) => {
        const slice = seg.allAngles.find((s) => s.angleId === angle.id);
        const tIn = msToFrames(seg.timelineInMs, fps);
        const tOut = Math.max(tIn + 1, msToFrames(seg.timelineOutMs, fps));
        const sIn = msToFrames(slice?.sourceInMs ?? seg.sourceInMs, fps);
        const sOut = Math.max(sIn + 1, msToFrames(slice?.sourceOutMs ?? seg.sourceOutMs, fps));
        return {
          segmentId: seg.id,
          timelineInFrame: tIn,
          timelineOutFrame: tOut,
          sourceInFrame: sIn,
          sourceOutFrame: sOut,
          activeInProgram: seg.angleId === angle.id,
        };
      }),
    };
  });

  return {
    schema: "cutstudio.project.v1",
    projectId: `hotclip-multicam-${totalFrames}f`,
    title,
    titleZh,
    premise: `GCC-PHAT synced ${compiled.angles.length}-camera podcast edit with text-driven ripple cuts (-${compiled.savedMs}ms) and ${compiled.audioSplices.length} audio micro-crossfades.`,
    premiseZh: `GCC-PHAT 声波多机位自动同步（${compiled.angles.length} 机位）+ 文本删剪波纹重排（省 ${compiled.savedMs}ms）与 ${compiled.audioSplices.length} 处音频微淡化拼接。`,
    createdAt,
    timeline: {
      name: title,
      fps: { num: fps, den: 1, dropFrame: false },
      width,
      height,
      totalFrames,
      v1,
      v2: [],
      dubTracks: [
        {
          id: "a1-master",
          name: "Master Program Audio (A1)",
          language: "multi",
          active: true,
          slots: dubSlots,
        },
      ],
      activeDubTrackId: "a1-master",
      subtitles,
      qcFindings: [],
      provenance: [],
    },
    multicamTracks: {
      schema: "hotclip.multicam-tracks.v1",
      savedMs: compiled.savedMs,
      crossfadeMs: compiled.crossfadeMs,
      videoTracks,
      masterAudioTrack: {
        trackId: "A1",
        label: "Master Program Audio",
        mediaFile: masterAudioFile,
        keepRanges: compiled.keepRanges.map((kr) => ({
          index: kr.index,
          timelineInFrame: msToFrames(kr.rippledInMs, fps),
          timelineOutFrame: Math.max(msToFrames(kr.rippledInMs, fps) + 1, msToFrames(kr.rippledOutMs, fps)),
          sourceInFrame: msToFrames(kr.masterInMs, fps),
          sourceOutFrame: Math.max(msToFrames(kr.masterInMs, fps) + 1, msToFrames(kr.masterOutMs, fps)),
        })),
        splices: compiled.audioSplices,
      },
    },
    history: [],
    redoStack: [],
  };
}
