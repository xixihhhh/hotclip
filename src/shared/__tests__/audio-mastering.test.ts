import { describe, it, expect } from "vitest";
import {
  LOUDNESS_PRESETS,
  buildLoudnormPass1Filter,
  buildLoudnormPass2Filter,
  buildMasterDuckingFilterGraph,
  buildMasterPass1Args,
  buildMasterPass2Args,
  isWithinMasteringTolerance,
  parseLoudnormJson,
  resolveBgmDucking,
  resolveLoudnessTarget,
} from "../audio-mastering";

describe("audio mastering presets & parameter resolution", () => {
  it("exposes broadcast-standard preset targets", () => {
    expect(LOUDNESS_PRESETS.youtube).toMatchObject({ targetI: -14, targetTp: -1 });
    expect(LOUDNESS_PRESETS.bilibili).toMatchObject({ targetI: -16, targetTp: -1.5 });
    expect(LOUDNESS_PRESETS.podcast).toMatchObject({ targetI: -16, targetTp: -1.5 });
    expect(LOUDNESS_PRESETS.broadcast).toMatchObject({ targetI: -23, targetTp: -2 });
  });

  it("resolves overrides safely with clamping", () => {
    expect(resolveLoudnessTarget({ preset: "broadcast" })).toEqual({
      preset: "broadcast",
      targetI: -23,
      targetTp: -2,
      targetLra: 7,
    });
    expect(resolveLoudnessTarget({ preset: "youtube", targetI: -99, targetTp: 5, targetLra: 50 })).toEqual({
      preset: "youtube",
      targetI: -36,
      targetTp: 0,
      targetLra: 20,
    });
  });

  it("derives monotonic sidechaincompress parameters from duckDb", () => {
    const gentle = resolveBgmDucking({ bgmPath: "/bgm.wav", duckDb: 6, bgmGainDb: -18, attackMs: 50, releaseMs: 400 });
    const strong = resolveBgmDucking({ bgmPath: "/bgm.wav", duckDb: 18, bgmGainDb: -14, attackMs: 25, releaseMs: 250 });

    expect(strong.ratio).toBeGreaterThan(gentle.ratio);
    expect(strong.threshold).toBeLessThan(gentle.threshold);
    expect(gentle.attackMs).toBe(50);
    expect(strong.releaseMs).toBe(250);
  });
});

describe("loudnorm JSON parsing & two-pass filter construction", () => {
  const sampleStderr = `
[Parsed_loudnorm_0 @ 0x600001] 
{
	"input_i" : "-27.45",
	"input_tp" : "-11.20",
	"input_lra" : "4.30",
	"input_thresh" : "-37.60",
	"output_i" : "-16.01",
	"output_tp" : "-1.50",
	"output_lra" : "4.10",
	"output_thresh" : "-26.20",
	"normalization_type" : "linear",
	"target_offset" : "0.01"
}
`;

  it("parses FFmpeg loudnorm JSON telemetry cleanly and rejects -inf silence", () => {
    const parsed = parseLoudnormJson(sampleStderr);
    expect(parsed).toEqual({
      inputI: -27.45,
      inputTp: -11.2,
      inputLra: 4.3,
      inputThresh: -37.6,
      targetOffset: 0.01,
      outputI: -16.01,
      outputTp: -1.5,
      outputLra: 4.1,
      outputThresh: -26.2,
      normalizationType: "linear",
    });

    expect(
      parseLoudnormJson(`{"input_i": "-inf", "input_tp": "-inf", "input_lra": "0.00", "input_thresh": "-70.00", "target_offset": "inf"}`)
    ).toBeNull();
    expect(parseLoudnormJson("no json here")).toBeNull();
  });

  it("builds exact two-pass loudnorm and sidechaincompress filter arguments", () => {
    const target = resolveLoudnessTarget({ preset: "broadcast" });
    const pass1 = buildLoudnormPass1Filter(target);
    expect(pass1).toBe("loudnorm=I=-23:TP=-2:LRA=7:print_format=json");

    const measured = parseLoudnormJson(sampleStderr)!;
    const pass2 = buildLoudnormPass2Filter(target, measured);
    expect(pass2).toContain("measured_I=-27.45");
    expect(pass2).toContain("measured_TP=-11.2");
    expect(pass2).toContain("measured_LRA=4.3");
    expect(pass2).toContain("measured_thresh=-37.6");
    expect(pass2).toContain("offset=0.01");
    expect(pass2).toContain("linear=true");

    const ducking = resolveBgmDucking({ bgmPath: "/tmp/bgm.wav", bgmGainDb: -15, duckDb: 12, attackMs: 40, releaseMs: 350 });
    const graph = buildMasterDuckingFilterGraph(12, ducking, pass2);
    expect(graph).toContain("sidechaincompress=");
    expect(graph).toContain("volume=-15dB");
    expect(graph).toContain("amix=inputs=2:duration=first:normalize=0");
    expect(graph).toContain("linear=true");

    const pass1Args = buildMasterPass1Args("/tmp/in.mp4", target, { durationSec: 12, ducking });
    expect(pass1Args).toContain("-filter_complex");
    expect(pass1Args).toContain("null");

    const pass2Args = buildMasterPass2Args("/tmp/in.mp4", "/tmp/out.mp4", target, measured, {
      hasVideo: true,
      durationSec: 12,
      ducking,
    });
    expect(pass2Args).toContain("-c:v");
    expect(pass2Args).toContain("copy");
    expect(pass2Args).toContain("-ar");
    expect(pass2Args).toContain("48000");

    expect(
      isWithinMasteringTolerance(
        { integratedLufs: -23.1, truePeakDb: -2.2, loudnessRangeLu: 4.1, thresholdLufs: -33.2 },
        target
      )
    ).toBe(true);
    expect(
      isWithinMasteringTolerance(
        { integratedLufs: -18.5, truePeakDb: -2.2, loudnessRangeLu: 4.1, thresholdLufs: -29.0 },
        target
      )
    ).toBe(false);
  });
});
