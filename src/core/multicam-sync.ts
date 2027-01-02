/**
 * Node/FFmpeg Multi-Cam Audio Extraction & Sync Runner (`src/core/multicam-sync.ts`).
 *
 * Extracts mono 8kHz float32 PCM from 2–6 real media files via `execFile`
 * (`shell: false`, zero shell injection) and delegates offset estimation to
 * the pure-TypeScript GCC-PHAT engine in `src/shared/multicam-sync.ts`.
 */
import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { resolveFfmpegPath } from "./binaries";
import { probeMedia } from "./probe";
import {
  analyzeMultiCamOffsetsFromPcm,
  buildPcmExtractArgs,
  DEFAULT_MAX_ANALYSIS_SEC,
  DEFAULT_MAX_LAG_SEC,
  DEFAULT_RMS_HOP_MS,
  DEFAULT_SYNC_SAMPLE_RATE,
  MAX_MULTICAM_ANGLES,
  MIN_MULTICAM_ANGLES,
  parseF32lePcm,
  type MultiCamAngleRole,
  type MultiCamPcmTrackInput,
  type MultiCamSyncReport,
} from "../shared/multicam-sync";

export * from "../shared/multicam-sync";

const execFileAsync = promisify(execFile);
const PCM_MAX_BUFFER_BYTES = 64 * 1024 * 1024;

export interface MultiCamMediaFileInput {
  id: string;
  filePath: string;
  label?: string;
  role?: MultiCamAngleRole;
  speakerId?: string;
}

export interface SyncMultiCamFilesOptions {
  referenceAngleId?: string;
  sampleRate?: number;
  maxLagSec?: number;
  maxAnalysisSec?: number;
  rmsHopMs?: number;
  minConfidence?: number;
  signal?: AbortSignal;
}

/**
 * Extract mono 8kHz float32 PCM samples from an audio or video file using FFmpeg
 * (`execFile` with `shell: false`).
 */
export async function extractMonoPcm8k(
  filePath: string,
  options: { sampleRate?: number; maxDurationSec?: number; audioStreamIndex?: number; signal?: AbortSignal } = {}
): Promise<Float32Array> {
  const absPath = resolve(filePath);
  const info = await stat(absPath).catch(() => null);
  if (!info || !info.isFile()) {
    throw new Error(`Multi-cam media file does not exist: ${absPath}`);
  }

  const args = buildPcmExtractArgs(absPath, {
    sampleRate: options.sampleRate ?? DEFAULT_SYNC_SAMPLE_RATE,
    maxDurationSec: options.maxDurationSec ?? DEFAULT_MAX_ANALYSIS_SEC,
    audioStreamIndex: options.audioStreamIndex,
  });

  const { stdout } = await execFileAsync(resolveFfmpegPath(), args, {
    encoding: "buffer",
    maxBuffer: PCM_MAX_BUFFER_BYTES,
    shell: false,
    signal: options.signal,
  });

  return parseF32lePcm(stdout as Uint8Array);
}

/**
 * Synchronize 2–6 real camera/audio files using FFmpeg mono 8kHz PCM extraction
 * and Radix-2 FFT GCC-PHAT cross-correlation.
 */
export async function syncMultiCamFiles(
  inputs: MultiCamMediaFileInput[],
  options: SyncMultiCamFilesOptions = {}
): Promise<MultiCamSyncReport> {
  if (inputs.length < MIN_MULTICAM_ANGLES || inputs.length > MAX_MULTICAM_ANGLES) {
    throw new Error(
      `Multi-cam sync requires between ${MIN_MULTICAM_ANGLES} and ${MAX_MULTICAM_ANGLES} media files, got ${inputs.length}`
    );
  }

  const sampleRate = options.sampleRate ?? DEFAULT_SYNC_SAMPLE_RATE;
  const maxLagSec = options.maxLagSec ?? DEFAULT_MAX_LAG_SEC;
  const maxAnalysisSec = options.maxAnalysisSec ?? DEFAULT_MAX_ANALYSIS_SEC;

  const tracks: MultiCamPcmTrackInput[] = [];
  for (const input of inputs) {
    const absPath = resolve(input.filePath);
    const media = await probeMedia(absPath, options.signal).catch(() => null);
    const pcm = await extractMonoPcm8k(absPath, {
      sampleRate,
      maxDurationSec: maxAnalysisSec,
      audioStreamIndex: media?.audioStreamIndex,
      signal: options.signal,
    });
    const durationMs =
      media && media.durationSec > 0
        ? Math.round(media.durationSec * 1000)
        : Math.round((pcm.length / sampleRate) * 1000);

    tracks.push({
      id: input.id,
      label: input.label,
      role: input.role,
      speakerId: input.speakerId,
      mediaFile: absPath,
      pcm,
      durationMs,
    });
  }

  return analyzeMultiCamOffsetsFromPcm(tracks, {
    referenceAngleId: options.referenceAngleId,
    sampleRate,
    maxLagSec,
    rmsHopMs: options.rmsHopMs ?? DEFAULT_RMS_HOP_MS,
    minConfidence: options.minConfidence,
    maxAnalysisSec,
  });
}
