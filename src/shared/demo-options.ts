import type { ExportOptions } from "./api-types";
import { sanitizeBrand } from "./brand-style";
import { brandPreset } from "./portable-brand";

/** Explicit allow-list. Personal AI, downloads, watermarks and music must not run with the included media. */
export function demoExportOptions(input: Partial<ExportOptions>): ExportOptions {
  const brand = sanitizeBrand({ ...input.brand, watermark: undefined }) ?? {};
  if (!brand.titleDesign && !brand.titleStyle) brand.titleDesign = brandPreset("hook-banner");
  return {
    transcript: input.transcript, captionsOnly: Boolean(input.captionsOnly), cutLocks: input.cutLocks,
    outDir: input.outDir, brand, speakerLabels: true, titleCard: true, subtitleFile: true,
    vertical: true, centerCrop: true, jumpCut: false, trimUi: false, captionStyle: "keyword",
    normalizeLoudness: true, reviewPage: true,
  };
}
