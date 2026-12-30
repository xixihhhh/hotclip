import { describe, it, expect } from "vitest";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { spawn } from "child_process";
import { resolveFfmpegPath } from "../binaries";
import { runFfmpeg } from "../cut";
import { probeMedia } from "../probe";
import { masterAudioTrack } from "../audio-mastering";

/** Measure RMS volume (dBFS) of the low-frequency BGM band (<350Hz) within a time window [startSec, endSec]. */
function measureLowBandMeanVolumeDb(
  audioPath: string,
  startSec: number,
  endSec: number,
  cutoffHz = 350
): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      resolveFfmpegPath(),
      [
        "-hide_banner",
        "-ss",
        startSec.toFixed(3),
        "-to",
        endSec.toFixed(3),
        "-i",
        audioPath,
        "-af",
        `lowpass=f=${cutoffHz},lowpass=f=${cutoffHz},lowpass=f=${cutoffHz},volumedetect`,
        "-f",
        "null",
        "-",
      ],
      { stdio: ["ignore", "ignore", "pipe"] }
    );
    let stderr = "";
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`volumedetect exited ${code}: ${stderr.slice(-400)}`));
        return;
      }
      const match = /mean_volume:\s*(-?[\d.]+)\s*dB/.exec(stderr);
      if (!match) {
        reject(new Error(`mean_volume missing in volumedetect output: ${stderr.slice(-400)}`));
        return;
      }
      resolvePromise(Number(match[1]));
    });
  });
}

describe("two-pass EBU R128 mastering & BGM auto-ducking real FFmpeg integration", () => {
  it("accurately hits youtube (-14 LUFS), bilibili (-16 LUFS), and broadcast (-23 LUFS) targets", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-master-presets-"));
    try {
      // Synthesize a quiet (~ -25 LUFS, non-zero LRA) speech-like multi-harmonic 8s WAV track
      const quietVoice = join(dir, "quiet-voice.wav");
      await runFfmpeg([
        "-hide_banner",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "aevalsrc='(0.06+0.09*between(mod(t,2),0,1.2))*(0.6*sin(2*PI*240*t)+0.3*sin(2*PI*620*t)+0.1*sin(2*PI*1400*t))':s=48000:d=8",
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        quietVoice,
      ]);

      for (const [preset, expectedI, expectedTp] of [
        ["youtube", -14, -1],
        ["bilibili", -16, -1.5],
        ["broadcast", -23, -2],
      ] as const) {
        const outPath = join(dir, `out-${preset}.wav`);
        const report = await masterAudioTrack({
          inputPath: quietVoice,
          outputPath: outPath,
          preset,
        });

        expect(report.preset).toBe(preset);
        expect(report.mode).toBe("two-pass-linear");
        expect(report.before).not.toBeNull();
        expect(report.after).not.toBeNull();
        expect(report.before!.integratedLufs).toBeLessThan(-22);
        expect(Math.abs(report.after!.integratedLufs - expectedI)).toBeLessThanOrEqual(0.6);
        expect(report.after!.truePeakDb).toBeLessThanOrEqual(expectedTp + 0.3);
        expect(report.withinTolerance).toBe(true);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 45_000);

  it("ducks BGM significantly during vocal segments via sidechaincompress and hits exact target LUFS", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-master-ducking-"));
    try {
      const voicePath = join(dir, "voice-with-pauses.wav");
      const bgmPath = join(dir, "steady-bgm.wav");
      const outPath = join(dir, "mastered-mix.wav");

      // 9s vocal track: 0-3s silent, 3-6s active 1200Hz speech-band burst (~ -12 dBFS), 6-9s silent
      await runFfmpeg([
        "-hide_banner",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "aevalsrc='between(t,3,6)*0.32*sin(2*PI*1200*t)':s=48000:d=9",
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        voicePath,
      ]);

      // Steady 220Hz BGM tone throughout (spectrally separated from 1200Hz voice for exact attenuation measurement)
      await runFfmpeg([
        "-hide_banner",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=220:sample_rate=48000:duration=9",
        "-af",
        "volume=-10dB",
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        bgmPath,
      ]);

      const report = await masterAudioTrack({
        inputPath: voicePath,
        outputPath: outPath,
        preset: "bilibili",
        bgm: {
          bgmPath,
          bgmGainDb: -10,
          duckDb: 14,
          attackMs: 25,
          releaseMs: 220,
        },
        applyBgmFades: false,
      });

      expect(report.preset).toBe("bilibili");
      expect(report.ducking).not.toBeNull();
      expect(report.before).not.toBeNull();
      expect(report.after).not.toBeNull();
      // Exact EBU R128 loudness check (-16 LUFS target)
      expect(Math.abs(report.after!.integratedLufs - -16)).toBeLessThanOrEqual(0.8);
      expect(report.after!.truePeakDb).toBeLessThanOrEqual(-1.0);
      expect(report.withinTolerance).toBe(true);

      // Measure 220Hz BGM band energy (via 3-stage 350Hz lowpass, >65dB rejection of 1200Hz vocal)
      // before speech (0.5..2.5s), during speech (3.5..5.5s), and after release (7.0..8.5s)
      const bgmBeforeSpeechDb = await measureLowBandMeanVolumeDb(outPath, 0.5, 2.5);
      const bgmDuringSpeechDb = await measureLowBandMeanVolumeDb(outPath, 3.5, 5.5);
      const bgmAfterSpeechDb = await measureLowBandMeanVolumeDb(outPath, 7.0, 8.5);

      const duckReductionDb = bgmBeforeSpeechDb - bgmDuringSpeechDb;
      // BGM must attenuate substantially during speech (>= 10 dB) and recover once speech stops
      expect(duckReductionDb).toBeGreaterThanOrEqual(10);
      expect(Math.abs(bgmAfterSpeechDb - bgmBeforeSpeechDb)).toBeLessThanOrEqual(2.0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 45_000);

  it("preserves video stream untouched while mastering MP4 audio track", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-master-video-"));
    try {
      const inMp4 = join(dir, "input.mp4");
      const outMp4 = join(dir, "output.mp4");

      await runFfmpeg([
        "-hide_banner",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=navy:s=640x360:r=24:d=4",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=48000:duration=4",
        "-af",
        "volume=-26dB",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        inMp4,
      ]);

      const report = await masterAudioTrack({
        inputPath: inMp4,
        outputPath: outMp4,
        preset: "youtube",
      });

      const info = await probeMedia(outMp4);
      expect(info.hasVideo).toBe(true);
      expect(info.hasAudio).toBe(true);
      expect(info.width).toBe(640);
      expect(info.height).toBe(360);
      expect(report.after).not.toBeNull();
      expect(Math.abs(report.after!.integratedLufs - -14)).toBeLessThanOrEqual(0.8);
      expect(report.withinTolerance).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
