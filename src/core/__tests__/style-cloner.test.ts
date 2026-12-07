import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import {
  cloneStyleFromReferenceVideo,
  cloneStyleRecipeFromSignals,
  extractDominantAccentHex,
  parseEbur128IntegratedLufs,
  probeDominantAccentHex,
  probeReferenceLoudnessLufs,
} from "../style-cloner";
import { runFfmpeg } from "../cut";
import { parseRecipe } from "../../renderer/src/stores/episode-recipes";

describe("cloneStyleRecipeFromSignals (pure)", () => {
  it("maps high-energy vertical shorts into hormozi/jumpCut/autoZoom recipe valid for parseRecipe", () => {
    const recipe = cloneStyleRecipeFromSignals({
      sourceReference: "/clips/viral-founder-rant.mp4",
      durationSec: 26,
      speechRate: 3.4,
      avgSentenceLen: 9,
      cutsPerMin: 24.5,
      hookLine: "Nobody tells you this about fundraising.",
      zh: false,
      measuredLufs: -13.4,
      dominantHex: "#22c55e",
      width: 1080,
      height: 1920,
    });

    expect(recipe.format).toBe("hotclip-episode");
    expect(recipe.version).toBe(1);
    expect(recipe.settings.vertical).toBe(true);
    expect(recipe.settings.clipLength).toBe("short");
    expect(recipe.settings.captionStyle).toBe("hormozi");
    expect(recipe.settings.jumpCut).toBe(true);
    expect(recipe.settings.autoZoom).toBe(true);
    expect(recipe.settings.sfx).toBe(true);
    expect(recipe.settings.normalizeLoudness).toBe(true);
    expect(recipe.brand.highlightColor).toBe("#22C55E");
    expect(recipe.styleMetadata).toEqual({
      sourceReference: "/clips/viral-founder-rant.mp4",
      measuredLufs: -13.4,
      cutsPerMin: 24.5,
      speechRate: 3.4,
      dominantHex: "#22C55E",
      aspectRatio: "9:16",
      durationSec: 26,
    });

    // Must validate cleanly against the official HotClip episode recipe parser!
    const parsed = parseRecipe(JSON.stringify(recipe));
    expect(parsed.format).toBe("hotclip-episode");
    expect(parsed.version).toBe(1);
    expect(parsed.brand.highlightColor).toBe("#22C55E");
  });

  it("maps calm landscape interviews into minimal non-jumpCut landscape recipe", () => {
    const recipe = cloneStyleRecipeFromSignals({
      name: "Calm Studio Interview",
      sourceReference: "/clips/interview.mp4",
      durationSec: 95,
      speechRate: 1.5,
      cutsPerMin: 3.2,
      measuredLufs: -23.0,
      dominantHex: "invalid-hex",
      width: 1920,
      height: 1080,
    });

    expect(recipe.name).toBe("Calm Studio Interview");
    expect(recipe.settings.vertical).toBe(false);
    expect(recipe.settings.clipLength).toBe("long");
    expect(recipe.settings.captionStyle).toBe("minimal");
    expect(recipe.settings.jumpCut).toBe(false);
    expect(recipe.settings.normalizeLoudness).toBe(false);
    expect(recipe.brand.highlightColor).toBe("#FF6E0D");
    expect(recipe.styleMetadata.aspectRatio).toBe("16:9");
  });
});

describe("ebur128 & dominant accent hue extractors", () => {
  it("parses integrated LUFS from FFmpeg ebur128 summary stderr", () => {
    const stderr = `
      [Parsed_ebur128_0 @ 0x1] Summary:
        Integrated loudness:
          I:         -14.2 LUFS
          Threshold: -24.5 LUFS
    `;
    expect(parseEbur128IntegratedLufs(stderr)).toBe(-14.2);
    expect(parseEbur128IntegratedLufs("no loudness summary")).toBeNull();
  });

  it("extracts dominant vibrant hue while ignoring dark/white background pixels", () => {
    // 100 black pixels + 100 white pixels + 30 vivid emerald green pixels
    const pixels: number[] = [];
    for (let i = 0; i < 100; i++) pixels.push(10, 10, 10);
    for (let i = 0; i < 100; i++) pixels.push(245, 245, 245);
    for (let i = 0; i < 30; i++) pixels.push(34, 197, 94);
    expect(extractDominantAccentHex(new Uint8Array(pixels))).toBe("#22C55E");
  });

  it("probes real FFmpeg ebur128 loudness and dominant color from a synthetic clip and clones its recipe", async () => {
    const root = await mkdtemp(join(tmpdir(), "hotclip-style-cloner-"));
    const video = join(root, "ref.mp4");
    try {
      await runFfmpeg([
        "-hide_banner", "-y",
        "-f", "lavfi", "-i", "color=c=0x22C55E:size=180x320:rate=24:duration=2",
        "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", video,
      ]);

      const lufs = await probeReferenceLoudnessLufs(video);
      expect(lufs).not.toBeNull();
      expect(lufs!).toBeGreaterThan(-30);
      expect(lufs!).toBeLessThan(0);

      const hex = await probeDominantAccentHex(video, 2);
      // Green channel should strongly dominate R and B
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      expect(g).toBeGreaterThan(r + 60);
      expect(g).toBeGreaterThan(b + 40);

      const recipe = await cloneStyleFromReferenceVideo(video, {
        modelsRoot: join(root, "models"),
        cacheDir: join(root, "cache"),
        analyzeReference: async () => ({
          durationSec: 42,
          speechRate: 3.1,
          avgSentenceLen: 12,
          cutsPerMin: 16,
          hookLine: "Watch this!",
          zh: false,
        }),
      });
      expect(recipe.format).toBe("hotclip-episode");
      expect(recipe.version).toBe(1);
      expect(recipe.settings.vertical).toBe(true);
      expect(recipe.styleMetadata.measuredLufs).toBe(lufs);
      expect(recipe.styleMetadata.cutsPerMin).toBe(16);
      expect(recipe.styleMetadata.dominantHex).toBe(hex);
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  }, 30_000);
});
