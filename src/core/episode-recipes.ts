/** The portable contract is deliberately independent of desktop storage,
 * filesystem access, model configuration and billing preferences. */
import type { BrandStyle, CaptionStyleChoice, ClipLength } from "../shared/api-types";
import { brandPreset } from "../shared/portable-brand";
import { sanitizeBrand } from "../shared/brand-style";
import { isCaptionStyleChoice } from "../shared/caption-templates";
import { isClipLength } from "../shared/detection-options";
import { episodeStructure, type EpisodeStructure } from "../shared/episode-structure";
import { normalizeCameraRegion, type CameraRegion } from "../shared/game-camera";

export const RECIPE_LIMIT_BYTES = 256 * 1024;
export const RECIPE_ASSETS = ["music", "logo"] as const;
export type RecipeAsset = typeof RECIPE_ASSETS[number];
const switches = ["vertical", "alsoLandscape", "chapterLayout", "centerCrop", "gameCameraEnabled", "titleCard", "openingHook", "autoZoom", "trimUi",
  "jumpCut", "keepBreath", "cleanFillers", "cutRetakes", "templateJitter", "speakerLabels"] as const;

export type RecipeSettings = Partial<Record<typeof switches[number], boolean>> & {
  cameraRegion?: CameraRegion;
  captionStyle?: CaptionStyleChoice;
  clipLength?: ClipLength;
  maxClips?: number;
  episode?: EpisodeStructure | null;
};

export interface Recipe {
  format: "hotclip-episode";
  version: 1;
  name: string;
  settings: RecipeSettings;
  brand: Omit<BrandStyle, "watermark">;
  assets: { music?: true; logo?: Omit<NonNullable<BrandStyle["watermark"]>, "path"> };
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function invalid(): never { throw new Error("Invalid recipe"); }

function settingsOf(input: Record<string, unknown>): RecipeSettings {
  const result: RecipeSettings = {};
  for (const key of switches) {
    const value = input[key];
    if (value === undefined) continue;
    if (typeof value !== "boolean") invalid();
    result[key] = value;
  }
  const { captionStyle, clipLength, maxClips, episode, cameraRegion } = input;
  if (captionStyle !== undefined) {
    if (typeof captionStyle !== "string" || !isCaptionStyleChoice(captionStyle)) invalid();
    result.captionStyle = captionStyle;
  }
  if (clipLength !== undefined) {
    if (!isClipLength(clipLength)) invalid();
    result.clipLength = clipLength;
  }
  if (maxClips !== undefined) {
    if (typeof maxClips !== "number" || !Number.isInteger(maxClips) || maxClips < 1 || maxClips > 12) invalid();
    result.maxClips = maxClips;
  }
  if (episode !== undefined) result.episode = episode === null ? null : (episodeStructure(episode) ?? invalid());
  if (cameraRegion !== undefined) result.cameraRegion = normalizeCameraRegion(cameraRegion) ?? invalid();
  if (!Object.keys(result).length) invalid();
  return result;
}

function portable(value: unknown): Recipe {
  if (!object(value) || value.format !== "hotclip-episode" || value.version !== 1 ||
      typeof value.name !== "string" || !value.name.trim() || !object(value.settings) ||
      !object(value.brand) || !object(value.assets)) invalid();
  const settings = settingsOf(value.settings);
  const brand = sanitizeBrand({
    highlightColor: value.brand.highlightColor, fontScale: value.brand.fontScale,
    captionPosition: value.brand.captionPosition, titleStyle: value.brand.titleStyle, titleDesign: value.brand.titleDesign,
  }) ?? {};
  for (const key of ["highlightColor", "fontScale", "captionPosition", "titleStyle", "titleDesign"] as const) {
    if (value.brand[key] !== undefined && brand[key] === undefined) invalid();
  }
  if (brand.titleDesign) settings.titleCard ??= true;
  // Legacy v1 asset names are requirements only. Never resolve a filename supplied
  // by the recipe, even when an identically named file exists on this machine.
  const assets: Recipe["assets"] = {};
  const { music, logo } = value.assets;
  if (music !== undefined) {
    if (music !== true && !(typeof music === "string" && music.trim())) invalid();
    assets.music = true;
  }
  if (logo !== undefined) {
    if (!object(logo) || (logo.name !== undefined && (typeof logo.name !== "string" || !logo.name.trim()))) invalid();
    const { corner, opacity } = sanitizeBrand({ watermark: { path: "logo", corner: logo.corner, opacity: logo.opacity } })!.watermark!;
    if (logo.corner !== undefined && logo.corner !== corner || logo.opacity !== undefined && logo.opacity !== opacity) invalid();
    assets.logo = { corner, opacity };
  }
  return {
    format: "hotclip-episode", version: 1,
    name: /[\\/:]/.test(value.name) ? "HotClip style" : value.name.trim().slice(0, 80),
    settings, brand, assets,
  };
}

export function parseRecipe(raw: string): Recipe {
  if (raw.length > RECIPE_LIMIT_BYTES || new TextEncoder().encode(raw).length > RECIPE_LIMIT_BYTES) invalid();
  try { return portable(JSON.parse(raw)); }
  catch { return invalid(); }
}

/** Rebuild even previously saved objects at the sharing boundary. Never export
 * the creator's private name, local bindings, source reference or extra keys. */
export function shareRecipe(recipe: Recipe): Recipe {
  const shared = portable({ ...recipe, name: "HotClip style" });
  const design = shared.brand.titleDesign;
  if (design) {
    // Custom names, people and copy belong only in an explicitly shared .brand-style.json.
    const preset = brandPreset(design.preset);
    design.name = preset.name;
    for (const key of ["title", "subtitle"] as const) {
      if (design[key].text !== preset[key].text) design[key].text = "";
    }
  }
  return shared;
}

export function createRecipe(settings: RecipeSettings, brand?: BrandStyle, needsMusic = false): Recipe {
  const watermark = sanitizeBrand(brand)?.watermark;
  return portable({
    format: "hotclip-episode", version: 1, name: "HotClip style", settings, brand: brand ?? {},
    assets: {
      ...(needsMusic ? { music: true } : {}),
      ...(watermark ? { logo: { corner: watermark.corner, opacity: watermark.opacity } } : {}),
    },
  });
}

export function bindRecipe(recipe: Recipe, musicPath = "", logoPath = "") {
  const logo = recipe.assets.logo;
  const missing = RECIPE_ASSETS.filter((kind) => recipe.assets[kind] && !(kind === "music" ? musicPath : logoPath));
  return {
    missing,
    settings: recipe.settings,
    bgmPath: recipe.assets.music ? musicPath : "",
    brand: sanitizeBrand({ ...recipe.brand, watermark: logo && logoPath ? { ...logo, path: logoPath } : undefined }) ?? {},
  };
}
