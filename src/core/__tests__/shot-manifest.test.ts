import { mkdtemp, readFile, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import {
  buildHotClipShotManifest,
  normalizeShotManifestTrack,
  parseUnifiedShotManifest,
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
      { id: "v1", kind: "video" },
      { id: "a1", kind: "audio" },
      { id: "s1", kind: "subtitle" },
    ]);
    for (const track of manifest.tracks) {
      expect("type" in track).toBe(false);
    }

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
        { start_s: 0, end_s: 3.5, text: "Here is the mistake" },
        { start_s: 3.5, end_s: 7.5, text: "90% of founders make." },
      ],
    });

    expect(manifest.shots[1]).toMatchObject({
      id: "clip-2_seg_1",
      source_in_s: 40,
      source_out_s: 50,
      timeline_in_s: 15,
      timeline_out_s: 25,
      subtitles: [{ start_s: 16, end_s: 20, text: "First point" }],
    });

    expect(manifest.shots[2]).toMatchObject({
      id: "clip-2_seg_2",
      source_in_s: 60,
      source_out_s: 70,
      timeline_in_s: 25,
      timeline_out_s: 35,
      subtitles: [{ start_s: 27, end_s: 33, text: "Second point" }],
    });
  });

  it("remaps source cues onto the output clock after a jump cut", () => {
    const { shots } = buildHotClipShotManifest([{
      id: "jump", sourceUri: "episode.mp4", sourceInSec: 10, sourceOutSec: 32,
      segments: [{ startSec: 10, endSec: 12 }, { startSec: 30, endSec: 32 }],
      subtitles: [
        { startSec: 10.5, endSec: 11, text: "first" },
        { startSec: 12, endSec: 30, text: "cut" },
        { startSec: 30.5, endSec: 31, text: "second" },
      ],
    }]);
    expect(shots.map((s) => s.subtitles)).toEqual([
      [{ start_s: 0.5, end_s: 1, text: "first" }],
      [{ start_s: 2.5, end_s: 3, text: "second" }],
    ]);
  });

  it("clips crossing cues, skips zero-length cues and accounts for previous clips", () => {
    const { shots } = buildHotClipShotManifest([
      { id: "intro", sourceUri: "a.mp4", sourceInSec: 8, sourceOutSec: 9.25 },
      { id: "part", sourceUri: "b.mp4", sourceInSec: 10, sourceOutSec: 12, subtitles: [
        { startSec: 9, endSec: 10.25, text: "start" },
        { startSec: 11.5, endSec: 15, text: "tail" },
        { startSec: 11, endSec: 11.0001, text: "too short" },
        { startSec: 14, endSec: 15, text: "elsewhere" },
      ] },
    ]);
    expect(shots[1].subtitles).toEqual([
      { start_s: 1.25, end_s: 1.5, text: "start" },
      { start_s: 2.75, end_s: 3.25, text: "tail" },
    ]);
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

  it("keeps a single visual when audio is declared by track_id, media_kind or kind", () => {
    const visual = { id: "shot-001", source_uri: "a.mp4", source_in_s: 0, source_out_s: 3,
      timeline_in_s: 0, timeline_out_s: 3 };
    const parsed = parseUnifiedShotManifest({
      schema_version: "1.0", source_tool: "clipforge", fps: 30, aspect_ratio: "9:16",
      tracks: [{ id: "v", kind: "video" }, { id: "a", kind: "audio" }],
      shots: [visual,
        { ...visual, id: "track", source_uri: "a.mp3", track_id: "a" },
        { ...visual, id: "media", source_uri: "b.mp3", media_kind: "audio" },
        { ...visual, id: "kind", source_uri: "c.mp3", kind: "audio" },
      ],
    });
    expect(parsed.shots.map((s) => s.id)).toEqual(["shot-001"]);
  });

  it("excludes conflicting aliases and overlay images without dropping primary stills", () => {
    const clip = { source_uri: "one.png", source_in_s: 0, source_out_s: 2, timeline_in_s: 0, timeline_out_s: 2 };
    const parsed = parseUnifiedShotManifest({
      schema_version: "1.0", source_tool: "dramake",
      tracks: [{ id: "v", kind: "video" }, { track_id: "a", type: "voiceover" },
        { id: "titles", kind: "caption" }, { id: "pip", track_type: "overlay" }],
      shots: [
        { ...clip, id: "still", media_kind: "image", track_id: "v", source_out_s: 0 },
        { ...clip, id: "pip", media_kind: "image", track_id: "pip" },
        { ...clip, id: "vo", kind: "video", trackId: " a " },
        { ...clip, id: "music", kind: "video", mediaKind: " BGM " },
        { ...clip, id: "subtitle", track: "titles" },
        { ...clip, id: "sfx", track_type: "sfx" },
      ],
    });
    expect(parsed.shots).toHaveLength(1);
    expect(parsed.shots[0]).toMatchObject({ id: "still", media_kind: "image", track_id: "v", source_out_s: 0 });
    expect(parsed.tracks.map((t) => t.kind)).toEqual(["video", "audio", "subtitle", "overlay"]);
  });

  it("parses canonical kind and legacy type/track_type + id/track_id, keeping primary visual shots only", () => {
    expect(normalizeShotManifestTrack({ id: "o1", kind: "overlay", label: "Lower third" })).toEqual({
      id: "o1",
      kind: "overlay",
      label: "Lower third",
    });
    expect(normalizeShotManifestTrack({ id: "v1", type: "video" })).toEqual({ id: "v1", kind: "video" });
    expect(normalizeShotManifestTrack({ track_id: "a1", track_type: "audio" })).toEqual({ id: "a1", kind: "audio" });
    expect(normalizeShotManifestTrack({ id: "bad", kind: "unknown" })).toBeNull();

    const parsed = parseUnifiedShotManifest({
      schema_version: "1.0",
      source_tool: "dramake",
      generated_at: "2026-12-25T00:00:00Z",
      fps: 24,
      aspect_ratio: "9:16",
      tracks: [
        { id: "v1", type: "video" },
        { track_id: "a1", track_type: "audio" },
        { id: "s1", kind: "subtitle" },
        { id: "ov1", kind: "overlay", label: "CTA Badge" },
      ],
      shots: [
        {
          id: "shot-1",
          source_uri: "file:///scene1.mp4",
          source_in_s: 0,
          source_out_s: 5,
          timeline_in_s: 0,
          timeline_out_s: 5,
          speed: 1,
          transition_in: "cut",
          transition_out: "cut",
        },
        {
          id: "bgm-track-item",
          kind: "audio",
          source_uri: "file:///bgm.mp3",
          source_in_s: 0,
          source_out_s: 5,
          timeline_in_s: 0,
          timeline_out_s: 5,
        },
        {
          id: "badge-overlay",
          track_kind: "overlay",
          source_uri: "file:///cta.png",
          source_in_s: 0,
          source_out_s: 3,
          timeline_in_s: 1,
          timeline_out_s: 4,
        },
      ],
    });

    expect(parsed.tracks).toEqual([
      { id: "v1", kind: "video" },
      { id: "a1", kind: "audio" },
      { id: "s1", kind: "subtitle" },
      { id: "ov1", kind: "overlay", label: "CTA Badge" },
    ]);
    expect(parsed.shots).toHaveLength(1);
    expect(parsed.shots[0].id).toBe("shot-1");
  });
});

it("round-trips full NTSC rate, precise in-points, extensions and dialogue IDs across primary segments", () => {
  const extensions = { dramake: { version: 2, details: ["opaque", null, 0] } };
  const fps = 30000 / 1001;
  const manifest = buildHotClipShotManifest([{
    id: "cross", sourceUri: "source.mp4", sourceInSec: 10.000123, sourceOutSec: 14,
    segments: [{ startSec: 10.000123, endSec: 12 }, { startSec: 12, endSec: 14 }],
    subtitles: [{ startSec: 11.6, endSec: 12.4, text: "One sentence", dialogue_id: "d_001" }],
  }], { extensions, fps });
  expect(manifest.fps).toBe(fps);
  expect(manifest.shots[0].source_in_s).toBe(10.000123);
  manifest.shots.push({ ...manifest.shots[0], id: "nonvisual", track_id: "a1" });
  const roundTrip = parseUnifiedShotManifest(JSON.stringify(manifest));
  expect(roundTrip.fps).toBe(fps);
  expect(roundTrip.extensions).toEqual(extensions);
  expect(roundTrip.shots).toHaveLength(2);
  expect(roundTrip.shots[0].source_in_s).toBe(10.000123);
  expect(roundTrip.shots.map((shot) => shot.subtitles?.[0].dialogue_id)).toEqual(["d_001", "d_001"]);
  expect(roundTrip.shots[0].subtitles![0].end_s).toBe(roundTrip.shots[1].subtitles![0].start_s);
  expect(parseUnifiedShotManifest({ ...manifest, fps: "30000/1001" }).fps).toBe(fps);
});
