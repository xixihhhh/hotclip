/**
 * Pro NLE Interchange: Final Cut Pro XML v1.10+ Exporter (`src/core/fcpxml.ts`).
 *
 * Pure TypeScript, zero external dependencies. Generates valid FCPXML v1.10
 * timelines (`<!DOCTYPE fcpxml><fcpxml version="1.10">`) interoperable with
 * DaVinci Resolve, Final Cut Pro, and Adobe Premiere Pro:
 * - Frame-accurate rational time math (`1001/30000s`, `1001/24000s`, `1/30s`, ...)
 * - Single-span clips AND non-contiguous multi-segment stitches / jump cuts
 * - `<adjust-transform>` keyframed pan/scale & `<adjust-crop>` derived from `CropPlan`
 * - `<marker>` annotations carrying hook title, virality score, and reason
 * - Connected `<title lane="1">` editable caption track aligned across splices
 */
import { mkdir, writeFile } from "fs/promises";
import { basename, dirname } from "path";
import { withAtomicOutput } from "./atomic-output";
import type { CropPlan } from "./reframe";
import type { CropKeyframe } from "./reframe/track";
import type { EdlClip } from "./edl";

export interface RationalTime {
  /** Numerator of one frame duration in seconds (e.g. 1001 for 29.97fps, 1 for 30fps). */
  num: number;
  /** Denominator of one frame duration in seconds (e.g. 30000 for 29.97fps, 30 for 30fps). */
  den: number;
}

export interface FcpxmlCaptionCue {
  startSec: number;
  endSec: number;
  text: string;
  /** Optional speaker tag (for display/style metadata). */
  speaker?: number | string;
}

export interface FcpxmlMarkerInput {
  /** Position in seconds (clip-relative when `timebase` is "clip", else source-absolute). */
  atSec: number;
  /** Optional marker duration in seconds (defaults to 1 frame). */
  durationSec?: number;
  /** Short marker title (shown on timeline). */
  value: string;
  /** Optional extended note text. */
  note?: string;
  /** Optional FCPXML completed-marker flag. */
  completed?: boolean;
}

export interface FcpxmlClipInput {
  /** Clip display name in the NLE timeline. */
  title: string;
  /** Single-span start (used when `segments` is omitted). */
  startSec?: number;
  /** Single-span end (used when `segments` is omitted). */
  endSec?: number;
  /** Retained source segments (absolute source seconds; supports jump cuts & stitches). */
  segments?: Array<{ startSec: number; endSec: number }>;
  /** Optional viral opening hook line (annotated as a timeline marker). */
  hook?: string;
  /** Optional virality ranking score (0-100, annotated in marker note). */
  score?: number;
  /** Optional reason ("why this clip", annotated in marker note). */
  reason?: string;
  /** Optional face-tracking or passthrough reframe CropPlan. */
  cropPlan?: CropPlan;
  /** Optional timed captions attached as a connected `<title lane="1">` lane. */
  captions?: FcpxmlCaptionCue[];
  /** Timebase for `captions` and `markers`: "clip" (0..clipDuration, default) or "source" (absolute). */
  captionTimebase?: "clip" | "source";
  /** Optional additional custom markers for this clip. */
  markers?: FcpxmlMarkerInput[];
}

export interface FcpxmlExportInput {
  /** Sequence / project name (defaults to source filename). */
  projectName?: string;
  /** Event name inside `<library>` (defaults to "HotClip Exports"). */
  eventName?: string;
  /** Absolute path or `file://` URI to the source media file. */
  sourcePath: string;
  /** Display name for the source asset (defaults to `basename(sourcePath)`). */
  sourceName?: string;
  /** Source media total duration in seconds (expanded automatically if clips exceed it). */
  sourceDurationSec: number;
  /** Timeline / sequence frame rate (e.g. 23.976, 24, 25, 29.97, 30, 50, 59.94, 60). */
  fps?: number;
  /** Sequence target canvas width (default 1080 for 9:16 vertical). */
  width?: number;
  /** Sequence target canvas height (default 1920 for 9:16 vertical). */
  height?: number;
  /** Source media native width (optional; defaults to sequence width). */
  sourceWidth?: number;
  /** Source media native height (optional; defaults to sequence height). */
  sourceHeight?: number;
  /** Whether source has video (default true). */
  hasVideo?: boolean;
  /** Whether source has audio (default true). */
  hasAudio?: boolean;
  /** Audio sample rate in Hz (default 48000). */
  audioRate?: number;
  /** Audio channel count (default 2). */
  audioChannels?: number;
  /** Ordered clips to place on the primary `<spine>`. */
  clips: Array<FcpxmlClipInput | EdlClip>;
}

const BASIC_TITLE_UID =
  ".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti";

/** Strip XML 1.0 illegal control characters and escape special markup characters. */
export function escapeXml(value: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  return clean
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

/**
 * Convert a floating-point fps into an exact broadcast/NLE rational frameDuration.
 * Recognizes NTSC fractional rates (23.976, 29.97, 59.94) and integer rates cleanly.
 */
export function fpsToRationalFrameDuration(fps: number): RationalTime {
  const rate = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const rounded = Math.round(rate);
  if (Math.abs(rate - rounded) < 0.005 && rounded > 0) {
    return { num: 1, den: rounded };
  }
  const ntscRates: Array<{ target: number; num: number; den: number }> = [
    { target: 24000 / 1001, num: 1001, den: 24000 },
    { target: 30000 / 1001, num: 1001, den: 30000 },
    { target: 60000 / 1001, num: 1001, den: 60000 },
  ];
  for (const ntsc of ntscRates) {
    if (Math.abs(rate - ntsc.target) < 0.005) {
      return { num: ntsc.num, den: ntsc.den };
    }
  }
  const den = Math.max(1, Math.round(rate * 1000));
  const g = gcd(1000, den);
  return { num: 1000 / g, den: den / g };
}

/** Format an integer frame count as a reduced FCPXML rational time string (e.g. `0s`, `1001/30000s`, `5s`). */
export function framesToFcpxmlTime(frames: number, frameDuration: RationalTime): string {
  const f = Math.max(0, Math.round(frames));
  if (f === 0) return "0s";
  const num = f * frameDuration.num;
  const den = frameDuration.den;
  const g = gcd(num, den);
  const rNum = num / g;
  const rDen = den / g;
  return rDen === 1 ? `${rNum}s` : `${rNum}/${rDen}s`;
}

/** Quantize seconds to exact integer frames for the given rational frame duration. */
export function secToFrames(sec: number, frameDuration: RationalTime): number {
  if (!Number.isFinite(sec) || sec <= 0) return 0;
  return Math.round((sec * frameDuration.den) / frameDuration.num);
}

/** Quantize seconds and format directly as an FCPXML rational timestamp string. */
export function secToFcpxmlTime(sec: number, frameDuration: RationalTime): string {
  return framesToFcpxmlTime(secToFrames(sec, frameDuration), frameDuration);
}

/** Convert a local POSIX/Windows file path (or existing `file://` URI) to a valid RFC 3986 `file://` URI. */
export function toFileUri(filePath: string): string {
  const trimmed = filePath.trim();
  if (/^file:\/\//i.test(trimmed)) return trimmed;
  const normalized = trimmed.replace(/\\/g, "/");
  const isWindowsDrive = /^[a-zA-Z]:\//.test(normalized);
  const withLeadingSlash = isWindowsDrive
    ? `/${normalized}`
    : normalized.startsWith("/")
      ? normalized
      : `/${normalized}`;
  const encoded = withLeadingSlash
    .split("/")
    .map((part, idx) => {
      // Preserve Windows drive colon (e.g. "C:") unencoded in the first segment
      if (isWindowsDrive && idx === 1 && /^[a-zA-Z]:$/.test(part)) return part;
      return encodeURIComponent(part);
    })
    .join("/");
  return `file://${encoded}`;
}

function formatNameFor(width: number, height: number, frameDuration: RationalTime): string {
  const fpsVal = frameDuration.den / frameDuration.num;
  const fpsTag =
    Math.abs(fpsVal - 30000 / 1001) < 0.005
      ? "2997"
      : Math.abs(fpsVal - 24000 / 1001) < 0.005
        ? "2398"
        : Math.abs(fpsVal - 60000 / 1001) < 0.005
          ? "5994"
          : String(Math.round(fpsVal));
  if (width === 1920 && height === 1080) return `FFVideoFormat1080p${fpsTag}`;
  if (width === 3840 && height === 2160) return `FFVideoFormat3840x2160p${fpsTag}`;
  return `FFVideoFormat${width}x${height}p${fpsTag}`;
}

function resolveClipSegments(clip: FcpxmlClipInput | EdlClip): Array<{ startSec: number; endSec: number }> {
  if (Array.isArray(clip.segments) && clip.segments.length > 0) {
    return clip.segments.filter(
      (s) => Number.isFinite(s.startSec) && Number.isFinite(s.endSec) && s.endSec > s.startSec
    );
  }
  const c = clip as FcpxmlClipInput;
  if (
    typeof c.startSec === "number" &&
    typeof c.endSec === "number" &&
    Number.isFinite(c.startSec) &&
    Number.isFinite(c.endSec) &&
    c.endSec > c.startSec
  ) {
    return [{ startSec: Math.max(0, c.startSec), endSec: c.endSec }];
  }
  return [];
}

function renderCropPlanXml(
  cropPlan: CropPlan,
  segStartSec: number,
  segEndSec: number,
  clipOriginSec: number,
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  frameDuration: RationalTime,
  indent: string
): string[] {
  if (!(sourceWidth > 0 && sourceHeight > 0 && targetWidth > 0 && targetHeight > 0)) return [];
  const lines: string[] = [];

  // Optional vertical trim when uiCrop or vertical cropping removed top/bottom chrome.
  const trimTop = Math.max(0, (cropPlan.cropY / sourceHeight) * 100);
  const trimBottom = Math.max(0, ((sourceHeight - cropPlan.cropY - cropPlan.cropH) / sourceHeight) * 100);
  if (trimTop > 0.01 || trimBottom > 0.01) {
    lines.push(
      `${indent}<adjust-crop mode="trim">`,
      `${indent}  <trim-rect left="0" right="0" top="${trimTop.toFixed(3)}" bottom="${trimBottom.toFixed(3)}"/>`,
      `${indent}</adjust-crop>`
    );
  }

  // Portrait passthrough preserves original geometry cleanly at scale 1, position 0 0.
  if (cropPlan.passthrough) {
    lines.push(`${indent}<adjust-transform position="0 0" scale="1 1"/>`);
    return lines;
  }

  // Under FCPXML default "Fit" spatial conform, the source fits inside targetWidth x targetHeight.
  const fitScale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const desiredScale = Math.max(targetWidth / Math.max(1, cropPlan.cropW), targetHeight / Math.max(1, cropPlan.cropH));
  const fcpScale = desiredScale / Math.max(1e-6, fitScale);

  const srcCenterX = sourceWidth / 2;
  const srcCenterY = sourceHeight / 2;
  const cropCenterY = cropPlan.cropY + cropPlan.cropH / 2;
  const posY = (((cropCenterY - srcCenterY) * (targetHeight / Math.max(1, cropPlan.cropH))) / targetHeight) * 100;

  const posXFor = (cropX: number): number => {
    const cropCenterX = cropX + cropPlan.cropW / 2;
    return (((srcCenterX - cropCenterX) * (targetWidth / Math.max(1, cropPlan.cropW))) / targetHeight) * 100;
  };

  // Select keyframes overlapping this segment's source window (cropPlan.keyframes are relative to clipOriginSec).
  const segRelStart = Math.max(0, segStartSec - clipOriginSec);
  const segRelEnd = Math.max(segRelStart, segEndSec - clipOriginSec);

  const sampleAt = (kfs: CropKeyframe[], tRel: number): number => {
    if (kfs.length === 0) return cropPlan.x0;
    if (tRel <= kfs[0].t) return kfs[0].x;
    for (let i = 0; i < kfs.length - 1; i++) {
      const a = kfs[i];
      const b = kfs[i + 1];
      if (tRel >= b.t) continue;
      if (a.hold || b.t <= a.t) return a.x;
      const p = Math.min(1, Math.max(0, (tRel - a.t) / (b.t - a.t)));
      return a.x + (b.x - a.x) * p;
    }
    return kfs[kfs.length - 1].x;
  };

  const kfs = cropPlan.keyframes;
  const inside: Array<{ srcSec: number; x: number }> = [
    { srcSec: segStartSec, x: sampleAt(kfs, segRelStart) },
  ];
  for (const kf of kfs) {
    if (kf.t > segRelStart + 1e-3 && kf.t < segRelEnd - 1e-3) {
      inside.push({ srcSec: clipOriginSec + kf.t, x: kf.x });
    }
  }
  const endX = sampleAt(kfs, segRelEnd);
  if (Math.abs(endX - inside[inside.length - 1].x) > 0.5) {
    inside.push({ srcSec: segEndSec, x: endX });
  }

  const initPosX = posXFor(inside[0].x).toFixed(3);
  const posYStr = posY.toFixed(3);
  const scaleStr = `${fcpScale.toFixed(4)} ${fcpScale.toFixed(4)}`;

  const hasMotion = inside.length > 1 && inside.some((p) => Math.abs(p.x - inside[0].x) > 0.5);
  if (!hasMotion) {
    lines.push(`${indent}<adjust-transform position="${initPosX} ${posYStr}" scale="${scaleStr}"/>`);
    return lines;
  }

  lines.push(
    `${indent}<adjust-transform position="${initPosX} ${posYStr}" scale="${scaleStr}">`,
    `${indent}  <param name="position" value="${initPosX} ${posYStr}">`,
    `${indent}    <keyframeAnimation>`
  );
  for (const pt of inside) {
    const timeStr = secToFcpxmlTime(pt.srcSec, frameDuration);
    const valStr = `${posXFor(pt.x).toFixed(3)} ${posYStr}`;
    lines.push(`${indent}      <keyframe time="${timeStr}" value="${valStr}" curve="linear"/>`);
  }
  lines.push(
    `${indent}    </keyframeAnimation>`,
    `${indent}  </param>`,
    `${indent}</adjust-transform>`
  );
  return lines;
}

/**
 * Assemble a complete, valid Final Cut Pro XML v1.10 document string.
 * Pure function — deterministic and unit-testable byte-for-byte.
 */
export function buildFcpxml(input: FcpxmlExportInput): string {
  const frameDuration = fpsToRationalFrameDuration(input.fps ?? 30);
  const frameDurStr = `${frameDuration.num}/${frameDuration.den}s`;
  const targetWidth = Math.max(2, Math.round(input.width ?? 1080));
  const targetHeight = Math.max(2, Math.round(input.height ?? 1920));
  const sourceWidth = Math.max(2, Math.round(input.sourceWidth ?? targetWidth));
  const sourceHeight = Math.max(2, Math.round(input.sourceHeight ?? targetHeight));
  const hasSeparateSourceFormat = sourceWidth !== targetWidth || sourceHeight !== targetHeight;
  const hasVideo = input.hasVideo !== false;
  const hasAudio = input.hasAudio !== false;
  const audioRate = Math.max(8000, Math.round(input.audioRate ?? 48000));
  const audioChannels = Math.max(1, Math.round(input.audioChannels ?? 2));
  const audioRateShort = audioRate % 1000 === 0 ? `${audioRate / 1000}k` : String(audioRate);

  const sourceName = input.sourceName?.trim() || basename(input.sourcePath) || "source.mp4";
  const sourceUri = toFileUri(input.sourcePath);
  const projectName = input.projectName?.trim() || `${sourceName} - HotClip`;
  const eventName = input.eventName?.trim() || "HotClip Exports";

  const normalizedClips = input.clips.map((raw) => ({
    raw: raw as FcpxmlClipInput,
    title: raw.title?.trim() || "Clip",
    segments: resolveClipSegments(raw),
  }));

  const hasAnyCaptions = normalizedClips.some(
    (c) => Array.isArray(c.raw.captions) && c.raw.captions.some((cap) => cap.endSec > cap.startSec && cap.text.trim())
  );

  // Ensure asset duration covers every referenced source out-point.
  let maxSourceEndSec = Math.max(0, input.sourceDurationSec);
  for (const clip of normalizedClips) {
    for (const seg of clip.segments) {
      if (seg.endSec > maxSourceEndSec) maxSourceEndSec = seg.endSec;
    }
  }
  const assetDurationFrames = Math.max(1, secToFrames(maxSourceEndSec, frameDuration));

  const spineLines: string[] = [];
  let recordFrames = 0;
  let styleCounter = 0;

  for (let ci = 0; ci < normalizedClips.length; ci++) {
    const clip = normalizedClips[ci];
    if (clip.segments.length === 0) continue;
    const clipOriginSec = clip.segments[0].startSec;
    const captionTimebase = clip.raw.captionTimebase ?? "clip";

    let clipLocalOffsetSec = 0;
    for (let si = 0; si < clip.segments.length; si++) {
      const seg = clip.segments[si];
      const srcStartFrames = secToFrames(seg.startSec, frameDuration);
      const srcEndFrames = secToFrames(seg.endSec, frameDuration);
      const segFrames = srcEndFrames - srcStartFrames;
      if (segFrames <= 0) continue;
      const segDurSec = seg.endSec - seg.startSec;

      const clipLabel =
        clip.segments.length > 1 ? `${clip.title} (${si + 1}/${clip.segments.length})` : clip.title;
      const offsetStr = framesToFcpxmlTime(recordFrames, frameDuration);
      const startStr = framesToFcpxmlTime(srcStartFrames, frameDuration);
      const durStr = framesToFcpxmlTime(segFrames, frameDuration);
      const assetFmtRef = hasSeparateSourceFormat ? "r2" : "r1";
      const assetRef = hasSeparateSourceFormat ? "r3" : "r2";
      const titleEffectRef = hasSeparateSourceFormat ? "r4" : "r3";

      const children: string[] = [];

      // 1. Optional CropPlan transform/crop keyframes
      if (clip.raw.cropPlan) {
        children.push(
          ...renderCropPlanXml(
            clip.raw.cropPlan,
            seg.startSec,
            seg.endSec,
            clipOriginSec,
            sourceWidth,
            sourceHeight,
            targetWidth,
            targetHeight,
            frameDuration,
            "              "
          )
        );
      }

      // 2. Auto-annotated clip metadata marker on the first segment of the clip
      if (si === 0 && (clip.raw.hook || clip.raw.score !== undefined || clip.raw.reason)) {
        const markerVal = clip.raw.hook?.trim() || clip.title;
        const noteParts: string[] = [];
        if (clip.raw.score !== undefined && Number.isFinite(clip.raw.score)) {
          noteParts.push(`Score: ${Math.round(clip.raw.score)}/100`);
        }
        if (clip.raw.hook?.trim()) {
          noteParts.push(`Hook: ${clip.raw.hook.trim()}`);
        }
        if (clip.raw.reason?.trim()) {
          noteParts.push(`Reason: ${clip.raw.reason.trim()}`);
        }
        const noteAttr = noteParts.length > 0 ? ` note="${escapeXml(noteParts.join(" | "))}"` : "";
        children.push(
          `              <marker start="${startStr}" duration="${frameDurStr}" value="${escapeXml(markerVal)}"${noteAttr}/>`
        );
      }

      // 3. Explicit custom markers mapped to this segment
      for (const m of clip.raw.markers ?? []) {
        if (!Number.isFinite(m.atSec) || !m.value?.trim()) continue;
        let localDeltaSec: number | null = null;
        if (captionTimebase === "source") {
          if (m.atSec >= seg.startSec - 1e-6 && m.atSec < seg.endSec) {
            localDeltaSec = m.atSec - seg.startSec;
          }
        } else {
          if (m.atSec >= clipLocalOffsetSec - 1e-6 && m.atSec < clipLocalOffsetSec + segDurSec) {
            localDeltaSec = m.atSec - clipLocalOffsetSec;
          }
        }
        if (localDeltaSec === null) continue;
        const mStartFrames = srcStartFrames + secToFrames(localDeltaSec, frameDuration);
        const mDurFrames = m.durationSec && m.durationSec > 0 ? Math.max(1, secToFrames(m.durationSec, frameDuration)) : 1;
        const noteAttr = m.note?.trim() ? ` note="${escapeXml(m.note.trim())}"` : "";
        const completedAttr = m.completed ? ` completed="1"` : "";
        children.push(
          `              <marker start="${framesToFcpxmlTime(mStartFrames, frameDuration)}" duration="${framesToFcpxmlTime(mDurFrames, frameDuration)}" value="${escapeXml(m.value.trim())}"${completedAttr}${noteAttr}/>`
        );
      }

      // 4. Connected `<title lane="1">` captions overlapping this segment
      for (const cap of clip.raw.captions ?? []) {
        const text = cap.text?.trim();
        if (!text || !Number.isFinite(cap.startSec) || !Number.isFinite(cap.endSec) || cap.endSec <= cap.startSec) {
          continue;
        }
        let overlapStartLocal: number;
        let overlapEndLocal: number;
        if (captionTimebase === "source") {
          overlapStartLocal = Math.max(seg.startSec, cap.startSec) - seg.startSec;
          overlapEndLocal = Math.min(seg.endSec, cap.endSec) - seg.startSec;
        } else {
          const segClipStart = clipLocalOffsetSec;
          const segClipEnd = clipLocalOffsetSec + segDurSec;
          overlapStartLocal = Math.max(segClipStart, cap.startSec) - segClipStart;
          overlapEndLocal = Math.min(segClipEnd, cap.endSec) - segClipStart;
        }
        if (overlapEndLocal <= overlapStartLocal + 1e-4) continue;

        const capLocalStartFrames = secToFrames(overlapStartLocal, frameDuration);
        const capLocalEndFrames = Math.min(segFrames, secToFrames(overlapEndLocal, frameDuration));
        const capDurFrames = Math.max(1, capLocalEndFrames - capLocalStartFrames);
        // FCPXML spec: connected clip `offset` is in the parent `<asset-clip>`'s local source timebase.
        const capOffsetFrames = srcStartFrames + capLocalStartFrames;
        styleCounter += 1;
        const tsId = `ts${styleCounter}`;
        const titleName = text.length > 32 ? `${text.slice(0, 32)}…` : text;
        children.push(
          `              <title ref="${titleEffectRef}" lane="1" offset="${framesToFcpxmlTime(capOffsetFrames, frameDuration)}" name="${escapeXml(titleName)}" start="0s" duration="${framesToFcpxmlTime(capDurFrames, frameDuration)}">`,
          `                <text>`,
          `                  <text-style ref="${tsId}">${escapeXml(text)}</text-style>`,
          `                </text>`,
          `                <text-style-def id="${tsId}">`,
          `                  <text-style font="Helvetica" fontSize="64" fontFace="Bold" fontColor="1 1 1 1" strokeColor="0 0 0 1" strokeWidth="3" alignment="center"/>`,
          `                </text-style-def>`,
          `              </title>`
        );
      }

      if (children.length === 0) {
        spineLines.push(
          `            <asset-clip ref="${assetRef}" offset="${offsetStr}" name="${escapeXml(clipLabel)}" start="${startStr}" duration="${durStr}" format="${assetFmtRef}" tcFormat="NDF"/>`
        );
      } else {
        spineLines.push(
          `            <asset-clip ref="${assetRef}" offset="${offsetStr}" name="${escapeXml(clipLabel)}" start="${startStr}" duration="${durStr}" format="${assetFmtRef}" tcFormat="NDF">`,
          ...children,
          `            </asset-clip>`
        );
      }

      recordFrames += segFrames;
      clipLocalOffsetSec += segDurSec;
    }
  }

  const seqDurationStr = framesToFcpxmlTime(recordFrames, frameDuration);
  const assetFmtId = hasSeparateSourceFormat ? "r2" : "r1";
  const assetId = hasSeparateSourceFormat ? "r3" : "r2";
  const effectId = hasSeparateSourceFormat ? "r4" : "r3";

  const resourceLines: string[] = [
    `    <format id="r1" name="${formatNameFor(targetWidth, targetHeight, frameDuration)}" frameDuration="${frameDurStr}" width="${targetWidth}" height="${targetHeight}" colorSpace="1-1-1 (Rec. 709)"/>`,
  ];
  if (hasSeparateSourceFormat) {
    resourceLines.push(
      `    <format id="r2" name="${formatNameFor(sourceWidth, sourceHeight, frameDuration)}" frameDuration="${frameDurStr}" width="${sourceWidth}" height="${sourceHeight}" colorSpace="1-1-1 (Rec. 709)"/>`
    );
  }
  resourceLines.push(
    `    <asset id="${assetId}" name="${escapeXml(sourceName)}" start="0s" duration="${framesToFcpxmlTime(assetDurationFrames, frameDuration)}" hasVideo="${hasVideo ? "1" : "0"}"${hasVideo ? ` format="${assetFmtId}"` : ""} hasAudio="${hasAudio ? "1" : "0"}"${hasAudio ? ` audioSources="1" audioChannels="${audioChannels}" audioRate="${audioRate}"` : ""}>`,
    `      <media-rep kind="original-media" src="${escapeXml(sourceUri)}"/>`,
    `    </asset>`
  );
  if (hasAnyCaptions) {
    resourceLines.push(
      `    <effect id="${effectId}" name="Basic Title" uid="${BASIC_TITLE_UID}"/>`
    );
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!DOCTYPE fcpxml>`,
    `<fcpxml version="1.10">`,
    `  <resources>`,
    ...resourceLines,
    `  </resources>`,
    `  <library>`,
    `    <event name="${escapeXml(eventName)}">`,
    `      <project name="${escapeXml(projectName)}">`,
    `        <sequence format="r1" duration="${seqDurationStr}" tcStart="0s" tcFormat="NDF" audioLayout="${audioChannels === 1 ? "mono" : "stereo"}" audioRate="${audioRateShort}">`,
    `          <spine>`,
    ...spineLines,
    `          </spine>`,
    `        </sequence>`,
    `      </project>`,
    `    </event>`,
    `  </library>`,
    `</fcpxml>`,
    "",
  ].join("\n");
}

/** Atomically serialize and write a `.fcpxml` timeline file to disk. */
export async function writeFcpxml(outPath: string, input: FcpxmlExportInput): Promise<{ outPath: string; xml: string }> {
  const xml = buildFcpxml(input);
  await mkdir(dirname(outPath), { recursive: true });
  await withAtomicOutput(outPath, async (temporaryPath) => {
    await writeFile(temporaryPath, xml, "utf8");
  });
  return { outPath, xml };
}
