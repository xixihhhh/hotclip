/**
 * 质量门规则层(v0.13):在 LLM 复评之外,用确定性规则抓「一眼硬伤」——
 * 开头悬空接续词(所以/但是……=半截话)、结尾没收住(逗号/顿号收尾)、
 * 多人抢话密集(说话人切换频率超阈值,AI 选段在对谈场景命中率只有 4/10)。
 *
 * 三轮调研结论:AI 出片 30-45% 是废片,而 2026 年发废片的代价是账号级的
 * (慢推流 7 天评估/频道分发上限)。质量门的职责是把「选出」和「选完」分开:
 * publish=建议发 / review=需人审 / drop=不建议发。
 *
 * 规则层只降档不升档、只到 review 不到 drop(fail-open:规则误判的代价
 * 必须小)。drop 只能由 LLM 复评给出。纯函数,可单测。
 */
import type { Transcript } from "../transcribe/types";
import type { HighlightCandidate, LlmConfig } from "../../shared/api-types";
import { clipDurationSec } from "../../shared/pieces";

/** 质量门档位:建议发 / 需人审 / 不建议发。 */
export type GateTier = "publish" | "review" | "drop";

/**
 * 悬空接续词:出现在片段第一句开头,说明上一句被切掉了、观众听着像半截话。
 * 只收「几乎不可能是完整开场」的词——「其实/说白了」这类反而是常见的
 * 金句开头,不能进清单。
 */
const DANGLING_OPENERS_ZH = [
  "所以说",
  "所以",
  "但是",
  "但就是",
  "然后呢",
  "然后",
  "而且",
  "并且",
  "不过",
  "可是",
  "否则",
  "要不然",
  "于是",
  "接着",
  "还有就是",
  "另外",
  "总之",
  "综上",
];

const DANGLING_OPENER_EN = /^(?:so|but|and|then|also|because|however|anyway|therefore)\b/i;

/** 开头是不是悬空的半截话。 */
export function openingDangles(text: string): boolean {
  const t = text.trim().replace(/^[「『"'“‘([]+/, "");
  if (!t) return false;
  if (DANGLING_OPENER_EN.test(t)) return true;
  return DANGLING_OPENERS_ZH.some((w) => t.startsWith(w));
}

/**
 * 结尾没收住:以逗号/顿号/冒号/分号/破折号结尾 = 明显话没说完。
 * 只抓硬伤——「无标点结尾」不算(ASR 丢句尾标点太常见,误报会刷屏)。
 */
export function endingUnfinished(text: string): boolean {
  const t = text.trim().replace(/[」』"'”’)\]]+$/, "");
  if (!t) return false;
  return /[，,、：:;；—–-]$/.test(t);
}

/** 说话人切换密度阈值(次/分钟):超过就是抢话/碎片对谈,单独看大概率听不懂。 */
export const SPEAKER_TANGLE_PER_MIN = 10;

/**
 * 多人抢话密集:候选范围内说话人切换次数按分钟折算超阈值。
 * 只在真的做过说话人分离(≥2 人)时才有意义;单说话人/未分离一律 false。
 */
export function speakerTangled(
  transcript: Transcript,
  candidate: Pick<HighlightCandidate, "startSec" | "endSec" | "pieces">
): boolean {
  const ranges =
    candidate.pieces && candidate.pieces.length > 1
      ? candidate.pieces
      : [{ startSec: candidate.startSec, endSec: candidate.endSec }];
  let switches = 0;
  let prev: number | undefined;
  let sawSpeaker = false;
  const speakers = new Set<number>();
  for (const r of ranges) {
    for (const s of transcript.segments) {
      if (s.endSec <= r.startSec || s.startSec >= r.endSec) continue;
      if (s.speaker === undefined) continue;
      sawSpeaker = true;
      speakers.add(s.speaker);
      if (prev !== undefined && s.speaker !== prev) switches++;
      prev = s.speaker;
    }
  }
  if (!sawSpeaker || speakers.size < 2) return false;
  const durMin = Math.max(1 / 60, clipDurationSec(candidate) / 60);
  return switches / durMin > SPEAKER_TANGLE_PER_MIN;
}

/** 单条候选的规则层检查结果(zh 决定给用户看的原因文案语言)。 */
export function ruleGateIssues(
  transcript: Transcript,
  candidate: HighlightCandidate,
  zh: boolean
): string[] {
  // 信号候选(跳舞/萌宠等)不是按原话切的,文本规则对它没有意义
  if (candidate.boundary === "signal") return [];
  const issues: string[] = [];
  if (openingDangles(candidate.text)) {
    issues.push(zh ? "开头像半截话(悬空接续词)" : "opens mid-thought (dangling connective)");
  }
  if (endingUnfinished(candidate.text)) {
    issues.push(zh ? "结尾没收住(截在逗号上)" : "ends unfinished (cut on a comma)");
  }
  if (speakerTangled(transcript, candidate)) {
    issues.push(zh ? "多人抢话密集,单独看可能听不懂" : "dense speaker overlap, may not stand alone");
  }
  return issues;
}

/**
 * 把规则层结论并进候选:
 * - 有硬伤且当前是 publish(或 LLM 复评没跑,gate 缺省)→ 降为 review;
 * - 绝不升档、绝不给 drop(drop 只能由 LLM 复评判);
 * - 原因追加进 gateNotes(证据链给人看)。
 */
export function applyRuleGate(
  transcript: Transcript,
  candidates: HighlightCandidate[],
  zh: boolean
): HighlightCandidate[] {
  return candidates.map((c) => {
    const issues = ruleGateIssues(transcript, c, zh);
    if (issues.length === 0) return c;
    const demote = c.gate === "publish" || c.gate === undefined;
    return {
      ...c,
      gate: demote ? "review" : c.gate,
      // 需人审不等于不推荐导出;recommended 只跟 LLM 的 keep/verdict 走,
      // 规则降档只影响 UI 档位与提示,不静默改变选中状态之外的行为
      gateNotes: [...(c.gateNotes ?? []), ...issues],
    };
  });
}

// ---------- Head-to-head Listwise / Pairwise Tournament Reranker (7B–9B compact local LLMs) ----------

/** Maximum top shortlisted candidates sent to the listwise/pairwise reranker. */
export const LISTWISE_RERANK_MAX_CANDIDATES = 12;

/** Injected chat completion callable (mirrors prefilter.ts; avoids circular imports & simplifies testing). */
export type RerankChatFn = (
  llm: LlmConfig,
  system: string,
  user: string,
  signal?: AbortSignal
) => Promise<string>;

export interface PairwiseMatch {
  winner: number;
  loser: number;
  reason?: string;
}

export interface ParsedListwiseRerank {
  rankedIds: number[];
  matches: PairwiseMatch[];
  notes: Record<number, string>;
}

export interface ListwiseRerankOptions {
  llm: LlmConfig;
  chat: RerankChatFn;
  zh?: boolean;
  /** Explicit opt-in (true) or opt-out (false). When omitted, auto-triggers for compact local models. */
  enabled?: boolean;
  /** Shortlist size cap (clamped to 2..LISTWISE_RERANK_MAX_CANDIDATES). */
  maxCandidates?: number;
  signal?: AbortSignal;
}

export interface ListwiseRerankResult {
  candidates: HighlightCandidate[];
  applied: boolean;
  shortlistedCount: number;
  rankedIds: number[];
  matches: PairwiseMatch[];
  fallbackReason?: "disabled" | "too-few-candidates" | "llm-error" | "invalid-json" | "invalid-schema";
}

/** Explicit large parameter sizes (>=15B) that calibrate absolute scores reasonably on their own. */
const LARGE_PARAM_TAG_RE = /(?:^|[:/_-])(?:1[5-9]|[2-9]\d|\d{3,})(?:\.\d+)?b(?=$|[:/_-])/i;
/** Known frontier cloud model families where absolute scoring already separates candidates cleanly. */
const FRONTIER_MODEL_RE =
  /(?:^|[:/_-])(?:gpt-[45]|o[134](?:[-_]|$)|claude|sonnet|opus|gemini-(?:3(?:\.\d+)?|2\.5|2\.0|1\.5)-(?:pro|flash)|deepseek-(?:chat|reasoner|v[234](?:\.\d+)?)|qwen-max|qwen-plus|qwen3\.5-flash|kimi-|glm-4(?:\.\d+|-plus)|doubao-pro)/i;
/** Compact parameter size tags (0.5B..14B, plus edge tags like e2b/e4b). */
const COMPACT_PARAM_TAG_RE =
  /(?:^|[:/_-])(?:0\.[5-9]|1(?:\.\d+)?|2(?:\.\d+)?|3(?:\.\d+)?|4(?:\.\d+)?|6|7|8|9|10|11|12|14|e[1-9])b(?=$|[:/_-])/i;
/** Well-known compact Ollama model defaults when users omit the size tag (e.g. `gemma4`, `llama3`, `qwen3`). */
const COMPACT_FAMILY_DEFAULT_RE =
  /^(?:[\w.-]+\/)?(?:gemma4|gemma3|gemma2|gemma|llama3(?:\.[12])?|qwen3|qwen2\.5|mistral|ministral|phi3|phi4-mini|smollm2?|tinyllama)(?::(?:latest|mini|small|instruct|chat|it))?$/i;

/**
 * Decide whether to run head-to-head listwise/pairwise reranking.
 * Compact local models (7B–9B Ollama such as `qwen3:8b`, `gemma4`, `llama3:8b`)
 * frequently clump absolute 0–100 scores into a narrow band (80–86); relative
 * comparison fixes ordering without incurring extra calls on frontier models.
 */
export function shouldUseListwiseRerank(
  modelId: string,
  opts?: { enabled?: boolean; candidateCount?: number }
): boolean {
  if (opts?.candidateCount !== undefined && opts.candidateCount < 2) return false;
  if (opts?.enabled === false) return false;
  if (opts?.enabled === true) return true;
  const id = (modelId ?? "").trim().toLowerCase();
  if (!id) return false;
  if (LARGE_PARAM_TAG_RE.test(id) || FRONTIER_MODEL_RE.test(id)) return false;
  return COMPACT_PARAM_TAG_RE.test(id) || COMPACT_FAMILY_DEFAULT_RE.test(id);
}

/** Build the compact head-to-head comparison prompt for up to 12 shortlisted candidates. */
export function buildListwiseRerankPrompt(
  shortlist: HighlightCandidate[],
  zh: boolean,
  modelId = ""
): { system: string; user: string } {
  const system = zh
    ? `你是短视频切片评审裁判。小参数模型单独打 0-100 分容易扎堆，请改为两两横向比较（Head-to-Head）后直接给所有候选排唯一名次。
评判优先级：(1) 前 3 秒钩子停留力 (2) 脱离上下文也能独立听懂 (3) 情绪/反转/实用干货爆发力。
严格只输出 JSON，不要解释或多余文字：
{"rankedIds":[最强的id,次强的id,...],"matches":[{"winner":id,"loser":id,"reason":"一句话胜因"}],"notes":{"id":"一句话点评"}}`
    : `You are a head-to-head short-form clip judge. Absolute 0-100 scores clump together on compact models, so compare candidates directly against each other and output one strict ranking from strongest (#1) to weakest.
Judge by: (1) 3-second scroll-stopping opening hook, (2) standalone clarity without prior context, (3) punchline/twist/saveable value payoff.
Output STRICT JSON only, no extra text:
{"rankedIds":[bestId,secondId,...],"matches":[{"winner":id,"loser":id,"reason":"short reason"}],"notes":{"id":"short note"}}`;

  const blocks = shortlist.map((c) => {
    const dur = Math.round(clipDurationSec(c));
    const snippet = c.text.replace(/\s+/g, " ").trim().slice(0, 240);
    const hook = c.hook.replace(/\s+/g, " ").trim().slice(0, 120);
    return zh
      ? `[${c.id}] 《${c.title}》 (${dur}s, 初评${c.score}${c.recommended ? "" : ", 待复核"})\n  钩子: ${hook || "(无)"}\n  内容: ${snippet}`
      : `[${c.id}] "${c.title}" (${dur}s, raw ${c.score}${c.recommended ? "" : ", flagged"})\n  Hook: ${hook || "(none)"}\n  Text: ${snippet}`;
  });
  const noThink = /qwen3/i.test(modelId) ? "\n/no_think" : "";
  const header = zh
    ? `请横向比较以下 ${shortlist.length} 条候选，按爆款概率从高到低排入 rankedIds（必须使用真实 id，不可编造）：\n\n`
    : `Compare these ${shortlist.length} candidates head-to-head and order ALL of them best-to-worst in rankedIds (use ONLY the real bracketed IDs):\n\n`;
  return { system, user: `${header}${blocks.join("\n\n")}${noThink}` };
}

function stripThinkAndFences(raw: string): string {
  const noThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fenced = noThink.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/i);
  const body = fenced ? fenced[1].trim() : noThink;
  const brace = body.match(/\{[\s\S]*\}/);
  return brace ? brace[0].trim() : body;
}

function parseValidId(value: unknown, validIds: Set<number>): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\s*\d+\s*$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(n) || !validIds.has(n)) return null;
  return n;
}

/** Derive a deterministic Copeland tournament ranking from valid head-to-head matches. */
function rankFromMatches(matches: PairwiseMatch[]): number[] {
  const stats = new Map<number, { wins: number; losses: number }>();
  const ensure = (id: number): { wins: number; losses: number } => {
    let s = stats.get(id);
    if (!s) {
      s = { wins: 0, losses: 0 };
      stats.set(id, s);
    }
    return s;
  };
  for (const m of matches) {
    ensure(m.winner).wins++;
    ensure(m.loser).losses++;
  }
  return [...stats.entries()]
    .sort((a, b) => {
      const scoreDiff = (b[1].wins - b[1].losses) - (a[1].wins - a[1].losses);
      if (scoreDiff !== 0) return scoreDiff;
      if (b[1].wins !== a[1].wins) return b[1].wins - a[1].wins;
      return a[0] - b[0];
    })
    .map(([id]) => id);
}

/**
 * Strictly parse & validate a listwise/pairwise reranker JSON response.
 * Drops unknown/duplicate IDs; requires at least 2 valid shortlist IDs to accept.
 */
export function parseListwiseRerankResponse(
  content: string,
  validIds: Set<number>
): { ok: true; data: ParsedListwiseRerank } | { ok: false; reason: "invalid-json" | "invalid-schema" } {
  if (!content || typeof content !== "string") return { ok: false, reason: "invalid-json" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripThinkAndFences(content));
  } catch {
    return { ok: false, reason: "invalid-json" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "invalid-schema" };
  }
  const obj = parsed as Record<string, unknown>;

  const matches: PairwiseMatch[] = [];
  if (Array.isArray(obj.matches)) {
    for (const item of obj.matches) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const m = item as Record<string, unknown>;
      const winner = parseValidId(m.winner, validIds);
      const loser = parseValidId(m.loser, validIds);
      if (winner === null || loser === null || winner === loser) continue;
      const reason = typeof m.reason === "string" && m.reason.trim() ? m.reason.trim().slice(0, 120) : undefined;
      matches.push({ winner, loser, ...(reason ? { reason } : {}) });
    }
  }

  const notes: Record<number, string> = {};
  if (obj.notes && typeof obj.notes === "object" && !Array.isArray(obj.notes)) {
    for (const [k, v] of Object.entries(obj.notes as Record<string, unknown>)) {
      const id = parseValidId(k, validIds);
      if (id !== null && typeof v === "string" && v.trim()) {
        notes[id] = v.trim().slice(0, 140);
      }
    }
  }

  const rankedIds: number[] = [];
  const seen = new Set<number>();
  if (Array.isArray(obj.rankedIds)) {
    for (const rawId of obj.rankedIds) {
      const id = parseValidId(rawId, validIds);
      if (id !== null && !seen.has(id)) {
        seen.add(id);
        rankedIds.push(id);
      }
    }
  }

  // Fallback to pairwise tournament ordering when `rankedIds` was omitted but valid matches were provided.
  if (rankedIds.length < 2 && matches.length > 0) {
    const derived = rankFromMatches(matches);
    for (const id of derived) {
      if (!seen.has(id)) {
        seen.add(id);
        rankedIds.push(id);
      }
    }
  }

  if (rankedIds.length < 2) {
    return { ok: false, reason: "invalid-schema" };
  }

  return { ok: true, data: { rankedIds, matches, notes } };
}

/**
 * Calibrate tightly clumped scores from a listwise ranking into clean monotonic
 * scores within each recommendation tier (recommended: 74..97, rejected: 50..69),
 * preserving any un-shortlisted tail below the shortlist.
 */
export function calibrateListwiseScores(
  candidates: HighlightCandidate[],
  rankedShortlistIds: number[],
  notes: Record<number, string> = {}
): HighlightCandidate[] {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const shortlistSet = new Set(rankedShortlistIds);
  const orderedShortlist = rankedShortlistIds
    .map((id) => byId.get(id))
    .filter((c): c is HighlightCandidate => c !== undefined);

  const assignTier = (
    items: HighlightCandidate[],
    top: number,
    floor: number,
    maxStep: number
  ): Map<number, number> => {
    const scores = new Map<number, number>();
    if (items.length === 0) return scores;
    if (items.length === 1) {
      scores.set(items[0].id, Math.min(99, Math.max(top - 2, items[0].score)));
      return scores;
    }
    const spread = Math.min(top - floor, (items.length - 1) * maxStep);
    const bottom = top - spread;
    items.forEach((c, idx) => {
      const calibrated = Math.round(top - (spread * idx) / (items.length - 1));
      scores.set(c.id, Math.max(bottom, Math.min(top, calibrated)));
    });
    return scores;
  };

  const recShort = orderedShortlist.filter((c) => c.recommended);
  const rejShort = orderedShortlist.filter((c) => !c.recommended);
  const recScores = assignTier(recShort, 97, 74, 4);
  const rejScores = assignTier(rejShort, 69, 50, 4);
  const lowestRec = recShort.length > 0 ? Math.min(...recScores.values()) : 74;
  const lowestRej = rejShort.length > 0 ? Math.min(...rejScores.values()) : 50;

  const updated = candidates.map((c) => {
    if (shortlistSet.has(c.id)) {
      const score = (c.recommended ? recScores : rejScores).get(c.id) ?? c.score;
      const note = notes[c.id];
      return {
        ...c,
        score,
        ...(!c.reviewNote && note ? { reviewNote: note } : {}),
      };
    }
    // Non-shortlisted tail stays strictly below the lowest shortlisted peer in its tier.
    const cap = c.recommended ? Math.max(71, lowestRec - 1) : Math.max(40, lowestRej - 1);
    return { ...c, score: Math.min(c.score, cap) };
  });

  const rankIndex = new Map(rankedShortlistIds.map((id, i) => [id, i]));
  return updated.sort((a, b) => {
    if (a.recommended !== b.recommended) return Number(b.recommended) - Number(a.recommended);
    const ra = rankIndex.get(a.id);
    const rb = rankIndex.get(b.id);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return b.score - a.score || a.startSec - b.startSec;
  });
}

/**
 * Opt-in / auto-triggered head-to-head listwise reranker over top shortlisted
 * candidates (up to 12). Zero extra LLM calls when disabled or when using a
 * frontier model; fails open with original candidates on any LLM/JSON error.
 */
export async function rerankCandidatesListwise(
  candidates: HighlightCandidate[],
  opts: ListwiseRerankOptions
): Promise<ListwiseRerankResult> {
  if (candidates.length < 2) {
    return {
      candidates,
      applied: false,
      shortlistedCount: candidates.length,
      rankedIds: [],
      matches: [],
      fallbackReason: "too-few-candidates",
    };
  }
  if (!shouldUseListwiseRerank(opts.llm.model, { enabled: opts.enabled, candidateCount: candidates.length })) {
    return {
      candidates,
      applied: false,
      shortlistedCount: 0,
      rankedIds: [],
      matches: [],
      fallbackReason: "disabled",
    };
  }

  const cap = Math.max(2, Math.min(LISTWISE_RERANK_MAX_CANDIDATES, opts.maxCandidates ?? LISTWISE_RERANK_MAX_CANDIDATES));
  const shortlist = [...candidates]
    .sort((a, b) => Number(b.recommended) - Number(a.recommended) || b.score - a.score || a.id - b.id)
    .slice(0, cap);
  const shortlistIds = shortlist.map((c) => c.id);
  const validIds = new Set(shortlistIds);
  const { system, user } = buildListwiseRerankPrompt(shortlist, opts.zh ?? false, opts.llm.model);

  let raw: string;
  try {
    raw = await opts.chat(opts.llm, system, user, opts.signal);
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    return {
      candidates,
      applied: false,
      shortlistedCount: shortlist.length,
      rankedIds: [],
      matches: [],
      fallbackReason: "llm-error",
    };
  }

  const parsed = parseListwiseRerankResponse(raw, validIds);
  if (!parsed.ok) {
    return {
      candidates,
      applied: false,
      shortlistedCount: shortlist.length,
      rankedIds: [],
      matches: [],
      fallbackReason: parsed.reason,
    };
  }

  // Deterministic completion if the LLM returned a valid partial ranking:
  // preserve its explicit order and append omitted shortlist items in prior score order.
  const seen = new Set(parsed.data.rankedIds);
  const completedRankedIds = [
    ...parsed.data.rankedIds,
    ...shortlistIds.filter((id) => !seen.has(id)),
  ];

  const reranked = calibrateListwiseScores(candidates, completedRankedIds, parsed.data.notes);
  return {
    candidates: reranked,
    applied: true,
    shortlistedCount: shortlist.length,
    rankedIds: completedRankedIds,
    matches: parsed.data.matches,
  };
}
