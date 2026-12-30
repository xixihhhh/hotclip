/**
 * Bilingual Subtitle Optical Layout & CPS Engine (zero external API / Node I/O).
 *
 * Shared across Electron renderer, main process, CLI, and MCP server:
 *  - Parses SRT, WebVTT, and timed JSON tracks;
 *  - Aligns primary + secondary subtitle tracks by timestamp overlap;
 *  - Optical CJK/Latin mixed line wrapping (kinsoku line-start/line-end rules,
 *    anti-orphan balancing, two-line visual width balance);
 *  - Script-aware reading speed (CPS) calculation & fast-reading heat alerts;
 *  - Exports dual-style ASS, bilingual SRT, and bilingual WebVTT (+ round-trip parsers).
 */

export type SubtitleTrackFormat = "srt" | "vtt" | "json";
export type BilingualExportFormat = "ass" | "srt" | "vtt";
export type CpsHeatLevel = "ok" | "fast" | "critical";
export type BilingualAlignmentStrategy = "overlap" | "index";

export interface SubtitleCue {
  id?: number;
  startSec: number;
  endSec: number;
  text: string;
  secondary?: string;
  speaker?: string | number;
}

export interface BilingualStyleSpec {
  name?: string;
  fontName: string;
  fontSize: number;
  primaryColor: string;
  outlineColor: string;
  backColor: string;
  bold: boolean;
  outline: number;
  shadow: number;
  alignment: number;
  marginL: number;
  marginR: number;
  marginV: number;
}

export interface BilingualStyleConfig {
  playResX: number;
  playResY: number;
  primary: BilingualStyleSpec;
  secondary: BilingualStyleSpec;
}

export interface BilingualCpsOptions {
  /** Warning threshold for CJK (Han) reading speed (chars/sec). Default 9. */
  cjkCpsWarn?: number;
  /** Critical threshold for CJK (Han) reading speed (chars/sec). Default 13. */
  cjkCpsCritical?: number;
  /** Warning threshold for Latin/English reading speed (chars/sec). Default 20. */
  latinCpsWarn?: number;
  /** Critical threshold for Latin/English reading speed (chars/sec). Default 26. */
  latinCpsCritical?: number;
}

export interface BilingualLayoutOptions extends BilingualCpsOptions {
  /** Vertical 9:16 preset (1080x1920) vs horizontal 16:9 preset (1920x1080). */
  vertical?: boolean;
  /** Max visual width units per primary line (CJK/fullwidth = 2, Latin = 1). */
  maxPrimaryUnits?: number;
  /** Max visual width units per secondary line (CJK/fullwidth = 2, Latin = 1). */
  maxSecondaryUnits?: number;
  /** Max wrapped lines per track (default 2). */
  maxLines?: number;
  /** Primary/secondary track alignment mode (default "overlap"). */
  alignmentStrategy?: BilingualAlignmentStrategy;
  /** Max gap tolerance (seconds) when matching nearby non-overlapping cues (default 0.15). */
  alignmentToleranceSec?: number;
  /** Partial overrides for dual-style ASS export. */
  primaryStyle?: Partial<BilingualStyleSpec>;
  secondaryStyle?: Partial<BilingualStyleSpec>;
  /** Custom ASS PlayResX / PlayResY. */
  playResX?: number;
  playResY?: number;
}

export type BilingualCueWarningCode =
  | "primary-cps-fast"
  | "primary-cps-critical"
  | "secondary-cps-fast"
  | "secondary-cps-critical"
  | "missing-secondary"
  | "short-duration";

export interface BilingualCueWarning {
  code: BilingualCueWarningCode;
  severity: "warning" | "error";
  value?: number;
  threshold?: number;
}

export interface OpticalWrapResult {
  lines: string[];
  lineWidths: number[];
  balanced: boolean;
  kinsokuAdjusted: boolean;
  orphanAvoided: boolean;
}

export interface BilingualCue {
  id: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  primary: string;
  secondary: string;
  primaryLines: string[];
  secondaryLines: string[];
  primaryWidths: number[];
  secondaryWidths: number[];
  primaryCps: number;
  secondaryCps: number;
  primaryCpsThreshold: number;
  secondaryCpsThreshold: number;
  primaryCpsHeat: CpsHeatLevel;
  secondaryCpsHeat: CpsHeatLevel;
  cpsStatus: CpsHeatLevel;
  recommendedMinSec: number;
  warnings: BilingualCueWarning[];
  speaker?: string | number;
}

export interface BilingualSubtitleReport {
  cueCount: number;
  alignedCount: number;
  missingSecondaryCount: number;
  avgPrimaryCps: number;
  maxPrimaryCps: number;
  avgSecondaryCps: number;
  maxSecondaryCps: number;
  fastCueCount: number;
  criticalCueCount: number;
  hotspotCueIds: number[];
  opticalWrappedCount: number;
  kinsokuAdjustedCount: number;
  orphanAvoidedCount: number;
  status: "pass" | "warn" | "critical";
}

export interface BilingualDocument {
  cues: BilingualCue[];
  report: BilingualSubtitleReport;
  style: BilingualStyleConfig;
}

// ---------- Character classification & Kinsoku sets ----------

const CJK_CHAR_RE = /[\u3000-\u303F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uAC00-\uD7AF\uFF00-\uFFEF]/;
const FULLWIDTH_EXTRA_RE = /[“”‘’—…·]/;
const HAN_RE = /\p{Script=Han}/u;
const KANA_RE = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HANGUL_RE = /\p{Script=Hangul}/u;
const LATIN_WORD_CHAR_RE = /[A-Za-z0-9_'\-./$%€£¥+#@]/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Characters forbidden at the start of a wrapped line (CJK kinsoku line-start
 * forbidden punctuation + Latin closing punctuation).
 */
export const LINE_START_FORBIDDEN = new Set(
  Array.from("，。！？、；：》」】）》』’”.,!?;:)]}%‰…—·~～")
);

/**
 * Characters forbidden at the end of a wrapped line (left quotes & opening
 * brackets that must stay attached to the following word).
 */
export const LINE_END_FORBIDDEN = new Set(
  Array.from("“‘「『《【（([")
);

/** Punctuation that forms a natural semantic break right AFTER it. */
const NATURAL_BREAK_AFTER = new Set(Array.from("，。！？、；：,;!?.—…"));

/** Common Chinese structural/modal particles acceptable as soft line endings. */
const SOFT_PARTICLE_END = new Set(Array.from("的了着过地得在和与但而是把被给让就也都吗呢吧啊嘛呀"));

/** Visual width units of a string: CJK / fullwidth = 2, Latin / halfwidth = 1. */
export function opticalWidthUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    units += CJK_CHAR_RE.test(ch) || FULLWIDTH_EXTRA_RE.test(ch) ? 2 : 1;
  }
  return units;
}

/** Visual width excluding punctuation/spaces, used to detect orphan characters. */
function coreContentUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    if (/\s/.test(ch) || LINE_START_FORBIDDEN.has(ch) || LINE_END_FORBIDDEN.has(ch)) continue;
    units += CJK_CHAR_RE.test(ch) || FULLWIDTH_EXTRA_RE.test(ch) ? 2 : 1;
  }
  return units;
}

interface OpticalToken {
  text: string;
  units: number;
  isSpace: boolean;
  noStart: boolean;
  noEnd: boolean;
  naturalBreakAfter: boolean;
  isParticle: boolean;
  isNumber: boolean;
  isCjk: boolean;
}

/**
 * Tokenize mixed CJK/Latin text into indivisible optical atoms:
 * - Complete English words / numbers / URLs / versions (e.g. "v0.43.0", "100%", "don't")
 * - Single CJK characters
 * - Individual punctuation characters tagged with kinsoku constraints
 */
function tokenizeOptical(raw: string): OpticalToken[] {
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const chars = Array.from(normalized);
  const tokens: OpticalToken[] = [];
  let i = 0;

  while (i < chars.length) {
    const ch = chars[i];
    if (ch === " ") {
      tokens.push({
        text: " ",
        units: 1,
        isSpace: true,
        noStart: false,
        noEnd: false,
        naturalBreakAfter: true,
        isParticle: false,
        isNumber: false,
        isCjk: false,
      });
      i++;
      continue;
    }

    if (LINE_START_FORBIDDEN.has(ch) || LINE_END_FORBIDDEN.has(ch)) {
      tokens.push({
        text: ch,
        units: opticalWidthUnits(ch),
        isSpace: false,
        noStart: LINE_START_FORBIDDEN.has(ch),
        noEnd: LINE_END_FORBIDDEN.has(ch),
        naturalBreakAfter: NATURAL_BREAK_AFTER.has(ch),
        isParticle: false,
        isNumber: false,
        isCjk: CJK_CHAR_RE.test(ch),
      });
      i++;
      continue;
    }

    // Handle ASCII straight quote contextually: opening quote before word char is noEnd;
    // closing quote after word/CJK char is noStart.
    if (ch === '"') {
      const prev = chars[i - 1];
      const next = chars[i + 1];
      const isOpening = (!prev || prev === " " || LINE_END_FORBIDDEN.has(prev)) && Boolean(next && next !== " ");
      tokens.push({
        text: ch,
        units: 1,
        isSpace: false,
        noStart: !isOpening,
        noEnd: isOpening,
        naturalBreakAfter: false,
        isParticle: false,
        isNumber: false,
        isCjk: false,
      });
      i++;
      continue;
    }

    if (CJK_CHAR_RE.test(ch)) {
      tokens.push({
        text: ch,
        units: 2,
        isSpace: false,
        noStart: false,
        noEnd: false,
        naturalBreakAfter: false,
        isParticle: SOFT_PARTICLE_END.has(ch),
        isNumber: false,
        isCjk: true,
      });
      i++;
      continue;
    }

    // Collect Latin/number atom without swallowing trailing sentence punctuation or opening brackets.
    if (LATIN_WORD_CHAR_RE.test(ch) && !LINE_START_FORBIDDEN.has(ch) && !LINE_END_FORBIDDEN.has(ch)) {
      let end = i + 1;
      while (end < chars.length) {
        const c = chars[end];
        if (c === " " || CJK_CHAR_RE.test(c) || LINE_END_FORBIDDEN.has(c)) break;
        // Allow internal decimal dot / hyphen / slash / apostrophe only when followed by alphanumeric.
        if (LINE_START_FORBIDDEN.has(c)) {
          const after = chars[end + 1];
          const isInternalDotOrSlash = (c === "." || c === ":" || c === ",") && Boolean(after && /[A-Za-z0-9]/.test(after));
          const isPercent = (c === "%" || c === "‰") && /^\d/.test(chars[i]);
          if (isInternalDotOrSlash || isPercent) {
            end++;
            continue;
          }
          break;
        }
        if (!LATIN_WORD_CHAR_RE.test(c)) break;
        end++;
      }
      const word = chars.slice(i, end).join("");
      tokens.push({
        text: word,
        units: opticalWidthUnits(word),
        isSpace: false,
        noStart: false,
        noEnd: false,
        naturalBreakAfter: false,
        isParticle: false,
        isNumber: /^\$?\d[\d.,]*[%‰]?$/.test(word),
        isCjk: false,
      });
      i = end;
      continue;
    }

    // Fallback single symbol
    tokens.push({
      text: ch,
      units: opticalWidthUnits(ch),
      isSpace: false,
      noStart: false,
      noEnd: false,
      naturalBreakAfter: false,
      isParticle: false,
      isNumber: false,
      isCjk: false,
    });
    i++;
  }

  return tokens;
}

function trimTokenSlice(tokens: OpticalToken[], from: number, to: number): OpticalToken[] {
  let start = from;
  let end = to;
  while (start < end && tokens[start].isSpace) start++;
  while (end > start && tokens[end - 1].isSpace) end--;
  return tokens.slice(start, end);
}

function tokensToString(tokens: OpticalToken[]): string {
  return tokens.map((t) => t.text).join("").trim();
}

function tokensWidth(tokens: OpticalToken[]): number {
  let sum = 0;
  for (const t of tokens) sum += t.units;
  return sum;
}

/** Check if splitting at index `splitAt` satisfies both line-start and line-end kinsoku rules. */
function isValidOpticalSplit(tokens: OpticalToken[], splitAt: number): boolean {
  const left = trimTokenSlice(tokens, 0, splitAt);
  const right = trimTokenSlice(tokens, splitAt, tokens.length);
  if (left.length === 0 || right.length === 0) return false;
  if (left[left.length - 1].noEnd) return false;
  if (right[0].noStart) return false;
  return true;
}

/**
 * Find the optically optimal 2-line split for a token sequence.
 * Enforces hard kinsoku rules, avoids orphan characters, balances visual widths,
 * and prefers natural punctuation/whitespace/particle boundaries.
 */
function bestTwoLineSplit(
  tokens: OpticalToken[],
  maxUnits: number
): { splitAt: number; kinsokuAdjusted: boolean; orphanAvoided: boolean } | null {
  let bestIndex = -1;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestKinsokuAdjusted = false;
  let bestOrphanAvoided = false;

  // Baseline naive midpoint to measure whether kinsoku / orphan rules shifted the break.
  const totalW = tokensWidth(tokens);
  let running = 0;
  let naiveIndex = 1;
  for (let i = 0; i < tokens.length; i++) {
    running += tokens[i].units;
    if (running >= totalW / 2) {
      naiveIndex = Math.min(tokens.length - 1, Math.max(1, i + 1));
      break;
    }
  }
  const naiveViolatedKinsoku = !isValidOpticalSplit(tokens, naiveIndex);
  const naiveRight = trimTokenSlice(tokens, naiveIndex, tokens.length);
  const naiveHadOrphan = naiveRight.length > 0 && coreContentUnits(tokensToString(naiveRight)) <= 2;

  for (let splitAt = 1; splitAt < tokens.length; splitAt++) {
    // Skip redundant split right after a space when splitting before the space gives identical trimmed lines
    if (tokens[splitAt].isSpace && splitAt + 1 < tokens.length) {
      // Evaluate the split right after the space instead
      continue;
    }
    if (!isValidOpticalSplit(tokens, splitAt)) continue;

    const left = trimTokenSlice(tokens, 0, splitAt);
    const right = trimTokenSlice(tokens, splitAt, tokens.length);
    const leftText = tokensToString(left);
    const rightText = tokensToString(right);
    const w1 = opticalWidthUnits(leftText);
    const w2 = opticalWidthUnits(rightText);
    const c1 = coreContentUnits(leftText);
    const c2 = coreContentUnits(rightText);

    let score = 0;
    // 1. Width cap penalty (strong)
    if (w1 > maxUnits) score += (w1 - maxUnits) * 85;
    if (w2 > maxUnits) score += (w2 - maxUnits) * 85;

    // 2. Anti-orphan penalty (avoid single-char hanging line on either side)
    if (c2 <= 2) score += 260;
    else if (c2 <= 4 && w1 >= 8) score += 42;
    if (c1 <= 2) score += 220;
    else if (c1 <= 4 && w2 >= 8) score += 32;

    // 3. Optical balance between line 1 and line 2 (slight bottom-heavy stability preference)
    const diff = Math.abs(w1 - w2);
    score += diff * 3.6;
    if (w1 > w2 + 2) score += 1.5;

    // 4. Semantic boundary bonuses
    const lastLeft = left[left.length - 1];
    const firstRight = right[0];
    const brokeOnSpace = splitAt > 0 && tokens[splitAt - 1].isSpace;
    if (lastLeft.naturalBreakAfter) score -= 22;
    else if (brokeOnSpace) score -= 7;
    else if (lastLeft.isParticle) score -= 6;
    if (firstRight.noEnd) score -= 9; // Keep opening quote/bracket with its quoted content on line 2
    // Avoid splitting a number from its immediately following CJK unit/counter or Latin unit
    if (lastLeft.isNumber && !brokeOnSpace) score += 14;

    if (score < bestScore) {
      bestScore = score;
      bestIndex = splitAt;
      bestKinsokuAdjusted = naiveViolatedKinsoku;
      bestOrphanAvoided = naiveHadOrphan && c2 > 2;
    }
  }

  if (bestIndex < 0) return null;
  return { splitAt: bestIndex, kinsokuAdjusted: bestKinsokuAdjusted, orphanAvoided: bestOrphanAvoided };
}

/**
 * Final invariant guard: guarantees zero line-start forbidden punctuation and
 * zero dangling line-end opening quotes/brackets across any multi-line output.
 */
function enforceKinsokuInvariant(lines: string[]): { lines: string[]; adjusted: boolean } {
  const out = lines.map((line) => line.trim()).filter(Boolean);
  let adjusted = false;

  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (let i = 0; i < out.length - 1; i++) {
      // Rule A: Never allow opening-forbidden punctuation at the start of line i+1.
      while (out[i + 1].length > 0) {
        const nextChars = Array.from(out[i + 1]);
        if (!LINE_START_FORBIDDEN.has(nextChars[0])) break;
        out[i] = (out[i] + nextChars[0]).trimEnd();
        out[i + 1] = nextChars.slice(1).join("").trimStart();
        changed = true;
        adjusted = true;
      }

      // Rule B: Never allow closing-forbidden opening quotes/brackets at the end of line i.
      while (out[i].length > 0) {
        const curChars = Array.from(out[i]);
        const tail = curChars[curChars.length - 1];
        if (!LINE_END_FORBIDDEN.has(tail)) break;
        out[i] = curChars.slice(0, -1).join("").trimEnd();
        out[i + 1] = (tail + out[i + 1]).trimStart();
        changed = true;
        adjusted = true;
      }
    }
    if (!changed) break;
  }

  return { lines: out.filter(Boolean), adjusted };
}

/**
 * Optical CJK/Latin mixed line wrapper.
 *
 * Guarantees:
 * - Never leaves forbidden punctuation (`，。！？、；：》」】）》` etc.) at the start of a line;
 * - Never leaves opening quotes or left brackets (`“‘「『《【（([`) dangling at the end of a line;
 * - Avoids single-character orphan trailing lines;
 * - Balances visual width across lines for comfortable eye scanning.
 */
export function opticalWrapLine(
  text: string,
  maxUnits: number,
  maxLines = 2
): OpticalWrapResult {
  const cleaned = text.replace(/\r\n?/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return { lines: [], lineWidths: [], balanced: true, kinsokuAdjusted: false, orphanAvoided: false };
  }

  const limit = Math.max(6, Math.round(maxUnits));
  const totalWidth = opticalWidthUnits(cleaned);
  if (totalWidth <= limit || maxLines <= 1) {
    return {
      lines: [cleaned],
      lineWidths: [totalWidth],
      balanced: true,
      kinsokuAdjusted: false,
      orphanAvoided: false,
    };
  }

  const tokens = tokenizeOptical(cleaned);
  if (tokens.length <= 1) {
    return {
      lines: [cleaned],
      lineWidths: [totalWidth],
      balanced: true,
      kinsokuAdjusted: false,
      orphanAvoided: false,
    };
  }

  // Case 1: Fits cleanly in 2 lines or maxLines === 2 -> globally optimal 2-line split.
  if (maxLines === 2 || totalWidth <= limit * 2) {
    const split = bestTwoLineSplit(tokens, limit);
    if (!split) {
      return {
        lines: [cleaned],
        lineWidths: [totalWidth],
        balanced: true,
        kinsokuAdjusted: false,
        orphanAvoided: false,
      };
    }
    const rawLines = [
      tokensToString(trimTokenSlice(tokens, 0, split.splitAt)),
      tokensToString(trimTokenSlice(tokens, split.splitAt, tokens.length)),
    ];
    const guarded = enforceKinsokuInvariant(rawLines);
    const widths = guarded.lines.map(opticalWidthUnits);
    const balanced = widths.length < 2 || Math.abs(widths[0] - widths[1]) <= Math.max(6, Math.round(limit * 0.35));
    return {
      lines: guarded.lines,
      lineWidths: widths,
      balanced,
      kinsokuAdjusted: split.kinsokuAdjusted || guarded.adjusted,
      orphanAvoided: split.orphanAvoided,
    };
  }

  // Case 2: Longer text with maxLines > 2 -> greedy kinsoku-safe wrapping + optical rebalance on last two lines.
  const rawLines: string[] = [];
  let cursor = 0;
  let kinsokuAdjusted = false;
  let orphanAvoided = false;

  while (cursor < tokens.length && rawLines.length < maxLines - 1) {
    while (cursor < tokens.length && tokens[cursor].isSpace) cursor++;
    if (cursor >= tokens.length) break;

    const remaining = trimTokenSlice(tokens, cursor, tokens.length);
    if (tokensWidth(remaining) <= limit) {
      rawLines.push(tokensToString(remaining));
      cursor = tokens.length;
      break;
    }

    // Find rightmost valid split within limit (or earliest valid split if single token exceeds limit)
    let end = cursor;
    let w = 0;
    while (end < tokens.length && w + tokens[end].units <= limit) {
      w += tokens[end].units;
      end++;
    }
    if (end === cursor) end = cursor + 1;

    // Backtrack to satisfy kinsoku rules
    let candidate = end;
    while (candidate > cursor + 1) {
      const sliceLeft = trimTokenSlice(tokens, cursor, candidate);
      const sliceRight = trimTokenSlice(tokens, candidate, tokens.length);
      if (
        sliceLeft.length > 0 &&
        sliceRight.length > 0 &&
        !sliceLeft[sliceLeft.length - 1].noEnd &&
        !sliceRight[0].noStart
      ) {
        break;
      }
      kinsokuAdjusted = true;
      candidate--;
    }

    rawLines.push(tokensToString(trimTokenSlice(tokens, cursor, candidate)));
    cursor = candidate;
  }

  if (cursor < tokens.length) {
    const tail = tokensToString(trimTokenSlice(tokens, cursor, tokens.length));
    if (tail) rawLines.push(tail);
  }

  // Rebalance the final two lines to prevent trailing orphan characters.
  if (rawLines.length >= 2) {
    const combinedLastTwo = `${rawLines[rawLines.length - 2]}${
      needsJoinSpace(rawLines[rawLines.length - 2], rawLines[rawLines.length - 1]) ? " " : ""
    }${rawLines[rawLines.length - 1]}`;
    const tailTokens = tokenizeOptical(combinedLastTwo);
    const rebalanced = bestTwoLineSplit(tailTokens, limit);
    if (rebalanced) {
      rawLines[rawLines.length - 2] = tokensToString(trimTokenSlice(tailTokens, 0, rebalanced.splitAt));
      rawLines[rawLines.length - 1] = tokensToString(trimTokenSlice(tailTokens, rebalanced.splitAt, tailTokens.length));
      kinsokuAdjusted = kinsokuAdjusted || rebalanced.kinsokuAdjusted;
      orphanAvoided = orphanAvoided || rebalanced.orphanAvoided;
    }
  }

  const guarded = enforceKinsokuInvariant(rawLines);
  const widths = guarded.lines.map(opticalWidthUnits);
  const maxW = widths.length ? Math.max(...widths) : 0;
  const minW = widths.length ? Math.min(...widths) : 0;
  return {
    lines: guarded.lines,
    lineWidths: widths,
    balanced: maxW - minW <= Math.max(6, Math.round(limit * 0.35)),
    kinsokuAdjusted: kinsokuAdjusted || guarded.adjusted,
    orphanAvoided,
  };
}

function needsJoinSpace(left: string, right: string): boolean {
  if (!left || !right) return false;
  const last = left.slice(-1);
  const first = right.charAt(0);
  return !CJK_CHAR_RE.test(last) && !CJK_CHAR_RE.test(first) && last !== " " && first !== " ";
}

// ---------- Reading speed (CPS) & heat thresholds ----------

const graphemeSegmenter =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

/** Count readable non-whitespace graphemes in text. */
export function countReadableChars(text: string): number {
  const stripped = text.replace(/\s+/g, "");
  if (!stripped) return 0;
  if (!graphemeSegmenter) return Array.from(stripped).length;
  let count = 0;
  for (const _part of graphemeSegmenter.segment(stripped)) count++;
  return count;
}

/**
 * Compute script-aware CPS warning/critical thresholds.
 * Chinese (Han), Japanese (Kana), Korean (Hangul), and English/Latin have
 * distinct comfortable reading rates; mixed text interpolates proportionally.
 */
export function cpsThresholdsForText(
  text: string,
  options: BilingualCpsOptions = {}
): { warn: number; critical: number } {
  const cjkWarn = options.cjkCpsWarn ?? 9;
  const cjkCritical = options.cjkCpsCritical ?? Math.max(cjkWarn + 4, Math.round(cjkWarn * 1.45));
  const latinWarn = options.latinCpsWarn ?? 20;
  const latinCritical = options.latinCpsCritical ?? Math.max(latinWarn + 5, Math.round(latinWarn * 1.3));

  const chars = Array.from(text.replace(/\s+/g, ""));
  if (chars.length === 0) return { warn: latinWarn, critical: latinCritical };

  let hanCount = 0;
  let kanaCount = 0;
  let hangulCount = 0;
  let latinCount = 0;

  for (const ch of chars) {
    if (KANA_RE.test(ch)) kanaCount++;
    else if (HAN_RE.test(ch)) hanCount++;
    else if (HANGUL_RE.test(ch)) hangulCount++;
    else if (/[A-Za-z0-9]/.test(ch)) latinCount++;
  }

  const totalScript = hanCount + kanaCount + hangulCount + latinCount;
  if (totalScript === 0) {
    return CJK_CHAR_RE.test(text)
      ? { warn: cjkWarn, critical: cjkCritical }
      : { warn: latinWarn, critical: latinCritical };
  }

  const weightedWarn =
    (hanCount * cjkWarn + kanaCount * Math.min(7, cjkWarn) + hangulCount * Math.max(12, cjkWarn) + latinCount * latinWarn) /
    totalScript;
  const weightedCritical =
    (hanCount * cjkCritical +
      kanaCount * Math.min(10, cjkCritical) +
      hangulCount * Math.max(16, cjkCritical) +
      latinCount * latinCritical) /
    totalScript;

  return {
    warn: Number(weightedWarn.toFixed(1)),
    critical: Number(weightedCritical.toFixed(1)),
  };
}

export interface ReadingSpeedMetrics {
  chars: number;
  cps: number;
  warnThreshold: number;
  criticalThreshold: number;
  heat: CpsHeatLevel;
  recommendedMinSec: number;
}

/** Calculate reading speed (CPS) and heat alert level for one subtitle line. */
export function evaluateReadingSpeed(
  text: string,
  durationSec: number,
  options: BilingualCpsOptions = {}
): ReadingSpeedMetrics {
  const chars = countReadableChars(text);
  const { warn, critical } = cpsThresholdsForText(text, options);
  if (chars === 0) {
    return { chars: 0, cps: 0, warnThreshold: warn, criticalThreshold: critical, heat: "ok", recommendedMinSec: 0 };
  }
  const safeDur = Math.max(0.05, durationSec);
  const cps = Number((chars / safeDur).toFixed(1));
  const heat: CpsHeatLevel = cps > critical ? "critical" : cps > warn ? "fast" : "ok";
  const recommendedMinSec = Number((chars / warn).toFixed(2));
  return { chars, cps, warnThreshold: warn, criticalThreshold: critical, heat, recommendedMinSec };
}

function worstHeat(a: CpsHeatLevel, b: CpsHeatLevel): CpsHeatLevel {
  if (a === "critical" || b === "critical") return "critical";
  if (a === "fast" || b === "fast") return "fast";
  return "ok";
}

// ---------- Subtitle track parsing (JSON / SRT / VTT) ----------

function decodeEntities(raw: string): string {
  const map: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return raw.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (full, name: string) => {
    if (!name.startsWith("#")) return map[name.toLowerCase()] ?? full;
    const code = name.toLowerCase().startsWith("#x")
      ? Number.parseInt(name.slice(2), 16)
      : Number.parseInt(name.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

function stripInlineTags(raw: string): string {
  return decodeEntities(
    raw
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?[a-z][^>]*>/gi, "")
      .replace(/\{\\[^}]*\}/g, "")
  );
}

function parseTimestampSec(raw: string): number | null {
  const trimmed = raw.trim();
  const m = /^(?:(\d{1,}):)?([0-5]\d):([0-5]\d)[,.](\d{2,3})$/.exec(trimmed);
  if (!m) return null;
  const hours = Number(m[1] ?? 0);
  const mins = Number(m[2]);
  const secs = Number(m[3]);
  const frac = m[4].length === 2 ? Number(m[4]) * 10 : Number(m[4]);
  return Number((hours * 3600 + mins * 60 + secs + frac / 1000).toFixed(3));
}

export function detectSubtitleFormat(raw: string): SubtitleTrackFormat {
  const trimmed = raw.replace(/^\uFEFF/, "").trimStart();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return "json";
  if (/^WEBVTT(?:[\t \r\n]|$)/.test(trimmed)) return "vtt";
  return "srt";
}

/**
 * Parse SRT, WebVTT, or timed JSON subtitle tracks into normalized SubtitleCues.
 * Preserves optional `secondary` lines if provided in JSON objects.
 */
export function parseSubtitleCues(raw: string, format?: SubtitleTrackFormat): SubtitleCue[] {
  const source = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!source) return [];
  const fmt = format ?? detectSubtitleFormat(source);

  if (fmt === "json") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(source);
    } catch {
      throw new Error("bilingual-subtitles: invalid JSON subtitle payload");
    }
    const obj = parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
    const list = Array.isArray(parsed)
      ? parsed
      : obj && Array.isArray(obj.cues)
        ? obj.cues
        : obj && Array.isArray(obj.segments)
          ? obj.segments
          : obj && Array.isArray(obj.words)
            ? obj.words
            : null;
    if (!list) throw new Error("bilingual-subtitles: JSON must be an array or contain cues/segments");

    const cues: SubtitleCue[] = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i] as Record<string, unknown> | null;
      if (!item || typeof item !== "object") continue;
      const startSec = Number(item.startSec ?? item.start ?? item.start_s);
      const endSec = Number(item.endSec ?? item.end ?? item.end_s);
      const textRaw = item.primary ?? item.text;
      const text = typeof textRaw === "string" ? textRaw.replace(/\s+/g, " ").trim() : "";
      if (!text || !Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) continue;
      const secondaryRaw = item.secondary ?? item.translation;
      const secondary = typeof secondaryRaw === "string" ? secondaryRaw.replace(/\s+/g, " ").trim() : undefined;
      const speaker =
        typeof item.speaker === "string" || typeof item.speaker === "number" ? item.speaker : undefined;
      cues.push({
        id: typeof item.id === "number" && Number.isFinite(item.id) ? item.id : i + 1,
        startSec: Number(startSec.toFixed(3)),
        endSec: Number(endSec.toFixed(3)),
        text,
        ...(secondary ? { secondary } : {}),
        ...(speaker !== undefined ? { speaker } : {}),
      });
    }
    return cues.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  }

  const blocks = source.split(/\n[\t ]*\n+/);
  if (fmt === "vtt" && /^WEBVTT(?:[\t ]|$)/.test(blocks[0].split("\n")[0])) {
    blocks.shift();
  }

  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block.trim().split("\n");
    if (lines.length === 0) continue;
    if (fmt === "vtt" && /^(?:NOTE(?:[\t ]|$)|STYLE\b|REGION\b)/.test(lines[0])) continue;
    const arrowIdx = lines.findIndex((line) => line.includes("-->"));
    if (arrowIdx < 0) continue;
    const timingMatch = /^(\S+)\s+-->\s+(\S+)/.exec(lines[arrowIdx].trim());
    if (!timingMatch) continue;
    const startSec = parseTimestampSec(timingMatch[1]);
    const endSec = parseTimestampSec(timingMatch[2]);
    if (startSec === null || endSec === null || endSec <= startSec) continue;
    const payload = lines.slice(arrowIdx + 1).join("\n").trim();
    const clean = stripInlineTags(payload).replace(/\s+/g, " ").trim();
    if (!clean) continue;
    cues.push({ id: cues.length + 1, startSec, endSec, text: clean });
  }
  return cues.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
}

// ---------- Track alignment & bilingual document builder ----------

function joinTrackFragments(fragments: string[]): string {
  let out = "";
  for (const frag of fragments) {
    const trimmed = frag.trim();
    if (!trimmed) continue;
    if (!out) out = trimmed;
    else out += (needsJoinSpace(out, trimmed) ? " " : "") + trimmed;
  }
  return out;
}

/**
 * Align primary cues and secondary (translation) cues into matched bilingual pairs.
 * Preserves primary cue timestamps so edit points and lip-sync stay locked.
 */
export function alignBilingualTracks(
  primaryCues: readonly SubtitleCue[],
  secondaryCues: readonly SubtitleCue[] = [],
  options: Pick<BilingualLayoutOptions, "alignmentStrategy" | "alignmentToleranceSec"> = {}
): Array<{ startSec: number; endSec: number; primary: string; secondary: string; speaker?: string | number }> {
  const primaries = [...primaryCues]
    .filter((c) => Number.isFinite(c.startSec) && Number.isFinite(c.endSec) && c.endSec > c.startSec && c.text.trim())
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  if (primaries.length === 0) return [];

  const secondaries = [...secondaryCues]
    .filter((c) => Number.isFinite(c.startSec) && Number.isFinite(c.endSec) && c.endSec > c.startSec && c.text.trim())
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  if (secondaries.length === 0) {
    return primaries.map((p) => ({
      startSec: p.startSec,
      endSec: p.endSec,
      primary: p.text.trim(),
      secondary: p.secondary?.trim() ?? "",
      ...(p.speaker !== undefined ? { speaker: p.speaker } : {}),
    }));
  }

  if (options.alignmentStrategy === "index") {
    return primaries.map((p, idx) => ({
      startSec: p.startSec,
      endSec: p.endSec,
      primary: p.text.trim(),
      secondary: secondaries[idx]?.text.trim() ?? p.secondary?.trim() ?? "",
      ...(p.speaker !== undefined ? { speaker: p.speaker } : {}),
    }));
  }

  const tolerance = Math.max(0, options.alignmentToleranceSec ?? 0.15);
  const buckets: string[][] = Array.from({ length: primaries.length }, () => []);
  const assignedSecondary = new Set<number>();

  // Pass 1: Assign each secondary cue to the primary cue with largest overlap (or nearest within tolerance).
  for (let si = 0; si < secondaries.length; si++) {
    const sec = secondaries[si];
    let bestPi = -1;
    let bestOverlap = 0;

    for (let pi = 0; pi < primaries.length; pi++) {
      const pri = primaries[pi];
      const ov = Math.min(pri.endSec, sec.endSec) - Math.max(pri.startSec, sec.startSec);
      if (ov > bestOverlap) {
        bestOverlap = ov;
        bestPi = pi;
      }
    }

    if (bestPi === -1 && tolerance > 0) {
      let bestDist = tolerance + 1e-6;
      for (let pi = 0; pi < primaries.length; pi++) {
        const pri = primaries[pi];
        const dist = sec.endSec <= pri.startSec ? pri.startSec - sec.endSec : sec.startSec >= pri.endSec ? sec.startSec - pri.endSec : 0;
        if (dist <= tolerance && dist < bestDist) {
          bestDist = dist;
          bestPi = pi;
        }
      }
    }

    if (bestPi >= 0) {
      buckets[bestPi].push(sec.text.trim());
      assignedSecondary.add(si);
    }
  }

  // Pass 2: If a primary cue is still empty, check whether a long secondary cue spans across it (>= 40% coverage).
  for (let pi = 0; pi < primaries.length; pi++) {
    if (buckets[pi].length > 0) continue;
    const pri = primaries[pi];
    const priDur = Math.max(0.001, pri.endSec - pri.startSec);
    let bestText = "";
    let bestFrac = 0.4;
    for (let si = 0; si < secondaries.length; si++) {
      const sec = secondaries[si];
      const ov = Math.min(pri.endSec, sec.endSec) - Math.max(pri.startSec, sec.startSec);
      const frac = ov / priDur;
      if (frac >= bestFrac) {
        bestFrac = frac;
        bestText = sec.text.trim();
      }
    }
    if (bestText) buckets[pi].push(bestText);
  }
  void assignedSecondary;

  return primaries.map((p, idx) => ({
    startSec: p.startSec,
    endSec: p.endSec,
    primary: p.text.trim(),
    secondary: joinTrackFragments(buckets[idx]) || p.secondary?.trim() || "",
    ...(p.speaker !== undefined ? { speaker: p.speaker } : {}),
  }));
}

/** Build default dual-style ASS configuration for vertical (9:16) or horizontal (16:9). */
export function defaultBilingualStyle(options: BilingualLayoutOptions = {}): BilingualStyleConfig {
  const vertical = Boolean(options.vertical);
  const playResX = options.playResX ?? (vertical ? 1080 : 1920);
  const playResY = options.playResY ?? (vertical ? 1920 : 1080);

  const primaryDefault: BilingualStyleSpec = vertical
    ? {
        name: "Primary",
        fontName: "Source Han Sans SC",
        fontSize: 64,
        primaryColor: "#FFFFFF",
        outlineColor: "#141418",
        backColor: "#000000",
        bold: true,
        outline: 4,
        shadow: 1,
        alignment: 2,
        marginL: 54,
        marginR: 54,
        marginV: 540,
      }
    : {
        name: "Primary",
        fontName: "Source Han Sans SC",
        fontSize: 58,
        primaryColor: "#FFFFFF",
        outlineColor: "#141418",
        backColor: "#000000",
        bold: true,
        outline: 3,
        shadow: 1,
        alignment: 2,
        marginL: 96,
        marginR: 96,
        marginV: 112,
      };

  const secondaryDefault: BilingualStyleSpec = vertical
    ? {
        name: "Secondary",
        fontName: "Source Han Sans SC",
        fontSize: 40,
        primaryColor: "#FFE28A",
        outlineColor: "#141418",
        backColor: "#000000",
        bold: false,
        outline: 3,
        shadow: 1,
        alignment: 2,
        marginL: 54,
        marginR: 54,
        marginV: 446,
      }
    : {
        name: "Secondary",
        fontName: "Source Han Sans SC",
        fontSize: 36,
        primaryColor: "#FFE28A",
        outlineColor: "#141418",
        backColor: "#000000",
        bold: false,
        outline: 2,
        shadow: 1,
        alignment: 2,
        marginL: 96,
        marginR: 96,
        marginV: 46,
      };

  return {
    playResX,
    playResY,
    primary: { ...primaryDefault, ...options.primaryStyle },
    secondary: { ...secondaryDefault, ...options.secondaryStyle },
  };
}

/**
 * Main entry point: align primary + secondary tracks, apply optical wrapping,
 * compute script-aware CPS & heat alerts, and return a complete BilingualDocument.
 */
export function buildBilingualSubtitles(
  primaryInput: string | readonly SubtitleCue[],
  secondaryInput?: string | readonly SubtitleCue[],
  options: BilingualLayoutOptions = {}
): BilingualDocument {
  const primaryCues = typeof primaryInput === "string" ? parseSubtitleCues(primaryInput) : [...primaryInput];
  const secondaryCues =
    secondaryInput === undefined
      ? []
      : typeof secondaryInput === "string"
        ? parseSubtitleCues(secondaryInput)
        : [...secondaryInput];

  const aligned = alignBilingualTracks(primaryCues, secondaryCues, options);
  const style = defaultBilingualStyle(options);
  const maxPrimaryUnits = options.maxPrimaryUnits ?? (options.vertical ? 22 : 34);
  const maxSecondaryUnits = options.maxSecondaryUnits ?? (options.vertical ? 30 : 46);
  const maxLines = Math.max(1, options.maxLines ?? 2);

  let opticalWrappedCount = 0;
  let kinsokuAdjustedCount = 0;
  let orphanAvoidedCount = 0;
  let alignedCount = 0;
  let missingSecondaryCount = 0;
  let fastCueCount = 0;
  let criticalCueCount = 0;
  let sumPrimaryCps = 0;
  let maxPrimaryCps = 0;
  let sumSecondaryCps = 0;
  let maxSecondaryCps = 0;
  let secondaryScoredCount = 0;
  const hotspotCueIds: number[] = [];

  const cues: BilingualCue[] = aligned.map((pair, idx) => {
    const id = idx + 1;
    const durationSec = Number(Math.max(0.001, pair.endSec - pair.startSec).toFixed(3));
    const pWrap = opticalWrapLine(pair.primary, maxPrimaryUnits, maxLines);
    const sWrap = pair.secondary
      ? opticalWrapLine(pair.secondary, maxSecondaryUnits, maxLines)
      : { lines: [], lineWidths: [], balanced: true, kinsokuAdjusted: false, orphanAvoided: false };

    if (pWrap.lines.length > 1 || sWrap.lines.length > 1) opticalWrappedCount++;
    if (pWrap.kinsokuAdjusted || sWrap.kinsokuAdjusted) kinsokuAdjustedCount++;
    if (pWrap.orphanAvoided || sWrap.orphanAvoided) orphanAvoidedCount++;

    const pSpeed = evaluateReadingSpeed(pair.primary, durationSec, options);
    const sSpeed = evaluateReadingSpeed(pair.secondary, durationSec, options);
    const cpsStatus = worstHeat(pSpeed.heat, sSpeed.heat);

    sumPrimaryCps += pSpeed.cps;
    maxPrimaryCps = Math.max(maxPrimaryCps, pSpeed.cps);
    if (pair.secondary) {
      alignedCount++;
      sumSecondaryCps += sSpeed.cps;
      maxSecondaryCps = Math.max(maxSecondaryCps, sSpeed.cps);
      secondaryScoredCount++;
    } else if (secondaryCues.length > 0) {
      missingSecondaryCount++;
    }

    const warnings: BilingualCueWarning[] = [];
    if (pSpeed.heat === "critical") {
      warnings.push({ code: "primary-cps-critical", severity: "error", value: pSpeed.cps, threshold: pSpeed.criticalThreshold });
    } else if (pSpeed.heat === "fast") {
      warnings.push({ code: "primary-cps-fast", severity: "warning", value: pSpeed.cps, threshold: pSpeed.warnThreshold });
    }

    if (pair.secondary) {
      if (sSpeed.heat === "critical") {
        warnings.push({ code: "secondary-cps-critical", severity: "error", value: sSpeed.cps, threshold: sSpeed.criticalThreshold });
      } else if (sSpeed.heat === "fast") {
        warnings.push({ code: "secondary-cps-fast", severity: "warning", value: sSpeed.cps, threshold: sSpeed.warnThreshold });
      }
    } else if (secondaryCues.length > 0) {
      warnings.push({ code: "missing-secondary", severity: "warning" });
    }

    if (durationSec < 0.45 && pSpeed.chars >= 4) {
      warnings.push({ code: "short-duration", severity: "warning", value: durationSec, threshold: 0.45 });
    }

    if (cpsStatus === "critical") {
      criticalCueCount++;
      hotspotCueIds.push(id);
    } else if (cpsStatus === "fast") {
      fastCueCount++;
      hotspotCueIds.push(id);
    }

    return {
      id,
      startSec: Number(pair.startSec.toFixed(3)),
      endSec: Number(pair.endSec.toFixed(3)),
      durationSec,
      primary: pair.primary,
      secondary: pair.secondary,
      primaryLines: pWrap.lines,
      secondaryLines: sWrap.lines,
      primaryWidths: pWrap.lineWidths,
      secondaryWidths: sWrap.lineWidths,
      primaryCps: pSpeed.cps,
      secondaryCps: sSpeed.cps,
      primaryCpsThreshold: pSpeed.warnThreshold,
      secondaryCpsThreshold: sSpeed.warnThreshold,
      primaryCpsHeat: pSpeed.heat,
      secondaryCpsHeat: sSpeed.heat,
      cpsStatus,
      recommendedMinSec: Math.max(pSpeed.recommendedMinSec, sSpeed.recommendedMinSec),
      warnings,
      ...(pair.speaker !== undefined ? { speaker: pair.speaker } : {}),
    };
  });

  const report: BilingualSubtitleReport = {
    cueCount: cues.length,
    alignedCount,
    missingSecondaryCount,
    avgPrimaryCps: cues.length > 0 ? Number((sumPrimaryCps / cues.length).toFixed(1)) : 0,
    maxPrimaryCps: Number(maxPrimaryCps.toFixed(1)),
    avgSecondaryCps: secondaryScoredCount > 0 ? Number((sumSecondaryCps / secondaryScoredCount).toFixed(1)) : 0,
    maxSecondaryCps: Number(maxSecondaryCps.toFixed(1)),
    fastCueCount,
    criticalCueCount,
    hotspotCueIds,
    opticalWrappedCount,
    kinsokuAdjustedCount,
    orphanAvoidedCount,
    status: criticalCueCount > 0 ? "critical" : fastCueCount > 0 || missingSecondaryCount > 0 ? "warn" : "pass",
  };

  return { cues, report, style };
}

// ---------- Exporters: Dual-style ASS, Bilingual SRT, Bilingual WebVTT ----------

function hexToAss(hex: string, alpha = "00"): string {
  const clean = HEX_COLOR_RE.test(hex) ? hex : "#FFFFFF";
  const r = clean.slice(1, 3).toUpperCase();
  const g = clean.slice(3, 5).toUpperCase();
  const b = clean.slice(5, 7).toUpperCase();
  return `&H${alpha}${b}${g}${r}`;
}

function escapeAss(text: string): string {
  return text.replace(/[{}\\]/g, "");
}

function formatAssClock(sec: number): string {
  const cs = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
}

function formatSrtClock(sec: number): string {
  const total = Math.max(0, Math.round(sec * 1000));
  const ms = total % 1000;
  const s = Math.floor(total / 1000) % 60;
  const m = Math.floor(total / 60_000) % 60;
  const h = Math.floor(total / 3_600_000);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

function formatVttClock(sec: number): string {
  return formatSrtClock(sec).replace(",", ".");
}

function assStyleLine(spec: BilingualStyleSpec, fallbackName: string): string {
  const name = spec.name || fallbackName;
  const primary = hexToAss(spec.primaryColor, "00");
  const outline = hexToAss(spec.outlineColor, "00");
  const back = hexToAss(spec.backColor, "7F");
  const bold = spec.bold ? -1 : 0;
  return `Style: ${name},${spec.fontName},${Math.round(spec.fontSize)},${primary},${primary},${outline},${back},${bold},0,0,0,100,100,0,0,1,${spec.outline},${spec.shadow},${spec.alignment},${Math.round(spec.marginL)},${Math.round(spec.marginR)},${Math.round(spec.marginV)},1`;
}

/** Export a dual-style ASS document with independent Primary and Secondary styles. */
export function exportBilingualAss(doc: BilingualDocument): string {
  const primaryStyleName = doc.style.primary.name || "Primary";
  const secondaryStyleName = doc.style.secondary.name || "Secondary";
  const lines: string[] = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${Math.round(doc.style.playResX)}`,
    `PlayResY: ${Math.round(doc.style.playResY)}`,
    "ScaledBorderAndShadow: yes",
    "WrapStyle: 2",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    assStyleLine(doc.style.primary, "Primary"),
    assStyleLine(doc.style.secondary, "Secondary"),
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  for (const cue of doc.cues) {
    const start = formatAssClock(cue.startSec);
    const end = formatAssClock(cue.endSec);
    const primaryText = cue.primaryLines.map(escapeAss).join("\\N");
    if (primaryText) {
      lines.push(`Dialogue: 0,${start},${end},${primaryStyleName},,0,0,0,,${primaryText}`);
    }
    const secondaryText = cue.secondaryLines.map(escapeAss).join("\\N");
    if (secondaryText) {
      lines.push(`Dialogue: 0,${start},${end},${secondaryStyleName},,0,0,0,,${secondaryText}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

function escapeSrtVttText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Export a bilingual SRT file preserving optical line breaks for both tracks. */
export function exportBilingualSrt(doc: BilingualDocument): string {
  const blocks: string[] = [];
  for (let i = 0; i < doc.cues.length; i++) {
    const cue = doc.cues[i];
    const bodyLines: string[] = [];
    if (cue.primaryLines.length > 0) {
      bodyLines.push(...cue.primaryLines.map(escapeSrtVttText));
    }
    if (cue.secondaryLines.length > 0) {
      bodyLines.push(...cue.secondaryLines.map(escapeSrtVttText));
    }
    if (bodyLines.length === 0) continue;
    blocks.push(
      `${i + 1}\n${formatSrtClock(cue.startSec)} --> ${formatSrtClock(cue.endSec)}\n${bodyLines.join("\n")}\n`
    );
  }
  return blocks.join("\n");
}

/** Export a bilingual WebVTT file with optional CSS STYLE rules for primary/secondary styling. */
export function exportBilingualVtt(
  doc: BilingualDocument,
  options: { styledClasses?: boolean } = {}
): string {
  const styled = options.styledClasses !== false;
  const parts: string[] = ["WEBVTT"];

  if (styled) {
    parts.push(
      [
        "STYLE",
        `::cue(.primary) { color: ${doc.style.primary.primaryColor}; font-weight: ${doc.style.primary.bold ? "700" : "400"}; }`,
        `::cue(.secondary) { color: ${doc.style.secondary.primaryColor}; font-size: 82%; }`,
      ].join("\n")
    );
  }

  for (const cue of doc.cues) {
    const body: string[] = [];
    if (cue.primaryLines.length > 0) {
      const pText = cue.primaryLines.map(escapeSrtVttText).join("\n");
      body.push(styled ? `<c.primary>${pText}</c>` : pText);
    }
    if (cue.secondaryLines.length > 0) {
      const sText = cue.secondaryLines.map(escapeSrtVttText).join("\n");
      body.push(styled ? `<c.secondary>${sText}</c>` : sText);
    }
    if (body.length === 0) continue;
    parts.push(`${formatVttClock(cue.startSec)} --> ${formatVttClock(cue.endSec)}\n${body.join("\n")}`);
  }

  return `${parts.join("\n\n")}\n`;
}

// ---------- Round-trip parsers for bilingual ASS / SRT / VTT ----------

export interface ParsedBilingualEntry {
  startSec: number;
  endSec: number;
  primaryLines: string[];
  secondaryLines: string[];
}

/** Parse an exported dual-style ASS document back into structured primary/secondary cues. */
export function parseBilingualAss(assText: string): ParsedBilingualEntry[] {
  const byWindow = new Map<string, ParsedBilingualEntry>();
  const lines = assText.replace(/\r\n?/g, "\n").split("\n");

  for (const line of lines) {
    if (!line.startsWith("Dialogue:")) continue;
    const fields = line.slice("Dialogue:".length).trim().split(",");
    if (fields.length < 10) continue;
    const startSec = parseTimestampSec(fields[1]);
    const endSec = parseTimestampSec(fields[2]);
    const styleName = fields[3].trim();
    const rawText = fields.slice(9).join(",").trim();
    if (startSec === null || endSec === null || !rawText) continue;
    const key = `${startSec.toFixed(2)}|${endSec.toFixed(2)}`;
    const entry = byWindow.get(key) ?? { startSec, endSec, primaryLines: [], secondaryLines: [] };
    const splitLines = rawText.split(/\\N/i).map((s) => s.replace(/\{\\[^}]*\}/g, "").trim()).filter(Boolean);
    if (styleName.toLowerCase() === "secondary" || styleName.toLowerCase() === "trans") {
      entry.secondaryLines.push(...splitLines);
    } else {
      entry.primaryLines.push(...splitLines);
    }
    byWindow.set(key, entry);
  }

  return Array.from(byWindow.values()).sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
}

/** Parse a bilingual WebVTT file (with `<c.primary>` / `<c.secondary>` or plain lines) back into entries. */
export function parseBilingualVtt(vttText: string): ParsedBilingualEntry[] {
  const blocks = vttText.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim().split(/\n[\t ]*\n+/);
  const out: ParsedBilingualEntry[] = [];

  for (const block of blocks) {
    const lines = block.trim().split("\n");
    if (lines.length === 0 || /^(?:WEBVTT\b|STYLE\b|NOTE\b|REGION\b)/.test(lines[0])) continue;
    const arrowIdx = lines.findIndex((l) => l.includes("-->"));
    if (arrowIdx < 0) continue;
    const timing = /^(\S+)\s+-->\s+(\S+)/.exec(lines[arrowIdx].trim());
    if (!timing) continue;
    const startSec = parseTimestampSec(timing[1]);
    const endSec = parseTimestampSec(timing[2]);
    if (startSec === null || endSec === null) continue;
    const payload = lines.slice(arrowIdx + 1).join("\n");

    const primaryMatch = /<c\.primary>([\s\S]*?)<\/c>/i.exec(payload);
    const secondaryMatch = /<c\.secondary>([\s\S]*?)<\/c>/i.exec(payload);
    if (primaryMatch || secondaryMatch) {
      const primaryLines = primaryMatch
        ? decodeEntities(primaryMatch[1]).split("\n").map((s) => s.trim()).filter(Boolean)
        : [];
      const secondaryLines = secondaryMatch
        ? decodeEntities(secondaryMatch[1]).split("\n").map((s) => s.trim()).filter(Boolean)
        : [];
      out.push({ startSec, endSec, primaryLines, secondaryLines });
    } else {
      const rawLines = decodeEntities(payload).split("\n").map((s) => s.trim()).filter(Boolean);
      out.push({
        startSec,
        endSec,
        primaryLines: rawLines.slice(0, 1),
        secondaryLines: rawLines.slice(1),
      });
    }
  }
  return out;
}

/** Parse a bilingual SRT file back into raw per-cue line groups. */
export function parseBilingualSrt(
  srtText: string
): Array<{ startSec: number; endSec: number; lines: string[] }> {
  const blocks = srtText.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim().split(/\n[\t ]*\n+/);
  const out: Array<{ startSec: number; endSec: number; lines: string[] }> = [];
  for (const block of blocks) {
    const lines = block.trim().split("\n");
    const arrowIdx = lines.findIndex((l) => l.includes("-->"));
    if (arrowIdx < 0) continue;
    const timing = /^(\S+)\s+-->\s+(\S+)/.exec(lines[arrowIdx].trim());
    if (!timing) continue;
    const startSec = parseTimestampSec(timing[1]);
    const endSec = parseTimestampSec(timing[2]);
    if (startSec === null || endSec === null) continue;
    const bodyLines = lines
      .slice(arrowIdx + 1)
      .map((l) => decodeEntities(l).trim())
      .filter(Boolean);
    out.push({ startSec, endSec, lines: bodyLines });
  }
  return out;
}
