import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { BRAND_LIMIT, BRAND_PRESETS, brandPreset, parseBrandStyle } from "../shared/portable-brand";

export async function loadBrandStyle(input: string) {
  if (BRAND_PRESETS.some(item => item.preset === input)) return brandPreset(input);
  try {
    const path = resolve(input);
    const info = await stat(path);
    if (!info.isFile() || info.size > BRAND_LIMIT) throw new Error();
    return parseBrandStyle(new TextDecoder("utf-8", { fatal: true }).decode(await readFile(path)));
  } catch {
    throw new Error("找不到可用的品牌标题。请选择内置样式或不超过 16 KB 的 brand-style.v1 文件。");
  }
}
