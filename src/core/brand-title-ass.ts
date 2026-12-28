import { brandLayout, type PortableBrand } from "../shared/portable-brand";
import { hexToAssInline } from "./brand";

const num = (v: number) => Math.round(v * 100) / 100;
const alpha = (opacity: number) => Math.round(255 * (1 - opacity)).toString(16).padStart(2, "0").toUpperCase();

/** ASS drawing coordinates are integers. Use four cubic curves to round a rectangle. */
export function roundedPlate(width: number, height: number, radius: number): string {
  const w = Math.round(width), h = Math.round(height);
  const r = Math.min(Math.round(radius), Math.floor(Math.min(w, h) / 2));
  if (!r) return ["m 0 0 l", w, 0, w, h, 0, h, 0, 0].join(" ");
  const k = Math.round(r * 0.552285);
  return [
    "m", r, 0, "l", w-r, 0, "b", w-r+k, 0, w, r-k, w, r,
    "l", w, h-r, "b", w, h-r+k, w-r+k, h, w-r, h,
    "l", r, h, "b", r-k, h, 0, h-r+k, 0, h-r,
    "l", 0, r, "b", 0, r-k, r-k, 0, r, 0,
  ].join(" ");
}

export function brandTitleEvents(design: PortableBrand, title: string, w: number, h: number, end: string) {
  const events: string[] = [];
  const timing = "0:00:00.00," + end;
  const pos = (x: number, y: number) => "\\pos(" + num(x) + "," + num(y) + ")";
  for (const block of brandLayout(design, title.replace(/[\p{Cc}\u2028\u2029]/gu, " "), w, h)) {
    const { line, lines, size, x, y, boxWidth, boxHeight, lineHeight, radius, scale } = block;
    if (line.backgroundOpacity) {
      const tags = "\\an7" + pos(x, y) + "\\bord0\\shad0\\1c" + hexToAssInline(line.backgroundColor)
        + "\\1a&H" + alpha(line.backgroundOpacity) + "&\\p1";
      events.push("Dialogue: 1," + timing + ",BrandPlate,,0,0,0,,{" + tags + "}" + roundedPlate(boxWidth, boxHeight, radius));
    }
    // Canvas strokes straddle the outline. ASS bord measures the visible outer half.
    const textTags = "\\an5\\q2\\fs" + num(size) + "\\1c" + hexToAssInline(line.color)
      + "\\bord" + num(line.strokeWidth * scale / 2) + "\\3c" + hexToAssInline(line.strokeColor)
      + "\\shad" + num(line.shadow * scale) + "\\4c" + hexToAssInline(line.shadowColor) + "\\alpha&H00&";
    lines.forEach((row, index) => {
      const anchor = pos(x + boxWidth / 2, y + boxHeight / 2 + (index - (lines.length - 1) / 2) * lineHeight);
      // Backslash sequences and braces must remain inert even in hand-written files.
      const text = row.replaceAll("\\", "＼").replaceAll("{", "｛").replaceAll("}", "｝");
      events.push("Dialogue: 2," + timing + ",Title,,0,0,0,,{" + textTags + anchor + "}" + text);
    });
  }
  return events;
}
