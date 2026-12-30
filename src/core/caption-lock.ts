import type { BrandStyle, ClipPiece, CutLock, TranscriptWord } from "../shared/api-types";
import { isCaptionStyleChoice, isWebCaptionStyle } from "../shared/caption-templates";
import { normalizeCameraRegion } from "../shared/game-camera";
import { planFromPieces } from "../shared/pieces";
import { sanitizeBrand } from "../shared/brand-style";
import type { ExportClipSpec, ExportRenderOptions } from "./export";
import type { RecipeSettings } from "./episode-recipes";

function invalid(): never {
  throw new Error("无法确认原剪点，请使用本次素材的完整导出清单，或提供已确认的起止时间。");
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function range(input: unknown, lower: number, upper: number): ClipPiece {
  if (!record(input)) invalid();
  const { startSec, endSec } = input;
  if (typeof startSec !== "number" || typeof endSec !== "number" ||
      !Number.isFinite(startSec) || !Number.isFinite(endSec) ||
      startSec < lower || endSec <= startSec || endSec > upper) invalid();
  return { startSec, endSec };
}

/** Replay exact source positions and the original seek origin. Do not sort,
 * pad, merge, snap or re-estimate a single edge, even for a one-frame piece. */
export function validateCutLock(input: unknown, durationSec: number): CutLock {
  if (!record(input) || !Number.isFinite(durationSec) || durationSec <= 0) invalid();
  const bounds = range(input, 0, durationSec);
  const { segments, intro, trim, frameCount } = input;
  if (!Array.isArray(segments) || !segments.length || segments.length > 2000) invalid();
  let cursor = bounds.startSec;
  let duration = 0;
  const checked = segments.map((piece) => {
    const span = range(piece, cursor, bounds.endSec);
    cursor = span.endSec;
    duration += span.endSec - span.startSec;
    return span;
  });
  const lock: CutLock = { ...bounds, segments: checked };
  if (intro !== undefined) {
    lock.intro = range(intro, 0, durationSec);
    duration += lock.intro.endSec - lock.intro.startSec;
  }
  if (trim !== undefined) {
    if (!record(trim) || typeof trim.loudness !== "boolean") invalid();
    // The encoded audio tail may be a fraction of a second longer than video.
    lock.trim = { ...range(trim, 0, duration + 0.5), loudness: trim.loudness };
  }
  if (frameCount !== undefined) {
    if (typeof frameCount !== "number" || !Number.isSafeInteger(frameCount) || frameCount <= 0) invalid();
    lock.frameCount = frameCount;
  }
  return lock;
}

export function cutLockFor(clip: Pick<ExportClipSpec, "startSec" | "endSec" | "pieces" | "cutLock">, durationSec: number) {
  const { startSec, endSec, pieces } = clip;
  return validateCutLock(clip.cutLock ?? {
    startSec, endSec, segments: pieces ?? [{ startSec, endSec }],
  }, durationSec);
}

// An insertion after the last measured word can sit exactly on the out-point.
function isEditedPoint(word: TranscriptWord) {
  return word.timingSource === "edited" && word.startSec === word.endSec;
}

export function lockedCaptionPlan(lock: CutLock, words: TranscriptWord[]) {
  const plan = planFromPieces(lock.segments);
  let offset = 0;
  let cursor = 0;
  for (const { startSec, endSec } of lock.segments) {
    while (cursor < words.length) {
      const word = words[cursor];
      const mid = (word.startSec + word.endSec) / 2;
      if (mid > endSec || (mid === endSec && !isEditedPoint(word))) break;
      cursor++;
      if (mid < startSec || word.excluded) continue;
      plan.words.push({
        ...word,
        startSec: offset + Math.max(0, word.startSec - startSec),
        endSec: offset + (Math.min(word.endSec, endSec) - startSec),
      });
    }
    offset += endSec - startSec;
  }
  if (!plan.words.length) throw new Error("原剪点内没有字幕，请检查字幕是否与原片时间一致。");
  return plan;
}

/** A corrected sidecar beside an exported MP4 starts at 0. Undo the exact
 * source splices for those words only. A repeated intro keeps its own copy. */
export function clipTimelineWords(lock: CutLock, timed: TranscriptWord[]) {
  const words: TranscriptWord[] = [];
  const introWords: TranscriptWord[] = [];
  const trim = lock.trim?.startSec ?? 0;
  const spans = lock.intro ? [lock.intro, ...lock.segments] : lock.segments;
  let cursor = 0;
  let index = 0;
  for (const piece of spans) {
    const end = cursor + (piece.endSec - piece.startSec);
    const target = piece === lock.intro ? introWords : words;
    while (index < timed.length) {
      const word = timed[index];
      const mid = (word.startSec + word.endSec) / 2 + trim;
      // Clip times can differ by a few floating-point units after a splice.
      const atEnd = isEditedPoint(word) && piece === spans.at(-1) && Math.abs(mid - end) < 1e-9;
      if (mid >= end && !atEnd) break;
      target.push(atEnd ? { ...word, startSec: piece.endSec, endSec: piece.endSec } : { ...word,
        startSec: piece.startSec + Math.max(0, word.startSec + trim - cursor),
        endSec: Math.min(piece.endSec, piece.startSec + (word.endSec + trim - cursor)),
      });
      index++;
    }
    cursor = end;
  }
  if (index !== timed.length || timed.some((word) => word.endSec > (lock.trim?.endSec ?? cursor) - trim + 0.001)) {
    throw new Error("字幕超出了成片时长，请确认当前字幕使用原片时间还是成片时间");
  }
  return { words, introWords };
}

/** Treat pauses as subtitle boundaries as well as audio. The ordinary
 * readability hold is useful in auto edits but would fill measured silence. */
export function captionPauseBreaks(words: TranscriptWord[], seams: number[] = []): number[] {
  return [...seams, ...words.filter((w, i) => !words[i + 1] || words[i + 1].startSec > w.endSec + 1e-6)
    .map((w) => w.endSec)].sort((a, b) => a - b);
}

/** Last line of defence shared by desktop, CLI and MCP. A locked export never
 * runs an aligner or lets speech detection, text edits or QA rewrite a cut. */
export function captionOnlyOptions(options: ExportRenderOptions): ExportRenderOptions {
  if (!options.captionStyle) throw new Error("仅校字幕需要选择字幕样式");
  return {
    ...options, captionsOnly: true, subtitleFile: true, reviewPage: true,
    jumpCut: false, cleanFillers: false, cutRetakes: false, keepBreath: false,
    alignWords: undefined, snapToShots: false, excludedRanges: undefined,
    coldOpen: false, flashForward: false, qaRepair: false, aiCover: undefined,
  };
}

export function readCaptionCuts(input: unknown, durationSec: number) {
  const receipt = record(input) ? input : undefined;
  const rows = receipt ? receipt.clips : input;
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) invalid();
  const clips = rows.map((row, i) => {
    if (!record(row)) invalid();
    const startSec = row.sourceStartSec ?? row.startSec;
    const endSec = row.sourceEndSec ?? row.endSec;
    const pieces = row.sourcePieces ?? row.pieces;
    // v0.40 recorded automatic edit summaries but no exact internal ranges.
    // An ambiguous receipt must never silently reinsert deleted footage.
    if (receipt && row.cutLock === undefined) {
      const render = record(row.render) ? row.render : {};
      const qa = record(row.qa) ? row.qa : {};
      if (render.edit || render.coldOpenSec || render.flashForward ||
          (record(qa.repair) && qa.repair.applied) || pieces ||
          (typeof row.durationSec === "number" && typeof startSec === "number" && typeof endSec === "number" &&
            Math.abs(endSec - startSec - row.durationSec) > 0.001)) invalid();
    }
    if (row.cutLock === null) invalid();
    const lock = validateCutLock(row.cutLock ?? {
      startSec, endSec, segments: row.segments ?? pieces ?? [{ startSec, endSec }],
    }, durationSec);
    if (lock.startSec !== startSec || lock.endSec !== endSec) invalid();
    return {
      id: i + 1, startSec, endSec, cutLock: lock, manualBounds: true,
      title: typeof row.title === "string" && row.title.trim() ? row.title.trim().slice(0, 100) : "Clip " + (i + 1),
      ...(Array.isArray(row.keywords) ? { keywords: row.keywords.filter((k): k is string => typeof k === "string") } : {}),
    };
  });
  // Only recover inert layout options. A receipt must never be able to
  // introduce file bindings, output paths, credentials or model work.
  const raw = record(receipt?.options) ? receipt.options : {};
  const layout: RecipeSettings & { brand?: BrandStyle } = {};
  for (const key of ["vertical", "alsoLandscape", "chapterLayout", "titleCard", "speakerLabels", "templateJitter", "trimUi", "autoZoom"] as const) {
    if (typeof raw[key] === "boolean") layout[key] = raw[key];
  }
  const camera = normalizeCameraRegion(raw.gameCamera);
  if (camera) { layout.gameCameraEnabled = true; layout.cameraRegion = camera; }
  const style = raw.captionStyle;
  if (typeof style === "string" && isCaptionStyleChoice(style) && style !== "none" && !isWebCaptionStyle(style)) layout.captionStyle = style;
  if (record(raw.brand)) layout.brand = sanitizeBrand({ ...raw.brand, watermark: undefined });
  return { clips, layout };
}
