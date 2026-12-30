/**
 * Two-pass EBU R128 loudness mastering & vocal-envelope BGM auto-ducking
 * FFmpeg execution pipeline.
 *
 * Pass 1 measures true integrated loudness, true peak, LRA, and gating threshold
 * (over the voice+BGM sidechain-ducked composite when BGM is attached).
 * Pass 2 applies linear EBU R128 loudnorm with the measured parameters and
 * copies any video stream untouched (`-c:v copy`).
 * Optional post-encode verification re-measures the written deliverable so the
 * returned QC report reflects exact delivered LUFS / True Peak values.
 */
import { spawn } from "child_process";
import { mkdir, stat } from "fs/promises";
import { dirname, resolve } from "path";
import { resolveFfmpegPath } from "./binaries";
import { probeMedia } from "./probe";
import { withAtomicOutput } from "./atomic-output";
import {
  buildMasterPass1Args,
  buildMasterPass2Args,
  isWithinMasteringTolerance,
  parseLoudnormJson,
  resolveBgmDucking,
  resolveLoudnessTarget,
  type AudioMasteringReport,
  type BgmDuckingOptions,
  type LoudnessMetrics,
  type LoudnessTarget,
  type LoudnessTargetOverrides,
  type LoudnormMeasurement,
  type MasteringMode,
  type ResolvedBgmDucking,
} from "../shared/audio-mastering";

const STDERR_CAP = 4 * 1024 * 1024;

function runFfmpegStderr(args: string[], signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  return new Promise<string>((resolvePromise, reject) => {
    const child = spawn(resolveFfmpegPath(), args, {
      stdio: ["ignore", "ignore", "pipe"],
      signal,
    });
    let stderr = "";
    let processError: Error | undefined;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const forceStop = (): void => {
      killTimer = setTimeout(() => child.kill("SIGKILL"), 2000);
      killTimer.unref();
    };
    signal?.addEventListener("abort", forceStop, { once: true });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < STDERR_CAP) {
        stderr += chunk.toString();
      }
    });
    child.on("error", (err) => {
      processError = err;
    });
    child.on("close", (code) => {
      if (killTimer) clearTimeout(killTimer);
      signal?.removeEventListener("abort", forceStop);
      if (signal?.aborted) reject(signal.reason ?? new Error("audio mastering cancelled"));
      else if (processError) reject(processError);
      else if (code === 0) resolvePromise(stderr);
      else {
        const tail = stderr.split("\n").slice(-8).join("\n");
        reject(new Error(`ffmpeg audio mastering exited ${code}: ${tail}`));
      }
    });
  });
}

function toMetrics(m: LoudnormMeasurement): LoudnessMetrics {
  return {
    integratedLufs: Number(m.inputI.toFixed(2)),
    truePeakDb: Number(m.inputTp.toFixed(2)),
    loudnessRangeLu: Number(m.inputLra.toFixed(2)),
    thresholdLufs: Number(m.inputThresh.toFixed(2)),
  };
}

function toOutputMetrics(m: LoudnormMeasurement): LoudnessMetrics | null {
  if (
    m.outputI === undefined ||
    m.outputTp === undefined ||
    m.outputLra === undefined ||
    m.outputThresh === undefined
  ) {
    return null;
  }
  return {
    integratedLufs: Number(m.outputI.toFixed(2)),
    truePeakDb: Number(m.outputTp.toFixed(2)),
    loudnessRangeLu: Number(m.outputLra.toFixed(2)),
    thresholdLufs: Number(m.outputThresh.toFixed(2)),
  };
}

/** Measure integrated LUFS, True Peak, LRA, and gating threshold via FFmpeg loudnorm Pass 1. */
export async function measureAudioLoudness(
  inputPath: string,
  targetOverrides: LoudnessTargetOverrides = {},
  options: { durationSec?: number; ducking?: ResolvedBgmDucking; applyFades?: boolean; signal?: AbortSignal } = {}
): Promise<LoudnormMeasurement | null> {
  const target: LoudnessTarget = resolveLoudnessTarget(targetOverrides);
  const args = buildMasterPass1Args(inputPath, target, {
    durationSec: options.durationSec,
    ducking: options.ducking,
    applyFades: options.applyFades,
  });
  const stderr = await runFfmpegStderr(args, options.signal);
  return parseLoudnormJson(stderr);
}

export interface MasterAudioTrackOptions extends LoudnessTargetOverrides {
  /** Source audio or video path. */
  inputPath: string;
  /** Output path (may equal inputPath for safe atomic in-place mastering). */
  outputPath: string;
  /** Optional BGM track + auto-ducking settings. */
  bgm?: BgmDuckingOptions;
  /** Apply BGM head fade-in and tail fade-out (default true). */
  applyBgmFades?: boolean;
  /** Re-measure the rendered output file for exact delivered QC metrics (default true). */
  verifyOutput?: boolean;
  /** Abort signal for cancellation. */
  signal?: AbortSignal;
}

/**
 * Run true two-pass EBU R128 mastering (with optional vocal-envelope BGM auto-ducking)
 * and return before/after loudness QC telemetry.
 */
export async function masterAudioTrack(options: MasterAudioTrackOptions): Promise<AudioMasteringReport> {
  const inputPath = resolve(options.inputPath);
  const outputPath = resolve(options.outputPath);
  const srcStat = await stat(inputPath).catch(() => null);
  if (!srcStat || !srcStat.isFile()) {
    throw new Error(`Input media does not exist or is not a file: ${inputPath}`);
  }

  let ducking: ResolvedBgmDucking | undefined;
  if (options.bgm?.bgmPath?.trim()) {
    const bgmAbs = resolve(options.bgm.bgmPath.trim());
    const bgmStat = await stat(bgmAbs).catch(() => null);
    if (!bgmStat || !bgmStat.isFile()) {
      throw new Error(`BGM file does not exist or is not a file: ${bgmAbs}`);
    }
    ducking = resolveBgmDucking({ ...options.bgm, bgmPath: bgmAbs });
  }

  const info = await probeMedia(inputPath, options.signal);
  if (!info.hasAudio) {
    throw new Error(`Input media has no audio stream to master: ${inputPath}`);
  }

  const target = resolveLoudnessTarget(options);
  const durationSec = Math.max(0.1, info.durationSec);

  // Pass 1: measure true loudness on the pre-master bus (voice or voice+ducked BGM)
  const pass1 = await measureAudioLoudness(inputPath, target, {
    durationSec,
    ducking,
    applyFades: options.applyBgmFades,
    signal: options.signal,
  });

  await mkdir(dirname(outputPath), { recursive: true });

  // Pass 2: render atomically with linear two-pass loudnorm (or dynamic fallback for silence)
  const pass2Stderr = await withAtomicOutput(
    outputPath,
    async (temporaryPath) => {
      const pass2Args = buildMasterPass2Args(inputPath, temporaryPath, target, pass1, {
        hasVideo: info.hasVideo,
        durationSec,
        ducking,
        applyFades: options.applyBgmFades,
      });
      return await runFfmpegStderr(pass2Args, options.signal);
    },
    options.signal
  );

  const pass2Parsed = parseLoudnormJson(pass2Stderr);
  const mode: MasteringMode = !pass1
    ? "single-pass-fallback"
    : pass2Parsed?.normalizationType === "dynamic"
      ? "two-pass-dynamic"
      : "two-pass-linear";

  const before = pass1 ? toMetrics(pass1) : null;

  // Verify the final written output file so codec effects (e.g. AAC/MP3) are reflected accurately
  let after: LoudnessMetrics | null = pass2Parsed ? toOutputMetrics(pass2Parsed) : null;
  if (options.verifyOutput !== false) {
    const verified = await measureAudioLoudness(outputPath, target, { signal: options.signal }).catch(() => null);
    if (verified) {
      after = toMetrics(verified);
    }
  }

  const deltaLufs =
    before && after ? Number((after.integratedLufs - before.integratedLufs).toFixed(2)) : null;

  return {
    outputPath,
    preset: target.preset,
    target: {
      integratedLufs: target.targetI,
      truePeakDb: target.targetTp,
      loudnessRangeLu: target.targetLra,
    },
    mode,
    before,
    after,
    deltaLufs,
    withinTolerance: isWithinMasteringTolerance(after, target),
    ducking: ducking ?? null,
  };
}
