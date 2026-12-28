import { describe, expect, it } from "vitest";
import { brandLayout, brandPreset, BRAND_LIMIT, BRAND_PRESETS, clearTitleMargin, parseBrandStyle, readBrandStyle } from "../../shared/portable-brand";
import { sanitizeBrand } from "../../shared/brand-style";
import { loadBrandStyle } from "../brand-file";
import { buildCaptionAss, VERTICAL_LAYOUT } from "../subtitle";
import { draftCuesFromAss } from "../draft-cues";
import { createRecipe, parseRecipe, shareRecipe } from "../episode-recipes";
import { inspectRecipe } from "../recipe-inspection";
import { cliRecipeOptions, parseCliArgs } from "../../cli";
import clipforge from "../../../docs/brand-style/clipforge.brand-style.json";

describe("shared brand-style.v1", () => {
  it("round trips the custom ClipForge export, preset files and recipe references", async () => {
    expect(parseBrandStyle(JSON.stringify(clipforge))).toEqual(clipforge);
    expect(BRAND_PRESETS).toHaveLength(4);
    for (const item of BRAND_PRESETS) {
      const file = "resources/brand-styles/" + item.preset + ".brand-style.json";
      expect(await loadBrandStyle(file)).toEqual(item);
      expect(await loadBrandStyle(item.preset)).toEqual(item);
      const original = { format: "hotclip-episode", version: 1, name: "Style", settings: { vertical: true },
        assets: {}, brand: { titleDesign: item.preset } };
      const recipe = parseRecipe(JSON.stringify(original));
      expect(recipe.settings.titleCard).toBe(true);
      expect(recipe.brand.titleDesign).toEqual(item);
      expect(parseRecipe(JSON.stringify(recipe))).toEqual(recipe);
    }
    const { preview } = await cliRecipeOptions(parseCliArgs(["clip", "--recipe", "weekly-recap", "--preview-recipe",
      "--brand-style", "docs/brand-style/clipforge.brand-style.json", "--no-title-card"]));
    expect(preview?.settings.titleCard).toBe(false);
    expect(preview?.brand.titleDesign).toEqual(clipforge);
    expect(preview?.brand.highlightColor).toBe("#22C55E");
  });

  it("keeps copy in a local preset, and removes private fields at the recipe sharing boundary", () => {
    const titleDesign = readBrandStyle(clipforge);
    titleDesign.name = titleDesign.title.text = titleDesign.subtitle.text = "PRIVATE";
    const recipe = createRecipe({ titleCard: true }, { titleDesign });
    expect(recipe.brand.titleDesign).toEqual(titleDesign);
    const safe = shareRecipe(recipe);
    expect(JSON.stringify(safe)).not.toContain("PRIVATE");
    expect(safe.brand.titleDesign?.title.backgroundColor).toBe("#20AA66");
    const inspection = inspectRecipe(JSON.stringify(recipe));
    expect(inspection.safeToShare).toBe(false);
    expect(inspection.replaced).toContain("brand.titleDesign.title.text");
    expect(JSON.stringify(inspection)).not.toContain("PRIVATE");
    expect(recipe.brand.titleDesign?.title.text).toBe("PRIVATE");
  });

  it("bounds every imported value and rejects file bindings, new keys, unsafe numbers and unexpected versions", () => {
    for (const change of [
      { schema: "brand-style.v2" }, { preset: "__proto__" }, { name: " " }, { name: "X".repeat(81) },
      { safeMargin: 201 }, { safeMargin: -1 }, { safeMargin: 1.1 }, { path: "/secret" },
      { subtitle: null }, { title: [] }, { title: { ...clipforge.title, logo: "/secret" } },
    ]) expect(() => readBrandStyle({ ...clipforge, ...change })).toThrow();
    for (const change of [
      { x: NaN }, { x: "1" }, { y: -0.01 }, { y: Infinity }, { align: "middle" },
      { color: "#fff" }, { strokeColor: "red" }, { backgroundColor: "url(bad)" }, { backgroundOpacity: 1.01 },
      { shadow: 17 }, { strokeWidth: 13 }, { radius: 100.2 }, { paddingX: 81 }, { paddingY: -1 },
      { fontSize: 15 }, { fontSize: 161 }, { text: "A\nB" }, { text: "😀".repeat(121) },
    ]) {
      const bad = { ...clipforge, title: { ...clipforge.title, ...change } };
      expect(() => readBrandStyle(bad)).toThrow();
      expect(sanitizeBrand({ titleDesign: bad })).toBeUndefined();
    }
    expect(() => parseBrandStyle(" ".repeat(BRAND_LIMIT) + JSON.stringify(clipforge))).toThrow();
    expect(() => parseRecipe(JSON.stringify({ ...createRecipe({ vertical: true }), brand: { titleDesign: "../private" } }))).toThrow();
    expect(() => brandPreset("unlisted")).toThrow();
  });

  it("uses separate escaped title and vector layers, with real color, stroke, opacity and shadow overrides", () => {
    const design = readBrandStyle(clipforge);
    design.subtitle.text = "safe {\\pos(1,1)}\\Nliteral";
    design.subtitle.shadow = 7;
    const ass = buildCaptionAss([], 0, VERTICAL_LAYOUT, "keyword",
      { titleCard: { design, text: "not shown", durationSec: 2 } });
    expect(ass).toContain("\\1c&H66AA20&\\1a&H17&");
    expect(ass).toContain("\\bord2\\3c&H201810&");
    expect(ass).toContain("\\shad7");
    expect(ass).toContain("\\p1}m ");
    expect(ass).not.toContain("\\pos(1,1)");
    const cues = draftCuesFromAss(ass);
    expect(cues.map(cue => cue.text).join(" ")).toContain("今夜播客 · EP09");
    expect(cues.every(cue => cue.role === "Title" && !cue.text.startsWith("m "))).toBe(true);
    expect(cues.map(cue => cue.text).join("")).not.toContain("not shown");
  });

  it("keeps long labels inside the safe area and the two speaker tags on their own sides", () => {
    for (const item of BRAND_PRESETS) {
      const design = brandPreset(item.preset);
      design.safeMargin = 180;
      design.title.fontSize = 160;
      design.title.text = "播客WWW".repeat(24);
      design.title.x = 1;
      design.subtitle.x = 0;
      design.title.y = design.subtitle.y = 1;
      for (const [w, h] of [[1080, 1920], [1920, 1080]]) {
        const safe = design.safeMargin * w / 1080;
        const blocks = brandLayout(design, "", w, h);
        for (const block of blocks) {
          expect(block.x).toBeGreaterThanOrEqual(safe - 0.01);
          expect(block.y).toBeGreaterThanOrEqual(safe - 0.01);
          expect(block.x + block.boxWidth).toBeLessThanOrEqual(w - safe + 0.01);
          expect(block.y + block.boxHeight).toBeLessThanOrEqual(h - safe + 0.01);
          expect(block.lines.join("").replaceAll(" ", "")).toBe(block.line.text.replaceAll(" ", ""));
        }
        const [a, b] = blocks;
        expect(a.x + a.boxWidth <= b.x || b.x + b.boxWidth <= a.x ||
          a.y + a.boxHeight <= b.y || b.y + b.boxHeight <= a.y).toBe(true);
      }
    }
    const editorial = brandPreset("editorial-lower-third");
    expect(clearTitleMargin(editorial, "Studio visit", 1080, 1920, 560, 78)).toBeLessThan(560);
    editorial.subtitle.text = "";
    expect(brandLayout(editorial, "Studio visit")).toHaveLength(1);
  });
});
