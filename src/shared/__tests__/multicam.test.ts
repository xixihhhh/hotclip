import { describe, it, expect } from "vitest";
import {
  analyzeMultiCamOffsetsFromPcm,
  buildPcmExtractArgs,
  computeRmsEnergyCurve,
  estimateOffsetGccPhat,
  fftInPlace,
  nextPowerOfTwo,
  parseF32lePcm,
  sanitizePortableMediaFilename,
} from "../multicam-sync";
import { planMultiCamDirectorCut, type MultiCamAngleDefinition, type MultiCamSpeakerSegment } from "../multicam-director";
import {
  compileMultiCamRippleEdit,
  exportMultiCamCutBridgePatch,
  exportMultiCamCutStudioBundle,
  isMultiCamFillerWord,
  type MultiCamTranscriptWord,
} from "../multicam-edit";
import { buildMultiCamFfmpegArgs, buildMultiCamFfmpegFilterGraph } from "../multicam-render";

/** Deterministic broadband speech-like signal generator for pure Float32Array GCC-PHAT tests. */
function makeBroadbandPcm(durationSec: number, sampleRate = 8000, seed = 0x9e3779b9): Float32Array {
  const n = Math.round(durationSec * sampleRate);
  const out = new Float32Array(n);
  let state = seed >>> 0;
  const rand = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) / 0xffffffff) * 2 - 1;
  };
  let lp1 = 0;
  let lp2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const env = 0.35 + 0.65 * Math.abs(Math.sin(2 * Math.PI * 1.9 * t + 0.3 * Math.sin(t * 2.7)));
    const w = rand();
    lp1 += 0.38 * (w - lp1);
    lp2 += 0.08 * (lp1 - lp2);
    out[i] = (lp1 - lp2) * env * 0.75;
  }
  return out;
}

/** Shift a Float32Array by signed offsetMs (+ => prepend noise/delay, - => trim start) with optional mic noise. */
function shiftPcm(base: Float32Array, offsetMs: number, sampleRate = 8000, noiseAmp = 0.02, seed = 0x1234567): Float32Array {
  const shiftSamples = Math.round((offsetMs / 1000) * sampleRate);
  let state = seed >>> 0;
  const rand = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) / 0xffffffff) * 2 - 1;
  };

  let out: Float32Array;
  if (shiftSamples >= 0) {
    out = new Float32Array(base.length + shiftSamples);
    for (let i = 0; i < shiftSamples; i++) out[i] = rand() * noiseAmp;
    for (let i = 0; i < base.length; i++) out[i + shiftSamples] = base[i] * 0.85 + rand() * noiseAmp;
  } else {
    const trim = Math.min(base.length - 1, Math.abs(shiftSamples));
    out = new Float32Array(base.length - trim);
    for (let i = 0; i < out.length; i++) out[i] = base[i + trim] * 1.1 + rand() * noiseAmp;
  }
  return out;
}

describe("Multi-Cam GCC-PHAT Auto-Sync (src/shared/multicam-sync.ts)", () => {
  it("Radix-2 FFT forward + inverse round-trips with < 1e-12 numerical error", () => {
    const n = nextPowerOfTwo(120);
    expect(n).toBe(128);
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    const orig = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      orig[i] = Math.sin(0.31 * i) + 0.5 * Math.cos(1.17 * i);
      re[i] = orig[i];
    }
    fftInPlace(re, im, false);
    fftInPlace(re, im, true);
    let maxErr = 0;
    for (let i = 0; i < n; i++) {
      maxErr = Math.max(maxErr, Math.abs(re[i] - orig[i]), Math.abs(im[i]));
    }
    expect(maxErr).toBeLessThan(1e-12);
  });

  it("recovers exact positive (+420ms), negative (-180ms), and zero (0ms) offsets on raw Float32Arrays", () => {
    const sr = 8000;
    const ref = makeBroadbandPcm(6, sr);
    const camB = shiftPcm(ref, 420, sr, 0.03, 0x22222);
    const wide = shiftPcm(ref, -180, sr, 0.03, 0x33333);
    const zero = shiftPcm(ref, 0, sr, 0.02, 0x44444);

    const estPos = estimateOffsetGccPhat(ref, camB, sr, 5);
    expect(Math.abs(estPos.offsetMs - 420)).toBeLessThanOrEqual(2);
    expect(estPos.locked).toBe(true);
    expect(estPos.confidence).toBeGreaterThanOrEqual(0.85);
    expect(estPos.peakToMeanRatio).toBeGreaterThan(10);

    const estNeg = estimateOffsetGccPhat(ref, wide, sr, 5);
    expect(Math.abs(estNeg.offsetMs - -180)).toBeLessThanOrEqual(2);
    expect(estNeg.locked).toBe(true);
    expect(estNeg.confidence).toBeGreaterThanOrEqual(0.85);
    expect(estNeg.peakToMeanRatio).toBeGreaterThan(10);

    const estZero = estimateOffsetGccPhat(ref, zero, sr, 5);
    expect(Math.abs(estZero.offsetMs)).toBeLessThanOrEqual(1);
    expect(estZero.locked).toBe(true);
  });

  it("rejects uncorrelated noise and silence with locked: false", () => {
    const sr = 8000;
    const a = makeBroadbandPcm(4, sr, 0x111111);
    const b = makeBroadbandPcm(4, sr, 0x999999);
    const uncorr = estimateOffsetGccPhat(a, b, sr, 3);
    expect(uncorr.locked).toBe(false);
    expect(uncorr.confidence).toBeLessThan(0.45);

    const silence = new Float32Array(sr * 2);
    const silentEst = estimateOffsetGccPhat(a, silence, sr, 3);
    expect(silentEst.locked).toBe(false);
    expect(silentEst.confidence).toBe(0);
    expect(silentEst.offsetMs).toBe(0);
  });

  it("synchronizes 3 tracks with analyzeMultiCamOffsetsFromPcm and sanitizes portable filenames", () => {
    const sr = 8000;
    const ref = makeBroadbandPcm(5, sr);
    const report = analyzeMultiCamOffsetsFromPcm(
      [
        { id: "CAM_A", role: "speaker", speakerId: "SPK_01", mediaFile: "/Users/alice/cam-a.mp4", pcm: ref },
        { id: "CAM_B", role: "speaker", speakerId: "SPK_02", mediaFile: "C:\\Studio\\cam-b.mp4", pcm: shiftPcm(ref, 315, sr) },
        { id: "WIDE", role: "wide", mediaFile: "/tmp/secret/wide.mp4", pcm: shiftPcm(ref, -240, sr) },
      ],
      { sampleRate: sr, maxLagSec: 4 }
    );
    expect(report.schema).toBe("hotclip.multicam-sync.v1");
    expect(report.referenceAngleId).toBe("CAM_A");
    expect(report.allLocked).toBe(true);
    expect(report.angles[0].mediaFile).toBe("cam-a.mp4");
    expect(report.angles[1].mediaFile).toBe("cam-b.mp4");
    expect(report.angles[2].mediaFile).toBe("wide.mp4");
    expect(Math.abs(report.angles[1].offsetMs - 315)).toBeLessThanOrEqual(2);
    expect(Math.abs(report.angles[2].offsetMs - -240)).toBeLessThanOrEqual(2);
    expect(report.sharedOverlapMs).toBeGreaterThan(4500);
    expect(computeRmsEnergyCurve(ref, sr, 100).length).toBe(50);

    expect(buildPcmExtractArgs("/media/a.mp4", { sampleRate: 8000, maxDurationSec: 30 })).toEqual([
      "-v",
      "error",
      "-i",
      "/media/a.mp4",
      "-t",
      "30",
      "-vn",
      "-ac",
      "1",
      "-ar",
      "8000",
      "-f",
      "f32le",
      "pipe:1",
    ]);

    const f32 = new Float32Array([0.25, -0.5, 0.75]);
    const parsed = parseF32lePcm(new Uint8Array(f32.buffer));
    expect(Array.from(parsed)).toEqual([0.25, -0.5, 0.75]);
    expect(sanitizePortableMediaFilename("/Users/bob/raw/angle 1.mp4", "fallback.mp4")).toBe("angle_1.mp4");
  });
});

describe("Active-Speaker Auto-Director Engine (src/shared/multicam-director.ts)", () => {
  const baseAngles: MultiCamAngleDefinition[] = [
    { id: "CAM_A", label: "Host Close-Up", role: "speaker", speakerId: "SPK_01", mediaFile: "cam-a.mp4", offsetMs: 0, durationMs: 36000 },
    { id: "CAM_B", label: "Guest Close-Up", role: "speaker", speakerId: "SPK_02", mediaFile: "cam-b.mp4", offsetMs: 420, durationMs: 36420 },
    { id: "WIDE", label: "Two-Shot Wide", role: "wide", mediaFile: "wide.mp4", offsetMs: -180, durationMs: 35820 },
  ];

  it("emits opening_wide, J-cut speaker_turn, crosstalk_wide, anti_whiplash_hold, and pacing_cutaway", () => {
    const segments: MultiCamSpeakerSegment[] = [
      { id: 1, startMs: 0, endMs: 4000, speakerId: "SPK_01", text: "Host intro" },
      // Brief backchannel from SPK_02 at 4000..4900 inside minShotMs=2200 after CAM_A starts at 2400 -> anti_whiplash_hold
      { id: 2, startMs: 4000, endMs: 4900, speakerId: "SPK_02", text: "Yeah!" },
      // SPK_01 resumes briefly then SPK_02 takes floor cleanly
      { id: 3, startMs: 4900, endMs: 5400, speakerId: "SPK_01", text: "Right." },
      { id: 4, startMs: 5400, endMs: 10000, speakerId: "SPK_02", text: "Guest explains GCC-PHAT" },
      // Crosstalk overlap 9000..11200 -> crosstalk_wide
      { id: 5, startMs: 9000, endMs: 11200, speakerId: "SPK_01", text: "And both speak together" },
      // Long 20s solo monologue by SPK_01 -> pacing_cutaway inserted to break >14s shot
      { id: 6, startMs: 11200, endMs: 32000, speakerId: "SPK_01", text: "Long deep-dive monologue on local editing." },
    ];

    const plan = planMultiCamDirectorCut(baseAngles, segments, {
      preRollMs: 120,
      minShotMs: 2200,
      maxContinuousShotMs: 14000,
      cutawayDurationMs: 2600,
      openingWideMs: 2400,
      crosstalkToWide: true,
      totalDurationMs: 32000,
    });

    const reasons = new Set(plan.segments.map((s) => s.reason));
    expect(reasons.has("opening_wide")).toBe(true);
    expect(reasons.has("speaker_turn")).toBe(true);
    expect(reasons.has("crosstalk_wide")).toBe(true);
    expect(reasons.has("anti_whiplash_hold")).toBe(true);
    expect(reasons.has("pacing_cutaway")).toBe(true);

    // Every single shot in the plan must respect minShotMs and cover 0..32000 seamlessly
    expect(plan.segments[0].timelineInMs).toBe(0);
    expect(plan.segments[plan.segments.length - 1].timelineOutMs).toBe(32000);
    for (let i = 0; i < plan.segments.length; i++) {
      const seg = plan.segments[i];
      expect(seg.durationMs).toBeGreaterThanOrEqual(2200);
      if (i > 0) {
        expect(seg.timelineInMs).toBe(plan.segments[i - 1].timelineOutMs);
      }
      // Verify synced source offset applied on CAM_B (+420ms)
      if (seg.angleId === "CAM_B") {
        expect(Math.abs(seg.sourceInMs - (seg.timelineInMs + 420))).toBeLessThanOrEqual(0.5);
      }
    }

    // No single close-up shot exceeds maxContinuousShotMs (14000ms)
    for (const seg of plan.segments) {
      if (seg.angleId !== "WIDE") {
        expect(seg.durationMs).toBeLessThanOrEqual(14000);
      }
    }
  });

  it("supports audio RMS energy-curve fallback switching when transcript segments are omitted", () => {
    const hostRms = Array.from({ length: 100 }, (_, i) => (i < 40 ? -16 : i < 60 ? -18 : -60));
    const guestRms = Array.from({ length: 100 }, (_, i) => (i < 40 ? -60 : i < 60 ? -17 : -15));
    const rmsAngles: MultiCamAngleDefinition[] = [
      { id: "CAM_A", role: "speaker", speakerId: "SPK_01", rmsEnergy: hostRms, rmsHopMs: 100, durationMs: 10000 },
      { id: "CAM_B", role: "speaker", speakerId: "SPK_02", rmsEnergy: guestRms, rmsHopMs: 100, durationMs: 10000 },
      { id: "WIDE", role: "wide", durationMs: 10000 },
    ];
    const plan = planMultiCamDirectorCut(rmsAngles, [], { openingWideMs: 0, minShotMs: 1500, totalDurationMs: 10000 });
    expect(plan.segments.some((s) => s.angleId === "CAM_A")).toBe(true);
    expect(plan.segments.some((s) => s.angleId === "WIDE" && s.reason === "crosstalk_wide")).toBe(true);
    expect(plan.segments.some((s) => s.angleId === "CAM_B")).toBe(true);
  });
});

describe("Text-Driven Multi-Cam Ripple Editor & NLE/CutStudio Export (src/shared/multicam-edit.ts)", () => {
  it("ripple-deletes fillers & struck words, re-times all angles & bilingual captions, attaches 25ms crossfades, and leaks zero host paths", () => {
    expect(isMultiCamFillerWord("Um,")).toBe(true);
    expect(isMultiCamFillerWord("嗯，")).toBe(true);
    expect(isMultiCamFillerWord("那个")).toBe(true);
    expect(isMultiCamFillerWord("HotClip")).toBe(false);

    const angles: MultiCamAngleDefinition[] = [
      {
        id: "CAM_A",
        label: "Host",
        role: "speaker",
        speakerId: "SPK_01",
        filePath: "/Users/alice/private/cam-a.mp4",
        offsetMs: 0,
        durationMs: 10000,
      },
      {
        id: "CAM_B",
        label: "Guest",
        role: "speaker",
        speakerId: "SPK_02",
        filePath: "C:\\Users\\alice\\Studio\\cam-b.mp4",
        offsetMs: 420,
        durationMs: 10420,
      },
      {
        id: "WIDE",
        label: "Two-Shot",
        role: "wide",
        filePath: "/tmp/local/wide.mp4",
        offsetMs: -180,
        durationMs: 9820,
      },
    ];

    const plan = planMultiCamDirectorCut(
      angles,
      [
        { id: 1, startMs: 0, endMs: 5000, speakerId: "SPK_01" },
        { id: 2, startMs: 5000, endMs: 10000, speakerId: "SPK_02" },
      ],
      { openingWideMs: 0, minShotMs: 2200, totalDurationMs: 10000 }
    );

    const words: MultiCamTranscriptWord[] = [
      { id: "w1", text: "Hello", startMs: 200, endMs: 900, speakerId: "SPK_01", secondaryText: "大家好" },
      { id: "w2", text: "um", startMs: 1500, endMs: 2100, speakerId: "SPK_01" },
      { id: "w3", text: "everyone", startMs: 2200, endMs: 3600, speakerId: "SPK_01" },
      { id: "w4", text: "mistake", startMs: 3700, endMs: 4400, speakerId: "SPK_01" },
      { id: "w5", text: "嗯", startMs: 5400, endMs: 6000, speakerId: "SPK_02" },
      { id: "w6", text: "local", startMs: 6200, endMs: 7500, speakerId: "SPK_02", secondaryText: "纯本地多机位" },
      { id: "w7", text: "sync", startMs: 7600, endMs: 9500, speakerId: "SPK_02" },
    ];

    const compiled = compileMultiCamRippleEdit(plan, words, ["w4"], {
      autoCutFillers: true,
      crossfadeMs: 25,
    });

    expect(compiled.deletedWordIds.sort()).toEqual(["w2", "w4", "w5"]);
    expect(compiled.savedMs).toBe(600 + 700 + 600);
    expect(compiled.rippledDurationMs).toBe(10000 - 1900);
    expect(compiled.audioSplices).toHaveLength(3);
    for (const sp of compiled.audioSplices) {
      expect(sp.crossfadeMs).toBe(25);
      expect(sp.curve).toBe("tri");
    }
    expect(compiled.bilingualCaptions.length).toBeGreaterThanOrEqual(2);
    expect(compiled.bilingualCaptions[0].primaryText).toBe("Hello everyone");
    expect(compiled.bilingualCaptions[0].secondaryText).toBe("大家好");
    expect(compiled.bilingualCaptions[1].primaryText).toBe("local sync");
    expect(compiled.bilingualCaptions[1].secondaryText).toBe("纯本地多机位");

    // Export CutBridge & CutStudio bundles
    const patch = exportMultiCamCutBridgePatch(compiled, { fps: 30, title: "Sync Ep 1" });
    const studio = exportMultiCamCutStudioBundle(compiled, { fps: 30, width: 1920, height: 1080 });

    expect(patch.schema).toBe("cutbridge.timeline-patch.v1");
    expect(patch.operations.some((op) => op.op === "ripple_delete")).toBe(true);
    expect(patch.operations.some((op) => op.op === "split_at")).toBe(true);
    expect(patch.metadata.multicam.tracks.map((t) => t.trackId)).toEqual(["V1", "V2", "V3", "A1"]);

    expect(studio.schema).toBe("cutstudio.project.v1");
    expect(studio.multicamTracks.videoTracks.map((t) => t.trackId)).toEqual(["V1", "V2", "V3"]);
    expect(studio.multicamTracks.masterAudioTrack.trackId).toBe("A1");
    expect(studio.timeline.subtitles.length).toBe(compiled.bilingualCaptions.length);

    // Zero host absolute path leakage!
    const serialized = JSON.stringify({ patch, studio });
    expect(serialized).not.toContain("/Users/alice");
    expect(serialized).not.toContain("C:\\\\Users");
    expect(serialized).not.toContain("/tmp/local");
    expect(serialized).toContain("cam-a.mp4");
    expect(serialized).toContain("cam-b.mp4");
    expect(serialized).toContain("wide.mp4");

    // Verify FFmpeg filtergraph builder
    const graph = buildMultiCamFfmpegFilterGraph(compiled, { width: 1280, height: 720, fps: 30, portablePathsOnly: true });
    expect(graph.filterComplex).toContain("concat=n=");
    expect(graph.filterComplex).toContain("acrossfade=d=0.025");
    expect(graph.filterComplex).toContain("afade=t=in");
    expect(graph.inputs.every((i) => !i.path.includes("/"))).toBe(true);
    const { args } = buildMultiCamFfmpegArgs(compiled, "out.mp4", { width: 1280, height: 720, fps: 30 });
    expect(args).toContain("-filter_complex");
    expect(args).toContain("libx264");
    expect(args).toContain("aac");
  });
});
