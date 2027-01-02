/**
 * Node/FFmpeg Multi-Cam Switched Program Renderer & Synthetic Demo Fixture (`src/core/multicam-render.ts`).
 *
 * Executes real FFmpeg (`execFile`, `shell: false`) with atomic temp-file writes
 * and `ffprobe` stream verification to produce playable multi-cam switched MP4s,
 * plus `runMultiCamDemo()` for `hotclip multicam demo --out-dir <dir>`.
 */
import { execFile } from "node:child_process";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { withAtomicOutput } from "./atomic-output";
import { resolveFfmpegPath } from "./binaries";
import { syncMultiCamFiles } from "./multicam-sync";
import { probeMedia } from "./probe";
import type { MediaInfo } from "../shared/api-types";
import {
  planMultiCamDirectorCut,
  type MultiCamDirectorPlan,
  type MultiCamSpeakerSegment,
} from "../shared/multicam-director";
import {
  compileMultiCamRippleEdit,
  exportMultiCamCutBridgePatch,
  exportMultiCamCutStudioBundle,
  type CompiledMultiCamEdit,
  type MultiCamCutBridgePatchV1,
  type MultiCamCutStudioProjectV1,
  type MultiCamTranscriptWord,
} from "../shared/multicam-edit";
import {
  buildMultiCamFfmpegArgs,
  type MultiCamFfmpegGraphPlan,
  type MultiCamRenderOptions,
} from "../shared/multicam-render";
import type { MultiCamSyncReport } from "../shared/multicam-sync";

export * from "../shared/multicam-render";

const execFileAsync = promisify(execFile);

export interface RenderMultiCamResult {
  outputPath: string;
  sizeBytes: number;
  probe: MediaInfo;
  graph: MultiCamFfmpegGraphPlan;
  expectedDurationSec: number;
  durationDeltaSec: number;
}

/**
 * Render a real playable multi-cam switched MP4 using FFmpeg (`execFile`, `shell: false`)
 * and verify the written output with `ffprobe`.
 */
export async function renderMultiCamMp4(
  compiled: CompiledMultiCamEdit,
  outputPath: string,
  options: MultiCamRenderOptions & { signal?: AbortSignal } = {}
): Promise<RenderMultiCamResult> {
  const absOut = resolve(outputPath);
  await mkdir(dirname(absOut), { recursive: true });

  // Validate input files exist before spawning FFmpeg
  const { graph } = buildMultiCamFfmpegArgs(compiled, absOut, options);
  for (const inp of graph.inputs) {
    const st = await stat(inp.path).catch(() => null);
    if (!st || !st.isFile()) {
      throw new Error(`Multi-cam render input file does not exist (${inp.angleId}): ${inp.path}`);
    }
  }

  await withAtomicOutput(
    absOut,
    async (tempPath) => {
      const { args } = buildMultiCamFfmpegArgs(compiled, tempPath, options);
      await execFileAsync(resolveFfmpegPath(), args, {
        shell: false,
        maxBuffer: 16 * 1024 * 1024,
        signal: options.signal,
      });
    },
    options.signal
  );

  const fileStat = await stat(absOut);
  const probe = await probeMedia(absOut, options.signal);
  if (!probe.hasVideo || !probe.hasAudio || probe.durationSec <= 0) {
    throw new Error(`Rendered multi-cam MP4 failed ffprobe verification: ${absOut}`);
  }

  const durationDeltaSec = Number(Math.abs(probe.durationSec - graph.expectedDurationSec).toFixed(3));
  return {
    outputPath: absOut,
    sizeBytes: fileStat.size,
    probe,
    graph,
    expectedDurationSec: graph.expectedDurationSec,
    durationDeltaSec,
  };
}

/**
 * Synthesize a deterministic 16-bit mono PCM WAV buffer with rich broadband
 * speech-envelope energy bursts so GCC-PHAT achieves sharp unambiguous phase lock.
 */
export function synthesizeBroadbandSpeechWav(
  durationSec: number,
  sampleRate = 16000,
  seed = 0x51a7f319
): Buffer {
  const numSamples = Math.max(1, Math.round(durationSec * sampleRate));
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  // Standard 44-byte RIFF WAVE PCM header
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);

  // Deterministic xorshift32 PRNG modulated with formant chirps + speech bursts
  let state = seed >>> 0;
  const nextRand = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) / 0xffffffff) * 2 - 1;
  };

  let lp1 = 0;
  let lp2 = 0;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    // Varying syllabic speech envelope (3.5 Hz + 1.1 Hz modulation)
    const syllable = 0.35 + 0.65 * Math.pow(Math.abs(Math.sin(2 * Math.PI * 1.85 * t + 0.4 * Math.sin(t * 2.3))), 0.7);
    const white = nextRand();
    // Simple 2-pole low-pass + high-pass shaping into speech band (200Hz..3400Hz)
    lp1 += 0.32 * (white - lp1);
    lp2 += 0.08 * (lp1 - lp2);
    const speechBandNoise = lp1 - lp2;
    const formant =
      0.22 * Math.sin(2 * Math.PI * (240 + 110 * Math.sin(t * 3.1)) * t) +
      0.14 * Math.sin(2 * Math.PI * (780 + 260 * Math.cos(t * 1.9)) * t);
    const sample = Math.max(-0.92, Math.min(0.92, (speechBandNoise * 0.95 + formant) * syllable * 0.78));
    buf.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }
  return buf;
}

/**
 * Create a shifted copy of a mono 16-bit WAV buffer by `offsetMs`:
 *   - Positive `offsetMs`: prepend `offsetMs` of subtle room tone (target started early)
 *   - Negative `offsetMs`: trim the first `|offsetMs|` from start (target started late)
 */
export function shiftWavByOffsetMs(baseWav: Buffer, offsetMs: number, sampleRate = 16000, noiseSeed = 0x1234567): Buffer {
  const header = baseWav.subarray(0, 44);
  const srcPcm = baseWav.subarray(44);
  const srcSamples = srcPcm.length / 2;
  const shiftSamples = Math.round((offsetMs / 1000) * sampleRate);

  let state = noiseSeed >>> 0;
  const tinyNoise = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return Math.round((((state >>> 0) / 0xffffffff) * 2 - 1) * 45);
  };

  let outSamples: number;
  let outPcm: Buffer;
  if (shiftSamples >= 0) {
    outSamples = srcSamples + shiftSamples;
    outPcm = Buffer.alloc(outSamples * 2);
    for (let i = 0; i < shiftSamples; i++) {
      outPcm.writeInt16LE(tinyNoise(), i * 2);
    }
    srcPcm.copy(outPcm, shiftSamples * 2);
  } else {
    const trim = Math.min(srcSamples - 1, Math.abs(shiftSamples));
    outSamples = Math.max(1, srcSamples - trim);
    outPcm = Buffer.alloc(outSamples * 2);
    srcPcm.copy(outPcm, 0, trim * 2);
  }

  // Slight uncorrelated mic noise (-44dB) so each camera feels like a distinct physical recorder
  for (let i = 0; i < outSamples; i++) {
    const v = outPcm.readInt16LE(i * 2) + tinyNoise();
    outPcm.writeInt16LE(Math.max(-32768, Math.min(32767, v)), i * 2);
  }

  const out = Buffer.alloc(44 + outPcm.length);
  header.copy(out, 0);
  out.writeUInt32LE(36 + outPcm.length, 4);
  out.writeUInt32LE(outPcm.length, 40);
  outPcm.copy(out, 44);
  return out;
}

export interface MultiCamDemoResult {
  outDir: string;
  groundTruthOffsetsMs: { CAM_A: number; CAM_B: number; WIDE: number };
  syncReport: MultiCamSyncReport;
  directorPlan: MultiCamDirectorPlan;
  compiledEdit: CompiledMultiCamEdit;
  renderResult: RenderMultiCamResult;
  cutBridgePatch: MultiCamCutBridgePatchV1;
  cutStudioProject: MultiCamCutStudioProjectV1;
  files: {
    camA: string;
    camB: string;
    wide: string;
    programMp4: string;
    syncReportJson: string;
    directorPlanJson: string;
    compiledEditJson: string;
    cutBridgePatchJson: string;
    cutStudioProjectJson: string;
  };
}

/**
 * End-to-end `hotclip multicam demo --out-dir <dir>` runner:
 *   1. Synthesizes 3 offset camera MP4 fixtures with FFmpeg (`CAM_A` 0ms, `CAM_B` +420ms, `WIDE` -180ms)
 *   2. Recovers exact millisecond sync offsets via GCC-PHAT
 *   3. Runs Active-Speaker Auto-Director (opening wide, speaker turns, crosstalk wide)
 *   4. Runs Descript-style filler-word ripple deletion (`um`, `嗯`, `那个`)
 *   5. Renders a real playable multi-cam switched MP4 verified via `ffprobe`
 *   6. Exports portable `cutbridge.timeline-patch.v1.json` & `cutstudio.project.v1.json`
 */
export async function runMultiCamDemo(
  outDir: string,
  options: { width?: number; height?: number; fps?: number; signal?: AbortSignal } = {}
): Promise<MultiCamDemoResult> {
  const absOut = resolve(outDir);
  const sourcesDir = join(absOut, "sources");
  await mkdir(sourcesDir, { recursive: true });

  const width = Math.max(320, Math.round((options.width ?? 640) / 2) * 2);
  const height = Math.max(180, Math.round((options.height ?? 360) / 2) * 2);
  const fps = Math.max(12, Math.min(60, Math.round(options.fps ?? 24)));
  const baseDurationSec = 12;
  const sampleRate = 16000;

  const groundTruthOffsetsMs = { CAM_A: 0, CAM_B: 420, WIDE: -180 };

  const baseWav = synthesizeBroadbandSpeechWav(baseDurationSec, sampleRate, 0x51a7f319);
  const camAWavPath = join(sourcesDir, "cam-a.wav");
  const camBWavPath = join(sourcesDir, "cam-b.wav");
  const wideWavPath = join(sourcesDir, "wide.wav");

  await writeFile(camAWavPath, shiftWavByOffsetMs(baseWav, groundTruthOffsetsMs.CAM_A, sampleRate, 0x111111));
  await writeFile(camBWavPath, shiftWavByOffsetMs(baseWav, groundTruthOffsetsMs.CAM_B, sampleRate, 0x222222));
  await writeFile(wideWavPath, shiftWavByOffsetMs(baseWav, groundTruthOffsetsMs.WIDE, sampleRate, 0x333333));

  const camAPath = join(sourcesDir, "cam-a.mp4");
  const camBPath = join(sourcesDir, "cam-b.mp4");
  const widePath = join(sourcesDir, "wide.mp4");

  const ffmpeg = resolveFfmpegPath();
  const muxAngle = async (wavPath: string, mp4Path: string, durSec: number, colorHex: string, barColor: string): Promise<void> => {
    const vf = `color=c=${colorHex}:s=${width}x${height}:r=${fps}:d=${durSec.toFixed(3)},drawbox=x=24:y=24:w=${Math.round(width * 0.28)}:h=36:color=${barColor}@0.9:t=fill`;
    await execFileAsync(
      ffmpeg,
      [
        "-y",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        vf,
        "-i",
        wavPath,
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "26",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-shortest",
        mp4Path,
      ],
      { shell: false, signal: options.signal }
    );
  };

  await muxAngle(camAWavPath, camAPath, baseDurationSec, "0x1b263b", "0xff5722");
  await muxAngle(camBWavPath, camBPath, baseDurationSec + 0.42, "0x0f2f2f", "0x14b8a6");
  await muxAngle(wideWavPath, widePath, baseDurationSec - 0.18, "0x241914", "0xffb300");

  // Step 1: Real FFmpeg PCM extraction + GCC-PHAT sync
  const syncReport = await syncMultiCamFiles(
    [
      { id: "CAM_A", label: "CAM A · Host", role: "speaker", speakerId: "SPK_01", filePath: camAPath },
      { id: "CAM_B", label: "CAM B · Guest", role: "speaker", speakerId: "SPK_02", filePath: camBPath },
      { id: "WIDE", label: "WIDE · Two-Shot", role: "wide", filePath: widePath },
    ],
    { referenceAngleId: "CAM_A", maxLagSec: 5, signal: options.signal }
  );

  // Step 2: Active-Speaker Auto-Director with opening wide, speaker turns, and crosstalk
  const speakerSegments: MultiCamSpeakerSegment[] = [
    { id: 1, startMs: 0, endMs: 4200, speakerId: "SPK_01", text: "Welcome back to HotClip Studio, um today we sync three cameras locally." },
    { id: 2, startMs: 4200, endMs: 7400, speakerId: "SPK_02", text: "Yeah, 嗯 GCC-PHAT locks offsets in milliseconds without uploading." },
    // Crosstalk window 6600..7800ms -> triggers crosstalk_wide
    { id: 3, startMs: 6600, endMs: 9200, speakerId: "SPK_01", text: "Right, 那个 and deleting words ripples every camera track together." },
    { id: 4, startMs: 9200, endMs: 11800, speakerId: "SPK_02", text: "Zero cloud upload, pure local broadcast cuts." },
  ];

  const filePathByAngle: Record<string, string> = {
    CAM_A: camAPath,
    CAM_B: camBPath,
    WIDE: widePath,
  };

  const directorPlan = planMultiCamDirectorCut(
    syncReport.angles.map((a) => ({
      id: a.id,
      label: a.label,
      role: a.role,
      speakerId: a.speakerId,
      mediaFile: a.mediaFile,
      filePath: filePathByAngle[a.id],
      offsetMs: a.offsetMs,
      confidence: a.confidence,
      durationMs: a.durationMs,
      rmsEnergy: a.rmsEnergy,
      rmsHopMs: a.rmsHopMs,
    })),
    speakerSegments,
    {
      preRollMs: 120,
      minShotMs: 2200,
      maxContinuousShotMs: 14000,
      crosstalkToWide: true,
      openingWideMs: 2200,
      totalDurationMs: 11800,
    }
  );

  // Step 3: Text-driven filler-word deletion ripple edit
  const transcriptWords: MultiCamTranscriptWord[] = [
    { id: "w01", text: "Welcome", startMs: 100, endMs: 650, speakerId: "SPK_01", secondaryText: "欢迎回到 HotClip 多机位演播室" },
    { id: "w02", text: "back", startMs: 650, endMs: 1100, speakerId: "SPK_01" },
    { id: "w03", text: "to", startMs: 1100, endMs: 1350, speakerId: "SPK_01" },
    { id: "w04", text: "HotClip,", startMs: 1350, endMs: 2100, speakerId: "SPK_01" },
    { id: "w05", text: "um", startMs: 2350, endMs: 2850, speakerId: "SPK_01", isFiller: true },
    { id: "w06", text: "we", startMs: 2850, endMs: 3200, speakerId: "SPK_01" },
    { id: "w07", text: "sync", startMs: 3200, endMs: 3650, speakerId: "SPK_01" },
    { id: "w08", text: "locally.", startMs: 3650, endMs: 4180, speakerId: "SPK_01" },
    { id: "w09", text: "嗯", startMs: 4400, endMs: 4950, speakerId: "SPK_02", isFiller: true },
    { id: "w10", text: "GCC-PHAT", startMs: 4950, endMs: 5800, speakerId: "SPK_02", secondaryText: "GCC-PHAT 毫秒级相位锁定三路机位" },
    { id: "w11", text: "locks", startMs: 5800, endMs: 6400, speakerId: "SPK_02" },
    { id: "w12", text: "fast.", startMs: 6400, endMs: 7100, speakerId: "SPK_02" },
    { id: "w13", text: "那个", startMs: 7500, endMs: 8100, speakerId: "SPK_01", isFiller: true },
    { id: "w14", text: "ripple", startMs: 8100, endMs: 8650, speakerId: "SPK_01", secondaryText: "删词即联动重排三路机位与字幕" },
    { id: "w15", text: "edits", startMs: 8650, endMs: 9200, speakerId: "SPK_01" },
    { id: "w16", text: "every", startMs: 9400, endMs: 10000, speakerId: "SPK_02", secondaryText: "零上传纯本地广播级切机" },
    { id: "w17", text: "camera", startMs: 10000, endMs: 10800, speakerId: "SPK_02" },
    { id: "w18", text: "track.", startMs: 10800, endMs: 11700, speakerId: "SPK_02" },
  ];

  const compiledEdit = compileMultiCamRippleEdit(directorPlan, transcriptWords, [], {
    autoCutFillers: true,
    crossfadeMs: 25,
  });

  // Step 4: Render real switched multi-cam MP4 + verify via ffprobe
  const programMp4 = join(absOut, "program-multicam.mp4");
  const renderResult = await renderMultiCamMp4(compiledEdit, programMp4, {
    width,
    height,
    fps,
    angleFilePaths: filePathByAngle,
    masterAudioPath: camAPath,
    signal: options.signal,
  });

  // Step 5: Export portable CutBridge & CutStudio bundles (zero host path leaks)
  const cutBridgePatch = exportMultiCamCutBridgePatch(compiledEdit, {
    title: "HotClip Multi-Cam Podcast Demo",
    titleZh: "HotClip 多机位播客演示",
    fps,
  });
  const cutStudioProject = exportMultiCamCutStudioBundle(compiledEdit, {
    title: "HotClip Multi-Cam Podcast Demo",
    titleZh: "HotClip 多机位播客演示",
    fps,
    width,
    height,
  });

  const syncReportJson = join(absOut, "sync-report.json");
  const directorPlanJson = join(absOut, "director-plan.json");
  const compiledEditJson = join(absOut, "compiled-edit.json");
  const cutBridgePatchJson = join(absOut, "cutbridge.timeline-patch.v1.json");
  const cutStudioProjectJson = join(absOut, "cutstudio.project.v1.json");

  await Promise.all([
    writeFile(syncReportJson, JSON.stringify(syncReport, null, 2) + "\n", "utf8"),
    writeFile(directorPlanJson, JSON.stringify(directorPlan, null, 2) + "\n", "utf8"),
    writeFile(compiledEditJson, JSON.stringify(compiledEdit, null, 2) + "\n", "utf8"),
    writeFile(cutBridgePatchJson, JSON.stringify(cutBridgePatch, null, 2) + "\n", "utf8"),
    writeFile(cutStudioProjectJson, JSON.stringify(cutStudioProject, null, 2) + "\n", "utf8"),
  ]);

  return {
    outDir: absOut,
    groundTruthOffsetsMs,
    syncReport,
    directorPlan,
    compiledEdit,
    renderResult,
    cutBridgePatch,
    cutStudioProject,
    files: {
      camA: camAPath,
      camB: camBPath,
      wide: widePath,
      programMp4,
      syncReportJson,
      directorPlanJson,
      compiledEditJson,
      cutBridgePatchJson,
      cutStudioProjectJson,
    },
  };
}
