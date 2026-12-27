import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { inspectRecipe, formatRecipeInspection } from "../recipe-inspection";
import { parseRecipe, RECIPE_LIMIT_BYTES } from "../episode-recipes";
import { checkRecipeFile, resolveClipRecipe } from "../episode-recipe-file";
import { recipeLibrary } from "../recipe-library";
import { executeTool } from "../../mcp/server";
import { MCP_TOOLS, validateToolArgs } from "../../mcp/protocol";

const secret = "SENTINEL_PRIVATE_7XE";
const privateFile = JSON.stringify({
  ...recipeLibrary[0].recipe, name: secret, channel: secret, apiKey: secret, [secret + ".wav"]: secret,
  settings: {
    vertical: true, captionStyle: "minimal", titleCard: false, products: [secret], genreCustom: secret,
    sensitiveWords: [secret], creatorProfileId: secret, bgmPath: "/" + secret + "/song.mp3", outDir: secret,
    episode: { opening: 5, body: 15, ending: 5, label: secret },
    cameraRegion: { x: 0.2, y: 0.4, width: 0.8, source: secret },
  },
  brand: { highlightColor: "#BA5566", watermark: { path: secret } },
  assets: { music: secret + ".mp3", logo: { corner: "bottom-right", opacity: 0.6, name: secret, path: secret } },
  __ignored: { [secret]: secret },
});

describe("shareable episode recipes", () => {
  it("ships four unchanged allowlisted layouts, as files and embedded in the desktop and CLI", async () => {
    expect(recipeLibrary.map((v) => v.id)).toEqual(["weekly-recap", "podcast-dual-speaker", "gaming-facecam-pip", "course-chapter-reel"]);
    for (const { id, recipe } of recipeLibrary) {
      const path = join("docs", "recipes", id + ".hotclip.json");
      const raw = await readFile(path, "utf8");
      expect(JSON.parse(raw)).toEqual(recipe);
      expect(inspectRecipe(raw)).toMatchObject({ safeToShare: true, removed: [], replaced: [], recipe });
      expect(await resolveClipRecipe({ recipePath: id })).toEqual(await resolveClipRecipe({ recipePath: path }));
    }
  });

  it("reports only field names, anonymizes legacy bindings and is idempotent", () => {
    const report = inspectRecipe(privateFile);
    expect(report.safeToShare).toBe(false);
    expect(report.removed).toEqual(expect.arrayContaining([
      "settings.products", "settings.sensitiveWords", "settings.genreCustom", "settings.creatorProfileId",
      "settings.bgmPath", "brand.watermark.path", "assets.logo.name", "assets.logo.path", "settings.episode.label",
    ]));
    expect(report.replaced).toEqual(expect.arrayContaining(["name", "assets.music"]));
    expect(report.retained).toEqual(expect.arrayContaining(["settings.vertical", "settings.titleCard", "brand.highlightColor", "assets.logo.opacity"]));
    expect(report.recipe.assets).toEqual({ music: true, logo: { corner: "bottom-right", opacity: 0.6 } });
    expect(JSON.stringify(report) + formatRecipeInspection(report)).not.toContain(secret);
    expect(inspectRecipe(JSON.stringify(report.recipe))).toMatchObject({ safeToShare: true, recipe: report.recipe });
    expect(inspectRecipe(JSON.stringify({
      recipe: report.recipe, localSettings: { products: [secret] }, localName: secret, id: secret, musicPath: secret,
    })).removed).toContain("localSettings.products");
    const raw = inspectRecipe(JSON.stringify({ vertical: true, bgmPath: secret, products: [secret] }));
    expect(raw.recipe.settings).toEqual({ vertical: true });
    expect(raw.recipe.assets).toEqual({ music: true });
    expect(JSON.stringify(raw)).not.toContain(secret);
  });

  it("rejects malformed, unsupported and over-budget inputs without revealing their content", () => {
    for (const raw of ["{}", "null", privateFile.slice(0, -10), JSON.stringify({ version: 2, settings: { vertical: true } }),
      JSON.stringify({ settings: { vertical: secret } }), JSON.stringify({ vertical: true, name: "字".repeat(RECIPE_LIMIT_BYTES) })]) {
      expect(() => inspectRecipe(raw)).toThrow();
    }
  });

  it("CLI and MCP remove all sentinels from stdout, stderr and disk, and protect the original", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-inspection-"));
    try {
      const input = join(dir, secret + ".json");
      const output = join(dir, "public.hotclip.json");
      const other = join(dir, "second.hotclip.json");
      await writeFile(input, privateFile);
      const cli = (...args: string[]) => promisify(execFile)(process.execPath, ["--import", "tsx", "src/cli/index.ts", ...args]);
      const table = await cli("inspect-recipe", input);
      const result = await cli("sanitize-recipe", input, "--out", output);
      const inspection = await executeTool("inspect_recipe", { recipePath: input });
      const sanitized = await executeTool("sanitize_recipe", { recipe: input, outputPath: other });
      const text = await readFile(output, "utf8");
      expect(table.stdout + table.stderr + result.stdout + result.stderr + inspection + sanitized + text).not.toContain(secret);
      expect(table.stdout).toContain("settings.products");
      expect(JSON.parse(inspection).recipe).toEqual(JSON.parse(result.stdout));
      expect(parseRecipe(text)).toEqual(JSON.parse(sanitized));
      expect(await readFile(other, "utf8")).toBe(text);
      await expect(checkRecipeFile(input, input)).rejects.toThrow(/已存在/);
      await expect(checkRecipeFile(input, output)).rejects.toThrow(/已存在/);
      expect(await readFile(input, "utf8")).toBe(privateFile);
      for (const name of ["inspect_recipe", "sanitize_recipe"]) {
        const tool = MCP_TOOLS.find((v) => v.name === name)!;
        expect(validateToolArgs(tool, { recipePath: input })).toBeNull();
        expect(validateToolArgs(tool, {})).toContain("recipePath");
        expect(validateToolArgs(tool, { recipePath: input, recipe: input })).toBeTruthy();
      }
    } finally { await rm(dir, { recursive: true, force: true }); }
  }, 30_000);
});
