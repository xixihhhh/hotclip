import type { BrandStyle } from "../../../shared/api-types";
import { bindRecipe, createRecipe, parseRecipe, RECIPE_ASSETS, type Recipe, type RecipeAsset } from "../../../core/episode-recipes";
import { normalizeRenderPrefs, type RenderPrefs } from "./render-prefs-store";

export { parseRecipe, shareRecipe, RECIPE_ASSETS, RECIPE_LIMIT_BYTES, type Recipe, type RecipeAsset } from "../../../core/episode-recipes";

// Only .recipe may cross the sharing boundary. Keep the creator's name and
// personal settings local, alongside that recipe's explicit asset bindings.
export interface SavedRecipe {
  id: string;
  recipe: Recipe;
  localName?: string;
  localSettings?: Omit<RenderPrefs, "bgmPath" | "outDir">;
  musicPath: string;
  logoPath: string;
}

export function recipeName(item: SavedRecipe) { return item.localName || item.recipe.name; }
const KEY = "hotclip-episode-recipes-v1";
export const assetFilename = (value: string): string => value.split(/[\\/]/).pop()?.trim().slice(0, 200) || "";

export function makeRecipe(name: string, prefs: RenderPrefs, source?: BrandStyle): SavedRecipe {
  const { bgmPath, outDir: _outDir, ...localSettings } = normalizeRenderPrefs(prefs);
  const recipe = createRecipe(localSettings, source, !!bgmPath);
  return {
    id: crypto.randomUUID(), recipe, localName: name.trim().slice(0, 80), localSettings,
    musicPath: bgmPath, logoPath: recipe.assets.logo ? source?.watermark?.path ?? "" : "",
  };
}

export function loadRecipes(): SavedRecipe[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(list)) return [];
    return list.flatMap((entry) => {
      try {
        if (typeof entry?.id !== "string") return [];
        const recipe = parseRecipe(JSON.stringify(entry.recipe));
        const { bgmPath: _music, outDir: _output, ...local } = normalizeRenderPrefs(entry.localSettings ?? {});
        return [{ id: entry.id, recipe,
          localName: typeof entry.localName === "string" ? entry.localName : undefined,
          localSettings: entry.localSettings ? local : undefined,
          musicPath: typeof entry.musicPath === "string" ? entry.musicPath : "",
          logoPath: typeof entry.logoPath === "string" ? entry.logoPath : "" }];
      } catch { return []; }
    });
  } catch { return []; }
}
export function persistRecipes(list: SavedRecipe[]): void {
  localStorage.setItem(KEY, JSON.stringify(list));
}

type AssetApi = {
  probeMedia: (path: string) => Promise<unknown>;
  selectAudio: () => Promise<string | null>;
  selectImage: () => Promise<string | null>;
};

export function requiredAsset(saved: SavedRecipe, kind: RecipeAsset): boolean {
  return Boolean(saved.recipe.assets[kind]);
}

export function assetPath(saved: SavedRecipe, kind: RecipeAsset): string {
  return kind === "music" ? saved.musicPath : saved.logoPath;
}

async function probeAsset(path: string, kind: RecipeAsset, api: Pick<AssetApi, "probeMedia">) {
  const info = await api.probeMedia(path) as { hasVideo?: boolean; hasAudio?: boolean } | undefined;
  if (kind === "music" ? info?.hasAudio === false : info?.hasVideo === false) throw new Error("Invalid asset");
}

export async function missingRecipeAssets(saved: SavedRecipe, api: Pick<AssetApi, "probeMedia">): Promise<RecipeAsset[]> {
  const missing: RecipeAsset[] = [];
  for (const kind of RECIPE_ASSETS) {
    if (!requiredAsset(saved, kind)) continue;
    const path = assetPath(saved, kind);
    if (path) {
      try { await probeAsset(path, kind, api); continue; } catch { /* a moved file needs a new binding */ }
    }
    missing.push(kind);
  }
  return missing;
}

export async function bindRecipeAsset(saved: SavedRecipe, kind: RecipeAsset, api: AssetApi): Promise<SavedRecipe | null> {
  const path = await (kind === "music" ? api.selectAudio() : api.selectImage());
  if (!path) return null;
  await probeAsset(path, kind, api);
  return kind === "music" ? { ...saved, musicPath: path } : { ...saved, logoPath: path };
}

export function recipeSettings(saved: SavedRecipe) {
  const { recipe, musicPath, logoPath } = saved;
  const { settings, bgmPath, brand, missing } = bindRecipe(recipe, musicPath, logoPath);
  if (missing.length) throw new Error("Missing recipe assets: " + missing.join(", "));
  // A portable recipe replaces the previous layout. Do not leave e.g. a
  // facecam or the course companion enabled when switching to a weekly recap.
  return { prefs: { gameCameraEnabled: false, centerCrop: false, chapterLayout: false, alsoLandscape: false,
    ...saved.localSettings, ...settings, episode: settings.episode ?? null, bgmPath }, brand };
}
