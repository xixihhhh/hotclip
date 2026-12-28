import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { resolveFfmpegPath, resolveFfprobePath } from "./binaries";
import { brandPreset } from "../shared/portable-brand";
import type { BrandStyle, CaptionStyleChoice } from "../shared/api-types";
import { readDemoMedia } from "./demo-media";
import { renderRecipeSelection } from "./pipeline";
import { SAMPLE_SOURCE_PATH } from "./sample-project";

export interface DemoOptions {
  outDir?: string;
  brand?: BrandStyle;
  captionStyle?: CaptionStyleChoice;
  captionsOnly?: boolean;
  clipsPath?: string;
  subtitlePath?: string;
  full?: boolean;
  fontsDir?: string;
  signal?: AbortSignal;
}

/** The working source is copied so that locked corrections still work after npx cache cleanup.
 * A revision only reads known filenames next to the explicitly supplied receipt. */
export async function exportDemo(options: DemoOptions = {}) {
  const { captionsOnly, clipsPath, subtitlePath, full, signal } = options;
  if (captionsOnly && !clipsPath) throw new Error("请用 --clips 选择第一次导出的 clips.json。");
  if ((!captionsOnly && (clipsPath || subtitlePath)) || (captionsOnly && full)) throw new Error("首次导出用 demo-export，校字时用 --captions-only 和 --clips。");
  const original = captionsOnly ? join(dirname(resolve(clipsPath!)), "source") : undefined;
  // Do this before creating an output folder, especially on script-disabled installs.
  resolveFfmpegPath();
  resolveFfprobePath();
  const pack = await readDemoMedia(original);
  signal?.throwIfAborted();
  const outDir = options.outDir ? resolve(options.outDir) : await mkdtemp(resolve(captionsOnly ? "hotclip-correction-" : "hotclip-demo-"));
  await mkdir(outDir, { recursive: true });
  if ((await readdir(outDir)).length) throw new Error("输出目录已有文件，请用 --out 选择空目录。");
  const source = original ?? join(outDir, "source");
  const video = join(source, SAMPLE_SOURCE_PATH);
  const srt = join(source, "source.srt");
  const correction = join(source, "corrected.srt");
  const selection = join(source, "selection.json");
  if (!captionsOnly) {
    await mkdir(source);
    const range = full ? { startSec: 0, endSec: 60 } : { startSec: 16.4, endSec: 40.6 };
    const files = {
      [SAMPLE_SOURCE_PATH]: pack.video, "source.srt": pack.subtitles, "sha256.json": pack.manifest,
      "corrected.srt": pack.subtitles.toString("utf8").replace("editting", "editing"),
      "selection.json": JSON.stringify([{ ...range, title: "The 3-second rule" }], null, 2) + "\n",
    };
    for (const [name, data] of Object.entries(files)) await writeFile(join(source, name), data, { flag: "wx" });
  }
  const result = await renderRecipeSelection(video, captionsOnly ? resolve(clipsPath!) : selection,
    captionsOnly ? (subtitlePath ? resolve(subtitlePath) : correction) : srt, {
      vertical: true, jumpCut: false, cleanFillers: false, titleCard: true, reviewPage: true, captionsOnly,
      outDir, fontsDir: options.fontsDir, signal, captionStyle: options.captionStyle,
      brand: options.brand ?? (captionsOnly ? undefined : { titleDesign: brandPreset("hook-banner") }),
    });
  if (!result.reviewDirectory || result.clips.length !== 1) throw new Error("审片包未生成，请检查输出目录后重试。");
  return { ...result, source: video, subtitles: srt, correction, receipt: join(outDir, "clips.json") };
}
