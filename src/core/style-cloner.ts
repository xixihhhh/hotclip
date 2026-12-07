/**
 * AI Style Cloner: distill a reference video's measured audiovisual DNA
 * (pacing, speech rate, cut cadence, EBU R128 loudness, dominant accent hue,
 * and aspect ratio) into a portable `.hotclip.json` Show Recipe.
 *
 * `cloneStyleRecipeFromSignals` is pure & deterministic; `cloneStyleFromReferenceVideo`
 * probes local media via `analyzeReferenceVideo`, `probeMedia`, and bundled FFmpeg.
 */
import { execFile } from "child_process";
import { basename, extname } from "path";
import { promisify } from "util";
import type { CaptionStyleChoice, ClipLength, GlossaryEntry, TitleStyle } from "../shared/api-types";
import { DEFAULT_HIGHLIGHT_HEX, isValidHex } from "../shared/brand-style";
import type { EpisodeStructure } from "../shared/episode-structure";
import { resolveFfmpegPath } from "./binaries";
import { analyzeReferenceVideo } from "./pipeline";
import { probeMedia } from "./probe";

const execFileAsync = promisify(execFile);

export interface StyleCloneSignals {
  /** Recipe display name (optional; defaults to a derived label from `sourceReference`). */
  name?: string;
  /** Source file path or identifier stored in `styleMetadata.sourceReference`. */
  sourceReference: string;
  /** Reference duration in seconds. */
  durationSec: number;
  /** Measured speech rate (chars/s for zh, words/s for en). */
  speechRate: number;
  /** Average sentence length in chars/words (optional). */
  avgSentenceLen?: number;
  /** Shot cuts per minute, or null if unavailable. */
  cutsPerMin: number | null;
  /** Opening hook transcript line (optional). */
  hookLine?: string;
  /** Whether the reference transcript is Chinese (affects speech-rate thresholds). */
  zh?: boolean;
  /** Integrated loudness in LUFS measured via FFmpeg `ebur128`, or null if unavailable. */
  measuredLufs: number | null;
  /** Dominant vibrant accent color in `#RRGGBB` (optional; falls back to HotClip orange). */
  dominantHex?: string | null;
  /** Source frame dimensions for vertical/landscape detection. */
  width?: number;
  height?: number;
}

export interface StyleCloneMetadata {
  sourceReference: string;
  measuredLufs: number | null;
  cutsPerMin: number | null;
  speechRate: number;
  dominantHex: string;
  aspectRatio: string;
  durationSec: number;
}

export interface ClonedStyleRecipe {
  format: "hotclip-episode";
  version: 1;
  name: string;
  settings: {
    captionStyle: CaptionStyleChoice;
    vertical: boolean;
    clipLength: ClipLength;
    maxClips: number;
    episode: EpisodeStructure;
    jumpCut: boolean;
    autoZoom: boolean;
    normalizeLoudness: boolean;
    titleCard: boolean;
    openingHook: boolean;
    cleanFillers: boolean;
    sfx: boolean;
  };
  brand: {
    highlightColor: string;
    titleStyle: TitleStyle;
    fontScale?: number;
    captionPosition?: "low" | "standard" | "high";
  };
  assets: Record<string, never>;
  styleMetadata: StyleCloneMetadata;
}

export interface CloneStyleFromVideoOptions {
  modelsRoot: string;
  cacheDir: string;
  evidenceCacheDir?: string;
  glossary?: GlossaryEntry[];
  name?: string;
  signal?: AbortSignal;
  /** Optional dependency hooks for deterministic testing. */
  analyzeReference?: typeof analyzeReferenceVideo;
  probeMediaFn?: typeof probeMedia;
  probeLoudness?: (videoPath: string, signal?: AbortSignal) => Promise<number | null>;
  probeDominantHex?: (videoPath: string, durationSec: number, signal?: AbortSignal) => Promise<string>;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function deriveRecipeName(sourceReference: string, explicitName?: string): string {
  const custom = explicitName?.trim();
  if (custom) return custom.slice(0, 80);
  const base = basename(sourceReference, extname(sourceReference))
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (base ? `${base} Style` : "Cloned Style").slice(0, 80);
}

function normalizeHexColor(hex?: string | null): string {
  if (!isValidHex(hex)) return DEFAULT_HIGHLIGHT_HEX;
  const cleaned = hex.trim().replace(/^#/, "").toUpperCase();
  return `#${cleaned}`;
}

function detectAspectRatio(width?: number, height?: number): { vertical: boolean; aspectRatio: string } {
  if (!width || !height || width <= 0 || height <= 0) {
    return { vertical: true, aspectRatio: "9:16" };
  }
  const ratio = width / height;
  const vertical = height >= width;
  if (Math.abs(ratio - 9 / 16) < 0.08) return { vertical: true, aspectRatio: "9:16" };
  if (Math.abs(ratio - 16 / 9) < 0.08) return { vertical: false, aspectRatio: "16:9" };
  if (Math.abs(ratio - 1) < 0.06) return { vertical: true, aspectRatio: "1:1" };
  if (Math.abs(ratio - 4 / 5) < 0.06) return { vertical: true, aspectRatio: "4:5" };
  if (Math.abs(ratio - 4 / 3) < 0.06) return { vertical: false, aspectRatio: "4:3" };
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const w = Math.round(width);
  const h = Math.round(height);
  const g = gcd(w, h) || 1;
  return { vertical, aspectRatio: `${Math.round(w / g)}:${Math.round(h / g)}` };
}

function pickClipLength(durationSec: number): ClipLength {
  if (!(durationSec > 0)) return "standard";
  if (durationSec <= 30) return "short";
  if (durationSec <= 75) return "standard";
  if (durationSec <= 180) return "long";
  return "extended";
}

function deriveEpisodeStructure(durationSec: number): EpisodeStructure {
  const safeTotal = clamp(Math.round(durationSec > 0 ? durationSec : 35), 10, 180);
  const opening = clamp(Math.round(safeTotal * 0.15), 2, 15);
  const ending = clamp(Math.round(safeTotal * 0.15), 2, 15);
  const body = clamp(safeTotal - opening - ending, 5, 180);
  return { opening, body, ending };
}

/**
 * Pure, deterministic mapping from measured reference signals to a valid
 * `hotclip-episode` v1 Show Recipe with `styleMetadata`.
 */
export function cloneStyleRecipeFromSignals(input: StyleCloneSignals): ClonedStyleRecipe {
  const durationSec = Number(Math.max(0, Number.isFinite(input.durationSec) ? input.durationSec : 0).toFixed(1));
  const speechRate = Number(Math.max(0, Number.isFinite(input.speechRate) ? input.speechRate : 0).toFixed(1));
  const cutsPerMin =
    input.cutsPerMin !== null && Number.isFinite(input.cutsPerMin) && input.cutsPerMin >= 0
      ? Number(input.cutsPerMin.toFixed(1))
      : null;
  const measuredLufs =
    input.measuredLufs !== null && Number.isFinite(input.measuredLufs)
      ? Number(input.measuredLufs.toFixed(1))
      : null;
  const dominantHex = normalizeHexColor(input.dominantHex);
  const { vertical, aspectRatio } = detectAspectRatio(input.width, input.height);

  const fastSpeechThreshold = input.zh ? 4.5 : 2.8;
  const mediumSpeechThreshold = input.zh ? 2.8 : 1.9;
  const highEnergyCuts = cutsPerMin !== null && cutsPerMin >= 18;
  const mediumEnergyCuts = cutsPerMin !== null && cutsPerMin >= 8;
  const fastSpeech = speechRate >= fastSpeechThreshold;
  const mediumSpeech = speechRate >= mediumSpeechThreshold;

  let captionStyle: CaptionStyleChoice;
  let jumpCut: boolean;
  let autoZoom: boolean;
  let sfx: boolean;
  let titleStyle: TitleStyle;

  if (highEnergyCuts || (fastSpeech && (cutsPerMin === null || cutsPerMin >= 12))) {
    captionStyle = "hormozi";
    jumpCut = true;
    autoZoom = vertical;
    sfx = true;
    titleStyle = "brandPlate";
  } else if (mediumEnergyCuts || mediumSpeech) {
    captionStyle = highEnergyCuts || (cutsPerMin !== null && cutsPerMin >= 12) ? "pop" : "keyword";
    jumpCut = true;
    autoZoom = false;
    sfx = false;
    titleStyle = "brandPlate";
  } else {
    captionStyle = "minimal";
    jumpCut = false;
    autoZoom = false;
    sfx = false;
    titleStyle = vertical ? "brandPlate" : "outline";
  }

  const clipLength = pickClipLength(durationSec);
  const maxClips = clipLength === "short" ? 5 : clipLength === "standard" ? 3 : 2;
  const normalizeLoudness = measuredLufs === null ? true : measuredLufs >= -20;

  return {
    format: "hotclip-episode",
    version: 1,
    name: deriveRecipeName(input.sourceReference, input.name),
    settings: {
      captionStyle,
      vertical,
      clipLength,
      maxClips,
      episode: deriveEpisodeStructure(durationSec),
      jumpCut,
      autoZoom,
      normalizeLoudness,
      titleCard: true,
      openingHook: Boolean(input.hookLine?.trim()) || captionStyle !== "minimal",
      cleanFillers: jumpCut,
      sfx,
    },
    brand: {
      highlightColor: dominantHex,
      titleStyle,
      captionPosition: vertical ? "standard" : "low",
    },
    assets: {},
    styleMetadata: {
      sourceReference: input.sourceReference,
      measuredLufs,
      cutsPerMin,
      speechRate,
      dominantHex,
      aspectRatio,
      durationSec,
    },
  };
}

/** Parse integrated loudness (LUFS) from FFmpeg `ebur128` stderr summary output. Pure. */
export function parseEbur128IntegratedLufs(stderr: string): number | null {
  const matches = [...stderr.matchAll(/\bI:\s*(-?\d+(?:\.\d+)?)\s*LUFS\b/gi)];
  if (matches.length === 0) return null;
  const last = Number(matches[matches.length - 1][1]);
  return Number.isFinite(last) && last > -70 && last <= 0 ? Number(last.toFixed(1)) : null;
}

/** Measure integrated loudness of a reference video via FFmpeg `ebur128` (fail-open). */
export async function probeReferenceLoudnessLufs(videoPath: string, signal?: AbortSignal): Promise<number | null> {
  try {
    const { stderr } = await execFileAsync(
      resolveFfmpegPath(),
      [
        "-hide_banner", "-nostats", "-v", "info",
        "-i", videoPath,
        "-vn",
        "-af", "ebur128=framelog=quiet",
        "-f", "null", "-",
      ],
      { maxBuffer: 4 * 1024 * 1024, signal, windowsHide: true }
    );
    return parseEbur128IntegratedLufs(stderr);
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const v = max;
  const s = max === 0 ? 0 : d / max;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  return { h, s, v };
}

function toHexByte(n: number): string {
  return clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0").toUpperCase();
}

/**
 * Extract the dominant vibrant accent hex color (`#RRGGBB`) from raw RGB24 pixel bytes.
 * Buckets saturated, mid-to-bright pixels into 12 hue sectors weighted by `s * v` so
 * dark backgrounds and white/gray surfaces do not wash out the brand accent. Pure.
 */
export function extractDominantAccentHex(rgbBytes: Uint8Array): string {
  if (rgbBytes.length < 3) return DEFAULT_HIGHLIGHT_HEX;
  const bins = Array.from({ length: 12 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i + 2 < rgbBytes.length; i += 3) {
    const r = rgbBytes[i];
    const g = rgbBytes[i + 1];
    const b = rgbBytes[i + 2];
    const { h, s, v } = rgbToHsv(r, g, b);
    if (v < 0.18 || s < 0.22 || (s < 0.15 && v > 0.85)) continue;
    const idx = Math.floor(((h % 360) + 360) % 360 / 30) % 12;
    const w = s * v;
    bins[idx].weight += w;
    bins[idx].r += r * w;
    bins[idx].g += g * w;
    bins[idx].b += b * w;
  }
  let best = bins[0];
  for (const bin of bins) {
    if (bin.weight > best.weight) best = bin;
  }
  if (best.weight <= 0) return DEFAULT_HIGHLIGHT_HEX;
  return `#${toHexByte(best.r / best.weight)}${toHexByte(best.g / best.weight)}${toHexByte(best.b / best.weight)}`;
}

/** Sample a handful of small RGB frames from the reference video to estimate dominant accent hue (fail-open). */
export async function probeDominantAccentHex(
  videoPath: string,
  durationSec: number,
  signal?: AbortSignal
): Promise<string> {
  const sampleFps = durationSec > 5 ? Math.max(0.05, Math.min(1, 5 / durationSec)) : 1;
  const runProbe = async (vf: string, frames: number): Promise<Uint8Array> => {
    const { stdout } = await execFileAsync(
      resolveFfmpegPath(),
      [
        "-hide_banner", "-nostats", "-v", "error",
        "-i", videoPath,
        "-an",
        "-vf", vf,
        "-frames:v", String(frames),
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
      ],
      { encoding: "buffer", maxBuffer: 2 * 1024 * 1024, signal, windowsHide: true }
    );
    return new Uint8Array(stdout as unknown as Buffer);
  };
  try {
    let bytes = await runProbe(`fps=${sampleFps.toFixed(4)},scale=32:32`, 6);
    if (bytes.length < 3) {
      bytes = await runProbe("scale=32:32", 1);
    }
    return extractDominantAccentHex(bytes);
  } catch (error) {
    if (signal?.aborted) throw error;
    return DEFAULT_HIGHLIGHT_HEX;
  }
}

/**
 * Analyze a reference video end-to-end (`analyzeReferenceVideo` + media dimensions +
 * FFmpeg `ebur128` loudness + dominant accent hue) and produce a `.hotclip.json` Show Recipe.
 */
export async function cloneStyleFromReferenceVideo(
  videoPath: string,
  opts: CloneStyleFromVideoOptions
): Promise<ClonedStyleRecipe> {
  opts.signal?.throwIfAborted();
  const analyzeFn = opts.analyzeReference ?? analyzeReferenceVideo;
  const probeFn = opts.probeMediaFn ?? probeMedia;
  const loudnessFn = opts.probeLoudness ?? probeReferenceLoudnessLufs;
  const hueFn = opts.probeDominantHex ?? probeDominantAccentHex;

  const [profile, media, measuredLufs] = await Promise.all([
    analyzeFn(videoPath, {
      modelsRoot: opts.modelsRoot,
      cacheDir: opts.cacheDir,
      evidenceCacheDir: opts.evidenceCacheDir,
      glossary: opts.glossary,
      signal: opts.signal,
    }),
    probeFn(videoPath).catch(() => null),
    loudnessFn(videoPath, opts.signal),
  ]);

  const durationSec = profile.durationSec > 0 ? profile.durationSec : (media?.durationSec ?? 0);
  const probeDurationSec = media?.durationSec && media.durationSec > 0 ? media.durationSec : durationSec;
  const dominantHex = media?.hasVideo === false ? DEFAULT_HIGHLIGHT_HEX : await hueFn(videoPath, probeDurationSec, opts.signal);

  return cloneStyleRecipeFromSignals({
    name: opts.name,
    sourceReference: videoPath,
    durationSec,
    speechRate: profile.speechRate,
    avgSentenceLen: profile.avgSentenceLen,
    cutsPerMin: profile.cutsPerMin,
    hookLine: profile.hookLine,
    zh: profile.zh,
    measuredLufs,
    dominantHex,
    width: media?.width,
    height: media?.height,
  });
}
