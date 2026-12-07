import { mkdtemp, readFile, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import {
  buildHotClipShotManifest,
  writeHotClipShotManifest,
  type ShotManifestClipInput,
} from "../shot-manifest";

describe("Unified shot-manifest.json exporter", () => {
  it("builds a v1.0 manifest with contiguous timeline positions, subtitles, and multi-segment expansion", () => {
    const clips: ShotManifestClipInput[] = [
      {
        id: "clip-1",
        title: "Opening Hook",
        sourceUri: "file:///videos/podcast.mp4",
        sourceInSec: 12.5,
        sourceOutSec: 27.5,
        score: 92,
        hook: "Here is the mistake 90% of founders make.",
        reason: "High-retention contrarian opening",
        subtitles: [
          { startSec: 12.5, endSec: 16.0, text: "Here is the mistake" },
          { startSec: 16.0, endSec: 20.0, text: "90% of founders make." },
        ],
      },
      {
        id: "clip-2",
        title: "Jump-Cut Breakdown",
        sourceUri: "file:///videos/podcast.mp4",
        sourceInSec: 40,
        sourceOutSec: 70,
        segments: [
          { startSec: 40, endSec: 50 },
          { startSec: 60, endSec: 70 },
        ],
        score: 88,
        subtitles: [
          { startSec: 41, endSec: 45, text: "First point" },
          { startSec: 52, endSec: 56, text: "Cut out filler" },
          { startSec: 62, endSec: 68, text: "Second point" },
        ],
      },
    ];

    const manifest = buildHotClipShotManifest(clips, { fps: 60, aspectRatio: "9:16" });

    expect(manifest.schema_version).toBe("1.0");
    expect(manifest.source_tool).toBe("hotclip");
    expect(manifest.fps).toBe(60);
    expect(manifest.aspect_ratio).toBe("9:16");
    expect(Date.parse(manifest.generated_at)).not.toBeNaN();
    expect(manifest.tracks).toEqual([
      { id: "v1", type: "video" },
      { id: "a1", type: "audio" },
      { id: "s1", type: "subtitle" },
    ]);

    expect(manifest.shots).toHaveLength(3);
    expect(manifest.shots[0]).toEqual({
      id: "clip-1",
      title: "Opening Hook",
      source_uri: "file:///videos/podcast.mp4",
      source_in_s: 12.5,
      source_out_s: 27.5,
      timeline_in_s: 0,
      timeline_out_s: 15,
      speed: 1,
      transition_in: "cut",
      transition_out: "cut",
      prompt: "High-retention contrarian opening",
      score: 92,
      hook: "Here is the mistake 90% of founders make.",
      subtitles: [
        { start_s: 12.5, end_s: 16, text: "Here is the mistake" },
        { start_s: 16, end_s: 20, text: "90% of founders make." },
      ],
    });

    expect(manifest.shots[1]).toMatchObject({
      id: "clip-2_seg_1",
      source_in_s: 40,
      source_out_s: 50,
      timeline_in_s: 15,
      timeline_out_s: 25,
      subtitles: [{ start_s: 41, end_s: 45, text: "First point" }],
    });

    expect(manifest.shots[2]).toMatchObject({
      id: "clip-2_seg_2",
      source_in_s: 60,
      source_out_s: 70,
      timeline_in_s: 25,
      timeline_out_s: 35,
      subtitles: [{ start_s: 62, end_s: 68, text: "Second point" }],
    });
  });

  it("writes a valid JSON file atomically via writeHotClipShotManifest", async () => {
    const root = await mkdtemp(join(tmpdir(), "hotclip-shot-manifest-"));
    const outPath = join(root, "nested", "shot-manifest.json");
    try {
      const returned = await writeHotClipShotManifest(
        outPath,
        [
          {
            id: "s1",
            sourceUri: "file:///demo.mp4",
            sourceInSec: 0,
            sourceOutSec: 8.5,
          },
        ],
        { aspectRatio: "16:9" }
      );
      const raw = JSON.parse(await readFile(outPath, "utf8"));
      expect(raw).toEqual(returned);
      expect(raw.fps).toBe(30);
      expect(raw.aspect_ratio).toBe("16:9");
      expect(raw.shots[0].timeline_out_s).toBe(8.5);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
