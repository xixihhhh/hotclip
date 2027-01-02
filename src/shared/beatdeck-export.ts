/**
 * HotClip → BeatDeck Motion Recipe Exporter (`beatdeck.recipe.v1`).
 *
 * Pure, deterministic, zero-I/O converter shared by Electron renderer, main process,
 * Headless CLI (`hotclip export-beatdeck`), and MCP (`export_beatdeck_recipe`).
 *
 * Turns HotClip word-timed transcripts (`transcript.json` / `edit.json`, respecting
 * Descript-style `excluded` cuts) and optional highlight ranges (`clips.json`) into a
 * valid, portable `beatdeck.recipe.v1` JSON recipe ready for BeatDeck validation and
 * local FFmpeg rendering — with zero local absolute paths leaked.
 */

import type { Transcript, TranscriptSegment, TranscriptWord } from "./api-types";
import type { SubtitleCue } from "./bilingual-subtitles";
import { tokenizeForWords } from "./edit-transcript";

export const BEATDECK_RECIPE_SCHEMA_VERSION = "beatdeck.recipe.v1" as const;

export const BEATDECK_ASPECT_RATIOS = ["16:9", "9:16", "1:1"] as const;
export type BeatDeckAspectRatio = (typeof BEATDECK_ASPECT_RATIOS)[number];

export const BEATDECK_NATIVE_TEMPLATES = [
  "kinetic-captions",
  "beat-flash",
  "apple-keynote",
  "data-chart",
  "before-after",
  "app-showcase",
  "metric-counter",
  "alpha-overlay",
] as const;
export type BeatDeckNativeTemplateId = (typeof BEATDECK_NATIVE_TEMPLATES)[number];

export const BEATDECK_TEMPLATE_CHOICES = [
  "kinetic-captions",
  "podcast-audiogram",
  "beat-flash",
  "apple-keynote",
  "data-chart",
  "before-after",
  "app-showcase",
  "metric-counter",
  "alpha-overlay",
] as const;
export type BeatDeckTemplateChoice = (typeof BEATDECK_TEMPLATE_CHOICES)[number];

export const BEATDECK_THEMES = [
  "slate-pro",
  "ivory-studio",
  "obsidian-mono",
  "vermilion-press",
] as const;
export type BeatDeckThemeId = (typeof BEATDECK_THEMES)[number];

export const BEATDECK_RESOLUTIONS = ["720p", "1080p", "4k"] as const;
export type BeatDeckResolution = (typeof BEATDECK_RESOLUTIONS)[number];

export interface BeatDeckSpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
}

export interface BeatDeckAudioConfig {
  mode: "synth" | "file" | "none";
  bpm?: number;
  style?: "punchy" | "editorial" | "minimal";
  path?: string;
}

export interface BeatDeckBeatSnapConfig {
  enabled: boolean;
  downbeatPriority: boolean;
  pulseStrength: number;
}

export interface BeatDeckRecipeScene {
  id: string;
  badge?: string;
  headline: string;
  subheadline?: string;
  accentValue?: string;
  durationWeight?: number;
  captions?: string[];
  bilingualSubtitle?: string;
  lowerThirdName?: string;
  lowerThirdRole?: string;
  lowerThirdTag?: string;
}

export interface BeatDeckRecipeV1 {
  schemaVersion: typeof BEATDECK_RECIPE_SCHEMA_VERSION;
  title: string;
  template: BeatDeckNativeTemplateId;
  aspectRatio: BeatDeckAspectRatio;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  transparent?: boolean;
  theme: BeatDeckThemeId;
  spring: BeatDeckSpringConfig;
  audio: BeatDeckAudioConfig;
  beatSnap: BeatDeckBeatSnapConfig;
  scenes: BeatDeckRecipeScene[];
}

export interface BeatDeckHighlightSegment {
  startSec: number;
  endSec: number;
}

export interface BeatDeckHighlightInput {
  id?: string;
  title?: string;
  hook?: string;
  score?: number;
  reason?: string;
  startSec?: number;
  endSec?: number;
  sourceStartSec?: number;
  sourceEndSec?: number;
  segments?: BeatDeckHighlightSegment[];
  sourcePieces?: BeatDeckHighlightSegment[];
}

export interface BeatDeckSceneTransition {
  index: number;
  sceneId: string;
  fromSceneId: string | null;
  atSec: number;
  durationSec: number;
  sourceStartSec: number;
  sourceEndSec: number;
  snappedBeatIndex: number;
  isDownbeat: boolean;
  transitionStyle: "downbeat-cut" | "spring-push" | "audiogram-crossfade";
  highlightTitle?: string;
  speaker?: string;
}

export interface BeatDeckExportOptions {
  /** Recipe title (defaults to first highlight title or derived headline). */
  title?: string;
  /** Output aspect ratio: 16:9, 9:16 (default), or 1:1. */
  aspectRatio?: BeatDeckAspectRatio;
  /** BeatDeck template or HotClip audiogram preset (default: kinetic-captions). */
  template?: BeatDeckTemplateChoice;
  /** Optional visual theme override. */
  theme?: BeatDeckThemeId;
  /** Output resolution tier (default: 1080p). */
  resolution?: BeatDeckResolution;
  /** Output frame rate 10..60 (default: 30). */
  fps?: number;
  /** Optional manual BPM override (60..200). Deterministic speech-paced BPM when omitted. */
  bpm?: number;
  /** Optional explicit highlight intervals (from HotClip clips.json / detect_highlights). */
  highlights?: BeatDeckHighlightInput[];
  /** Optional secondary language cues for aligned bilingual subtitles. */
  secondaryCues?: SubtitleCue[];
  /** Optional portable audio path (if omitted, uses self-contained synth beat track). */
  audioPath?: string;
  /** Audio track mode override (default: synth, or file when audioPath is set). */
  audioMode?: "synth" | "file" | "none";
  /** Maximum number of generated scenes (1..32, default: 12). */
  maxScenes?: number;
  /** Maximum word-card pills per scene (2..8, default: 8 to match BeatDeck kinetic grid). */
  maxWordsPerScene?: number;
  /** Optional speaker display names indexed by speaker id (e.g. ["Host", "Guest"]). */
  speakerNames?: string[];
}

export interface BeatDeckExportSummary {
  schemaVersion: typeof BEATDECK_RECIPE_SCHEMA_VERSION;
  requestedTemplate: BeatDeckTemplateChoice;
  resolvedTemplate: BeatDeckNativeTemplateId;
  aspectRatio: BeatDeckAspectRatio;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  bpm: number;
  sceneCount: number;
  highlightCount: number;
  wordCount: number;
  bilingualSceneCount: number;
  excludedWordsSkipped: number;
}

export interface BeatDeckExportResult {
  schemaVersion: typeof BEATDECK_RECIPE_SCHEMA_VERSION;
  recipe: BeatDeckRecipeV1;
  summary: BeatDeckExportSummary;
  transitions: BeatDeckSceneTransition[];
}

const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const SENTENCE_BREAK_RE = /[。！？!?；;…]+$/;
const CLAUSE_BREAK_RE = /[，,、：:—–-]+$/;
const STRIP_EDGE_PUNCT_RE = /^[\s"'“”‘’「」『』（）()【】[\]]+|[\s"'“”‘’「」『』（）()【】[\]，,。！？!?；;：:、…]+$/g;

interface NormalizedSegment {
  startSec: number;
  endSec: number;
  text: string;
  secondary?: string;
  speaker?: number;
  words: TranscriptWord[];
}

interface NormalizedHighlight {
  id: string;
  title: string;
  hook?: string;
  score?: number;
  ranges: BeatDeckHighlightSegment[];
}

interface SceneDraft {
  highlightIndex: number;
  highlightTitle?: string;
  highlightHook?: string;
  highlightScore?: number;
  startSec: number;
  endSec: number;
  text: string;
  secondary?: string;
  speaker?: number;
  words: TranscriptWord[];
}

export function isBeatDeckAspectRatio(value: unknown): value is BeatDeckAspectRatio {
  return typeof value === "string" && (BEATDECK_ASPECT_RATIOS as readonly string[]).includes(value);
}

export function isBeatDeckTemplateChoice(value: unknown): value is BeatDeckTemplateChoice {
  return typeof value === "string" && (BEATDECK_TEMPLATE_CHOICES as readonly string[]).includes(value);
}

export function isBeatDeckThemeId(value: unknown): value is BeatDeckThemeId {
  return typeof value === "string" && (BEATDECK_THEMES as readonly string[]).includes(value);
}

export function isBeatDeckResolution(value: unknown): value is BeatDeckResolution {
  return typeof value === "string" && (BEATDECK_RESOLUTIONS as readonly string[]).includes(value);
}

export function resolveBeatDeckDimensions(
  aspectRatio: BeatDeckAspectRatio,
  resolution: BeatDeckResolution = "1080p",
): { width: number; height: number } {
  if (aspectRatio === "9:16") {
    if (resolution === "4k") return { width: 2160, height: 3840 };
    if (resolution === "720p") return { width: 720, height: 1280 };
    return { width: 1080, height: 1920 };
  }
  if (aspectRatio === "1:1") {
    if (resolution === "4k") return { width: 2160, height: 2160 };
    if (resolution === "720p") return { width: 720, height: 720 };
    return { width: 1080, height: 1080 };
  }
  if (resolution === "4k") return { width: 3840, height: 2160 };
  if (resolution === "720p") return { width: 1280, height: 720 };
  return { width: 1920, height: 1080 };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function splitInlineBilingual(text: string): { primary: string; secondary?: string } {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length >= 2) {
    return {
      primary: lines[0],
      secondary: lines.slice(1).join(" "),
    };
  }
  return { primary: lines[0] ?? "" };
}

function synthesizeWordsFromText(text: string, startSec: number, endSec: number, speaker?: number): TranscriptWord[] {
  const tokens = tokenizeForWords(text);
  if (tokens.length === 0) return [];
  const dur = Math.max(0.05, endSec - startSec);
  const step = dur / tokens.length;
  return tokens.map((tok, i) => ({
    text: tok,
    startSec: round3(startSec + i * step),
    endSec: round3(i === tokens.length - 1 ? endSec : startSec + (i + 1) * step),
    ...(speaker !== undefined ? { speaker } : {}),
    timingSource: "estimated",
  }));
}

function joinWordsText(words: TranscriptWord[]): string {
  let out = "";
  for (const w of words) {
    const piece = w.text.trim();
    if (!piece) continue;
    if (!out) {
      out = piece;
      continue;
    }
    const prevChar = out[out.length - 1];
    const nextChar = piece[0];
    const prevIsCjk = CJK_CHAR_RE.test(prevChar);
    const nextIsCjk = CJK_CHAR_RE.test(nextChar);
    const nextIsPunct = /^[,.;:!?。，、；：！？）】』」%]/.test(piece);
    const prevIsOpen = /[([{"'“‘「『（【]$/.test(out);
    if (prevIsCjk && nextIsCjk) {
      out += piece;
    } else if (nextIsPunct || prevIsOpen) {
      out += piece;
    } else {
      out += ` ${piece}`;
    }
  }
  return out.trim();
}

function visualWeight(text: string): number {
  let w = 0;
  for (const ch of Array.from(text)) {
    w += CJK_CHAR_RE.test(ch) ? 2 : 1;
  }
  return w;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseWordListToSegments(words: TranscriptWord[]): NormalizedSegment[] {
  const valid = words
    .filter((w) => w && typeof w.text === "string" && w.text.trim().length > 0 && Number.isFinite(w.startSec) && Number.isFinite(w.endSec))
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  const segments: NormalizedSegment[] = [];
  let bucket: TranscriptWord[] = [];

  const flush = (): void => {
    if (bucket.length === 0) return;
    const text = joinWordsText(bucket);
    if (text) {
      const speakers = bucket.map((w) => w.speaker).filter((s): s is number => typeof s === "number");
      segments.push({
        startSec: bucket[0].startSec,
        endSec: Math.max(bucket[0].startSec + 0.05, bucket[bucket.length - 1].endSec),
        text,
        speaker: speakers[0],
        words: bucket,
      });
    }
    bucket = [];
  };

  for (const word of valid) {
    const prev = bucket[bucket.length - 1];
    const gap = prev ? word.startSec - prev.endSec : 0;
    const speakerChanged =
      prev !== undefined &&
      typeof prev.speaker === "number" &&
      typeof word.speaker === "number" &&
      prev.speaker !== word.speaker;
    const dur = prev ? word.endSec - bucket[0].startSec : 0;
    const prevEndsSentence = prev ? SENTENCE_BREAK_RE.test(prev.text.trim()) : false;

    if (bucket.length > 0 && (speakerChanged || gap >= 0.65 || prevEndsSentence || dur >= 5.5 || bucket.length >= 24)) {
      flush();
    }
    bucket.push(word);
  }
  flush();
  return segments;
}

function parseSrtOrVttTimestamp(raw: string): number | null {
  const m = /^(?:(\d{1,3}):)?([0-5]\d):([0-5]\d)[.,](\d{2,3})$/.exec(raw.trim());
  if (!m) return null;
  const hours = Number(m[1] ?? 0);
  const mins = Number(m[2]);
  const secs = Number(m[3]);
  const frac = m[4].length === 2 ? Number(m[4]) * 10 : Number(m[4]);
  return round3(hours * 3600 + mins * 60 + secs + frac / 1000);
}

function stripSubtitleMarkup(text: string): string {
  return text
    .replace(/\{\\[^}]*\}/g, "")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/<\d{2,}:[\d:.]+>/g, "")
    .trim();
}

function parseSrtOrVttSegments(raw: string): NormalizedSegment[] {
  const source = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  const blocks = source.split(/\n[\t ]*\n+/);
  const isVtt = /^WEBVTT(?:[\t ]|$)/.test(blocks[0]?.split("\n")[0] ?? "");
  if (isVtt) blocks.shift();

  const segments: NormalizedSegment[] = [];
  for (const block of blocks) {
    const lines = block.trim().split("\n");
    if (lines.length === 0) continue;
    if (isVtt && /^(?:NOTE(?:[\t ]|$)|STYLE\b|REGION\b)/.test(lines[0])) continue;
    const arrowIdx = lines.findIndex((line) => line.includes("-->"));
    if (arrowIdx < 0) continue;
    const timingMatch = /^(\S+)\s+-->\s+(\S+)/.exec(lines[arrowIdx].trim());
    if (!timingMatch) continue;
    const startSec = parseSrtOrVttTimestamp(timingMatch[1]);
    const endSec = parseSrtOrVttTimestamp(timingMatch[2]);
    if (startSec === null || endSec === null || endSec <= startSec) continue;
    const textLines = lines
      .slice(arrowIdx + 1)
      .map((line) => stripSubtitleMarkup(line))
      .filter(Boolean);
    if (textLines.length === 0) continue;
    const primary = textLines[0];
    const secondary = textLines.length >= 2 ? textLines.slice(1).join(" ") : undefined;
    segments.push({
      startSec,
      endSec,
      text: primary,
      secondary,
      words: synthesizeWordsFromText(primary, startSec, endSec),
    });
  }
  return segments.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
}

/**
 * Parse HotClip `transcript.json`, `edit.json`, timed word arrays, or SRT/VTT strings
 * into normalized active segments while tracking excluded (struck-through) word count.
 */
export function parseHotClipTranscriptInput(
  input: string | Transcript | TranscriptSegment[] | TranscriptWord[] | SubtitleCue[] | Record<string, unknown>,
): { segments: NormalizedSegment[]; excludedWordsSkipped: number; language: string } {
  let raw: unknown = input;
  let language = "auto";

  if (typeof input === "string") {
    const trimmed = input.replace(/^\uFEFF/, "").trim();
    if (!trimmed) {
      throw new Error("Transcript input is empty.");
    }
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      raw = JSON.parse(trimmed) as unknown;
    } else {
      return { segments: parseSrtOrVttSegments(trimmed), excludedWordsSkipped: 0, language };
    }
  }

  let excludedWordsSkipped = 0;

  if (isObjectRecord(raw) && typeof raw.language === "string" && raw.language.trim()) {
    language = raw.language.trim();
  }

  // Case 1: Transcript / edit.json with `segments` array
  const rawSegments =
    isObjectRecord(raw) && Array.isArray(raw.segments)
      ? raw.segments
      : Array.isArray(raw) && raw.some((item) => isObjectRecord(item) && Array.isArray(item.words))
        ? raw
        : null;

  if (rawSegments) {
    const segments: NormalizedSegment[] = [];
    for (const item of rawSegments) {
      if (!isObjectRecord(item)) continue;
      const startSec = Number(item.startSec);
      const endSec = Number(item.endSec);
      const rawText = typeof item.text === "string" ? item.text : "";
      const speaker = typeof item.speaker === "number" && Number.isFinite(item.speaker) ? item.speaker : undefined;
      const rawWords = Array.isArray(item.words) ? (item.words as TranscriptWord[]) : null;

      if (item.excluded === true) {
        excludedWordsSkipped += rawWords ? rawWords.length : Math.max(1, tokenizeForWords(rawText).length);
        continue;
      }

      if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) continue;

      if (rawWords && rawWords.length > 0) {
        const activeWords: TranscriptWord[] = [];
        for (const w of rawWords) {
          if (!w || typeof w.text !== "string" || !w.text.trim()) continue;
          if (w.excluded === true) {
            excludedWordsSkipped += 1;
            continue;
          }
          if (!Number.isFinite(w.startSec) || !Number.isFinite(w.endSec)) continue;
          activeWords.push({
            text: w.text.trim(),
            startSec: w.startSec,
            endSec: Math.max(w.startSec, w.endSec),
            ...(typeof w.speaker === "number" ? { speaker: w.speaker } : speaker !== undefined ? { speaker } : {}),
            ...(w.timingSource ? { timingSource: w.timingSource } : {}),
          });
        }
        if (activeWords.length === 0) continue;
        const hadExclusions = activeWords.length < rawWords.length;
        const split = splitInlineBilingual(rawText);
        const text = hadExclusions ? joinWordsText(activeWords) : split.primary || joinWordsText(activeWords);
        if (!text) continue;
        const secondary =
          typeof item.secondary === "string" && item.secondary.trim() ? item.secondary.trim() : split.secondary;
        segments.push({
          startSec: hadExclusions ? activeWords[0].startSec : startSec,
          endSec: hadExclusions ? Math.max(activeWords[0].startSec + 0.05, activeWords[activeWords.length - 1].endSec) : endSec,
          text,
          secondary,
          speaker,
          words: activeWords,
        });
      } else {
        const split = splitInlineBilingual(rawText);
        if (!split.primary) continue;
        const secondary =
          typeof item.secondary === "string" && item.secondary.trim() ? item.secondary.trim() : split.secondary;
        segments.push({
          startSec,
          endSec,
          text: split.primary,
          secondary,
          speaker,
          words: synthesizeWordsFromText(split.primary, startSec, endSec, speaker),
        });
      }
    }
    return {
      segments: segments.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec),
      excludedWordsSkipped,
      language,
    };
  }

  // Case 2: `{ words: [...] }` or flat timed array (words or cues)
  const rawList =
    isObjectRecord(raw) && Array.isArray(raw.words)
      ? raw.words
      : isObjectRecord(raw) && Array.isArray(raw.cues)
        ? raw.cues
        : Array.isArray(raw)
          ? raw
          : null;

  if (!rawList) {
    throw new Error("Unsupported transcript format. Provide HotClip transcript.json/edit.json, timed words JSON, or SRT/VTT.");
  }

  const hasLongSentences = rawList.some((item) => {
    if (!isObjectRecord(item) || typeof item.text !== "string") return false;
    if (typeof item.secondary === "string" && item.secondary.trim().length > 0) return true;
    const text = item.text.trim();
    if (text.includes("\n") || text.includes(" ")) return true;
    const cjkChars = Array.from(text).filter((ch) => CJK_CHAR_RE.test(ch)).length;
    return cjkChars >= 5;
  });

  if (hasLongSentences) {
    const segments: NormalizedSegment[] = [];
    for (const item of rawList) {
      if (!isObjectRecord(item)) continue;
      if (item.excluded === true) {
        excludedWordsSkipped += Math.max(1, tokenizeForWords(String(item.text ?? "")).length);
        continue;
      }
      const startSec = Number(item.startSec);
      const endSec = Number(item.endSec);
      const rawText = typeof item.text === "string" ? item.text : "";
      if (!rawText.trim() || !Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) continue;
      const split = splitInlineBilingual(rawText);
      const speaker = typeof item.speaker === "number" && Number.isFinite(item.speaker) ? item.speaker : undefined;
      const secondary =
        typeof item.secondary === "string" && item.secondary.trim() ? item.secondary.trim() : split.secondary;
      segments.push({
        startSec,
        endSec,
        text: split.primary,
        secondary,
        speaker,
        words: synthesizeWordsFromText(split.primary, startSec, endSec, speaker),
      });
    }
    return {
      segments: segments.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec),
      excludedWordsSkipped,
      language,
    };
  }

  // Flat word list
  const activeWords: TranscriptWord[] = [];
  for (const item of rawList) {
    if (!isObjectRecord(item)) continue;
    if (item.excluded === true) {
      excludedWordsSkipped += 1;
      continue;
    }
    const text = typeof item.text === "string" ? item.text.trim() : "";
    const startSec = Number(item.startSec);
    const endSec = Number(item.endSec);
    if (!text || !Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec < startSec) continue;
    activeWords.push({
      text,
      startSec,
      endSec: Math.max(startSec, endSec),
      ...(typeof item.speaker === "number" && Number.isFinite(item.speaker) ? { speaker: item.speaker } : {}),
    });
  }
  return {
    segments: parseWordListToSegments(activeWords),
    excludedWordsSkipped,
    language,
  };
}

/**
 * Parse HotClip `clips.json` or highlight candidate arrays into normalized intervals.
 */
export function parseHotClipHighlightsInput(input: unknown): BeatDeckHighlightInput[] {
  let raw: unknown = input;
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return [];
    raw = JSON.parse(trimmed) as unknown;
  }
  const list = Array.isArray(raw)
    ? raw
    : isObjectRecord(raw) && Array.isArray(raw.clips)
      ? raw.clips
      : isObjectRecord(raw) && Array.isArray(raw.highlights)
        ? raw.highlights
        : null;
  if (!list) return [];
  return list.filter((item): item is BeatDeckHighlightInput => isObjectRecord(item));
}

function normalizeHighlights(rawHighlights?: BeatDeckHighlightInput[]): NormalizedHighlight[] {
  if (!rawHighlights || rawHighlights.length === 0) return [];
  const out: NormalizedHighlight[] = [];
  for (let i = 0; i < rawHighlights.length; i += 1) {
    const h = rawHighlights[i];
    const id = typeof h.id === "string" && h.id.trim() ? h.id.trim() : `clip-${i + 1}`;
    const title = typeof h.title === "string" && h.title.trim() ? h.title.trim() : `Highlight ${i + 1}`;
    const hook = typeof h.hook === "string" && h.hook.trim() ? h.hook.trim() : undefined;
    const score = typeof h.score === "number" && Number.isFinite(h.score) ? h.score : undefined;

    const rawRanges =
      Array.isArray(h.sourcePieces) && h.sourcePieces.length > 0
        ? h.sourcePieces
        : Array.isArray(h.segments) && h.segments.length > 0
          ? h.segments
          : null;

    let ranges: BeatDeckHighlightSegment[] = [];
    if (rawRanges) {
      ranges = rawRanges
        .map((seg) => ({ startSec: Number(seg.startSec), endSec: Number(seg.endSec) }))
        .filter((seg) => Number.isFinite(seg.startSec) && Number.isFinite(seg.endSec) && seg.endSec > seg.startSec)
        .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
    } else {
      const startSec = Number(h.sourceStartSec ?? h.startSec);
      const endSec = Number(h.sourceEndSec ?? h.endSec);
      if (Number.isFinite(startSec) && Number.isFinite(endSec) && endSec > startSec) {
        ranges = [{ startSec, endSec }];
      }
    }
    if (ranges.length > 0) {
      out.push({ id, title, hook, score, ranges });
    }
  }
  return out;
}

function overlapSeconds(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

function sliceSegmentsByHighlight(
  segments: NormalizedSegment[],
  highlight: NormalizedHighlight,
): NormalizedSegment[] {
  const matched: NormalizedSegment[] = [];
  for (const range of highlight.ranges) {
    for (const seg of segments) {
      const ov = overlapSeconds(seg.startSec, seg.endSec, range.startSec, range.endSec);
      if (ov <= 0) continue;
      // Filter words falling inside or overlapping the highlight range
      const wordsInRange = seg.words.filter((w) => {
        const mid = (w.startSec + w.endSec) / 2;
        return mid >= range.startSec - 0.08 && mid <= range.endSec + 0.08;
      });
      if (wordsInRange.length > 0) {
        const fullMatch = wordsInRange.length === seg.words.length;
        const text = fullMatch ? seg.text : joinWordsText(wordsInRange);
        if (!text) continue;
        matched.push({
          startSec: Math.max(range.startSec, wordsInRange[0].startSec),
          endSec: Math.min(range.endSec, Math.max(wordsInRange[0].startSec + 0.05, wordsInRange[wordsInRange.length - 1].endSec)),
          text,
          secondary: seg.secondary,
          speaker: seg.speaker,
          words: wordsInRange,
        });
      } else if (ov >= Math.min(0.25, (seg.endSec - seg.startSec) * 0.4)) {
        matched.push({
          ...seg,
          startSec: Math.max(range.startSec, seg.startSec),
          endSec: Math.min(range.endSec, seg.endSec),
        });
      }
    }
  }
  return matched;
}

/**
 * Group timed tokens into crisp 1..maxCards kinetic caption pills without losing words.
 * CJK character tokens are clustered into natural 2-4 char beats; Latin words stay intact.
 */
function buildWordCards(words: TranscriptWord[], fallbackText: string, maxCards: number): string[] {
  const sourceWords =
    words.length > 0
      ? words
      : tokenizeForWords(fallbackText).map((text, idx) => ({
          text,
          startSec: idx * 0.25,
          endSec: (idx + 1) * 0.25,
        }));

  // First pass: merge single-character CJK runs into readable 2-4 character phrases
  // while respecting natural speech pauses (>= 160ms) and clause punctuation.
  const units: string[] = [];
  let cjkBuf = "";
  let prevEnd = -1;

  const flushCjk = (): void => {
    const cleaned = cjkBuf.replace(STRIP_EDGE_PUNCT_RE, "").trim();
    if (cleaned) units.push(cleaned);
    cjkBuf = "";
  };

  for (const w of sourceWords) {
    const raw = w.text.trim();
    if (!raw) continue;
    const gap = prevEnd >= 0 ? w.startSec - prevEnd : 0;
    const hasCjk = CJK_CHAR_RE.test(raw);
    const cleaned = raw.replace(STRIP_EDGE_PUNCT_RE, "").trim();
    const endsBreak = SENTENCE_BREAK_RE.test(raw) || CLAUSE_BREAK_RE.test(raw);

    if (hasCjk && Array.from(cleaned).length <= 2) {
      if (cjkBuf && (gap >= 0.18 || visualWeight(cjkBuf) + visualWeight(cleaned) > 8)) {
        flushCjk();
      }
      cjkBuf += cleaned || raw;
      if (endsBreak || visualWeight(cjkBuf) >= 6) {
        flushCjk();
      }
    } else {
      flushCjk();
      if (cleaned) units.push(cleaned);
    }
    prevEnd = w.endSec;
  }
  flushCjk();

  if (units.length === 0) {
    const fallback = fallbackText.replace(STRIP_EDGE_PUNCT_RE, "").trim();
    return fallback ? [fallback] : ["HIGHLIGHT"];
  }

  // Second pass: if still above maxCards, deterministically merge shortest adjacent pairs.
  const cards = [...units];
  while (cards.length > maxCards) {
    let bestIdx = 0;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < cards.length - 1; i += 1) {
      const combinedWeight = visualWeight(cards[i]) + visualWeight(cards[i + 1]);
      if (combinedWeight < bestScore) {
        bestScore = combinedWeight;
        bestIdx = i;
      }
    }
    const left = cards[bestIdx];
    const right = cards[bestIdx + 1];
    const joiner = CJK_CHAR_RE.test(left[left.length - 1]) && CJK_CHAR_RE.test(right[0]) ? "" : " ";
    cards.splice(bestIdx, 2, `${left}${joiner}${right}`);
  }

  return cards;
}

/**
 * Split a long segment into beat-sized sub-scenes when it spans too many words or seconds.
 */
function splitLongSegmentIntoDrafts(
  seg: NormalizedSegment,
  meta: { highlightIndex: number; highlightTitle?: string; highlightHook?: string; highlightScore?: number },
  maxWordsPerScene: number,
): SceneDraft[] {
  const dur = seg.endSec - seg.startSec;
  const wordCards = buildWordCards(seg.words, seg.text, 64);
  const needsSplit = dur > 6.5 || wordCards.length > maxWordsPerScene * 1.5;

  if (!needsSplit || seg.words.length < 4) {
    return [
      {
        ...meta,
        startSec: seg.startSec,
        endSec: seg.endSec,
        text: seg.text,
        secondary: seg.secondary,
        speaker: seg.speaker,
        words: seg.words,
      },
    ];
  }

  const chunkCount = clamp(Math.ceil(Math.max(dur / 4.5, wordCards.length / maxWordsPerScene)), 2, 4);
  const targetSize = Math.ceil(seg.words.length / chunkCount);
  const chunks: TranscriptWord[][] = [];

  let cursor = 0;
  for (let c = 0; c < chunkCount && cursor < seg.words.length; c += 1) {
    const remainingChunks = chunkCount - c;
    if (remainingChunks === 1) {
      chunks.push(seg.words.slice(cursor));
      break;
    }
    let splitIdx = Math.min(seg.words.length - 1, cursor + targetSize);
    // Prefer splitting at a natural pause or punctuation within ±3 words
    let bestIdx = splitIdx;
    let bestBonus = -1;
    const lo = Math.max(cursor + 2, splitIdx - 3);
    const hi = Math.min(seg.words.length - 2, splitIdx + 3);
    for (let j = lo; j <= hi; j += 1) {
      const prev = seg.words[j - 1];
      const next = seg.words[j];
      const gap = next.startSec - prev.endSec;
      let bonus = gap * 10;
      if (SENTENCE_BREAK_RE.test(prev.text)) bonus += 8;
      else if (CLAUSE_BREAK_RE.test(prev.text)) bonus += 4;
      if (bonus > bestBonus) {
        bestBonus = bonus;
        bestIdx = j;
      }
    }
    splitIdx = bestIdx;
    chunks.push(seg.words.slice(cursor, splitIdx));
    cursor = splitIdx;
  }

  return chunks
    .filter((words) => words.length > 0)
    .map((words, idx) => ({
      ...meta,
      startSec: words[0].startSec,
      endSec: Math.max(words[0].startSec + 0.1, words[words.length - 1].endSec),
      text: joinWordsText(words),
      secondary: idx === 0 ? seg.secondary : undefined,
      speaker: seg.speaker,
      words,
    }));
}

/**
 * Merge micro-segments (< 1.8s) from the same highlight and speaker so BeatDeck scenes
 * breathe naturally on beat downbeats without jittery sub-second flashes.
 */
function groupDraftsToBeatScenes(drafts: SceneDraft[], maxScenes: number, maxWordsPerScene: number): SceneDraft[] {
  const merged: SceneDraft[] = [];

  for (const d of drafts) {
    const prev = merged[merged.length - 1];
    if (prev && prev.highlightIndex === d.highlightIndex && prev.speaker === d.speaker) {
      const combinedDur = Math.max(prev.endSec, d.endSec) - prev.startSec;
      const gap = d.startSec - prev.endSec;
      const combinedCards = buildWordCards([...prev.words, ...d.words], `${prev.text} ${d.text}`, 64).length;
      const prevTooShort = prev.endSec - prev.startSec < 1.8;
      const curTooShort = d.endSec - d.startSec < 1.5;
      if ((prevTooShort || curTooShort) && gap <= 0.8 && combinedDur <= 6.0 && combinedCards <= maxWordsPerScene) {
        prev.endSec = Math.max(prev.endSec, d.endSec);
        prev.words = [...prev.words, ...d.words];
        prev.text = joinWordsText(prev.words);
        if (d.secondary) {
          prev.secondary = prev.secondary ? `${prev.secondary} ${d.secondary}` : d.secondary;
        }
        continue;
      }
    }
    merged.push({ ...d, words: [...d.words] });
  }

  // Respect maxScenes by merging adjacent shortest scenes inside the same highlight first.
  while (merged.length > maxScenes) {
    let bestIdx = 0;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < merged.length - 1; i += 1) {
      const a = merged[i];
      const b = merged[i + 1];
      const sameHighlightPenalty = a.highlightIndex === b.highlightIndex ? 0 : 100;
      const combinedDur = (a.endSec - a.startSec) + (b.endSec - b.startSec);
      const score = sameHighlightPenalty + combinedDur;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    const a = merged[bestIdx];
    const b = merged[bestIdx + 1];
    const combinedWords = [...a.words, ...b.words];
    merged.splice(bestIdx, 2, {
      ...a,
      endSec: Math.max(a.endSec, b.endSec),
      words: combinedWords,
      text: joinWordsText(combinedWords),
      secondary: [a.secondary, b.secondary].filter(Boolean).join(" ") || undefined,
    });
  }

  return merged;
}

function alignSecondarySubtitle(startSec: number, endSec: number, secondaryCues?: SubtitleCue[]): string | undefined {
  if (!secondaryCues || secondaryCues.length === 0) return undefined;
  const matched: string[] = [];
  for (const cue of secondaryCues) {
    const ov = overlapSeconds(startSec, endSec, cue.startSec, cue.endSec);
    const cueDur = Math.max(0.05, cue.endSec - cue.startSec);
    if (ov > 0 && (ov >= 0.15 || ov / cueDur >= 0.35)) {
      const cleaned = cue.text.replace(/\s+/g, " ").trim();
      if (cleaned && !matched.includes(cleaned)) matched.push(cleaned);
    }
  }
  if (matched.length > 0) return matched.join(" ");

  // Tolerance fallback (±0.2s) for slightly shifted translation tracks
  let bestCue: SubtitleCue | null = null;
  let bestGap = 0.2;
  for (const cue of secondaryCues) {
    const gap = Math.max(0, cue.startSec - endSec, startSec - cue.endSec);
    if (gap <= bestGap) {
      bestGap = gap;
      bestCue = cue;
    }
  }
  return bestCue ? bestCue.text.replace(/\s+/g, " ").trim() : undefined;
}

function deriveDeterministicBpm(
  templateChoice: BeatDeckTemplateChoice,
  totalWords: number,
  totalDurationSec: number,
  explicitBpm?: number,
): number {
  if (typeof explicitBpm === "number" && Number.isFinite(explicitBpm)) {
    return Math.round(clamp(explicitBpm, 60, 200));
  }
  const wordsPerSec = totalWords / Math.max(1, totalDurationSec);
  if (templateChoice === "podcast-audiogram") {
    return Math.round(clamp(104 + wordsPerSec * 2.5, 104, 118));
  }
  if (templateChoice === "beat-flash") {
    return Math.round(clamp(122 + wordsPerSec * 2.5, 122, 136));
  }
  if (templateChoice === "kinetic-captions") {
    return Math.round(clamp(110 + wordsPerSec * 2.5, 110, 126));
  }
  return 120;
}

function resolveTemplatePreset(choice: BeatDeckTemplateChoice): {
  resolvedTemplate: BeatDeckNativeTemplateId;
  defaultTheme: BeatDeckThemeId;
  defaultAspectRatio: BeatDeckAspectRatio;
  spring: BeatDeckSpringConfig;
  audioStyle: "punchy" | "editorial" | "minimal";
  pulseStrength: number;
  transparent: boolean;
  transitionStyle: "downbeat-cut" | "spring-push" | "audiogram-crossfade";
} {
  if (choice === "podcast-audiogram") {
    return {
      resolvedTemplate: "kinetic-captions",
      defaultTheme: "ivory-studio",
      defaultAspectRatio: "1:1",
      spring: { stiffness: 210, damping: 24, mass: 1 },
      audioStyle: "editorial",
      pulseStrength: 0.72,
      transparent: false,
      transitionStyle: "audiogram-crossfade",
    };
  }
  if (choice === "beat-flash") {
    return {
      resolvedTemplate: "beat-flash",
      defaultTheme: "vermilion-press",
      defaultAspectRatio: "9:16",
      spring: { stiffness: 320, damping: 20, mass: 1 },
      audioStyle: "punchy",
      pulseStrength: 1.0,
      transparent: false,
      transitionStyle: "downbeat-cut",
    };
  }
  if (choice === "alpha-overlay") {
    return {
      resolvedTemplate: "alpha-overlay",
      defaultTheme: "slate-pro",
      defaultAspectRatio: "16:9",
      spring: { stiffness: 260, damping: 22, mass: 1 },
      audioStyle: "minimal",
      pulseStrength: 0.65,
      transparent: true,
      transitionStyle: "spring-push",
    };
  }
  if (choice === "apple-keynote" || choice === "data-chart" || choice === "before-after" || choice === "app-showcase" || choice === "metric-counter") {
    const themeByTemplate: Record<string, BeatDeckThemeId> = {
      "apple-keynote": "slate-pro",
      "data-chart": "ivory-studio",
      "before-after": "slate-pro",
      "app-showcase": "obsidian-mono",
      "metric-counter": "ivory-studio",
    };
    return {
      resolvedTemplate: choice,
      defaultTheme: themeByTemplate[choice] ?? "slate-pro",
      defaultAspectRatio: "16:9",
      spring: { stiffness: 260, damping: 22, mass: 1 },
      audioStyle: "punchy",
      pulseStrength: 0.85,
      transparent: false,
      transitionStyle: "spring-push",
    };
  }
  // Default: kinetic-captions
  return {
    resolvedTemplate: "kinetic-captions",
    defaultTheme: "slate-pro",
    defaultAspectRatio: "9:16",
    spring: { stiffness: 260, damping: 22, mass: 1 },
    audioStyle: "punchy",
    pulseStrength: 0.85,
    transparent: false,
    transitionStyle: "downbeat-cut",
  };
}

function speakerLabel(speaker: number | undefined, speakerNames?: string[]): string {
  if (typeof speaker === "number" && speaker >= 0) {
    const custom = speakerNames?.[speaker]?.trim();
    if (custom) return custom;
    return `SPEAKER ${String(speaker + 1).padStart(2, "0")}`;
  }
  return speakerNames?.[0]?.trim() || "SPEAKER 01";
}

/**
 * Deterministically convert a HotClip transcript (`transcript.json` / `edit.json`) and
 * optional highlight intervals into a valid `beatdeck.recipe.v1` JSON recipe.
 */
export function buildBeatDeckRecipeFromHotClip(
  transcriptInput: string | Transcript | TranscriptSegment[] | TranscriptWord[] | SubtitleCue[] | Record<string, unknown>,
  options: BeatDeckExportOptions = {},
): BeatDeckExportResult {
  const parsed = parseHotClipTranscriptInput(transcriptInput);
  if (parsed.segments.length === 0) {
    throw new Error("No active subtitle segments remain after filtering excluded edits.");
  }

  const requestedTemplate: BeatDeckTemplateChoice = options.template ?? "kinetic-captions";
  if (!isBeatDeckTemplateChoice(requestedTemplate)) {
    throw new Error(`Unsupported BeatDeck template "${String(requestedTemplate)}". Available: ${BEATDECK_TEMPLATE_CHOICES.join(", ")}`);
  }
  const preset = resolveTemplatePreset(requestedTemplate);

  const aspectRatio: BeatDeckAspectRatio = options.aspectRatio ?? preset.defaultAspectRatio;
  if (!isBeatDeckAspectRatio(aspectRatio)) {
    throw new Error(`Unsupported aspectRatio "${String(aspectRatio)}". Expected one of: 16:9, 9:16, 1:1.`);
  }

  const resolution: BeatDeckResolution = options.resolution ?? "1080p";
  if (!isBeatDeckResolution(resolution)) {
    throw new Error(`Unsupported resolution "${String(resolution)}". Expected one of: 720p, 1080p, 4k.`);
  }

  const theme: BeatDeckThemeId = options.theme ?? preset.defaultTheme;
  if (!isBeatDeckThemeId(theme)) {
    throw new Error(`Unsupported theme "${String(theme)}". Expected one of: ${BEATDECK_THEMES.join(", ")}.`);
  }

  const fps = clamp(Math.round(options.fps ?? 30), 10, 60);
  const maxScenes = clamp(Math.round(options.maxScenes ?? 12), 1, 32);
  const maxWordsPerScene = clamp(Math.round(options.maxWordsPerScene ?? 8), 2, 8);
  const dims = resolveBeatDeckDimensions(aspectRatio, resolution);

  const normalizedHighlights = normalizeHighlights(options.highlights);
  const rawDrafts: SceneDraft[] = [];

  if (normalizedHighlights.length > 0) {
    normalizedHighlights.forEach((highlight, hIdx) => {
      const matched = sliceSegmentsByHighlight(parsed.segments, highlight);
      if (matched.length > 0) {
        for (const seg of matched) {
          rawDrafts.push(
            ...splitLongSegmentIntoDrafts(
              seg,
              {
                highlightIndex: hIdx,
                highlightTitle: highlight.title,
                highlightHook: highlight.hook,
                highlightScore: highlight.score,
              },
              maxWordsPerScene,
            ),
          );
        }
      } else {
        // Highlight range has no transcript words — emit a clean title/hook beat card
        const firstRange = highlight.ranges[0];
        const lastRange = highlight.ranges[highlight.ranges.length - 1];
        const fallbackText = highlight.hook || highlight.title;
        rawDrafts.push({
          highlightIndex: hIdx,
          highlightTitle: highlight.title,
          highlightHook: highlight.hook,
          highlightScore: highlight.score,
          startSec: firstRange.startSec,
          endSec: lastRange.endSec,
          text: fallbackText,
          words: synthesizeWordsFromText(fallbackText, firstRange.startSec, lastRange.endSec),
        });
      }
    });
  } else {
    for (const seg of parsed.segments) {
      rawDrafts.push(
        ...splitLongSegmentIntoDrafts(seg, { highlightIndex: 0 }, maxWordsPerScene),
      );
    }
  }

  const grouped = groupDraftsToBeatScenes(rawDrafts, maxScenes, maxWordsPerScene);
  if (grouped.length === 0) {
    throw new Error("Could not derive any BeatDeck scenes from the provided transcript and highlights.");
  }

  const rawDurations = grouped.map((g) => Math.max(1.2, g.endSec - g.startSec));
  const rawTotalDuration = rawDurations.reduce((sum, d) => sum + d, 0);
  const totalDurationSec = round2(clamp(rawTotalDuration, 1, 300));
  const totalWords = grouped.reduce((sum, g) => sum + g.words.length, 0);
  const bpm = deriveDeterministicBpm(requestedTemplate, totalWords, totalDurationSec, options.bpm);
  const beatPeriodSec = 60 / bpm;

  const isPodcast = requestedTemplate === "podcast-audiogram";
  const isAlpha = requestedTemplate === "alpha-overlay";

  let bilingualSceneCount = 0;
  let timelineCursorSec = 0;
  const scenes: BeatDeckRecipeScene[] = [];
  const transitions: BeatDeckSceneTransition[] = [];

  grouped.forEach((draft, idx) => {
    const share = rawDurations[idx] / Math.max(0.01, rawTotalDuration);
    const sceneDurationSec = round2(totalDurationSec * share);
    const durationWeight = round3(Math.max(0.5, share * grouped.length));
    const cards = buildWordCards(draft.words, draft.text, maxWordsPerScene);
    const alignedSecondary = draft.secondary || alignSecondarySubtitle(draft.startSec, draft.endSec, options.secondaryCues);

    const hasExplicitBilingual = Boolean(alignedSecondary && alignedSecondary.trim());
    if (hasExplicitBilingual) bilingualSceneCount += 1;

    const clockRange = `${formatClock(draft.startSec)}–${formatClock(draft.endSec)}`;
    const spk = speakerLabel(draft.speaker, options.speakerNames);
    const sceneId = `hc-scene-${String(idx + 1).padStart(2, "0")}`;

    const badgePrefix = isPodcast
      ? `PODCAST · ${spk}`
      : draft.highlightTitle
        ? `CLIP ${String(draft.highlightIndex + 1).padStart(2, "0")}`
        : `${spk}`;
    const badge = `${badgePrefix} · ${clockRange}`;

    const headline =
      draft.text.length <= 44
        ? draft.text
        : draft.highlightTitle || cards.slice(0, 4).join(CJK_CHAR_RE.test(cards[0] ?? "") ? "" : " ");

    const subheadline = isPodcast
      ? `${draft.highlightTitle ? `${draft.highlightTitle} · ` : ""}${bpm} BPM · ${clockRange}`
      : draft.highlightTitle
        ? `${draft.highlightTitle}${draft.highlightScore !== undefined ? ` · SCORE ${Math.round(draft.highlightScore)}` : ""}`
        : `HOTCLIP · ${clockRange}`;

    // Always provide a crisp subtitle bottom line: aligned translation when available,
    // otherwise the complete highlight hook or full spoken sentence.
    const bilingualSubtitle = hasExplicitBilingual
      ? alignedSecondary!.trim()
      : draft.highlightHook && draft.highlightHook !== headline
        ? draft.highlightHook
        : draft.text;

    const scene: BeatDeckRecipeScene = {
      id: sceneId,
      badge,
      headline,
      subheadline,
      durationWeight,
      captions: cards,
      bilingualSubtitle,
      ...(requestedTemplate === "beat-flash"
        ? { accentValue: `${String(idx + 1).padStart(2, "0")} / ${String(grouped.length).padStart(2, "0")}` }
        : {}),
      ...(isPodcast || isAlpha
        ? {
            lowerThirdName: spk,
            lowerThirdRole: draft.highlightTitle || (isPodcast ? "HotClip Podcast Audiogram" : "HotClip Highlight"),
            lowerThirdTag: `${clockRange} · ${bpm} BPM`,
          }
        : {}),
    };
    scenes.push(scene);

    const snappedBeatIndex = Math.round(timelineCursorSec / beatPeriodSec);
    transitions.push({
      index: idx,
      sceneId,
      fromSceneId: idx === 0 ? null : `hc-scene-${String(idx).padStart(2, "0")}`,
      atSec: round2(timelineCursorSec),
      durationSec: sceneDurationSec,
      sourceStartSec: round2(draft.startSec),
      sourceEndSec: round2(draft.endSec),
      snappedBeatIndex,
      isDownbeat: snappedBeatIndex % 4 === 0,
      transitionStyle: preset.transitionStyle,
      ...(draft.highlightTitle ? { highlightTitle: draft.highlightTitle } : {}),
      ...(draft.speaker !== undefined ? { speaker: spk } : {}),
    });

    timelineCursorSec += sceneDurationSec;
  });

  const cleanAudioPath = typeof options.audioPath === "string" ? options.audioPath.trim() : "";
  const audioMode = options.audioMode ?? (cleanAudioPath ? "file" : "synth");
  if (audioMode === "file" && !cleanAudioPath) {
    throw new Error('audioPath is required when audioMode is "file".');
  }

  const audio: BeatDeckAudioConfig =
    audioMode === "file"
      ? { mode: "file", path: cleanAudioPath, bpm, style: preset.audioStyle }
      : audioMode === "none"
        ? { mode: "none", bpm }
        : { mode: "synth", bpm, style: preset.audioStyle };

  const title =
    (typeof options.title === "string" && options.title.trim()) ||
    normalizedHighlights[0]?.title ||
    (isPodcast ? "HotClip Podcast Audiogram" : "HotClip Kinetic Captions");

  const recipe: BeatDeckRecipeV1 = {
    schemaVersion: BEATDECK_RECIPE_SCHEMA_VERSION,
    title,
    template: preset.resolvedTemplate,
    aspectRatio,
    width: dims.width,
    height: dims.height,
    fps,
    durationSec: totalDurationSec,
    transparent: preset.transparent,
    theme,
    spring: { ...preset.spring },
    audio,
    beatSnap: {
      enabled: true,
      downbeatPriority: true,
      pulseStrength: preset.pulseStrength,
    },
    scenes,
  };

  return {
    schemaVersion: BEATDECK_RECIPE_SCHEMA_VERSION,
    recipe,
    summary: {
      schemaVersion: BEATDECK_RECIPE_SCHEMA_VERSION,
      requestedTemplate,
      resolvedTemplate: preset.resolvedTemplate,
      aspectRatio,
      width: dims.width,
      height: dims.height,
      fps,
      durationSec: totalDurationSec,
      bpm,
      sceneCount: scenes.length,
      highlightCount: normalizedHighlights.length,
      wordCount: totalWords,
      bilingualSceneCount,
      excludedWordsSkipped: parsed.excludedWordsSkipped,
    },
    transitions,
  };
}
