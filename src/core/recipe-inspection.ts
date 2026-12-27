import { RECIPE_LIMIT_BYTES, parseRecipe, shareRecipe, type Recipe } from "./episode-recipes";
import { recipeLibrary } from "./recipe-library";

export interface RecipeInspection {
  safeToShare: boolean;
  retained: string[];
  removed: string[];
  replaced: string[];
  recipe: Recipe;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Never echo arbitrary JSON keys: a product, a full filename or a token can be
// the property name. Only report known field names and paths in the output.
const knownPrivate = new Set([
  "localName", "id", "musicPath", "logoPath", "bgmPath", "source", "sourcePath", "sourceReference", "referencePath",
  "videoPath", "outDir", "path", "file", "filename", "fileName", "name", "music", "logo", "watermark", "label",
  "products", "sensitiveWords", "genreCustom", "genreId", "creatorProfileId", "briefFocus", "briefExclude", "aiCover",
  "publishCopy", "fullScan", "translate", "apiKey", "channel", "notes", "styleMetadata", "variants", "metadata",
]);

/** Accept a v1 file, one SavedRecipe, or the local render preferences. Reuse
 * the portable parser even for local snapshots, with no asset resolution. */
export function inspectRecipe(raw: string): RecipeInspection {
  if (raw.length > RECIPE_LIMIT_BYTES || new TextEncoder().encode(raw).length > RECIPE_LIMIT_BYTES) throw new Error("Invalid recipe");
  let input: unknown;
  try { input = JSON.parse(raw); } catch { throw new Error("Invalid recipe"); }
  if (!record(input)) throw new Error("Invalid recipe");
  const source = record(input.recipe) ? input.recipe : input;
  const settings = source.settings ?? source.localSettings ?? source;
  const brand = source.brand ?? {};
  const assets = { ...(record(source.assets) ? source.assets : {}) };
  if (!record(settings) || !record(brand) || (source.assets !== undefined && !record(source.assets))) throw new Error("Invalid recipe");
  // Early desktop data sometimes stored the binding but no anonymous slot.
  if (record(assets.music)) assets.music = true;
  if (typeof assets.logo === "string" && assets.logo.trim()) assets.logo = {};
  if (!assets.music && [input.musicPath, source.musicPath, settings.bgmPath].some((s) => typeof s === "string" && s.trim())) {
    assets.music = true;
  }
  if (!assets.logo && record(brand.watermark) && brand.watermark.path) assets.logo = {
    corner: brand.watermark.corner, opacity: brand.watermark.opacity,
  };
  if (!assets.logo && typeof input.logoPath === "string" && input.logoPath.trim()) assets.logo = {};
  const recipe = shareRecipe(parseRecipe(JSON.stringify({
    format: source.format === undefined ? "hotclip-episode" : source.format,
    version: source.version === undefined ? 1 : source.version,
    name: "HotClip style", settings, brand, assets,
  })));
  // The only public labels are constants shipped with the app. Never pass
  // through even a harmless-looking private channel name.
  const official = recipeLibrary.find((entry) => entry.recipe.name === source.name);
  if (official) recipe.name = official.recipe.name;

  const retained = new Set<string>(), removed = new Set<string>(), replaced = new Set<string>();
  const compare = (before: Record<string, unknown>, after: Record<string, unknown>, prefix: string) => {
    for (const [key, value] of Object.entries(before)) {
      if (!Object.hasOwn(after, key)) {
        const path = prefix + (knownPrivate.has(key) ? key : "[other]");
        removed.add(path);
        if (key === "watermark" && record(value) && Object.hasOwn(value, "path")) removed.add(path + ".path");
        continue;
      }
      const path = prefix + key;
      const next = after[key];
      if (record(next) && record(value)) compare(value, next, path + ".");
      else if (next === value) retained.add(path);
      else {
        replaced.add(path);
        if (record(value)) compare(value, {}, path + ".");
      }
    }
    for (const key of Object.keys(after)) if (!Object.hasOwn(before, key)) replaced.add(prefix + key);
  };
  if (input !== source) {
    replaced.add("recipe");
    const { recipe: _recipe, localSettings, ...extra } = input;
    compare(extra, {}, "");
    if (record(localSettings)) compare(localSettings, {}, "localSettings.");
  }
  if (settings === source) {
    compare(settings, recipe.settings, "");
    replaced.add("settings");
  } else {
    compare(source, { ...recipe }, "");
    if (settings === source.localSettings) compare(settings, recipe.settings, "localSettings.");
  }
  return { safeToShare: !removed.size && !replaced.size, retained: [...retained].sort(),
    removed: [...removed].sort(), replaced: [...replaced].sort(), recipe };
}

export function formatRecipeInspection(report: RecipeInspection) {
  return [
    report.safeToShare ? "可直接分享" : "请分享脱敏后的配方",
    "处理方式  字段",
    ...report.retained.map((field) => "保留      " + field),
    ...report.removed.map((field) => "移除      " + field),
    ...report.replaced.map((field) => "替换      " + field + (field === "assets.music" ? " → 仅保留音乐槽位" : "")),
  ].join("\n") + "\n";
}
