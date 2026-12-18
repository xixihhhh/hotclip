/**
 * Payload builder for web-rendered caption overlays: turns timed words into
 * the JSON contract the HTML templates consume. Line breaking and keyword
 * fusion reuse the proven ASS pipeline logic, so web captions and libass
 * captions break identically. Pure — the Electron renderer lives in main/.
 */
import { groupWordsIntoLines, mergeKeywordWords, CAPTION_HOLD_MAX_SEC, planReadableCaptions, type CaptionReadabilityOptions, type AssLayout } from "../subtitle";
import { isValidHex, lightenHex, DEFAULT_HIGHLIGHT_HEX } from "../brand";
import type { TranscriptWord } from "../../shared/api-types";
import type { ColorRenderPlan } from "../color";
import type { VideoEncoder } from "../video-encoder";
import {
  WEB_CAPTION_STYLE_IDS,
  WEB_CAPTION_TEMPLATES,
  isWebCaptionStyle,
  getWebCaptionTemplate,
  type WebCaptionStyle,
  type WebCaptionTemplateMeta,
} from "../../shared/caption-templates";

export {
  WEB_CAPTION_STYLE_IDS,
  WEB_CAPTION_TEMPLATES,
  isWebCaptionStyle,
  getWebCaptionTemplate,
  type WebCaptionStyle,
  type WebCaptionTemplateMeta,
};

/**
 * Overlay renderer contract. The implementation lives in the Electron main
 * process (it needs a BrowserWindow); core code takes it via injection so the
 * export pipeline stays free of electron imports.
 */
export type OverlayRenderFn = (
  basePath: string,
  outPath: string,
  payload: OverlayPayload,
  durationSec: number,
  template: string,
  options?: OverlayOutputOptions
) => Promise<void>;

/** Output-only render metadata needed after the base clip is already assembled. */
export interface OverlayOutputOptions {
  signal?: AbortSignal;
  /** Restate BT.709 on overlay re-encodes of a tone-mapped base clip. */
  color?: ColorRenderPlan;
  /** Global stream indices selected from the already-rendered base clip. */
  videoStreamIndex?: number;
  audioStreamIndex?: number;
  /** Optional pre-probed H.264 encoder; hardware failures fall back to libx264. */
  encoder?: VideoEncoder;
  /** Quality CRF (default 19); mapped onto VideoToolbox / NVENC / QSV / x264. */
  crf?: number;
  /** Software fallback preset (default "veryfast"). */
  preset?: string;
}

export interface OverlayWord {
  text: string;
  startMs: number;
  endMs: number;
  /** True when the word is one of the clip's emphasis keywords. */
  keyword: boolean;
  /** Diarization speaker id (0-based); absent when not diarized. */
  speaker?: number;
}

export interface OverlayLine {
  startMs: number;
  endMs: number;
  words: OverlayWord[];
  /** Optional secondary translation text aligned with this line (bilingual templates). */
  translation?: string;
}

export interface OverlayPayload {
  width: number;
  height: number;
  /** Caption line center, as a fraction of frame height from the top. */
  baselineFrac: number;
  /** Base font size in CSS pixels (frame pixels — the window is 1:1). */
  fontSize: number;
  /** 关键词渐变的起始色(品牌高亮色);缺省火焰橙。 */
  highlightColor: string;
  /** 渐变第二停靠色(高亮色向白提亮),模板直接用。 */
  highlightColor2: string;
  /** Optional clip title for headline/lower-third/quote templates. */
  title?: string;
  /** Optional opening hook line for top-banner templates. */
  hook?: string;
  /** Optional total clip duration in ms for progress-bar templates. */
  durationMs?: number;
  /** Optional badge label override (e.g. LIVE / STEP / GG). */
  label?: string;
  lines: OverlayLine[];
}

/** Lines end when the next one starts; the last line gets a short linger. */
const LINE_LINGER_MS = 350;

function pickTranslationForRange(
  translations: Array<{ startSec: number; endSec: number; text: string }> | undefined,
  startSec: number,
  endSec: number
): string | undefined {
  if (!translations || translations.length === 0) return undefined;
  let bestText = "";
  let bestOverlap = 0;
  for (const tr of translations) {
    const overlap = Math.min(endSec, tr.endSec) - Math.max(startSec, tr.startSec);
    if (overlap > bestOverlap && tr.text.trim()) {
      bestOverlap = overlap;
      bestText = tr.text.trim();
    }
  }
  return bestText || undefined;
}

export function buildOverlayPayload(
  words: TranscriptWord[],
  layout: AssLayout,
  options: CaptionReadabilityOptions & {
    keywords?: string[];
    forcedBreaks?: number[];
    highlightHex?: string;
    title?: string;
    hook?: string;
    durationSec?: number;
    label?: string;
    translations?: Array<{ startSec: number; endSec: number; text: string }>;
  } = {}
): OverlayPayload {
  const fused = mergeKeywordWords(words, options.keywords ?? []);
  const keywordSet = new Set(
    (options.keywords ?? []).map((k) => k.toLowerCase()).filter(Boolean)
  );
  const planned = options.readability ? planReadableCaptions(fused, layout.maxLineUnits, options.forcedBreaks, options.endSec) : undefined;
  const grouped = planned ? planned.map((line) => line.words) : groupWordsIntoLines(fused, layout.maxLineUnits, options.forcedBreaks).filter(
    (l) => l.length > 0
  );

  const lines: OverlayLine[] = grouped.map((lineWords, i) => {
    const next = grouped[i + 1];
    const start = lineWords[0].startSec;
    const lastEnd = lineWords[lineWords.length - 1].endSec;
    // Hold each line until the next begins (anti-flicker), capped so a real
    // pause still clears it; the last line gets a short linger.
    const end = next
      ? Math.min(next[0].startSec, lastEnd + CAPTION_HOLD_MAX_SEC)
      : lastEnd + LINE_LINGER_MS / 1000;
    const lineEndSec = planned?.[i].endSec ?? Math.max(end, lastEnd);
    const translation = pickTranslationForRange(options.translations, start, lineEndSec);
    return {
      startMs: Math.round(start * 1000),
      endMs: Math.round(lineEndSec * 1000),
      ...(translation ? { translation } : {}),
      words: lineWords.map((w) => ({
        text: w.text,
        startMs: Math.round(w.startSec * 1000),
        endMs: Math.round(w.endSec * 1000),
        keyword: keywordSet.has(w.text.toLowerCase()),
        speaker: w.speaker,
      })),
    };
  });

  // marginV is measured from the frame bottom to the caption baseline
  const baselineFrac = (layout.playResY - layout.marginV) / layout.playResY;
  const highlightColor = isValidHex(options.highlightHex) ? options.highlightHex : DEFAULT_HIGHLIGHT_HEX;
  const durationSec = options.durationSec ?? options.endSec;
  return {
    width: layout.playResX,
    height: layout.playResY,
    baselineFrac,
    fontSize: layout.fontSize,
    highlightColor,
    highlightColor2: lightenHex(highlightColor, 0.55),
    ...(options.title?.trim() ? { title: options.title.trim() } : {}),
    ...(options.hook?.trim() ? { hook: options.hook.trim() } : {}),
    ...(durationSec !== undefined && Number.isFinite(durationSec) && durationSec > 0
      ? { durationMs: Math.round(durationSec * 1000) }
      : {}),
    ...(options.label?.trim() ? { label: options.label.trim() } : {}),
    lines,
  };
}
