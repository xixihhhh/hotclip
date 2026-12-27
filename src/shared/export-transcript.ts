import type { ExportOptions, RenderToggles } from "./api-types";

/** Sidecar captions and speech edits need the transcript even without burned captions. */
export function exportNeedsTranscript(options: Partial<RenderToggles>): boolean {
  return Boolean(
    options.captionsOnly || (options.captionStyle && options.captionStyle !== "none") || options.subtitleFile ||
    options.jumpCut || options.cleanFillers || options.cutRetakes || options.translate || options.muteTerms?.length
  );
}

/** Apply before any desktop preparation work, on both sides of IPC. */
export function safeCaptionExport(options: ExportOptions): ExportOptions {
  if (!options.captionsOnly) return options;
  return {
    ...options, captionStyle: options.captionStyle === "none" ? "keyword" : options.captionStyle,
    jumpCut: false, cleanFillers: false, cutRetakes: false, keepBreath: false, preciseAlign: false,
    coldOpen: false, flashForward: false, subtitleFile: true, reviewPage: true,
    translate: undefined, publishCopy: undefined, variants: undefined, aiCover: undefined,
    creatorProfileId: undefined,
  };
}
