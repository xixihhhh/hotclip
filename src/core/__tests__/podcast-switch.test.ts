import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { runFfmpeg } from "../cut";
import { probeMedia } from "../probe";
import { buildPodcastSwitchFiltergraph, planPodcastCameraSwitches } from "../podcast-switch";

describe("planPodcastCameraSwitches", () => {
  it("switches smoothly between speaker-left and speaker-right for normal turns", () => {
    const segments = planPodcastCameraSwitches([
      { startSec: 0, endSec: 5, speaker: 0 },
      { startSec: 5, endSec: 11, speaker: 1 },
      { startSec: 11, endSec: 16, speaker: 0 },
    ]);
    expect(segments).toEqual([
      { startSec: 0, endSec: 5, layout: "speaker-left", activeSpeaker: "S1" },
      { startSec: 5, endSec: 11, layout: "speaker-right", activeSpeaker: "S2" },
      { startSec: 11, endSec: 16, layout: "speaker-left", activeSpeaker: "S1" },
    ]);
  });

  it("enforces minHoldSec to suppress rapid backchannel flicker cuts", () => {
    const segments = planPodcastCameraSwitches(
      [
        { startSec: 0, endSec: 6, speaker: "S1" },
        { startSec: 6, endSec: 6.7, speaker: "S2" }, // 0.7s backchannel < 1.8s
        { startSec: 6.7, endSec: 12, speaker: "S1" },
      ],
      { minHoldSec: 1.8 }
    );
    expect(segments).toEqual([
      { startSec: 0, endSec: 12, layout: "speaker-left", activeSpeaker: "S1" },
    ]);
  });

  it("switches to split-2up when two speakers overlap", () => {
    const segments = planPodcastCameraSwitches([
      { startSec: 0, endSec: 6, speaker: "S1" },
      { startSec: 3.5, endSec: 10, speaker: "S2" },
    ]);
    expect(segments).toEqual([
      { startSec: 0, endSec: 3.5, layout: "speaker-left", activeSpeaker: "S1" },
      { startSec: 3.5, endSec: 6, layout: "split-2up" },
      { startSec: 6, endSec: 10, layout: "speaker-right", activeSpeaker: "S2" },
    ]);
  });

  it("promotes rapid speaker alternation (< rapidExchangeWindowSec) to split-2up", () => {
    const segments = planPodcastCameraSwitches(
      [
        { startSec: 0, endSec: 4, speaker: "S1" },
        { startSec: 4, endSec: 5.4, speaker: "S2" },
        { startSec: 5.4, endSec: 6.8, speaker: "S1" },
        { startSec: 6.8, endSec: 8.2, speaker: "S2" },
        { startSec: 8.2, endSec: 13, speaker: "S1" },
      ],
      { minHoldSec: 1.8, rapidExchangeWindowSec: 3.0 }
    );
    expect(segments).toEqual([
      { startSec: 0, endSec: 4, layout: "speaker-left", activeSpeaker: "S1" },
      { startSec: 4, endSec: 8.2, layout: "split-2up" },
      { startSec: 8.2, endSec: 13, layout: "speaker-left", activeSpeaker: "S1" },
    ]);
    for (const seg of segments) {
      expect(seg.endSec - seg.startSec).toBeGreaterThanOrEqual(1.8);
    }
  });

  it("falls back to wide on empty turns with duration or long silence gaps", () => {
    expect(planPodcastCameraSwitches([], { durationSec: 5 })).toEqual([
      { startSec: 0, endSec: 5, layout: "wide" },
    ]);
    const withSilence = planPodcastCameraSwitches(
      [
        { startSec: 0, endSec: 3, speaker: "S1" },
        { startSec: 7, endSec: 10, speaker: "S2" },
      ],
      { silenceWideGapSec: 2.5 }
    );
    expect(withSilence).toEqual([
      { startSec: 0, endSec: 3, layout: "speaker-left", activeSpeaker: "S1" },
      { startSec: 3, endSec: 7, layout: "wide" },
      { startSec: 7, endSec: 10, layout: "speaker-right", activeSpeaker: "S2" },
    ]);
  });
});

describe("buildPodcastSwitchFiltergraph", () => {
  it("produces an executable FFmpeg filtergraph covering speaker-left, split-2up, speaker-right, and wide", async () => {
    const segments = [
      { startSec: 0, endSec: 1, layout: "speaker-left" as const, activeSpeaker: "S1" },
      { startSec: 1, endSec: 2, layout: "split-2up" as const },
      { startSec: 2, endSec: 3, layout: "speaker-right" as const, activeSpeaker: "S2" },
      { startSec: 3, endSec: 4, layout: "wide" as const },
    ];
    const graph = buildPodcastSwitchFiltergraph(segments, 640, 360, 270, 480);
    expect(graph).toContain("vstack=inputs=2");
    expect(graph).toContain("concat=n=4:v=1:a=0[vout]");

    const root = await mkdtemp(join(tmpdir(), "hotclip-podcast-switch-"));
    const src = join(root, "pod.mp4");
    const out = join(root, "vertical.mp4");
    try {
      await runFfmpeg([
        "-hide_banner", "-y",
        "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24:duration=4",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", src,
      ]);
      await runFfmpeg([
        "-hide_banner", "-y",
        "-i", src,
        "-filter_complex", graph,
        "-map", "[vout]",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", out,
      ]);
      const info = await probeMedia(out);
      expect(info.width).toBe(270);
      expect(info.height).toBe(480);
      expect(info.durationSec).toBeGreaterThan(3.5);
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  }, 30_000);
});
