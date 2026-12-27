import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseRecipe, RECIPE_LIMIT_BYTES, shareRecipe } from "../episode-recipes";
import { resolveClipRecipe } from "../episode-recipe-file";
import { cliRecipeOptions, parseCliArgs } from "../../cli";
import { executeTool } from "../../mcp/server";

const recipePath = resolve("docs/recipes/weekly-recap.hotclip.json");

describe("public episode recipe v1", () => {
  it("round-trips the checked-in weekly layout with no extra execution preferences", async () => {
    const sample = await readFile(recipePath, "utf8");
    const parsed = parseRecipe(sample);
    expect(JSON.parse(sample)).toEqual(parsed);
    expect(parsed.settings.episode).toEqual({ opening: 5, body: 20, ending: 5 });
    expect(parsed.settings).toMatchObject({ titleCard: true, captionStyle: "minimal", maxClips: 2, vertical: true });
    expect(parsed.assets).toEqual({});
    expect(parsed.brand).toEqual({ titleStyle: "brandPlate", highlightColor: "#22C55E" });
  });

  it("ignores legacy private settings and rebuilds nested public fields, including anonymous asset slots", async () => {
    const parsed = parseRecipe(await readFile(recipePath, "utf8"));
    const payload = {
      ...parsed, name: "/Users/PRIVATE/client", source: "PRIVATE",
      settings: { ...parsed.settings, products: ["PRIVATE"], genreCustom: "PRIVATE", sensitiveWords: ["PRIVATE"],
        creatorProfileId: "PRIVATE", briefFocus: "PRIVATE", bgmPath: "/PRIVATE/song.mp3", aiCover: "premium",
        fullScan: true, translate: true, outDir: "/PRIVATE", episode: { ...parsed.settings.episode, label: "PRIVATE" },
        cameraRegion: { x: 0.2, y: 0.5, width: 0.25, filename: "PRIVATE" } },
      brand: { ...parsed.brand, watermark: { path: "/PRIVATE/logo.png" }, extra: "PRIVATE" },
      assets: { music: "PRIVATE.wav", logo: { name: "/PRIVATE/logo.png", corner: "top-left", opacity: 0.7, notes: "PRIVATE" } },
      styleMetadata: { sourceReference: "/PRIVATE/a.mp4" },
    };
    const portable = parseRecipe(JSON.stringify(payload));
    expect(portable.assets).toEqual({ music: true, logo: { corner: "top-left", opacity: 0.7 } });
    expect(JSON.stringify(portable)).not.toMatch(/PRIVATE|logo\.png|premium|fullScan|translate|products|styleMetadata|sensitiveWords/);
    expect(shareRecipe({ ...portable, name: "PRIVATE" }).name).toBe("HotClip style");
    expect(parseRecipe(JSON.stringify(portable))).toEqual(portable);
  });

  it("rejects malformed imports, oversize UTF-8, invalid enums and unbounded counts", async () => {
    const parsed = parseRecipe(await readFile(recipePath, "utf8"));
    for (const invalid of [
      { version: "1" }, { assets: [] }, { brand: [] }, { name: " " }, { settings: null },
      { settings: { vertical: "false" } }, { settings: { maxClips: 1.5 } }, { settings: { maxClips: 13 } },
      { settings: { episode: { opening: 0, body: 5, ending: 1 } } }, { settings: { captionStyle: "toString" } },
      { assets: { music: { path: "song.mp3" } } }, { assets: { logo: { opacity: 42 } } },
      { brand: { highlightColor: "/tmp/secret" } }, { name: "字".repeat(RECIPE_LIMIT_BYTES / 2) },
    ]) expect(() => parseRecipe(JSON.stringify({ ...parsed, ...invalid }))).toThrow("Invalid recipe");
  });
});

describe("headless episode recipe preflight", () => {
  it("merges explicit options independently of order and keeps inherited defaults when no flag is supplied", async () => {
    const base = await cliRecipeOptions(parseCliArgs(["clip", "a.mp4", "--recipe", recipePath]));
    expect(base.options).toMatchObject({ maxClips: 2, vertical: true, captionStyle: "minimal" });
    const flags = ["--max-clips", "4", "--clip-length", "extended", "--no-vertical", "--caption-style", "keyword", "--no-title-card"];
    for (const argv of [[...flags, "--recipe", recipePath], ["--recipe", recipePath, ...flags]]) {
      const { options } = await cliRecipeOptions(parseCliArgs(["clip", "a.mp4", ...argv]));
      expect(options).toMatchObject({ maxClips: 4, vertical: false, clipLength: "extended", captionStyle: "keyword", titleCard: false });
    }
    expect((await cliRecipeOptions(parseCliArgs(["clip", "a.mp4", "--recipe", recipePath, "--no-captions"]))).options.captionStyle).toBe("none");
    expect(() => parseCliArgs(["transcribe", "a.mp4", "--recipe", recipePath])).toThrow();
    expect(() => parseCliArgs(["clip", "a.mp4", "--recipe", "--json"])).toThrow();
    expect(() => parseCliArgs(["clip", "a.mp4", "--music", "new.mp3"])).toThrow();
  });

  it("MCP exposes the same public preview without model work or source access", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected network"));
    try {
      const cli = await cliRecipeOptions(parseCliArgs(["clip", "--preview-recipe", "--recipe", recipePath, "--max-clips", "3", "--no-vertical"]));
      const mcp = await executeTool("clip_video", { videoPath: "unused.mp4", recipe: recipePath, maxClips: 3, vertical: false, previewRecipe: true });
      expect(JSON.parse(mcp)).toEqual(cli.preview);
      expect(fetch).not.toHaveBeenCalled();
    } finally { fetch.mockRestore(); }
  });

  it("lists both missing assets and refuses an old file path even if it exists", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-recipe-"));
    try {
      const path = join(dir, "old.json");
      const old = parseRecipe(await readFile(recipePath, "utf8"));
      await writeFile(path, JSON.stringify({ ...old, settings: { vertical: false },
        assets: { music: recipePath, logo: { name: recipePath } } }));
      const args = parseCliArgs(["clip", "unused.mp4", "--recipe", path, "--preview-recipe"]);
      const { preview } = await cliRecipeOptions(args);
      expect(preview?.settings.vertical).toBe(false);
      expect(preview?.problems).toHaveLength(2);
      expect(JSON.stringify(preview)).not.toContain(recipePath);
      expect((await cliRecipeOptions(parseCliArgs(["clip", "--vertical", "--preview-recipe", "--recipe", path]))).options.vertical).toBe(true);
      await expect(resolveClipRecipe({ recipePath: path, musicPath: "no.mp3", logoPath: "no.png" })).rejects.toThrow(/--music[\s\S]+--logo/);
      await expect(executeTool("clip_video", { recipePath: path, videoPath: "unused.mp4" })).rejects.toThrow(/musicPath[\s\S]+logoPath/);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
