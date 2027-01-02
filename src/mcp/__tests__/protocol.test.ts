import { describe, it, expect } from "vitest";
import { mkdtemp, readFile, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import {
  handleMcpMessage,
  validateToolArgs,
  MCP_TOOLS,
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_VERSION,
  type ToolExecutor,
} from "../protocol";
import { executeTool } from "../server";
import {
  buildHotClipShotManifest,
  writeHotClipShotManifest,
  normalizeMcpShotClips,
  SHOT_MANIFEST_SCHEMA_VERSION,
} from "../shot-manifest-tool";

const noop: ToolExecutor = async () => "ok";
const toolByName = (name: string) => MCP_TOOLS.find((t) => t.name === name)!;

const EXPECTED_TOOL_NAMES = [
  "ingest_url",
  "transcribe_video",
  "search_evidence",
  "detect_highlights",
  "clip_video",
  "stitch_segments",
  "export_jianying",
  "export_shot_manifest",
  "score_deformation",
  "ingest_feedback",
  "export_fcpxml",
  "export_review_page",
  "inspect_recipe",
  "sanitize_recipe",
  "format_bilingual_subtitles",
  "master_audio_track",
  "export_beatdeck_recipe",
  "sync_multicam_angles",
  "plan_multicam_director_cut",
  "export_multicam_timeline",
];

describe("HotClip MCP protocol v0.44.0", () => {
  it("initialize reports protocol version, capabilities, and default server version 0.44.0", async () => {
    const res = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, noop);
    expect(res).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: "hotclip", version: "0.44.0" },
      },
    });
    expect(MCP_SERVER_VERSION).toBe("0.44.0");
  });

  it("notifications do not produce a response", async () => {
    expect(await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, noop)).toBeNull();
    expect(await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/cancelled" }, noop)).toBeNull();
  });

  it("tools/list exposes all 20 strongly-typed composable tools with complete standard annotations", async () => {
    const res = await handleMcpMessage({ id: 2, method: "tools/list" }, noop);
    const tools = (res as { result: { tools: typeof MCP_TOOLS } }).result.tools;
    expect(tools).toHaveLength(20);
    expect(tools.map((t) => t.name)).toEqual(EXPECTED_TOOL_NAMES);
    const seenTitles = new Set<string>();
    const readOnlyNames = new Set([
      "search_evidence",
      "detect_highlights",
      "score_deformation",
      "inspect_recipe",
      "export_beatdeck_recipe",
      "sync_multicam_angles",
      "plan_multicam_director_cut",
      "export_multicam_timeline",
    ]);
    const openWorldNames = new Set(["ingest_url", "detect_highlights", "clip_video"]);
    for (const t of tools) {
      expect(t.description.trim().length).toBeGreaterThan(20);
      expect(t.annotations, `${t.name} missing annotations`).toBeDefined();
      expect(typeof t.annotations.title).toBe("string");
      expect(t.annotations.title.trim().length).toBeGreaterThan(2);
      seenTitles.add(t.annotations.title);
      expect(typeof t.annotations.readOnlyHint).toBe("boolean");
      expect(typeof t.annotations.destructiveHint).toBe("boolean");
      expect(typeof t.annotations.idempotentHint).toBe("boolean");
      expect(typeof t.annotations.openWorldHint).toBe("boolean");
      expect(t.annotations.destructiveHint).toBe(false);
      expect(t.annotations.readOnlyHint).toBe(readOnlyNames.has(t.name));
      expect(t.annotations.openWorldHint).toBe(openWorldNames.has(t.name));
      expect(t.inputSchema).toMatchObject({ type: "object" });
      expect(t.inputSchema).toHaveProperty("properties");
      expect(t.inputSchema).toHaveProperty("required");
    }
    expect(seenTitles.size).toBe(20);
  });

  it("ping returns empty result and unknown method returns -32601", async () => {
    const pong = await handleMcpMessage({ id: 3, method: "ping" }, noop);
    expect(pong).toEqual({ jsonrpc: "2.0", id: 3, result: {} });

    const unknown = await handleMcpMessage({ id: 4, method: "resources/list" }, noop);
    expect(unknown).toMatchObject({ jsonrpc: "2.0", id: 4, error: { code: -32601 } });
  });

  it("returns JSON-RPC -32602 when tools/call params or arguments are malformed", async () => {
    const noParams = await handleMcpMessage({ id: 5, method: "tools/call" }, noop);
    expect(noParams).toMatchObject({ jsonrpc: "2.0", id: 5, error: { code: -32602 } });

    const arrayArgs = await handleMcpMessage(
      { id: 6, method: "tools/call", params: { name: "clip_video", arguments: [] as unknown as Record<string, unknown> } },
      noop
    );
    expect(arrayArgs).toMatchObject({ jsonrpc: "2.0", id: 6, error: { code: -32602 } });
  });

  it("returns isError for unknown tool names and thrown executor errors", async () => {
    const unknown = await handleMcpMessage(
      { id: 7, method: "tools/call", params: { name: "does_not_exist", arguments: {} } },
      noop
    );
    expect(unknown).toMatchObject({ result: { isError: true } });

    const boom: ToolExecutor = async () => {
      throw new Error("boom: disk full");
    };
    const failed = await handleMcpMessage(
      { id: 8, method: "tools/call", params: { name: "ingest_url", arguments: { url: "https://example.com/v.mp4" } } },
      boom
    );
    expect(failed).toMatchObject({
      result: { isError: true, content: [{ type: "text", text: expect.stringContaining("disk full") }] },
    });
  });
});

describe("validateToolArgs across all 17 tools", () => {
  it("validates ingest_url", () => {
    const t = toolByName("ingest_url");
    expect(validateToolArgs(t, {})).toContain("url");
    expect(validateToolArgs(t, { url: 123 })).toContain("string");
    expect(validateToolArgs(t, { url: "https://youtube.com/watch?v=abc", destDir: "/tmp/in" })).toBeNull();
  });

  it("validates transcribe_video including format option", () => {
    const t = toolByName("transcribe_video");
    expect(validateToolArgs(t, {})).toContain("videoPath");
    expect(validateToolArgs(t, { videoPath: "/v.mp4", format: "text" })).toBeNull();
    expect(validateToolArgs(t, { videoPath: "/v.mp4", format: "json" })).toBeNull();
    expect(validateToolArgs(t, { videoPath: "/v.mp4", format: "xml" })).toContain("text|json");
    expect(validateToolArgs(t, { videoPath: "/v.mp4", subtitlePath: "/subs.srt" })).toBeNull();
  });

  it("validates search_evidence", () => {
    const t = toolByName("search_evidence");
    expect(validateToolArgs(t, { videoPath: "/v.mp4" })).toContain("query");
    expect(validateToolArgs(t, { query: "launch" })).toContain("videoPath");
    expect(validateToolArgs(t, { videoPath: "/v.mp4", query: "launch", limit: 500 })).toContain("200");
    expect(validateToolArgs(t, { videoPath: "/v.mp4", query: "launch", fuzzy: true, limit: 20 })).toBeNull();
  });

  it("preserves detect_highlights and clip_video backward compatibility", () => {
    for (const name of ["detect_highlights", "clip_video"]) {
      const t = toolByName(name);
      expect(validateToolArgs(t, {})).toContain("videoPath");
      expect(
        validateToolArgs(t, {
          videoPath: "/v.mp4",
          genre: "game",
          genreCustom: "clutch plays only",
          clipLength: "extended",
          maxClips: 8,
          referencePath: "/ref.mp4",
          subtitlePath: "/orig.vtt",
        })
      ).toBeNull();
      expect(validateToolArgs(t, { videoPath: "/v.mp4", genre: "unknown-genre" })).toMatch(/auto.*game/);
    }
    expect(validateToolArgs(toolByName("clip_video"), { videoPath: "/v.mp4", denoiseMode: "smart" })).toBeNull();
    expect(validateToolArgs(toolByName("clip_video"), { videoPath: "/v.mp4", denoiseMode: "ultra" })).toContain("basic|smart");
    expect(validateToolArgs(toolByName("clip_video"), { videoPath: "/v.mp4", captionStyle: "hormozi-kinetic" })).toBeNull();
    expect(validateToolArgs(toolByName("clip_video"), { videoPath: "/v.mp4", captionStyle: "podcast-split-seam" })).toBeNull();
    expect(validateToolArgs(toolByName("clip_video"), { videoPath: "/v.mp4", captionStyle: "invalid-tpl" })).toContain("hormozi-kinetic");
  });

  it("validates stitch_segments with nested segment objects", () => {
    const t = toolByName("stitch_segments");
    expect(validateToolArgs(t, { videoPath: "/v.mp4" })).toContain("segments");
    expect(validateToolArgs(t, { videoPath: "/v.mp4", segments: [] })).toContain("1");
    expect(validateToolArgs(t, { videoPath: "/v.mp4", segments: [{ startSec: "0", endSec: 5 }] })).toContain("segments[0].startSec");
    expect(validateToolArgs(t, { videoPath: "/v.mp4", segments: [{ startSec: 10 }] })).toContain("segments[0].endSec");
    expect(
      validateToolArgs(t, {
        videoPath: "/v.mp4",
        segments: [
          { startSec: 10, endSec: 22 },
          { startSec: 120, endSec: 145 },
        ],
        vertical: true,
        normalizeLoudness: true,
      })
    ).toBeNull();
  });

  it("validates export_jianying", () => {
    const t = toolByName("export_jianying");
    expect(validateToolArgs(t, { videoPath: "/v.mp4" })).toContain("clips");
    expect(validateToolArgs(t, { videoPath: "/v.mp4", clips: [] })).toContain("1");
    expect(validateToolArgs(t, { videoPath: "/v.mp4", clips: [{ title: "Clip 1" }] })).toContain("clips[0].segments");
    expect(
      validateToolArgs(t, {
        videoPath: "/v.mp4",
        clips: [
          {
            title: "Opening Hook",
            segments: [{ startSec: 5, endSec: 25 }],
            captions: [{ startSec: 0, endSec: 3, text: "Watch this", role: "Hook" }],
          },
        ],
        vertical: true,
      })
    ).toBeNull();
  });

  it("validates export_shot_manifest", () => {
    const t = toolByName("export_shot_manifest");
    expect(validateToolArgs(t, { videoPath: "/v.mp4" })).toContain("clips");
    expect(validateToolArgs(t, { videoPath: "/v.mp4", clips: [{ startSec: 0, endSec: 10 }], aspectRatio: "21:9" })).toContain("9:16");
    expect(
      validateToolArgs(t, {
        videoPath: "/v.mp4",
        clips: [{ id: "c1", title: "Hook", startSec: 12, endSec: 34, score: 92 }],
        aspectRatio: "9:16",
        fps: 30,
      })
    ).toBeNull();
  });

  it("accepts a path-free recipe preview and rejects conflicting recipe arguments", () => {
    const tool = toolByName("clip_video");
    expect(validateToolArgs(tool, { recipe: "weekly.json", previewRecipe: true })).toBeNull();
    expect(validateToolArgs(tool, { recipe: "weekly.json" })).toContain("videoPath");
    expect(validateToolArgs(tool, { recipePath: "old.json", recipe: "new.json", previewRecipe: true })).not.toBeNull();
  });

  it("validates score_deformation", () => {
    const t = toolByName("score_deformation");
    expect(validateToolArgs(t, {})).toBeNull();
    expect(validateToolArgs(t, { vertical: "yes" })).toContain("vertical");
    expect(validateToolArgs(t, { vertical: true, captions: true, recut: true, bgm: true })).toBeNull();
  });

  it("validates ingest_feedback requiring either filePath or metrics", () => {
    const t = toolByName("ingest_feedback");
    expect(validateToolArgs(t, {})).toContain("filePath");
    expect(validateToolArgs(t, { filePath: "/tmp/perf.csv" })).toBeNull();
    expect(validateToolArgs(t, { metrics: [{ title: "Clip A" }] })).toContain("metrics[0].views");
    expect(
      validateToolArgs(t, {
        platform: "tiktok",
        metrics: [{ title: "Clip A", views: 45000, likes: 3200, shares: 410 }],
      })
    ).toBeNull();
  });

  it("validates export_fcpxml (#11)", () => {
    const t = toolByName("export_fcpxml");
    expect(validateToolArgs(t, { videoPath: "/v.mp4" })).toContain("clips");
    expect(validateToolArgs(t, { videoPath: "/v.mp4", clips: [] })).toContain("1");
    expect(validateToolArgs(t, { videoPath: "/v.mp4", clips: [{ startSec: 0, endSec: 10 }] })).toContain("clips[0].title");
    expect(
      validateToolArgs(t, {
        videoPath: "/v.mp4",
        clips: [
          {
            title: "Hook 1",
            segments: [{ startSec: 10, endSec: 25 }],
            hook: "Wait for it",
            score: 92,
            captions: [{ startSec: 0, endSec: 2, text: "Wait for it" }],
          },
        ],
        fps: 29.97,
        vertical: true,
      })
    ).toBeNull();
  });

  it("validates export_review_page (#12) requiring clipsDir or clips", () => {
    const t = toolByName("export_review_page");
    expect(validateToolArgs(t, {})).toContain("clipsDir");
    expect(validateToolArgs(t, { clipsDir: "/out/hotclip", defaultPlatform: "douyin" })).toBeNull();
    expect(validateToolArgs(t, { clipsDir: "/out/hotclip", defaultPlatform: "bad-platform" })).toContain("tiktok");
    expect(
      validateToolArgs(t, {
        clips: [{ title: "Clip 1", videoSrc: "01.mp4", score: 88 }],
        outputPath: "/out/review.html",
      })
    ).toBeNull();
  });

  it("validates format_bilingual_subtitles (#15) and master_audio_track (#16)", () => {
    const bTool = toolByName("format_bilingual_subtitles");
    expect(validateToolArgs(bTool, {})).toContain("primaryPath");
    expect(validateToolArgs(bTool, { primaryText: "1\n00:00:00,000 --> 00:00:02,000\n你好", format: "all" })).toBeNull();
    expect(validateToolArgs(bTool, { primaryPath: "/a.srt", format: "docx" })).toContain("ass|srt|vtt|all");

    const mTool = toolByName("master_audio_track");
    expect(validateToolArgs(mTool, {})).toContain("inputPath");
    expect(validateToolArgs(mTool, { inputPath: "/a.wav", preset: "broadcast", duckDb: 12, attackMs: 40, releaseMs: 350 })).toBeNull();
    expect(validateToolArgs(mTool, { inputPath: "/a.wav", preset: "invalid" })).toContain("youtube|bilibili|podcast|broadcast");

    const bdTool = toolByName("export_beatdeck_recipe");
    expect(bdTool.annotations).toEqual({
      title: "Export BeatDeck Motion Recipe",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(validateToolArgs(bdTool, {})).toContain("transcriptPath");
    expect(
      validateToolArgs(bdTool, {
        transcriptPath: "/work/transcript.json",
        template: "podcast-audiogram",
        aspectRatio: "1:1",
        bpm: 118,
      }),
    ).toBeNull();
    expect(validateToolArgs(bdTool, { transcriptText: "x", aspectRatio: "21:9" })).toContain("16:9|9:16|1:1");
    expect(validateToolArgs(bdTool, { transcriptText: "x", template: "not-a-template" })).toContain("kinetic-captions");
  });
});

describe("executable MCP tools (pure & local)", () => {
  it("score_deformation computes anti-repost score and actionable missingTop hints", async () => {
    const lowRaw = await executeTool("score_deformation", { vertical: true });
    const low = JSON.parse(lowRaw) as { score: number; level: string; missingTop: string[]; recommendations: unknown[] };
    expect(low.score).toBe(26);
    expect(low.level).toBe("warn");
    expect(low.missingTop[0]).toBe("captions");
    expect(low.recommendations).toHaveLength(3);

    const strongRaw = await executeTool("score_deformation", {
      vertical: true,
      captions: true,
      recut: true,
      reopened: true,
      bgm: true,
    });
    const strong = JSON.parse(strongRaw) as { score: number; level: string };
    expect(strong.score).toBe(77);
    expect(strong.level).toBe("strong");
  });

  it("reads existing manifests through the distributed tool without promoting referenced audio", async () => {
    const visual = { id: "v", source_uri: "one.mp4", source_in_s: 0, source_out_s: 1,
      timeline_in_s: 0, timeline_out_s: 1, subtitles: [{ text: "hello", start_s: 0, end_s: 1, dialogue_id: "q1" }] };
    const manifest = {
      schema_version: "1.0", source_tool: "example", fps: 30000 / 1001, extensions: { example: { a: 1 } },
      tracks: [{ id: "v1", kind: "video" }, { track_id: "a1", type: "audio" }],
      shots: [visual, { ...visual, id: "audio", source_uri: "voice.wav", track_id: "a1" }],
    };
    const tool = toolByName("export_shot_manifest");
    expect(validateToolArgs(tool, { manifest })).toBeNull();
    expect(validateToolArgs(tool, { manifest, outputPath: "no.json" })).not.toBeNull();
    const result = JSON.parse(await executeTool("export_shot_manifest", { manifest }));
    expect(result).toMatchObject({ shotCount: 1, ignoredShotCount: 1, outputPath: null,
      manifest: { fps: 30000 / 1001, extensions: manifest.extensions, shots: [visual] } });
  });

  it("export_shot_manifest builds unified schema_version 1.0 manifest and writes to disk", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-manifest-test-"));
    try {
      const outputPath = join(dir, "handoff", "shot-manifest.json");
      const raw = await executeTool("export_shot_manifest", {
        videoPath: "/tmp/podcast.mp4",
        outputPath,
        aspectRatio: "9:16",
        fps: 30000 / 1001,
        extensions: { producer: { id: "timeline" } },
        clips: [
          {
            id: "hook-01",
            title: "Why local AI wins",
            hook: "Nobody talks about latency",
            score: 94,
            startSec: 12.5,
            endSec: 42.5,
            subtitles: [{ startSec: 12.5, endSec: 15.0, text: "Nobody talks about latency", dialogue_id: "hello" }],
          },
          {
            id: "recap-02",
            title: "Jump-cut recap",
            segments: [
              { startSec: 100, endSec: 112 },
              { startSec: 130, endSec: 145 },
            ],
          },
        ],
      });
      const parsed = JSON.parse(raw) as {
        outputPath: string;
        shotCount: number;
        manifest: ReturnType<typeof buildHotClipShotManifest>;
      };
      expect(parsed.outputPath).toBe(outputPath);
      expect(parsed.shotCount).toBe(3); // 1 single-range clip + 2 expanded jump-cut segments
      expect(parsed.manifest.schema_version).toBe(SHOT_MANIFEST_SCHEMA_VERSION);
      expect(parsed.manifest.source_tool).toBe("hotclip");
      expect(parsed.manifest.fps).toBe(30000 / 1001);
      expect(parsed.manifest.extensions).toEqual({ producer: { id: "timeline" } });
      expect(parsed.manifest.aspect_ratio).toBe("9:16");
      expect(parsed.manifest.tracks).toEqual([
        { id: "v1", kind: "video" },
        { id: "a1", kind: "audio" },
        { id: "s1", kind: "subtitle" },
      ]);
      expect(parsed.manifest.shots[0]).toMatchObject({
        id: "hook-01",
        source_in_s: 12.5,
        source_out_s: 42.5,
        timeline_in_s: 0,
        timeline_out_s: 30,
        speed: 1,
        transition_in: "cut",
        transition_out: "cut",
        title: "Why local AI wins",
        hook: "Nobody talks about latency",
        score: 94,
        subtitles: [{ start_s: 0, end_s: 2.5, text: "Nobody talks about latency", dialogue_id: "hello" }],
      });
      expect(parsed.manifest.shots[1]).toMatchObject({
        id: "recap-02_seg_1",
        source_in_s: 100,
        source_out_s: 112,
        timeline_in_s: 30,
        timeline_out_s: 42,
      });
      expect(parsed.manifest.shots[2]).toMatchObject({
        id: "recap-02_seg_2",
        source_in_s: 130,
        source_out_s: 145,
        timeline_in_s: 42,
        timeline_out_s: 57,
      });

      const onDisk = JSON.parse(await readFile(outputPath, "utf8")) as ReturnType<typeof buildHotClipShotManifest>;
      expect(onDisk.schema_version).toBe("1.0");
      expect(onDisk.shots).toHaveLength(3);

      // Direct helper check
      const directPath = join(dir, "direct.json");
      const normalized = normalizeMcpShotClips("/tmp/podcast.mp4", [{ id: "c1", startSec: 0, endSec: 5 }]);
      await writeHotClipShotManifest(directPath, normalized, { fps: 24, aspectRatio: "16:9" });
      const directDisk = JSON.parse(await readFile(directPath, "utf8")) as ReturnType<typeof buildHotClipShotManifest>;
      expect(directDisk.fps).toBe(24);
      expect(directDisk.aspect_ratio).toBe("16:9");
      expect(directDisk.shots[0].id).toBe("c1");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("export_fcpxml (#11) generates and writes valid FCPXML v1.10 with markers and caption lanes", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-mcp-fcpxml-"));
    try {
      const outputPath = join(dir, "nle", "timeline.fcpxml");
      const raw = await executeTool("export_fcpxml", {
        videoPath: "/tmp/stream.mp4",
        outputPath,
        fps: 29.97,
        vertical: true,
        clips: [
          {
            title: "Stitched Viral Clip",
            segments: [
              { startSec: 12, endSec: 18 },
              { startSec: 25, endSec: 32 },
            ],
            hook: "Unbelievable clutch",
            score: 95,
            reason: "Peak energy",
            captions: [{ startSec: 0, endSec: 3, text: "Unbelievable clutch!" }],
          },
        ],
      });
      const res = JSON.parse(raw) as { outputPath: string; clipCount: number; segmentCount: number; xmlBytes: number };
      expect(res.outputPath).toBe(outputPath);
      expect(res.clipCount).toBe(1);
      expect(res.segmentCount).toBe(2);
      expect(res.xmlBytes).toBeGreaterThan(200);
      const xml = await readFile(outputPath, "utf8");
      expect(xml).toContain('<fcpxml version="1.10">');
      expect(xml).toContain('frameDuration="1001/30000s"');
      expect(xml).toContain("Unbelievable clutch!");
      expect(xml).toContain('value="Unbelievable clutch"');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("export_review_page (#12) generates offline phone-frame review.html on disk", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-mcp-review-"));
    try {
      const outputPath = join(dir, "review.html");
      const raw = await executeTool("export_review_page", {
        projectTitle: "MCP Review Demo",
        defaultPlatform: "tiktok",
        outputPath,
        clips: [
          {
            id: "c1",
            title: "Opening Hook",
            videoSrc: "01-hook.mp4",
            durationSec: 24,
            score: 91,
            hook: "Watch till the end",
            transform: { score: 80, level: "strong" },
          },
        ],
      });
      const res = JSON.parse(raw) as { outputPath: string; clipCount: number; htmlBytes: number };
      expect(res.outputPath).toBe(outputPath);
      expect(res.clipCount).toBe(1);
      expect(res.htmlBytes).toBeGreaterThan(3000);
      const html = await readFile(outputPath, "utf8");
      expect(html).toContain("MCP Review Demo");
      expect(html).toContain("01-hook.mp4");
      expect(html).toContain("Copy Revision Prompt");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("format_bilingual_subtitles (#15) performs optical wrapping, CPS proofing, and writes ASS/SRT/VTT", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-mcp-bilingual-"));
    try {
      const raw = await executeTool("format_bilingual_subtitles", {
        primaryCues: [
          { startSec: 0, endSec: 2.8, text: "欢迎体验「HotClip v0.43.0」双语字幕引擎，效果非常干净！" },
          { startSec: 3.0, endSec: 3.7, text: "这一句在极短时间内塞进大量文字一定会触发过快热力提醒" },
        ],
        secondaryCues: [
          { startSec: 0, endSec: 2.8, text: "Welcome to HotClip v0.43.0 bilingual subtitle engine." },
          { startSec: 3.0, endSec: 3.7, text: "This cue is way too fast and triggers CPS warning." },
        ],
        format: "all",
        outputDir: dir,
      });
      const parsed = JSON.parse(raw) as {
        report: { cueCount: number; alignedCount: number; hotspotCueIds: number[] };
        writtenPaths: { ass?: string; srt?: string; vtt?: string };
        outputs: { ass?: string; srt?: string; vtt?: string };
      };
      expect(parsed.report.cueCount).toBe(2);
      expect(parsed.report.alignedCount).toBe(2);
      expect(parsed.report.hotspotCueIds).toContain(2);
      expect(parsed.outputs.ass).toContain("Style: Primary,");
      expect(parsed.outputs.ass).toContain("Style: Secondary,");
      expect(parsed.outputs.vtt?.startsWith("WEBVTT")).toBe(true);
      expect(parsed.writtenPaths.ass).toBeTruthy();
      expect(parsed.writtenPaths.srt).toBeTruthy();
      expect(parsed.writtenPaths.vtt).toBeTruthy();
      const assOnDisk = await readFile(parsed.writtenPaths.ass!, "utf8");
      expect(assOnDisk).toContain("WrapStyle: 2");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("master_audio_track (#16) runs real two-pass EBU R128 mastering via MCP", async () => {
    const { runFfmpeg } = await import("../../core/cut");
    const dir = await mkdtemp(join(tmpdir(), "hotclip-mcp-master-"));
    try {
      const inWav = join(dir, "voice.wav");
      const outWav = join(dir, "mastered.wav");
      await runFfmpeg([
        "-hide_banner",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "aevalsrc='(0.06+0.09*between(mod(t,2),0,1.2))*sin(2*PI*440*t)':s=48000:d=5",
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        inWav,
      ]);
      const raw = await executeTool("master_audio_track", {
        inputPath: inWav,
        outputPath: outWav,
        preset: "podcast",
      });
      const res = JSON.parse(raw) as {
        outputPath: string;
        preset: string;
        withinTolerance: boolean;
        after: { integratedLufs: number; truePeakDb: number } | null;
      };
      expect(res.outputPath).toBe(outWav);
      expect(res.preset).toBe("podcast");
      expect(res.after).not.toBeNull();
      expect(Math.abs(res.after!.integratedLufs - -16)).toBeLessThanOrEqual(0.8);
      expect(res.withinTolerance).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("export_beatdeck_recipe (#17) deterministically produces beatdeck.recipe.v1 JSON via MCP", async () => {
    const raw = await executeTool("export_beatdeck_recipe", {
      transcript: {
        language: "zh",
        engine: "sensevoice-local",
        durationSec: 20,
        segments: [
          {
            id: 1,
            startSec: 2,
            endSec: 6,
            text: "热剪一键直出 BeatDeck 动效配方！",
            speaker: 0,
            words: [
              { text: "热剪", startSec: 2.0, endSec: 2.8, speaker: 0 },
              { text: "一键", startSec: 2.8, endSec: 3.4, speaker: 0 },
              { text: "直出", startSec: 3.4, endSec: 4.0, speaker: 0 },
              { text: "BeatDeck", startSec: 4.1, endSec: 4.9, speaker: 0 },
              { text: "动效配方！", startSec: 4.9, endSec: 6.0, speaker: 0 },
            ],
          },
        ],
      },
      highlights: [{ id: "h1", title: "卡点字幕高光", startSec: 1.5, endSec: 6.5, score: 96 }],
      secondaryCues: [{ startSec: 2, endSec: 6, text: "HotClip exports BeatDeck motion recipes in one click!" }],
      template: "podcast-audiogram",
      aspectRatio: "16:9",
      bpm: 114,
    });
    const parsed = JSON.parse(raw) as {
      schemaVersion: string;
      summary: { requestedTemplate: string; resolvedTemplate: string; sceneCount: number; bilingualSceneCount: number };
      recipe: { schemaVersion: string; template: string; aspectRatio: string; width: number; height: number; scenes: Array<{ captions?: string[]; bilingualSubtitle?: string }> };
    };
    expect(parsed.schemaVersion).toBe("beatdeck.recipe.v1");
    expect(parsed.recipe.schemaVersion).toBe("beatdeck.recipe.v1");
    expect(parsed.summary.requestedTemplate).toBe("podcast-audiogram");
    expect(parsed.summary.resolvedTemplate).toBe("kinetic-captions");
    expect(parsed.summary.sceneCount).toBe(1);
    expect(parsed.summary.bilingualSceneCount).toBe(1);
    expect(parsed.recipe.aspectRatio).toBe("16:9");
    expect(parsed.recipe.width).toBe(1920);
    expect(parsed.recipe.height).toBe(1080);
    expect(parsed.recipe.scenes[0].captions?.length).toBeGreaterThan(0);
    expect(parsed.recipe.scenes[0].bilingualSubtitle).toContain("BeatDeck motion recipes");
  });

  it("sync_multicam_angles (#18), plan_multicam_director_cut (#19), and export_multicam_timeline (#20) compose end-to-end via MCP", async () => {
    // Deterministic 2s broadband signal at 4kHz with +200ms offset on CAM_B
    const sr = 4000;
    const refSamples: number[] = [];
    let state = 0x51a7f319;
    for (let i = 0; i < sr * 2; i++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      refSamples.push((((state >>> 0) / 0xffffffff) * 2 - 1) * 0.6);
    }
    const shiftSamples = Math.round(0.2 * sr);
    const camBSamples = [...Array.from({ length: shiftSamples }, () => 0), ...refSamples];

    const syncRaw = await executeTool("sync_multicam_angles", {
      sampleRate: sr,
      maxLagSec: 1.5,
      angles: [
        { id: "CAM_A", role: "speaker", speakerId: "SPK_01", mediaFile: "/Users/secret/cam-a.mp4", pcmSamples: refSamples },
        { id: "CAM_B", role: "speaker", speakerId: "SPK_02", mediaFile: "/Users/secret/cam-b.mp4", pcmSamples: camBSamples },
      ],
    });
    const syncRes = JSON.parse(syncRaw) as {
      allLocked: boolean;
      angles: Array<{ id: string; offsetMs: number; confidence: number; mediaFile: string }>;
    };
    expect(syncRes.allLocked).toBe(true);
    expect(Math.abs(syncRes.angles[1].offsetMs - 200)).toBeLessThanOrEqual(3);
    expect(syncRes.angles[0].mediaFile).toBe("cam-a.mp4");

    const planRaw = await executeTool("plan_multicam_director_cut", {
      angles: [
        { id: "CAM_A", role: "speaker", speakerId: "SPK_01", mediaFile: "cam-a.mp4", offsetMs: 0, durationMs: 10000 },
        { id: "CAM_B", role: "speaker", speakerId: "SPK_02", mediaFile: "cam-b.mp4", offsetMs: 200, durationMs: 10200 },
        { id: "WIDE", role: "wide", mediaFile: "wide.mp4", offsetMs: -100, durationMs: 9900 },
      ],
      transcriptSegments: [
        { id: "s1", startMs: 0, endMs: 4500, speakerId: "SPK_01" },
        { id: "s2", startMs: 4500, endMs: 10000, speakerId: "SPK_02" },
      ],
      transcriptWords: [
        { id: "w1", text: "Hello", startMs: 200, endMs: 1000, speakerId: "SPK_01" },
        { id: "w2", text: "um", startMs: 1200, endMs: 1800, speakerId: "SPK_01" },
        { id: "w3", text: "world", startMs: 2000, endMs: 4000, speakerId: "SPK_01" },
        { id: "w4", text: "great", startMs: 5000, endMs: 9000, speakerId: "SPK_02" },
      ],
      autoCutFillers: true,
      openingWideMs: 2200,
    });
    const planRes = JSON.parse(planRaw) as {
      directorPlan: { segments: Array<{ reason: string }> };
      compiledEdit: { savedMs: number; deletedWordIds: string[]; audioSplices: Array<{ crossfadeMs: number }> };
    };
    expect(planRes.directorPlan.segments.some((s) => s.reason === "opening_wide")).toBe(true);
    expect(planRes.compiledEdit.deletedWordIds).toEqual(["w2"]);
    expect(planRes.compiledEdit.savedMs).toBe(600);
    expect(planRes.compiledEdit.audioSplices[0].crossfadeMs).toBe(25);

    const exportRaw = await executeTool("export_multicam_timeline", {
      compiledEdit: planRes.compiledEdit,
      title: "MCP Multi-Cam Test",
      fps: 30,
    });
    const exportRes = JSON.parse(exportRaw) as {
      schema: string;
      cutbridgePatch: { schema: string; metadata: { multicam: { tracks: Array<{ trackId: string }> } } };
      cutstudioProject: { schema: string; multicamTracks: { videoTracks: Array<{ trackId: string }> } };
      ffmpegFilterGraph: { filterComplex: string };
    };
    expect(exportRes.schema).toBe("hotclip.multicam-export.v1");
    expect(exportRes.cutbridgePatch.schema).toBe("cutbridge.timeline-patch.v1");
    expect(exportRes.cutbridgePatch.metadata.multicam.tracks.map((t) => t.trackId)).toEqual(["V1", "V2", "V3", "A1"]);
    expect(exportRes.cutstudioProject.schema).toBe("cutstudio.project.v1");
    expect(exportRes.cutstudioProject.multicamTracks.videoTracks.map((t) => t.trackId)).toEqual(["V1", "V2", "V3"]);
    expect(exportRes.ffmpegFilterGraph.filterComplex).toContain("acrossfade");
  });
});
