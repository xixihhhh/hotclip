import { describe, it, expect } from "vitest";
import { parseCliArgs } from "../index";
import { GENRE_PRESETS, GENRE_CUSTOM_MAX_CHARS } from "../../core/genre";

describe("unattended selection controls", () => {
  it("accepts every preset on both detection commands and keeps default inputs unchanged", () => {
    for (const command of ["clip", "highlights"]) {
      expect(parseCliArgs([command, "source.mp4"]).genre).toBeUndefined();
      for (const genre of GENRE_PRESETS) {
        expect(parseCliArgs([command, "--genre", genre.id, "source.mp4"]).genre?.id).toBe(genre.id);
      }
    }
  });

  it("validates genres, missing values and unsupported commands before processing", () => {
    for (const tail of [[], ["--json"], ["typo"]]) {
      expect(() => parseCliArgs(["clip", "source.mp4", "--genre", ...tail])).toThrow(/auto.*shopping.*game/);
    }
    expect(() => parseCliArgs(["clip", "source.mp4", "--genre-custom", "--json"])).toThrow(/文本/);
    expect(() => parseCliArgs(["transcribe", "source.mp4", "--genre", "game"])).toThrow(/仅用于/);
  });

  it("keeps custom criteria independent of option order and bounds their length", () => {
    for (const flags of [["--genre", "game", "--genre-custom", " 只选翻盘 "], ["--genre-custom", " 只选翻盘 ", "--genre", "game"]]) {
      expect(parseCliArgs(["clip", "source.mp4", ...flags]).genre).toEqual({ id: "game", custom: "只选翻盘" });
    }
    expect(parseCliArgs(["clip", "source.mp4", "--genre-custom", " "]).genre).toEqual({ id: "auto", custom: undefined });
    expect(parseCliArgs(["clip", "source.mp4", "--genre-custom", "字".repeat(2000)]).genre?.custom).toHaveLength(GENRE_CUSTOM_MAX_CHARS);
  });

  it("accepts the 1–2 minute preset with ten clips and rejects invalid lengths", () => {
    expect(parseCliArgs(["clip", "source.mp4", "--clip-length", "extended", "--max-clips", "10"]))
      .toMatchObject({ clipLength: "extended", maxClips: 10 });
    for (const value of ["", "120", "--json", "toString"]) {
      expect(() => parseCliArgs(["highlights", "source.mp4", "--clip-length", value])).toThrow(/short.*extended/);
    }
  });
});

describe("parseCliArgs (CLI 参数解析)", () => {
  it("accepts an explicit subtitle track for all transcript-consuming commands", () => {
    for (const command of ["transcribe", "highlights", "clip"]) {
      expect(parseCliArgs([command, "--subtitles", "/v/原文.srt", "/v/source.mp4", "--json"]))
        .toMatchObject({ videoPath: "/v/source.mp4", subtitlePath: "/v/原文.srt", json: true });
    }
    expect(() => parseCliArgs(["clip", "/v/source.mp4", "--subtitles"])).toThrow(/SRT/);
    expect(() => parseCliArgs(["clip", "/v/source.mp4", "--subtitles", "--json"])).toThrow(/SRT/);
    expect(() => parseCliArgs(["doctor", "--subtitles", "/v/原文.srt"])).toThrow(/仅用于/);
  });
  it("clip 全默认:竖屏+字幕开,视频路径为首个非选项参数", () => {
    const a = parseCliArgs(["clip", "/v/直播回放.mp4"]);
    expect(a).toMatchObject({
      command: "clip",
      videoPath: "/v/直播回放.mp4",
      vertical: true,
      captions: true,
      autoEnhance: false,
      json: false,
    });
  });

  it("--auto-enhance is explicit and defaults off", () => {
    expect(parseCliArgs(["clip", "/v/a.mp4"]).autoEnhance).toBe(false);
    expect(parseCliArgs(["clip", "/v/a.mp4", "--auto-enhance"]).autoEnhance).toBe(true);
    expect(parseCliArgs(["clip", "/v/a.mp4", "--denoise"]).denoiseMode).toBe("basic");
    expect(parseCliArgs(["clip", "/v/a.mp4", "--smart-denoise"]).denoiseMode).toBe("smart");
  });

  it("开关与带值选项:--no-vertical / --no-captions / --max-clips / --out / --json", () => {
    const a = parseCliArgs(["clip", "/v/a.mp4", "--no-vertical", "--no-captions", "--max-clips", "3", "--out", "/tmp/o", "--json"]);
    expect(a.vertical).toBe(false);
    expect(a.captions).toBe(false);
    expect(a.maxClips).toBe(3);
    expect(a.outDir).toBe("/tmp/o");
    expect(a.json).toBe(true);
  });

  it("--max-clips 钳到 1..12(与 MCP 同一约束)", () => {
    expect(parseCliArgs(["clip", "/v/a.mp4", "--max-clips", "99"]).maxClips).toBe(12);
    expect(parseCliArgs(["clip", "/v/a.mp4", "--max-clips", "0"]).maxClips).toBe(1);
  });

  it("选项顺序无关:选项可在路径之前", () => {
    const a = parseCliArgs(["highlights", "--max-clips", "5", "/v/a.mp4"]);
    expect(a.videoPath).toBe("/v/a.mp4");
    expect(a.maxClips).toBe(5);
  });

  it("--reference 带值解析;缺值抛错", () => {
    const a = parseCliArgs(["highlights", "/v/a.mp4", "--reference", "/v/对标爆款.mp4"]);
    expect(a.referencePath).toBe("/v/对标爆款.mp4");
    expect(parseCliArgs(["clip", "/v/a.mp4"]).referencePath).toBeUndefined();
    expect(() => parseCliArgs(["clip", "/v/a.mp4", "--reference"])).toThrow(/对标视频路径/);
  });

  it("doctor 不需要视频路径,--download 可选", () => {
    expect(parseCliArgs(["doctor"])).toMatchObject({ command: "doctor", download: false });
    expect(parseCliArgs(["doctor", "--download"]).download).toBe(true);
  });

  it("发布表现反馈:import 需要文件,report 不需要路径", () => {
    expect(parseCliArgs(["feedback", "/data/bilibili.csv"])).toMatchObject({
      command: "feedback",
      videoPath: "/data/bilibili.csv",
    });
    expect(parseCliArgs(["feedback-report", "--json"])).toMatchObject({
      command: "feedback-report",
      videoPath: "",
      json: true,
    });
    expect(() => parseCliArgs(["feedback"])).toThrow(/数据文件路径/);
  });

  it("缺命令/缺路径/未知选项/非法数值 → 抛出含用法的错误", () => {
    expect(() => parseCliArgs([])).toThrow(/用法/);
    expect(() => parseCliArgs(["clip"])).toThrow(/缺少视频路径/);
    expect(() => parseCliArgs(["clip", "/v/a.mp4", "--wat"])).toThrow(/未知选项/);
    expect(() => parseCliArgs(["clip", "/v/a.mp4", "--max-clips", "abc"])).toThrow(/数字/);
  });

  it("-h / --help → 输出用法", () => {
    expect(() => parseCliArgs(["--help"])).toThrow(/pnpm cli clip/);
  });
});


describe("local speech engine options", () => {
  it("parses the optional service and explicit restart", () => {
    expect(parseCliArgs(["transcribe", "source.mp4", "--engine", "qwen3", "--asr-url", "http://127.0.0.1:8766", "--restart-transcription"])).toMatchObject({ engineId: "qwen3", localServiceUrl: "http://127.0.0.1:8766", restart: true });
  });
  it("rejects unsupported engines and remote service URLs", () => {
    expect(() => parseCliArgs(["transcribe", "source.mp4", "--engine", "unknown"])).toThrow();
    expect(() => parseCliArgs(["transcribe", "source.mp4", "--asr-url", "https://example.com"])).toThrow();
  });
});

describe("caption-style, fcpxml, and review CLI commands", () => {
  it("parses --caption-style for clip and rejects invalid templates or non-clip commands", () => {
    expect(parseCliArgs(["clip", "source.mp4", "--caption-style", "hormozi-kinetic"]).captionStyle).toBe("hormozi-kinetic");
    expect(parseCliArgs(["clip", "source.mp4", "--caption-style", "bilingual-cinema"]).captionStyle).toBe("bilingual-cinema");
    expect(() => parseCliArgs(["clip", "source.mp4", "--caption-style", "unknown-tpl"])).toThrow(/caption-style/);
    expect(() => parseCliArgs(["transcribe", "source.mp4", "--caption-style", "bubble"])).toThrow(/仅用于 clip/);
  });

  it("parses fcpxml and review commands cleanly", () => {
    expect(
      parseCliArgs(["fcpxml", "/v/live.mp4", "--clips", "/out/clips.json", "--fps", "29.97", "--out", "/out/t.fcpxml", "--json"])
    ).toMatchObject({
      command: "fcpxml",
      videoPath: "/v/live.mp4",
      clipsPath: "/out/clips.json",
      fps: 29.97,
      outDir: "/out/t.fcpxml",
      json: true,
    });
    expect(() => parseCliArgs(["fcpxml", "/v/live.mp4"])).toThrow(/--clips/);

    expect(
      parseCliArgs(["review", "/out/hotclip", "--platform", "douyin", "--out", "/out/review.html", "--json"])
    ).toMatchObject({
      command: "review",
      videoPath: "/out/hotclip",
      platform: "douyin",
      outDir: "/out/review.html",
      json: true,
    });
  });

  it("parses bilingual and master commands and validates options", () => {
    expect(
      parseCliArgs([
        "bilingual",
        "/sub/zh.srt",
        "--secondary",
        "/sub/en.json",
        "--format",
        "all",
        "--vertical",
        "--primary-size",
        "68",
        "--secondary-color",
        "#FFE28A",
        "--out",
        "/sub/out",
        "--json",
      ])
    ).toMatchObject({
      command: "bilingual",
      videoPath: "/sub/zh.srt",
      secondaryPath: "/sub/en.json",
      bilingualFormat: "all",
      vertical: true,
      primarySize: 68,
      secondaryColor: "#FFE28A",
      outDir: "/sub/out",
      json: true,
    });
    expect(() => parseCliArgs(["bilingual", "/sub/zh.srt", "--format", "bad"])).toThrow(/ass \| srt \| vtt \| all/);
    expect(() => parseCliArgs(["clip", "/v/a.mp4", "--secondary", "/sub/en.srt"])).toThrow(/bilingual/);

    expect(
      parseCliArgs([
        "master",
        "/audio/voice.wav",
        "--preset",
        "broadcast",
        "--bgm",
        "/audio/bgm.mp3",
        "--bgm-gain",
        "-16",
        "--duck-db",
        "14",
        "--attack",
        "30",
        "--release",
        "300",
        "--out",
        "/audio/out.wav",
        "--json",
      ])
    ).toMatchObject({
      command: "master",
      videoPath: "/audio/voice.wav",
      loudnessPreset: "broadcast",
      bgmPath: "/audio/bgm.mp3",
      bgmGainDb: -16,
      duckDb: 14,
      attackMs: 30,
      releaseMs: 300,
      outDir: "/audio/out.wav",
      json: true,
    });
    expect(
      parseCliArgs(["clip", "/v/a.mp4", "--loudness-preset", "bilibili", "--two-pass-loudness"])
    ).toMatchObject({
      command: "clip",
      loudnessPreset: "bilibili",
      twoPassLoudness: true,
    });
    expect(() => parseCliArgs(["master", "/audio/voice.wav", "--preset", "invalid"])).toThrow(/youtube/);
  });

  it("parses export-beatdeck options and validates aspect ratio, template and BPM", () => {
    expect(
      parseCliArgs([
        "export-beatdeck",
        "/work/transcript.json",
        "--clips",
        "/work/clips.json",
        "--secondary",
        "/work/en.srt",
        "--aspect",
        "1:1",
        "--template",
        "podcast-audiogram",
        "--theme",
        "ivory-studio",
        "--resolution",
        "1080p",
        "--fps",
        "60",
        "--bpm",
        "116",
        "--title",
        "Podcast Highlights",
        "--max-scenes",
        "6",
        "--out",
        "/work/out.beatdeck.json",
        "--json",
      ]),
    ).toMatchObject({
      command: "export-beatdeck",
      videoPath: "/work/transcript.json",
      clipsPath: "/work/clips.json",
      secondaryPath: "/work/en.srt",
      beatdeckAspectRatio: "1:1",
      beatdeckTemplate: "podcast-audiogram",
      beatdeckTheme: "ivory-studio",
      beatdeckResolution: "1080p",
      fps: 60,
      beatdeckBpm: 116,
      beatdeckTitle: "Podcast Highlights",
      beatdeckMaxScenes: 6,
      outDir: "/work/out.beatdeck.json",
      json: true,
    });
    expect(() => parseCliArgs(["export-beatdeck", "/work/t.json", "--aspect", "21:9"])).toThrow(/16:9/);
    expect(() => parseCliArgs(["export-beatdeck", "/work/t.json", "--template", "unknown-tpl"])).toThrow(/kinetic-captions/);
    expect(() => parseCliArgs(["export-beatdeck", "/work/t.json", "--bpm", "400"])).toThrow(/60-200/);
    expect(() => parseCliArgs(["clip", "/v/a.mp4", "--template", "kinetic-captions"])).toThrow(/export-beatdeck/);
  });

  it("parses multicam sync, direct, render, and demo subcommands", () => {
    const sync = parseCliArgs(["multicam", "sync", "/a.mp4", "/b.mp4", "/wide.mp4", "--max-lag", "12", "--out", "/sync.json", "--json"]);
    expect(sync).toMatchObject({
      command: "multicam",
      multicamAction: "sync",
      multicamInputs: ["/a.mp4", "/b.mp4", "/wide.mp4"],
      multicamMaxLagSec: 12,
      outDir: "/sync.json",
      json: true,
    });

    const direct = parseCliArgs([
      "multicam",
      "direct",
      "--sync",
      "/sync.json",
      "--transcript",
      "/t.json",
      "--min-shot-ms",
      "2400",
      "--auto-cut-fillers",
      "--delete-words",
      "w1,w4",
      "--crossfade-ms",
      "30",
      "--cutbridge-out",
      "/patch.json",
      "--cutstudio-out",
      "/studio.json",
    ]);
    expect(direct).toMatchObject({
      command: "multicam",
      multicamAction: "direct",
      multicamSyncPath: "/sync.json",
      multicamTranscriptPath: "/t.json",
      multicamMinShotMs: 2400,
      multicamAutoCutFillers: true,
      multicamDeleteWords: ["w1", "w4"],
      multicamCrossfadeMs: 30,
      multicamCutBridgeOut: "/patch.json",
      multicamCutStudioOut: "/studio.json",
    });

    const render = parseCliArgs(["multicam", "render", "--plan", "/plan.json", "--out", "/program.mp4", "--width", "1280", "--height", "720", "--fps", "30"]);
    expect(render).toMatchObject({
      command: "multicam",
      multicamAction: "render",
      multicamPlanPath: "/plan.json",
      outDir: "/program.mp4",
      multicamWidth: 1280,
      multicamHeight: 720,
      fps: 30,
    });

    const demo = parseCliArgs(["multicam", "demo", "--out-dir", "/tmp/mc-demo", "--json"]);
    expect(demo).toMatchObject({
      command: "multicam",
      multicamAction: "demo",
      outDir: "/tmp/mc-demo",
      json: true,
    });

    expect(() => parseCliArgs(["multicam", "unknown"])).toThrow(/sync \| direct \| render \| demo/);
    expect(() => parseCliArgs(["multicam", "sync", "/only-one.mp4"])).toThrow(/至少需要 2 个/);
    expect(() => parseCliArgs(["multicam", "demo"])).toThrow(/--out-dir/);
  });
});
