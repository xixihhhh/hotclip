import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { isWebCaptionStyle } from "../shared/caption-templates";
import { bindRecipe, parseRecipe, RECIPE_ASSETS, RECIPE_LIMIT_BYTES, type RecipeSettings } from "./episode-recipes";
import { probeMedia } from "./probe";

export interface RecipeOptions {
  recipePath?: string;
  musicPath?: string;
  logoPath?: string;
  previewRecipe?: boolean;
}

/** Shared headless preflight. Neither previews nor missing bindings may start
 * ASR, reference analysis, model calls or a render. Asset names in JSON are
 * never used for filesystem access. */
export async function resolveClipRecipe(input: RecipeOptions, overrides: Pick<RecipeSettings,
  "vertical" | "clipLength" | "maxClips" | "captionStyle" | "titleCard" | "jumpCut"> = {}) {
  if (input.recipePath !== undefined && !input.recipePath.trim()) throw new Error("请选择有效的配方文件");
  if (!input.recipePath) {
    if (input.musicPath || input.logoPath || input.previewRecipe) throw new Error("请先指定 --recipe 配方文件");
    return { options: overrides, preview: undefined };
  }
  const path = resolve(input.recipePath);
  const file = await stat(path).catch(() => null);
  if (!file) throw new Error("找不到配方文件，请检查路径和读取权限");
  if (!file.isFile() || file.size > RECIPE_LIMIT_BYTES) throw new Error("请使用不超过 256 KB 的配方文件");
  const recipe = await readFile(path, "utf8").then(parseRecipe).catch(() => {
    throw new Error("配方无法读取，请检查文件格式和版本");
  });
  const settings = { ...recipe.settings };
  for (const key of ["vertical", "clipLength", "maxClips", "captionStyle", "titleCard", "jumpCut"] as const) {
    if (overrides[key] !== undefined) Object.assign(settings, { [key]: overrides[key] });
  }

  const paths = { music: input.musicPath, logo: input.logoPath };
  const valid = { music: "", logo: "" };
  const problems: string[] = [];
  for (const kind of RECIPE_ASSETS) {
    const selected = paths[kind]?.trim();
    if (!recipe.assets[kind] && !selected) continue;
    if (selected) {
      const local = resolve(selected);
      const info = await stat(local).catch(() => null);
      const media = info?.isFile() ? await probeMedia(local).catch(() => null) : null;
      if (kind === "music" ? media?.hasAudio : media?.hasVideo && /\.(png|jpe?g|webp)$/i.test(local)) {
        valid[kind] = local;
        continue;
      }
    }
    problems.push(kind === "music" ? "音乐缺失或不可用，请指定 --music / musicPath" : "Logo 缺失或不可用，请指定 --logo / logoPath");
  }
  if (problems.length && !input.previewRecipe) throw new Error(problems.join("\n"));
  if (valid.music) recipe.assets.music = true;
  if (valid.logo) recipe.assets.logo ??= { corner: "top-right", opacity: 0.85 };
  const { bgmPath, brand } = bindRecipe(recipe, valid.music, valid.logo);
  const warnings: string[] = [];
  if (isWebCaptionStyle(settings.captionStyle)) {
    warnings.push("动效模板需要桌面端。命令行将使用 keyword 字幕，可通过 --caption-style 或 captionStyle 调整。");
    settings.captionStyle = "keyword";
  }
  return {
    options: { ...settings, bgmPath, brand },
    preview: { name: recipe.name, settings, brand: recipe.brand, assets: recipe.assets, problems, warnings },
  };
}
