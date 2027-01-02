/**
 * Pure FFmpeg Multi-Cam Switched Program Filtergraph Builder (`src/shared/multicam-render.ts`).
 *
 * Constructs deterministic, zero-shell-injection FFmpeg `filter_complex` graphs
 * and CLI arguments from a `CompiledMultiCamEdit`:
 *   - Trims each active camera angle at its synced `[sourceInSec, sourceOutSec]`
 *   - Normalizes resolution (`scale` + `pad`), `fps`, `setsar=1`, `format=yuv420p`
 *   - Concatenates switched program video (`concat=n=K:v=1:a=0[vout]`)
 *   - Applies A/V-drift-compensated `acrossfade` micro-crossfades across rippled
 *     master audio keep ranges + head/tail micro-fades to eliminate edit clicks
 */
import type { CompiledMultiCamEdit, MultiCamKeepRange, RippledMultiCamSegment } from "./multicam-edit";
import { sanitizePortableMediaFilename } from "./multicam-sync";

export interface MultiCamRenderOptions {
  /** Output video width (default 1280). */
  width?: number;
  /** Output video height (default 720). */
  height?: number;
  /** Output frame rate (default 30). */
  fps?: number;
  /** Audio sample rate (default 48000). */
  audioSampleRate?: number;
  /** H.264 CRF quality (default 21). */
  crf?: number;
  /** H.264 preset (default "veryfast"). */
  preset?: string;
  /** Optional explicit map of angleId -> local file path (overrides angle.filePath). */
  angleFilePaths?: Record<string, string>;
  /** Optional explicit master audio file path (defaults to reference camera file). */
  masterAudioPath?: string;
  /** Audio micro-crossfade override in ms (defaults to compiledPlan.crossfadeMs). */
  crossfadeMs?: number;
  /** When true, use sanitized portable basenames in input list (for read-only MCP preview). */
  portablePathsOnly?: boolean;
}

export interface CoalescedVideoShot {
  angleId: string;
  inputIndex: number;
  sourceInSec: number;
  sourceOutSec: number;
  durationSec: number;
}

export interface MultiCamFfmpegGraphPlan {
  inputs: Array<{ index: number; angleId: string; role: "camera" | "master_audio"; path: string }>;
  videoShots: CoalescedVideoShot[];
  audioKeepRanges: MultiCamKeepRange[];
  filterComplex: string;
  videoOutputPad: string;
  audioOutputPad: string;
  expectedDurationSec: number;
  crossfadeSec: number;
  width: number;
  height: number;
  fps: number;
}

function fmtSec(sec: number): string {
  return Math.max(0, sec).toFixed(4).replace(/\.?0+$/, (m) => (m.startsWith(".") ? "" : m)) || "0";
}

/**
 * Coalesce adjacent rippled segments that stay on the same camera AND have
 * contiguous source timestamps (no ripple jump cut between them), reducing
 * unnecessary FFmpeg concat nodes while preserving every angle switch and jump cut.
 */
export function coalesceVideoShots(
  segments: RippledMultiCamSegment[],
  inputIndexByAngleId: Map<string, number>
): CoalescedVideoShot[] {
  const out: CoalescedVideoShot[] = [];
  for (const seg of segments) {
    if (seg.durationMs <= 0) continue;
    const inputIndex = inputIndexByAngleId.get(seg.angleId);
    if (inputIndex === undefined) {
      throw new Error(`Unknown camera angle "${seg.angleId}" in compiled multi-cam edit`);
    }
    const sourceInSec = seg.sourceInMs / 1000;
    const sourceOutSec = seg.sourceOutMs / 1000;
    const durationSec = Math.max(0.01, sourceOutSec - sourceInSec);
    const prev = out[out.length - 1];
    const contiguousSource = prev && prev.angleId === seg.angleId && Math.abs(prev.sourceOutSec - sourceInSec) <= 0.004;

    if (prev && contiguousSource) {
      prev.sourceOutSec = sourceOutSec;
      prev.durationSec = Math.max(0.01, prev.sourceOutSec - prev.sourceInSec);
    } else {
      out.push({
        angleId: seg.angleId,
        inputIndex,
        sourceInSec,
        sourceOutSec,
        durationSec,
      });
    }
  }
  return out;
}

/**
 * Build the complete deterministic FFmpeg `filter_complex` graph plan for a
 * `CompiledMultiCamEdit`.
 */
export function buildMultiCamFfmpegFilterGraph(
  compiled: CompiledMultiCamEdit,
  options: MultiCamRenderOptions = {}
): MultiCamFfmpegGraphPlan {
  if (compiled.segments.length === 0 || compiled.keepRanges.length === 0) {
    throw new Error("Compiled multi-cam edit has no kept segments to render");
  }

  const width = Math.max(160, Math.round((options.width ?? 1280) / 2) * 2);
  const height = Math.max(120, Math.round((options.height ?? 720) / 2) * 2);
  const fps = Math.max(10, Math.min(120, Math.round(options.fps ?? 30)));
  const audioSampleRate = Math.max(8000, Math.min(96000, Math.round(options.audioSampleRate ?? 48000)));
  const crossfadeSec = Math.max(0, Math.min(0.25, (options.crossfadeMs ?? compiled.crossfadeMs) / 1000));
  const curve = compiled.crossfadeCurve ?? "tri";

  // Deduplicate inputs: one input per used angle (preserving angle order) + optional dedicated master audio
  const usedAngleIds = new Set(compiled.segments.map((s) => s.angleId));
  const inputs: MultiCamFfmpegGraphPlan["inputs"] = [];
  const inputIndexByAngleId = new Map<string, number>();

  for (const angle of compiled.angles) {
    if (!usedAngleIds.has(angle.id) && angle.id !== compiled.angles[0]?.id) continue;
    const rawPath = options.angleFilePaths?.[angle.id] ?? angle.filePath ?? angle.mediaFile;
    const resolvedPath = options.portablePathsOnly
      ? sanitizePortableMediaFilename(rawPath, `${angle.id.toLowerCase()}.mp4`)
      : rawPath;
    const idx = inputs.length;
    inputs.push({ index: idx, angleId: angle.id, role: "camera", path: resolvedPath });
    inputIndexByAngleId.set(angle.id, idx);
  }

  // Ensure reference angle (index 0) is present as default master audio source
  let masterAudioInputIndex = 0;
  if (options.masterAudioPath) {
    const audioPath = options.portablePathsOnly
      ? sanitizePortableMediaFilename(options.masterAudioPath, "master-audio.wav")
      : options.masterAudioPath;
    masterAudioInputIndex = inputs.length;
    inputs.push({ index: masterAudioInputIndex, angleId: "MASTER_AUDIO", role: "master_audio", path: audioPath });
  }

  const videoShots = coalesceVideoShots(compiled.segments, inputIndexByAngleId);
  const filters: string[] = [];

  // 1. Video stream trim + scale/pad + fps + setsar + pixel format
  for (let i = 0; i < videoShots.length; i++) {
    const shot = videoShots[i];
    filters.push(
      `[${shot.inputIndex}:v]` +
        `trim=start=${fmtSec(shot.sourceInSec)}:end=${fmtSec(shot.sourceOutSec)},` +
        `setpts=PTS-STARTPTS,` +
        `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,` +
        `fps=${fps},setsar=1,format=yuv420p[v${i}]`
    );
  }

  let videoOutputPad = "[vout]";
  if (videoShots.length === 1) {
    videoOutputPad = "[v0]";
  } else {
    const vInputs = videoShots.map((_, i) => `[v${i}]`).join("");
    filters.push(`${vInputs}concat=n=${videoShots.length}:v=1:a=0[vout]`);
  }

  // 2. Audio keep ranges with drift-compensated symmetric acrossfade at ripple splices
  const keeps = compiled.keepRanges;
  const spliceCrossfadesSec: number[] = [];
  for (let i = 0; i < keeps.length - 1; i++) {
    const left = keeps[i];
    const right = keeps[i + 1];
    const cutoutSec = Math.max(0, (right.masterInMs - left.masterOutMs) / 1000);
    const maxSafe = Math.min(left.durationMs / 3000, right.durationMs / 3000, cutoutSec);
    spliceCrossfadesSec.push(Math.max(0, Math.min(crossfadeSec, maxSafe)));
  }

  for (let i = 0; i < keeps.length; i++) {
    const kr = keeps[i];
    const prevFade = i > 0 ? spliceCrossfadesSec[i - 1] : 0;
    const nextFade = i < keeps.length - 1 ? spliceCrossfadesSec[i] : 0;
    // Extend trimmed audio by half-crossfade into the deleted cutout margin on each side
    // so `acrossfade=d=D` keeps total audio duration sample-accurate with switched video!
    const aStartSec = Math.max(0, kr.masterInMs / 1000 - prevFade / 2);
    const aEndSec = Math.min(compiled.originalDurationMs / 1000, kr.masterOutMs / 1000 + nextFade / 2);
    filters.push(
      `[${masterAudioInputIndex}:a]` +
        `atrim=start=${fmtSec(aStartSec)}:end=${fmtSec(aEndSec)},` +
        `asetpts=PTS-STARTPTS,` +
        `aresample=${audioSampleRate},` +
        `aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`
    );
  }

  let currentAudioPad = "[a0]";
  if (keeps.length > 1) {
    for (let i = 1; i < keeps.length; i++) {
      const fadeD = spliceCrossfadesSec[i - 1];
      const nextPad = i === keeps.length - 1 ? "[amerged]" : `[ax${i}]`;
      if (fadeD >= 0.002) {
        filters.push(
          `${currentAudioPad}[a${i}]acrossfade=d=${fmtSec(fadeD)}:c1=${curve}:c2=${curve}${nextPad}`
        );
      } else {
        filters.push(`${currentAudioPad}[a${i}]concat=n=2:v=0:a=1${nextPad}`);
      }
      currentAudioPad = nextPad;
    }
  }

  // Apply gentle 10ms head & tail micro-fades on the final audio bus so clip start/end never click
  const totalSec = compiled.rippledDurationMs / 1000;
  const edgeFade = Math.min(0.015, Math.max(0.005, totalSec * 0.05));
  const fadeOutStart = Math.max(0, totalSec - edgeFade);
  filters.push(
    `${currentAudioPad}afade=t=in:st=0:d=${fmtSec(edgeFade)},afade=t=out:st=${fmtSec(fadeOutStart)}:d=${fmtSec(edgeFade)}[aout]`
  );

  return {
    inputs,
    videoShots,
    audioKeepRanges: keeps,
    filterComplex: filters.join(";"),
    videoOutputPad,
    audioOutputPad: "[aout]",
    expectedDurationSec: Number(totalSec.toFixed(3)),
    crossfadeSec,
    width,
    height,
    fps,
  };
}

/**
 * Build the complete FFmpeg CLI argument vector (for `execFile(..., { shell: false })`)
 * to render a real playable switched multi-cam MP4.
 */
export function buildMultiCamFfmpegArgs(
  compiled: CompiledMultiCamEdit,
  outputPath: string,
  options: MultiCamRenderOptions = {}
): { args: string[]; graph: MultiCamFfmpegGraphPlan } {
  const graph = buildMultiCamFfmpegFilterGraph(compiled, options);
  const crf = Math.max(14, Math.min(35, Math.round(options.crf ?? 21)));
  const preset = options.preset?.trim() || "veryfast";
  const audioSampleRate = Math.max(8000, Math.min(96000, Math.round(options.audioSampleRate ?? 48000)));

  const args: string[] = ["-y", "-v", "error"];
  for (const inp of graph.inputs) {
    args.push("-i", inp.path);
  }
  args.push(
    "-filter_complex",
    graph.filterComplex,
    "-map",
    graph.videoOutputPad,
    "-map",
    graph.audioOutputPad,
    "-c:v",
    "libx264",
    "-preset",
    preset,
    "-crf",
    String(crf),
    "-pix_fmt",
    "yuv420p",
    "-r",
    String(graph.fps),
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-ar",
    String(audioSampleRate),
    "-movflags",
    "+faststart",
    outputPath
  );

  return { args, graph };
}
