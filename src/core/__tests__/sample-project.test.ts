import { describe, expect, it } from "vitest";
import {
  createSampleProjectSnapshot,
  SAMPLE_PROJECT_DURATION_SEC,
  SAMPLE_PROJECT_ID,
} from "../sample-project";
import { normalizeSessionCheckpoint } from "../session-checkpoint";
import { clipDurationSec, isStitched } from "../../shared/pieces";
import { computeCreatorProfileBoost } from "../creator-profile";

describe("Zero-Key 60-second Sample Project (createSampleProjectSnapshot)", () => {
  it("generates a complete, valid 60s English demo snapshot passing SessionCheckpoint validation", () => {
    const snapshot = createSampleProjectSnapshot();

    expect(snapshot.id).toBe(SAMPLE_PROJECT_ID);
    expect(snapshot.isSample).toBe(true);
    expect(snapshot.locale).toBe("en");
    expect(snapshot.evidenceSummary.requiresApiKey).toBe(false);
    expect(snapshot.evidenceSummary.durationSec).toBe(SAMPLE_PROJECT_DURATION_SEC);

    // Checkpoint passes HotClip's real session normalization without dropping anything
    const normalized = normalizeSessionCheckpoint(snapshot.checkpoint);
    expect(normalized).not.toBeNull();
    expect(normalized!.file.durationSec).toBe(60);
    expect(normalized!.file).toMatchObject({ hasVideo: false, hasAudio: false, videoStreamIndex: -1, audioStreamIndex: -1 });
    expect(normalized!.candidates).toHaveLength(3);
    expect(normalized!.selected).toEqual([1, 2]);
    expect(normalized!.focusedId).toBe(1);
  });

  it("includes word-level native timestamps across all transcript segments and multiple speakers", () => {
    const { checkpoint, evidenceSummary } = createSampleProjectSnapshot({ locale: "en" });
    const tx = checkpoint.transcript!;
    expect(tx.durationSec).toBe(60);
    expect(tx.segments.length).toBeGreaterThanOrEqual(8);

    const speakers = new Set<number>();
    let totalWords = 0;
    for (const seg of tx.segments) {
      expect(seg.startSec).toBeGreaterThanOrEqual(0);
      expect(seg.endSec).toBeLessThanOrEqual(60);
      expect(seg.endSec).toBeGreaterThan(seg.startSec);
      expect(seg.words.length).toBeGreaterThan(0);
      if (seg.speaker !== undefined) speakers.add(seg.speaker);

      for (let i = 0; i < seg.words.length; i++) {
        const w = seg.words[i];
        totalWords++;
        expect(w.timingSource).toBe("native");
        expect(w.startSec).toBeGreaterThanOrEqual(seg.startSec - 0.001);
        expect(w.endSec).toBeLessThanOrEqual(seg.endSec + 0.001);
        expect(w.endSec).toBeGreaterThanOrEqual(w.startSec);
        if (i > 0) expect(w.startSec).toBeGreaterThanOrEqual(seg.words[i - 1].startSec);
      }
    }
    expect(speakers.size).toBeGreaterThanOrEqual(2);
    expect(evidenceSummary.wordCount).toBe(totalWords);
    expect(evidenceSummary.speakerCount).toBe(speakers.size);
  });

  it("populates YouTube Most-Replayed heatmap, danmaku spikes, chapters, and bounded 60-bin timeline curves", () => {
    const { signals, timeline, evidenceSummary } = createSampleProjectSnapshot();

    expect(signals.heatmapSamples?.length).toBe(20);
    expect(signals.heatmapPeaks?.length).toBeGreaterThanOrEqual(1);
    expect(signals.danmakuPeaks?.length).toBeGreaterThanOrEqual(2);
    expect(signals.chapters?.length).toBe(3);
    expect(signals.loudPeaks.length).toBeGreaterThanOrEqual(2);
    expect(signals.cutDense.length).toBeGreaterThanOrEqual(1);
    expect(signals.clipCommandMarks?.length).toBe(1);

    expect(timeline.binSec).toBe(1);
    for (const curve of [timeline.loudness, timeline.motion, timeline.danmaku]) {
      expect(curve).toHaveLength(60);
      for (const v of curve) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
    expect(evidenceSummary.heatmapPeakCount).toBe(signals.heatmapPeaks!.length);
    expect(evidenceSummary.danmakuSpikeCount).toBe(signals.danmakuPeaks!.length);
    expect(evidenceSummary.chapterCount).toBe(3);
  });

  it("includes 3 pre-scored highlight clips with a real non-contiguous stitch example and quality-gate tiers", () => {
    const { checkpoint, creatorProfile, evidenceSummary } = createSampleProjectSnapshot();
    const clips = checkpoint.candidates!;
    expect(clips).toHaveLength(3);

    // 2 publish-ready + 1 review clip
    expect(clips.filter((c) => c.gate === "publish")).toHaveLength(2);
    expect(clips.filter((c) => c.gate === "review")).toHaveLength(1);

    // Contains a non-contiguous 2-part stitch clip
    const stitched = clips.filter((c) => isStitched(c.pieces));
    expect(stitched).toHaveLength(1);
    expect(evidenceSummary.stitchedClipCount).toBe(1);

    const stitchClip = stitched[0];
    expect(stitchClip.pieces).toHaveLength(2);
    const [p1, p2] = stitchClip.pieces!;
    expect(p2.startSec).toBeGreaterThan(p1.endSec + 20); // genuinely non-contiguous
    expect(stitchClip.startSec).toBe(p1.startSec);
    expect(stitchClip.endSec).toBe(p2.endSec);
    expect(clipDurationSec(stitchClip)).toBeLessThan(stitchClip.endSec - stitchClip.startSec);
    expect(stitchClip.text).toContain("……");

    // Every keyword exists verbatim in its clip text
    for (const clip of clips) {
      expect(clip.scoreDims).toBeDefined();
      expect(clip.teaser).toBeTruthy();
      for (const kw of clip.keywords) {
        expect(clip.text.toLowerCase()).toContain(kw.toLowerCase());
      }
    }

    // Creator profile integrates smoothly with demo clips
    const boost = computeCreatorProfileBoost(stitchClip, creatorProfile);
    expect(boost.boost).toBeGreaterThan(0);
  });

  it("supports Chinese locale cleanly with localized transcript, chapters, clips, and evidence summary", () => {
    const zh = createSampleProjectSnapshot({
      locale: "zh",
      savedAt: "2026-02-01T12:00:00.000Z",
      sourcePath: "sample://custom-zh.mp4",
    });
    expect(zh.locale).toBe("zh");
    expect(zh.checkpoint.file.path).toBe("sample://custom-zh.mp4");
    expect(zh.checkpoint.transcript?.language).toBe("zh");
    expect(zh.checkpoint.candidates).toHaveLength(3);
    expect(zh.checkpoint.candidates?.some((c) => isStitched(c.pieces))).toBe(true);
    expect(normalizeSessionCheckpoint(zh.checkpoint)).not.toBeNull();
    expect(zh.evidenceSummary.highlights[0]).toContain("零 API Key");
  });
});
