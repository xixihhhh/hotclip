/**
 * Face-aware vertical reframing orchestrator: sample frames in the clip →
 * YuNet detection → shot-aware crop planning. Returns null whenever tracking
 * can't be trusted (no faces, tiny source, model unavailable) — callers fall
 * back to the plain center crop, so this can never make output WORSE.
 */
import { execFile } from "child_process";
import { promisify } from "util";
import { resolveFfmpegPath } from "../binaries";
import { ffmpegVideoStreamSpecifier, probeMedia } from "../probe";
import { planColorRender } from "../color";
import { analysisVideoFilter, type AnalysisVideoOptions } from "../analysis-video";
import { ensureModel, YUNET_MODEL } from "../models";
import { parseShowinfoTimes } from "../signals";
import { YunetDetector, YUNET_INPUT, pickMainFace, type FaceBox } from "./yunet";
import { compileCropKeyframes, cropHoldAtTime, cropXAtTime, evaluateCropCoverage, planCropComposition, renderSendcmd, renderCropXExpr, type CropCoverageSample, type FaceSample, type CropKeyframe, type CropPlanningStats } from "./track";

const execFileAsync = promisify(execFile);

/** Detection sampling rate inside the clip. */
const SAMPLE_FPS = 3;
/** Aspect-ratio ceiling (width / height) for Vertical Live Passthrough (e.g. 9:16 = 0.5625, 3:5 = 0.60). */
export const PORTRAIT_PASSTHROUGH_MAX_ASPECT = 0.65;

export interface CropPlan {
  /** sendcmd keyframes (clip-relative time, crop-left-edge px). */
  keyframes: CropKeyframe[];
  cropW: number;
  cropH: number;
  cropY: number;
  /** First keyframe x — the crop's initial position. */
  x0: number;
  /**
   * True when source media is already portrait (`width / height <= 0.65`, e.g.,
   * 9:16 vertical livestreams / Shorts), so face-tracking crop/panning was
   * short-circuited to preserve full frame geometry.
   */
  passthrough?: boolean;
  /** Machine-readable composition receipt for this source range. */
  composition: CropPlanningStats;
  /** Sampled face visibility against the exact planned crop trajectory. */
  coverageSamples: CropCoverageSample[];
}

export { renderSendcmd, renderCropXExpr };

/** Detect whether source dimensions are already vertical/portrait (`width / height <= maxAspect`). */
export function isPortraitSource(
  width: number,
  height: number,
  maxAspect = PORTRAIT_PASSTHROUGH_MAX_ASPECT
): boolean {
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 && width / height <= maxAspect;
}

/**
 * Build a zero-inference passthrough `CropPlan` for already-portrait media
 * (`width / height <= 0.65`). Preserves full frame width (and full height
 * unless an explicit `uiCrop` trim is active) with zero horizontal panning.
 */
export function buildPortraitPassthroughCropPlan(
  width: number,
  height: number,
  uiCrop?: { topFrac: number; bottomFrac: number }
): CropPlan | null {
  if (!isPortraitSource(width, height)) return null;
  const top = Math.max(0, Math.min(0.4, uiCrop?.topFrac ?? 0));
  const bottom = Math.max(0, Math.min(0.4, uiCrop?.bottomFrac ?? 0));
  const cropW = Math.max(2, Math.floor(width / 2) * 2);
  const cropY = Math.round((height * top) / 2) * 2;
  const cropBottom = Math.round((height * bottom) / 2) * 2;
  const cropH = Math.max(2, Math.floor(Math.max(height * 0.2, height - cropY - cropBottom) / 2) * 2);
  return {
    keyframes: [{ t: 0, x: 0, hold: true }],
    cropW,
    cropH,
    cropY,
    x0: 0,
    passthrough: true,
    composition: {
      totalShots: 1,
      lockedShots: 1,
      groupLockedShots: 0,
      trackedShots: 0,
      recoveryShots: 0,
      centeredShots: 0,
    },
    coverageSamples: [],
  };
}

/**
 * Build a face-tracking crop plan for one clip. `uiCrop` fractions (when the
 * screen-UI trim is active) are folded into the SAME crop so the whole
 * reframe stays one filter instance driven by sendcmd.
 */
export async function generateCropPlan(
  inputPath: string,
  clipStartSec: number,
  clipEndSec: number,
  modelsRoot: string,
  uiCrop?: { topFrac: number; bottomFrac: number },
  providedAnalysis?: AnalysisVideoOptions
): Promise<CropPlan | null> {
  const info = await probeMedia(inputPath);
  if (!info.hasVideo || info.width <= 0 || info.height <= 0) return null;
  // Vertical Live Passthrough: already-portrait sources skip face-tracking crop/panning
  // completely and preserve full frame geometry.
  if (isPortraitSource(info.width, info.height)) {
    return buildPortraitPassthroughCropPlan(info.width, info.height, uiCrop);
  }
  const analysis = providedAnalysis ?? {
    videoStreamIndex: info.videoStreamIndex,
    color: planColorRender(info),
  };

  const top = uiCrop?.topFrac ?? 0;
  const bottom = uiCrop?.bottomFrac ?? 0;
  const cropY = Math.floor((info.height * top) / 2) * 2;
  const cropH = Math.floor((info.height * Math.max(0.2, 1 - top - bottom)) / 2) * 2;
  const cropW = Math.floor((cropH * 9) / 16 / 2) * 2;
  if (cropW >= info.width) return null; // already narrower than 9:16

  await ensureModel(modelsRoot, YUNET_MODEL);
  const detector = new YunetDetector(modelsRoot);
  await detector.init();

  const dur = clipEndSec - clipStartSec;
  const ffmpeg = resolveFfmpegPath();

  // Letterboxed 640×640 frames — anisotropic stretching skews YuNet's box
  // centers toward the frame middle (verified on a 3x-squeezed synthetic),
  // so keep the aspect ratio and undo the padding when mapping back.
  const s = Math.min(YUNET_INPUT / info.width, YUNET_INPUT / info.height);
  const scaledW = Math.round(info.width * s);
  const padX = Math.floor((YUNET_INPUT - scaledW) / 2);
  const { stdout } = await execFileAsync(
    ffmpeg,
    [
      "-hide_banner", "-v", "error",
      "-ss", String(clipStartSec), "-i", inputPath, "-t", String(dur),
      "-vf",
      analysisVideoFilter(
        `fps=${SAMPLE_FPS},scale=${YUNET_INPUT}:${YUNET_INPUT}:force_original_aspect_ratio=decrease,pad=${YUNET_INPUT}:${YUNET_INPUT}:(ow-iw)/2:(oh-ih)/2:black`,
        analysis.color
      ),
      "-map", ffmpegVideoStreamSpecifier(analysis.videoStreamIndex),
      "-f", "rawvideo", "-pix_fmt", "bgr24", "-",
    ],
    { encoding: "buffer", maxBuffer: 1024 * 1024 * 1024 }
  );
  const frameBytes = YUNET_INPUT * YUNET_INPUT * 3;
  const samples: FaceSample[] = [];
  let prevMain: FaceBox | null = null;
  for (let off = 0, idx = 0; off + frameBytes <= stdout.length; off += frameBytes, idx++) {
    const faces = await detector.detect(new Uint8Array(stdout.subarray(off, off + frameBytes)));
    const main = pickMainFace(faces, prevMain);
    prevMain = main;
    const visible = faces
      .filter((face) => face.x + face.w > padX && face.x < padX + scaledW)
      .map((face) => ({
        left: Math.min(1, Math.max(0, (face.x - padX) / scaledW)),
        right: Math.min(1, Math.max(0, (face.x + face.w - padX) / scaledW)),
      }))
      .filter((face) => face.right > face.left);
    samples.push({
      t: idx / SAMPLE_FPS,
      cx: main ? Math.min(1, Math.max(0, (main.x + main.w / 2 - padX) / scaledW)) : null,
      left: visible.length > 0 ? Math.min(...visible.map((face) => face.left)) : null,
      right: visible.length > 0 ? Math.max(...visible.map((face) => face.right)) : null,
      faceCount: visible.length,
      faces: visible,
    });
  }

  // shot cuts inside the clip (clip-relative)
  const sceneErr = await execFileAsync(
    ffmpeg,
    [
      "-hide_banner",
      "-ss", String(clipStartSec), "-i", inputPath, "-t", String(dur), "-an",
      "-vf", analysisVideoFilter("fps=6,scale=160:-2,select='gt(scene,0.3)',showinfo", analysis.color),
      "-map", ffmpegVideoStreamSpecifier(analysis.videoStreamIndex),
      "-f", "null", "-",
    ],
    { maxBuffer: 64 * 1024 * 1024 }
  ).then((r) => r.stderr, () => "");
  const cuts = parseShowinfoTimes(sceneErr);

  const planned = planCropComposition(samples, cuts, info.width, cropH);
  if (!planned) return null;
  const keyframes = compileCropKeyframes(planned.keyframes);
  return {
    keyframes,
    cropW,
    cropH,
    cropY,
    x0: keyframes[0].x,
    composition: planned.stats,
    coverageSamples: evaluateCropCoverage(samples, keyframes, info.width, cropW),
  };
}

/** Map a clip-relative source time onto the jump-cut output timeline (null = spliced out). */
export function mapToOutputTime(
  tClipRel: number,
  segments: Array<{ startSec: number; endSec: number }>,
  clipStartSec: number
): number | null {
  const tAbs = tClipRel + clipStartSec;
  let out = 0;
  for (const seg of segments) {
    if (tAbs < seg.startSec) return null;
    if (tAbs <= seg.endSec) return out + (tAbs - seg.startSec);
    out += seg.endSec - seg.startSec;
  }
  return null;
}

/**
 * Preserve the source crop trajectory across removed jump-cut intervals.
 * A 1ms pre-cut endpoint prevents interpolation through the discarded gap,
 * while the next segment starts at the exact output splice time.
 */
export function remapCropKeyframes(
  keyframes: CropKeyframe[],
  segments: Array<{ startSec: number; endSec: number }>,
  clipStartSec: number
): CropKeyframe[] {
  if (keyframes.length === 0) return [];
  const out: CropKeyframe[] = [];
  let outOffset = 0;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const duration = seg.endSec - seg.startSec;
    if (duration <= 0) continue;
    const sourceStart = seg.startSec - clipStartSec;
    const sourceEnd = seg.endSec - clipStartSec;
    out.push({
      t: outOffset,
      x: cropXAtTime(keyframes, sourceStart),
      hold: cropHoldAtTime(keyframes, sourceStart),
    });
    for (const keyframe of keyframes) {
      if (keyframe.t <= sourceStart + 1e-4 || keyframe.t >= sourceEnd - 1e-4) continue;
      out.push({ ...keyframe, t: outOffset + keyframe.t - sourceStart });
    }
    const hasFollowingSegment = i < segments.length - 1;
    const seamInset = hasFollowingSegment ? Math.min(0.001, duration / 2) : 0;
    out.push({
      t: outOffset + duration - seamInset,
      x: cropXAtTime(keyframes, sourceEnd - seamInset),
      hold: true,
    });
    outOffset += duration;
  }
  return compileCropKeyframes(out);
}
