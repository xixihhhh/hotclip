import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import {
  buildYtDlpArgs,
  discoverInfoJsonSidecar,
  parseYtDlpInfoJson,
} from "../url-import";
import {
  blendAudienceHeatCurves,
  extractChapterBoundaries,
  HEATMAP_DEFAULT_CAP,
  HEATMAP_MAX_PEAKS,
  parseMediaChapters,
  parseYoutubeHeatmap,
  planSignalGuidedTimes,
  snapRangeToChapterHints,
  youtubeHeatmapCurve,
  youtubeHeatmapPeaks,
  type HeatmapPoint,
  type MediaChapter,
  type MediaSignals,
} from "../signals";
import { fuseMoments, MOMENT_WEIGHTS } from "../highlight/moments";
import { renderSignals } from "../highlight/prompt";

let tempDir: string | undefined;

afterEach(async () => {
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
    tempDir = undefined;
  }
});

describe("yt-dlp .info.json args and YouTube heatmap/chapters parsing", () => {
  it("writes --write-info-json by default for YouTube URLs and respects includeInfoJson overrides", () => {
    const ytArgs = buildYtDlpArgs("https://www.youtube.com/watch?v=abc123", {
      outputTemplate: "/tmp/out.%(ext)s",
      ffmpegPath: "/usr/bin/ffmpeg",
    });
    expect(ytArgs).toContain("--write-info-json");

    const ytOptOut = buildYtDlpArgs("https://youtu.be/abc123", {
      outputTemplate: "/tmp/out.%(ext)s",
      includeInfoJson: false,
      ffmpegPath: "/usr/bin/ffmpeg",
    });
    expect(ytOptOut).not.toContain("--write-info-json");

    const genericArgs = buildYtDlpArgs("https://vimeo.com/12345", {
      outputTemplate: "/tmp/out.%(ext)s",
      ffmpegPath: "/usr/bin/ffmpeg",
    });
    expect(genericArgs).not.toContain("--write-info-json");

    const genericOptIn = buildYtDlpArgs("https://vimeo.com/12345", {
      outputTemplate: "/tmp/out.%(ext)s",
      includeInfoJson: true,
      ffmpegPath: "/usr/bin/ffmpeg",
    });
    expect(genericOptIn).toContain("--write-info-json");
  });

  it("extracts YouTube heatmap, chapters, and channel metadata from yt-dlp .info.json", () => {
    const raw = JSON.stringify({
      title: "Why Local AI Wins",
      channel_id: "UC_TEST_123",
      channel: "Builder Lab",
      duration: 120,
      heatmap: [
        { start_time: 20, end_time: 30, value: 1.4 }, // clamped to 1
        { start_time: 0, end_time: 10, value: 0.15 },
        { start_time: -5, end_time: 2, value: 0.9 }, // dropped (negative start)
        { start_time: 50, end_time: 50, value: 0.8 }, // dropped (zero length)
        { start_time: 80, end_time: 90, value: -0.2 }, // clamped to 0
      ],
      chapters: [
        { start_time: 45, end_time: 90, title: "  Live   Benchmark  " },
        { start_time: 0, end_time: 45, title: "Intro" },
        { start_time: 90, end_time: 120, title: "   " }, // dropped (blank title)
      ],
    });

    const parsed = parseYtDlpInfoJson(raw);
    expect(parsed).toEqual({
      title: "Why Local AI Wins",
      channelId: "UC_TEST_123",
      channelName: "Builder Lab",
      durationSec: 120,
      heatmap: [
        { startSec: 0, endSec: 10, value: 0.15 },
        { startSec: 20, endSec: 30, value: 1 },
        { startSec: 80, endSec: 90, value: 0 },
      ],
      chapters: [
        { startSec: 0, endSec: 45, title: "Intro" },
        { startSec: 45, endSec: 90, title: "Live Benchmark" },
      ],
    });
  });

  it("handles absent heatmap/chapters, missing sidecars, and invalid JSON without failing", async () => {
    expect(parseYtDlpInfoJson("{broken")).toBeNull();
    expect(parseYtDlpInfoJson("[]")).toBeNull();
    expect(parseYtDlpInfoJson(JSON.stringify({ title: "No Heatmap" }))).toEqual({ title: "No Heatmap" });
    expect(parseYoutubeHeatmap(null)).toEqual([]);
    expect(parseMediaChapters(undefined)).toEqual([]);

    tempDir = await mkdtemp(join(tmpdir(), "hotclip-yt-meta-"));
    const videoPath = join(tempDir, "clip [abc].mp4");
    await writeFile(videoPath, "stub");

    // Absent .info.json returns null cleanly
    expect(await discoverInfoJsonSidecar(videoPath)).toBeNull();

    // Valid .info.json is discovered automatically
    const infoPath = join(tempDir, "clip [abc].info.json");
    await writeFile(
      infoPath,
      JSON.stringify({
        title: "Sidecar Demo",
        heatmap: [{ start_time: 10, end_time: 20, value: 0.92 }],
        chapters: [{ start_time: 0, end_time: 30, title: "Part 1" }],
      }),
      "utf8"
    );
    const meta = await discoverInfoJsonSidecar(videoPath);
    expect(meta).toMatchObject({
      title: "Sidecar Demo",
      infoJsonPath: infoPath,
      heatmap: [{ startSec: 10, endSec: 20, value: 0.92 }],
      chapters: [{ startSec: 0, endSec: 30, title: "Part 1" }],
    });
  });
});

describe("YouTube Most-Replayed heatmap curve mapping, capping, and danmaku blending", () => {
  const sampleHeatmap: HeatmapPoint[] = [
    { startSec: 0, endSec: 20, value: 0.1 },
    { startSec: 20, endSec: 40, value: 1.0 },
    { startSec: 40, endSec: 60, value: 0.2 },
    { startSec: 60, endSec: 80, value: 0.8 },
    { startSec: 80, endSec: 100, value: 0.15 },
  ];

  it("projects heatmap intervals onto timeline bins with enforced cap", () => {
    const curve = youtubeHeatmapCurve(sampleHeatmap, 100, 10, HEATMAP_DEFAULT_CAP);
    expect(curve).toHaveLength(10);
    // Bins 2 & 3 cover [20, 40) where value=1.0 -> capped at HEATMAP_DEFAULT_CAP (0.85)
    expect(curve[2]).toBeCloseTo(HEATMAP_DEFAULT_CAP, 4);
    expect(curve[3]).toBeCloseTo(HEATMAP_DEFAULT_CAP, 4);
    // Bins 6 & 7 cover [60, 80) where value=0.8 -> 0.8 * 0.85 = 0.68
    expect(curve[6]).toBeCloseTo(0.8 * HEATMAP_DEFAULT_CAP, 4);
    // All bins stay strictly within [0, HEATMAP_DEFAULT_CAP]
    for (const v of curve) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(HEATMAP_DEFAULT_CAP);
    }
    expect(youtubeHeatmapCurve([], 100, 10)).toEqual([]);
    expect(youtubeHeatmapCurve(sampleHeatmap, 0, 10)).toEqual([]);
  });

  it("uses capped YouTube heatmap as primary audience heat when live chat is absent, and blends cleanly when both exist", () => {
    const heat = [0.1, 0.95, 0.2, 0.8];

    // Live chat absent → primary audience heat, capped at 0.85
    const primary = blendAudienceHeatCurves([], heat);
    expect(primary).toEqual([0.1, 0.85, 0.2, 0.8]);

    // Live chat all zeros → also falls back to capped heatmap
    const primaryZero = blendAudienceHeatCurves([0, 0, 0, 0], heat);
    expect(primaryZero).toEqual([0.1, 0.85, 0.2, 0.8]);

    // Heatmap absent → preserves danmaku unchanged
    const danmakuOnly = blendAudienceHeatCurves([0.2, 1.0, 0.1, 0.5], []);
    expect(danmakuOnly).toEqual([0.2, 1.0, 0.1, 0.5]);

    // Both present (even with different bin counts!) → bounded convex blend
    const blended = blendAudienceHeatCurves([0.2, 1.0, 0.1, 0.5, 0.0, 0.6, 0.2, 0.9], heat, {
      heatmapWeight: 0.4,
      heatmapCap: 0.85,
    });
    expect(blended).toHaveLength(8);
    expect(blended.every((v) => v >= 0 && v <= 1)).toBe(true);
    // Bin 2 maps to heat[1] (0.85 capped) with d=0.1 -> 0.1*0.6 + 0.85*0.4 = 0.40
    expect(blended[2]).toBeCloseTo(0.4, 3);
    // Bin 1 maps to heat[0] (0.1) with d=1.0 -> 1.0*0.6 + 0.1*0.4 = 0.64
    expect(blended[1]).toBeCloseTo(0.64, 3);
  });

  it("extracts peaks, rejects flat curves, and caps output at HEATMAP_MAX_PEAKS", () => {
    // Flat curve yields no peaks
    const flat: HeatmapPoint[] = Array.from({ length: 20 }, (_, i) => ({
      startSec: i * 5,
      endSec: (i + 1) * 5,
      value: 0.6,
    }));
    expect(youtubeHeatmapPeaks(flat, 100)).toEqual([]);

    // 20 distinct spikes → capped to HEATMAP_MAX_PEAKS (12), keeping strongest chronologically
    const manySpikes: HeatmapPoint[] = [];
    for (let i = 0; i < 20; i++) {
      const t = i * 30;
      manySpikes.push({ startSec: t, endSec: t + 10, value: 0.1 });
      manySpikes.push({ startSec: t + 10, endSec: t + 15, value: 0.55 + (i % 10) * 0.045 });
      manySpikes.push({ startSec: t + 15, endSec: t + 30, value: 0.12 });
    }
    const peaks = youtubeHeatmapPeaks(manySpikes, 600);
    expect(peaks).toHaveLength(HEATMAP_MAX_PEAKS);
    for (let i = 1; i < peaks.length; i++) {
      expect(peaks[i].startSec).toBeGreaterThan(peaks[i - 1].startSec);
    }
  });
});

describe("Chapter boundary extraction, snapping, and signal integration", () => {
  const chapters: MediaChapter[] = [
    { startSec: 0, endSec: 42, title: "Intro" },
    { startSec: 42, endSec: 118, title: "Benchmarks" },
    { startSec: 118, endSec: 180, title: "Verdict" },
  ];

  it("extracts interior chapter boundary hints and snaps nearby candidate edges safely", () => {
    expect(extractChapterBoundaries(chapters, 180)).toEqual([42, 118]);

    // Snaps edges within 3s tolerance
    expect(snapRangeToChapterHints({ startSec: 43.5, endSec: 116.2 }, chapters, 3)).toEqual({
      startSec: 42,
      endSec: 118,
    });

    // Leaves distant edges alone
    expect(snapRangeToChapterHints({ startSec: 60, endSec: 90 }, chapters, 3)).toEqual({
      startSec: 60,
      endSec: 90,
    });

    // Never collapses below minDurationSec
    expect(snapRangeToChapterHints({ startSec: 41, endSec: 43.5 }, chapters, 3, 4)).toEqual({
      startSec: 41,
      endSec: 43.5,
    });
  });

  it("feeds YouTube heatmap peaks and chapters into signal-guided sampling, moment fusion, and prompt rendering", () => {
    const signals: MediaSignals = {
      loudPeaks: [],
      cutDense: [],
      heatmapPeaks: [{ startSec: 120, endSec: 138 }],
      chapters,
    };

    const sampleTimes = planSignalGuidedTimes(300, signals, 15, 5, 5);
    const inHeatmap = sampleTimes.filter((t) => t >= 120 && t <= 138);
    expect(inHeatmap.length).toBeGreaterThanOrEqual(3);

    const moments = fuseMoments(signals, 300, { weights: MOMENT_WEIGHTS.reaction, minSec: 12, maxSec: 30 });
    expect(moments.length).toBeGreaterThanOrEqual(1);
    expect(moments[0].evidence).toContain("heatmap");

    const renderedEn = renderSignals(signals, false);
    expect(renderedEn).toContain("YouTube Most-Replayed peaks");
    expect(renderedEn).toContain("Video chapter boundaries");
    expect(renderedEn).toContain("Benchmarks");

    const renderedZh = renderSignals(signals, true);
    expect(renderedZh).toContain("YouTube 回放热区峰值");
    expect(renderedZh).toContain("章节边界提示");
  });
});
