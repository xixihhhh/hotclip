import { describe, it, expect } from "vitest";
import {
  BEATDECK_ASPECT_RATIOS,
  BEATDECK_NATIVE_TEMPLATES,
  BEATDECK_RECIPE_SCHEMA_VERSION,
  BEATDECK_THEMES,
  buildBeatDeckRecipeFromHotClip,
  parseHotClipHighlightsInput,
  parseHotClipTranscriptInput,
  type BeatDeckRecipeV1,
} from "../beatdeck-export";
import type { Transcript } from "../api-types";

/** Mirrors BeatDeck `validateRecipe` invariants to guarantee 1:1 downstream compatibility. */
function assertValidBeatDeckRecipe(recipe: BeatDeckRecipeV1): void {
  expect(recipe.schemaVersion).toBe(BEATDECK_RECIPE_SCHEMA_VERSION);
  expect(recipe.title.trim().length).toBeGreaterThan(0);
  expect(BEATDECK_NATIVE_TEMPLATES).toContain(recipe.template);
  expect(BEATDECK_ASPECT_RATIOS).toContain(recipe.aspectRatio);
  expect(recipe.width).toBeGreaterThanOrEqual(240);
  expect(recipe.width).toBeLessThanOrEqual(4096);
  expect(recipe.width % 2).toBe(0);
  expect(recipe.height).toBeGreaterThanOrEqual(240);
  expect(recipe.height).toBeLessThanOrEqual(4096);
  expect(recipe.height % 2).toBe(0);
  expect(recipe.fps).toBeGreaterThanOrEqual(10);
  expect(recipe.fps).toBeLessThanOrEqual(60);
  expect(recipe.durationSec).toBeGreaterThanOrEqual(1);
  expect(recipe.durationSec).toBeLessThanOrEqual(300);
  expect(BEATDECK_THEMES).toContain(recipe.theme);
  expect(recipe.spring.stiffness).toBeGreaterThanOrEqual(20);
  expect(recipe.spring.stiffness).toBeLessThanOrEqual(1500);
  expect(recipe.spring.damping).toBeGreaterThanOrEqual(2);
  expect(recipe.spring.damping).toBeLessThanOrEqual(200);
  expect(recipe.spring.mass).toBeGreaterThanOrEqual(0.1);
  expect(recipe.spring.mass).toBeLessThanOrEqual(20);
  expect(["synth", "file", "none"]).toContain(recipe.audio.mode);
  expect(recipe.beatSnap.enabled).toBe(true);
  expect(recipe.scenes.length).toBeGreaterThan(0);
  for (const scene of recipe.scenes) {
    expect(scene.id.trim().length).toBeGreaterThan(0);
    expect(scene.headline.trim().length).toBeGreaterThan(0);
  }
  // Zero local absolute path leakage
  const serialized = JSON.stringify(recipe);
  expect(serialized).not.toMatch(/\/Users\/|\/home\/|[A-Z]:\\\\/);
}

const SAMPLE_EDIT_TRANSCRIPT: Transcript = {
  language: "zh",
  engine: "sensevoice-local",
  durationSec: 42,
  segments: [
    {
      id: 1,
      startSec: 0,
      endSec: 2.5,
      text: "呃这个暖场测试跳过",
      excluded: true,
      words: [
        { text: "呃", startSec: 0, endSec: 0.4, excluded: true },
        { text: "暖场", startSec: 0.4, endSec: 1.5, excluded: true },
      ],
    },
    {
      id: 2,
      startSec: 10,
      endSec: 13.4,
      text: "本地零上传卡点字幕引擎上线啦！",
      speaker: 0,
      words: [
        { text: "本", startSec: 10.0, endSec: 10.2, speaker: 0 },
        { text: "地", startSec: 10.2, endSec: 10.4, speaker: 0 },
        { text: "呃", startSec: 10.4, endSec: 10.55, speaker: 0, excluded: true },
        { text: "零", startSec: 10.6, endSec: 10.8, speaker: 0 },
        { text: "上", startSec: 10.8, endSec: 11.0, speaker: 0 },
        { text: "传", startSec: 11.0, endSec: 11.2, speaker: 0 },
        { text: "卡", startSec: 11.4, endSec: 11.65, speaker: 0 },
        { text: "点", startSec: 11.65, endSec: 11.9, speaker: 0 },
        { text: "字", startSec: 12.1, endSec: 12.35, speaker: 0 },
        { text: "幕", startSec: 12.35, endSec: 12.6, speaker: 0 },
        { text: "引", startSec: 12.65, endSec: 12.85, speaker: 0 },
        { text: "擎", startSec: 12.85, endSec: 13.05, speaker: 0 },
        { text: "上", startSec: 13.1, endSec: 13.25, speaker: 0 },
        { text: "线", startSec: 13.25, endSec: 13.35, speaker: 0 },
        { text: "啦！", startSec: 13.35, endSec: 13.4, speaker: 0 },
      ],
    },
    {
      id: 3,
      startSec: 14.0,
      endSec: 17.8,
      text: "Every single word snaps onto the downbeat automatically.",
      speaker: 1,
      words: [
        { text: "Every", startSec: 14.0, endSec: 14.4, speaker: 1 },
        { text: "single", startSec: 14.4, endSec: 14.8, speaker: 1 },
        { text: "word", startSec: 14.8, endSec: 15.2, speaker: 1 },
        { text: "snaps", startSec: 15.3, endSec: 15.7, speaker: 1 },
        { text: "onto", startSec: 15.7, endSec: 16.0, speaker: 1 },
        { text: "the", startSec: 16.0, endSec: 16.2, speaker: 1 },
        { text: "downbeat", startSec: 16.3, endSec: 17.0, speaker: 1 },
        { text: "automatically.", startSec: 17.0, endSec: 17.8, speaker: 1 },
      ],
    },
    {
      id: 4,
      startSec: 28.0,
      endSec: 32.0,
      text: "直接导出标准配方交给 BeatDeck 渲染 4K 成片。",
      speaker: 0,
      words: [
        { text: "直接", startSec: 28.0, endSec: 28.5, speaker: 0 },
        { text: "导出", startSec: 28.5, endSec: 29.0, speaker: 0 },
        { text: "标准", startSec: 29.1, endSec: 29.6, speaker: 0 },
        { text: "配方", startSec: 29.6, endSec: 30.1, speaker: 0 },
        { text: "交给", startSec: 30.2, endSec: 30.6, speaker: 0 },
        { text: "BeatDeck", startSec: 30.7, endSec: 31.2, speaker: 0 },
        { text: "渲染", startSec: 31.2, endSec: 31.6, speaker: 0 },
        { text: "4K", startSec: 31.6, endSec: 31.8, speaker: 0 },
        { text: "成片。", startSec: 31.8, endSec: 32.0, speaker: 0 },
      ],
    },
  ],
};

describe("HotClip → BeatDeck recipe export (beatdeck.recipe.v1)", () => {
  it("converts edit.json with excluded words and highlights into deterministic kinetic-captions recipe", () => {
    const highlights = [
      {
        id: "hl-1",
        title: "零上传卡点字幕",
        hook: "Zero-upload kinetic captions",
        score: 94,
        startSec: 10,
        endSec: 18,
      },
      {
        id: "hl-2",
        title: "一键交给 BeatDeck 渲染",
        startSec: 28,
        endSec: 32.5,
      },
    ];
    const secondaryCues = [
      { startSec: 10, endSec: 13.5, text: "Local zero-upload beat-synced caption engine is live!" },
      { startSec: 14, endSec: 17.8, text: "每个关键词都会自动吸附到鼓点强拍。" },
      { startSec: 28, endSec: 32.2, text: "Export the standard recipe straight to BeatDeck for 4K renders." },
    ];

    const first = buildBeatDeckRecipeFromHotClip(SAMPLE_EDIT_TRANSCRIPT, {
      highlights,
      secondaryCues,
      aspectRatio: "9:16",
      template: "kinetic-captions",
    });
    const second = buildBeatDeckRecipeFromHotClip(SAMPLE_EDIT_TRANSCRIPT, {
      highlights,
      secondaryCues,
      aspectRatio: "9:16",
      template: "kinetic-captions",
    });

    // Byte-for-byte deterministic
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    assertValidBeatDeckRecipe(first.recipe);

    expect(first.summary.requestedTemplate).toBe("kinetic-captions");
    expect(first.summary.resolvedTemplate).toBe("kinetic-captions");
    expect(first.summary.excludedWordsSkipped).toBe(3); // 2 words from excluded segment + 1 filler word
    expect(first.summary.highlightCount).toBe(2);
    expect(first.summary.bilingualSceneCount).toBe(3);
    expect(first.recipe.width).toBe(1080);
    expect(first.recipe.height).toBe(1920);
    expect(first.recipe.scenes).toHaveLength(3);
    expect(first.transitions).toHaveLength(3);

    // Excluded filler word "呃" must not appear in cards or headlines
    for (const scene of first.recipe.scenes) {
      expect(scene.headline).not.toContain("呃");
      expect(scene.captions?.length).toBeGreaterThan(0);
      expect(scene.captions?.length).toBeLessThanOrEqual(8);
      expect(scene.bilingualSubtitle?.trim().length).toBeGreaterThan(0);
    }
    expect(first.recipe.scenes[0].bilingualSubtitle).toContain("Local zero-upload");
    expect(first.recipe.scenes[1].bilingualSubtitle).toContain("鼓点强拍");
  });

  it("supports podcast-audiogram preset with speaker badges, lower-third metadata, and 1:1 / 16:9 / 9:16 canvases", () => {
    for (const aspectRatio of BEATDECK_ASPECT_RATIOS) {
      const exported = buildBeatDeckRecipeFromHotClip(SAMPLE_EDIT_TRANSCRIPT, {
        template: "podcast-audiogram",
        aspectRatio,
        speakerNames: ["Host Alice", "Guest Bob"],
        bpm: 112,
      });
      assertValidBeatDeckRecipe(exported.recipe);
      expect(exported.summary.requestedTemplate).toBe("podcast-audiogram");
      expect(exported.summary.resolvedTemplate).toBe("kinetic-captions");
      expect(exported.recipe.aspectRatio).toBe(aspectRatio);
      expect(exported.recipe.audio.bpm).toBe(112);
      expect(exported.recipe.audio.style).toBe("editorial");
      expect(exported.recipe.scenes[0].badge).toContain("PODCAST · Host Alice");
      expect(exported.recipe.scenes[0].lowerThirdName).toBe("Host Alice");
      expect(exported.recipe.scenes[1].lowerThirdName).toBe("Guest Bob");
      expect(exported.transitions.every((t) => t.transitionStyle === "audiogram-crossfade")).toBe(true);
    }
  });

  it("supports SRT/WebVTT strings, inline bilingual lines, alpha-overlay and beat-flash templates", () => {
    const srt = [
      "1",
      "00:00:01,000 --> 00:00:04,000",
      "先抓重点，再锁节拍",
      "Capture highlights first, lock every beat next",
      "",
      "2",
      "00:00:04,500 --> 00:00:08,500",
      "导出配方即可离线渲染",
      "Export once and render offline",
    ].join("\n");

    const flash = buildBeatDeckRecipeFromHotClip(srt, {
      template: "beat-flash",
      aspectRatio: "16:9",
      resolution: "720p",
    });
    assertValidBeatDeckRecipe(flash.recipe);
    expect(flash.recipe.template).toBe("beat-flash");
    expect(flash.recipe.width).toBe(1280);
    expect(flash.recipe.height).toBe(720);
    expect(flash.summary.bilingualSceneCount).toBe(2);
    expect(flash.recipe.scenes[0].accentValue).toBe("01 / 02");
    expect(flash.recipe.scenes[0].bilingualSubtitle).toBe("Capture highlights first, lock every beat next");

    const alpha = buildBeatDeckRecipeFromHotClip(srt, {
      template: "alpha-overlay",
      aspectRatio: "16:9",
    });
    assertValidBeatDeckRecipe(alpha.recipe);
    expect(alpha.recipe.transparent).toBe(true);
    expect(alpha.recipe.scenes[0].lowerThirdName).toBeTruthy();
  });

  it("parses HotClip clips.json objects and flat timed word arrays cleanly", () => {
    const parsedHighlights = parseHotClipHighlightsInput(
      JSON.stringify({
        clips: [
          {
            id: "c-01",
            title: "Stitched Hook",
            sourcePieces: [
              { startSec: 0, endSec: 3 },
              { startSec: 5, endSec: 8 },
            ],
          },
        ],
      }),
    );
    expect(parsedHighlights).toHaveLength(1);

    const parsedWords = parseHotClipTranscriptInput([
      { text: "Fast", startSec: 0.2, endSec: 0.6 },
      { text: "cuts", startSec: 0.6, endSec: 1.0 },
      { text: "win", startSec: 1.0, endSec: 1.4 },
      { text: "attention.", startSec: 1.4, endSec: 2.2 },
    ]);
    expect(parsedWords.segments).toHaveLength(1);

    const out = buildBeatDeckRecipeFromHotClip(parsedWords.segments, {
      highlights: parsedHighlights,
      aspectRatio: "1:1",
    });
    assertValidBeatDeckRecipe(out.recipe);
    expect(out.recipe.width).toBe(1080);
    expect(out.recipe.height).toBe(1080);
  });
});
