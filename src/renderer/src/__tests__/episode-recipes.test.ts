import { expect, it, vi } from "vitest";
import { bindRecipeAsset, missingRecipeAssets, makeRecipe, parseRecipe, recipeSettings, shareRecipe } from "../stores/episode-recipes";
import { RENDER_PREF_DEFAULTS } from "../stores/render-prefs-store";
import { snapshotOf } from "../stores/scheme-store";
import { buildRenderToggles } from "../components/workbench/export-options";

const prefs = { ...RENDER_PREF_DEFAULTS, bgmPath: "/private/show-a/upbeat.mp3", outDir: "/private/renders", captionStyle: "minimal" as const,
  gameCameraEnabled: true, maxClips: 2, briefFocus: "final score", genreId: "gaming", episode: { opening: 3, body: 12, ending: 4 } };
const brand = { highlightColor: "#FF0000", titleStyle: "brandPlate" as const, watermark: { path: "C:\\channel\\mark.png", corner: "top-left" as const, opacity: 0.6 } };

it("restores the complete column after a different column was active", () => {
  const saved = makeRecipe("比赛夜", prefs, brand);
  const changed = { ...RENDER_PREF_DEFAULTS, bgmPath: "slow.mp3", outDir: "current-out", maxClips: 9 };
  const restored = recipeSettings(saved);
  const nextPrefs = { ...changed, ...restored.prefs };
  const opts = buildRenderToggles({ prefs: nextPrefs, brandState: { activeId: "red", presets: [{ id: "red", name: "show", style: restored.brand }] },
    config: { baseUrl: "local", model: "m", apiKey: "" }, transcript: null, diarize: false, atlasReady: false });
  expect(opts).toMatchObject({ captionStyle: "minimal", brand, bgmPath: prefs.bgmPath, gameCamera: prefs.cameraRegion, outDir: "current-out" });
  expect(nextPrefs).toMatchObject({ maxClips: 2, genreId: "gaming", briefFocus: "final score", episode: prefs.episode });
  expect(snapshotOf(prefs)).not.toHaveProperty("episode");
});

it("exports anonymous asset slots, rebinds on a second machine, and rejects unsupported formats", async () => {
  const saved = makeRecipe("A", prefs, brand);
  const raw = JSON.stringify(saved.recipe);
  for (const secret of ["/private", "C:", "outDir", "apiKey", "bgmPath"]) expect(raw).not.toContain(secret);
  const portable = parseRecipe(raw);
  expect(portable.assets).toEqual({ music: true, logo: { corner: "top-left", opacity: 0.6 } });
  for (const secret of ["upbeat.mp3", "mark.png", "final score", "genreId", "sensitiveWords"]) expect(raw).not.toContain(secret);
  const api = { probeMedia: vi.fn(), selectAudio: vi.fn(async () => "/new/bg.mp3"), selectImage: vi.fn(async () => "/new/logo.png") };
  const fresh = { ...saved, recipe: portable, musicPath: "", logoPath: "" };
  expect(await missingRecipeAssets(fresh, api)).toEqual(["music", "logo"]);
  const music = await bindRecipeAsset(fresh, "music", api);
  expect(music!.musicPath).toBe("/new/bg.mp3");
  expect(api.selectImage).not.toHaveBeenCalled();
  expect(await bindRecipeAsset(music!, "logo", { ...api, selectImage: async () => null })).toBeNull();
  expect(await missingRecipeAssets(music!, api)).toEqual(["logo"]);
  const bound = await bindRecipeAsset(music!, "logo", api);
  expect(recipeSettings(bound!)).toMatchObject({ prefs: { bgmPath: "/new/bg.mp3" }, brand: { watermark: { path: "/new/logo.png" } } });
  expect(await missingRecipeAssets(bound!, api)).toEqual([]);
  expect(await missingRecipeAssets(bound!, { probeMedia: async (path) => {
    if (path.endsWith(".mp3")) throw new Error("missing");
  } })).toEqual(["music"]);
  expect(api.selectAudio).toHaveBeenCalledTimes(1);
  expect(() => parseRecipe('{"version":2}')).toThrow();
  expect(() => parseRecipe(JSON.stringify({ ...portable, settings: { ...portable.settings, episode: { opening: -2 } } }))).toThrow();
});

it("keeps private author preferences local and cannot resurrect old bindings on import", () => {
  const saved = makeRecipe("Private project", {
    ...prefs, products: ["private product"], sensitiveWords: ["private terms"], genreCustom: "private rubric",
    creatorProfileId: "private-id", briefExclude: "private exclusions", fullScan: true,
    aiCover: "premium", translate: true, publishCopy: true, variants: 3,
  }, brand);
  const publicFile = JSON.stringify(shareRecipe(saved.recipe));
  expect(JSON.stringify(saved.recipe)).toBe(publicFile);
  for (const key of ["Private project", "private", "genreCustom", "briefExclude", "briefFocus", "creatorProfileId",
    "products", "sensitiveWords", "fullScan", "aiCover", "publishCopy", "translate", "variants", "upbeat.mp3", "mark.png"]) {
    expect(publicFile).not.toContain(key);
  }
  expect(recipeSettings(saved).prefs.genreCustom).toBe("private rubric");
  const imported = parseRecipe(publicFile);
  expect(() => recipeSettings({ id: "new", recipe: imported, musicPath: "", logoPath: "" })).toThrow(/music, logo/);
  const clean = recipeSettings({ id: "another", recipe: { ...imported, assets: {} }, musicPath: "old.mp3", logoPath: "old.png" });
  expect(clean.prefs.bgmPath).toBe("");
  expect(clean.brand.watermark).toBeUndefined();
});
