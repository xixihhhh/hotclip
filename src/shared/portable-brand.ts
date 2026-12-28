import hook from "../../resources/brand-styles/hook-banner.brand-style.json";
import editorial from "../../resources/brand-styles/editorial-lower-third.brand-style.json";
import podcast from "../../resources/brand-styles/podcast-speaker-tag.brand-style.json";
import promo from "../../resources/brand-styles/promo-highlight-pill.brand-style.json";

export const BRAND_PRESET_IDS = ["hook-banner", "editorial-lower-third", "podcast-speaker-tag", "promo-highlight-pill"] as const;
export type BrandPresetId = typeof BRAND_PRESET_IDS[number];
export interface BrandLine {
  text: string;
  align: "left" | "center" | "right";
  x: number;
  y: number;
  fontSize: number;
  color: string;
  strokeWidth: number;
  strokeColor: string;
  shadow: number;
  shadowColor: string;
  backgroundColor: string;
  backgroundOpacity: number;
  radius: number;
  paddingX: number;
  paddingY: number;
}

export interface PortableBrand {
  schema: "brand-style.v1";
  name: string;
  preset: BrandPresetId;
  safeMargin: number;
  title: BrandLine;
  subtitle: BrandLine;
}

export const BRAND_LIMIT = 16 * 1024;
function invalid(): never {
  throw new Error("请使用有效的 brand-style.v1 文件，检查主副标题、颜色和数值范围。");
}
function fields(value: unknown, required: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== required.length || !required.every(key => Object.hasOwn(value, key))) invalid();
  return value as Record<string, unknown>;
}
function range(value: unknown, max: number, min = 0) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max ||
      (max > 1 && !Number.isInteger(value))) invalid();
  return value;
}
function plain(value: unknown, max: number) {
  if (typeof value !== "string" || Array.from(value).length > max || /[\p{Cc}\p{Cs}\u2028\u2029]/u.test(value)) invalid();
  return value;
}
function color(value: unknown) {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) invalid();
  return value;
}
function readLine(value: unknown): BrandLine {
  const line = fields(value, Object.keys(hook.title));
  const { align } = line;
  if (align !== "left" && align !== "right" && align !== "center") invalid();
  return {
    text: plain(line.text, 120), align, x: range(line.x, 1), y: range(line.y, 1),
    fontSize: range(line.fontSize, 160, 16), color: color(line.color),
    strokeWidth: range(line.strokeWidth, 12), strokeColor: color(line.strokeColor),
    shadow: range(line.shadow, 16), shadowColor: color(line.shadowColor),
    backgroundColor: color(line.backgroundColor), backgroundOpacity: range(line.backgroundOpacity, 1),
    radius: range(line.radius, 100), paddingX: range(line.paddingX, 80), paddingY: range(line.paddingY, 80),
  };
}

/** Reconstruct only inert, bounded styling. Never resolve a path, expression or font from an import. */
export function readBrandStyle(value: unknown): PortableBrand {
  const v = fields(value, ["schema", "name", "preset", "safeMargin", "title", "subtitle"]);
  const preset = BRAND_PRESET_IDS.find(key => key === v.preset);
  if (v.schema !== "brand-style.v1" || !preset) invalid();
  const name = plain(v.name, 80);
  if (!name.trim()) invalid();
  return { schema: v.schema, name, preset, safeMargin: range(v.safeMargin, 200),
    title: readLine(v.title), subtitle: readLine(v.subtitle) };
}

export function parseBrandStyle(raw: string): PortableBrand {
  if (raw.length > BRAND_LIMIT || new TextEncoder().encode(raw).length > BRAND_LIMIT) invalid();
  try { return readBrandStyle(JSON.parse(raw.replace(/^\uFEFF/, ""))); } catch { return invalid(); }
}

export const BRAND_PRESETS = [hook, editorial, podcast, promo].map(readBrandStyle);

export function brandPreset(id: string): PortableBrand {
  const preset = BRAND_PRESETS.find(item => item.preset === id);
  if (!preset) invalid();
  return readBrandStyle(preset);
}

/** Use the exact same line breaking, outer boxes and safe margins in the desktop preview and libass.
 * Widths include extra headroom for fallback fonts and bold faces. */
function advance(ch: string) {
  if (/[WM@%&]/.test(ch)) return 1.05;
  if (/[ilI.,:!'| ]/.test(ch)) return 0.34;
  if (/[A-Z0-9]/.test(ch)) return 0.74;
  return ch.codePointAt(0)! < 128 ? 0.61 : 1.05;
}
function width(text: string) {
  return Array.from(text).reduce((sum, ch) => sum + advance(ch), 0);
}
function wrap(text: string, units: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/(\s+|[\u3000-\u9fff])/u).filter(Boolean)) {
    if (line && width(line + word) > units) { lines.push(line.trim()); line = ""; }
    for (const ch of word) {
      if (!line && !ch.trim()) continue;
      if (line && width(line) + advance(ch) > units) { lines.push(line.trim()); line = ""; }
      line += ch;
    }
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}
function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function brandLayout(style: PortableBrand, fallback: string, w = 1080, h = 1920) {
  const scale = w / 1080;
  const safe = Math.min(style.safeMargin * scale, h * 0.34);
  const gap = 12 * scale;
  const dual = style.subtitle.text.trim() && style.title.y === style.subtitle.y &&
    style.title.align === "left" && style.subtitle.align === "right";
  const available = dual ? (w - 2 * safe - gap) / 2 : w - 2 * safe;
  const maxHeight = (h - safe * 2 - gap) / (!dual && style.subtitle.text.trim() ? 2 : 1);
  const blocks = [style.title, style.subtitle].flatMap((line, i) => {
    const text = line.text.trim() || (i === 0 ? fallback.trim() : "");
    if (!text) return [];
    const effect = (line.strokeWidth + line.shadow + 3) * scale;
    const px = Math.min(line.paddingX * scale + effect, available * 0.26);
    const py = Math.min(line.paddingY * scale + effect, maxHeight * 0.25);
    const room = available - 2 * px;
    let size = Math.min(line.fontSize * scale, room / 1.1);
    let lines = wrap(text, room / size);
    while ((lines.length > 3 || lines.length * size * 1.17 + 2 * py > maxHeight) && size > 2) {
      size *= 0.94;
      lines = wrap(text, room / size);
    }
    const lineHeight = size * 1.17;
    const boxWidth = Math.min(available, Math.max(...lines.map(width)) * size + 2 * px);
    const boxHeight = lines.length * lineHeight + 2 * py;
    const anchor = line.align === "left" ? 0 : line.align === "right" ? 1 : 0.5;
    const x = clamp(line.x * w - anchor * boxWidth, dual && i ? w / 2 + gap / 2 : safe,
      (dual && !i ? w / 2 - gap / 2 : w - safe) - boxWidth);
    const y = clamp(line.y * h - boxHeight / 2, safe, h - safe - boxHeight);
    return [{ line, lines, x, y, boxWidth, boxHeight, size, lineHeight, scale,
      radius: Math.min(line.radius * scale, boxWidth / 2, boxHeight / 2) }];
  });
  if (blocks.length === 2 && !dual) {
    const [upper, lower] = blocks[0].y <= blocks[1].y ? blocks : [blocks[1], blocks[0]];
    if (upper.x < lower.x + lower.boxWidth && lower.x < upper.x + upper.boxWidth &&
        lower.y < upper.y + upper.boxHeight + gap) {
      lower.y = Math.min(upper.y + upper.boxHeight + gap, h - safe - lower.boxHeight);
      upper.y = Math.max(safe, lower.y - gap - upper.boxHeight);
    }
  }
  return blocks;
}

/** Fit captions below a lower third, or above it when the lower edge is already occupied. */
export function clearTitleMargin(design: PortableBrand, fallback: string, w: number, h: number,
  margin: number, font: number, translated = false) {
  const blocks = brandLayout(design, fallback, w, h);
  const gap = 18 * w / 1080;
  const safe = design.safeMargin * w / 1080;
  const bottom = h - margin, tail = translated ? font * 1.4 : 0;
  if (!blocks.some(b => bottom + gap + tail > b.y && bottom - font - gap < b.y + b.boxHeight)) return margin;
  const below = Math.max(...blocks.map(b => b.y + b.boxHeight)) + gap + font;
  const above = Math.min(...blocks.map(b => b.y)) - gap - tail;
  if (below + tail <= h - safe) return Math.round(h - below);
  if (above - font >= safe) return Math.round(h - above);
  return margin;
}
