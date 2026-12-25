/**
 * Creator Profiles (Channel Knowledge Graph):
 * Persistent per-channel local JSON profile capturing recurring guests/entities,
 * signature catchphrases/inside jokes, recurring series themes, and preferred
 * opening hook styles.
 *
 * Feeds highlight detection in two strictly bounded ways:
 *  1. `buildCreatorProfilePromptHint(profile, zh)` — concise advisory prompt block.
 *  2. `computeCreatorProfileBoost(candidate, profile)` — capped additive score
 *     boost (<= CREATOR_PROFILE_MAX_BOOST = 8) so channel familiarity nudges
 *     on-brand moments without ever overriding genuine highlight quality.
 *
 * All disk I/O uses safe channel-ID sanitization (path-traversal immune),
 * atomic temp-file + rename writes, and fail-open reads.
 */
import { createHash } from "crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "fs/promises";
import { dirname, join, relative, resolve, sep } from "path";
import type { HighlightCandidate } from "../shared/api-types";

export const CREATOR_PROFILE_VERSION = 1 as const;
export const CREATOR_PROFILE_MAX_BOOST = 8;
export const CREATOR_PROFILE_MAX_PROMPT_CHARS = 900;

const MAX_ENTITIES = 40;
const MAX_ALIASES_PER_ENTITY = 8;
const MAX_CATCHPHRASES = 30;
const MAX_SERIES_THEMES = 20;
const MAX_HOOK_STYLES = 12;
const MAX_LABEL_CHARS = 80;
const MAX_NOTES_CHARS = 280;

export interface CreatorEntity {
  name: string;
  role?: string;
  aliases?: string[];
}

export interface CreatorProfile {
  version: typeof CREATOR_PROFILE_VERSION;
  channelId: string;
  channelName: string;
  /** Recurring guests, co-hosts, characters, products, or brands. */
  entities: CreatorEntity[];
  /** Signature catchphrases, inside jokes, or recurring memes. */
  catchphrases: string[];
  /** Recurring series, formats, or signature themes. */
  seriesThemes: string[];
  /** Preferred opening hook styles (e.g. "contrarian-claim", "cold-open-conflict", "number-payoff", "question-hook"). */
  preferredHookStyles: string[];
  /** Optional freeform audience/tone notes. */
  notes?: string;
  updatedAt: string;
}

export interface CreatorProfileInput {
  channelId: string;
  channelName?: string;
  entities?: Array<string | CreatorEntity>;
  catchphrases?: string[];
  seriesThemes?: string[];
  preferredHookStyles?: string[];
  notes?: string;
  updatedAt?: string;
}

export interface CreatorProfileMatch {
  /** Additive highlight score boost, strictly capped at [0, CREATOR_PROFILE_MAX_BOOST]. */
  boost: number;
  matchedEntities: string[];
  matchedCatchphrases: string[];
  matchedThemes: string[];
  matchedHookStyles: string[];
}

function cleanLabel(value: unknown, maxLen = MAX_LABEL_CHARS): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function dedupeStrings(values: unknown, maxCount: number, maxLen = MAX_LABEL_CHARS): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const cleaned = cleanLabel(raw, maxLen);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxCount) break;
  }
  return out;
}

function normalizeEntities(raw: unknown): CreatorEntity[] {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map<string, CreatorEntity>();
  for (const item of raw) {
    let name = "";
    let role = "";
    let aliases: string[] = [];
    if (typeof item === "string") {
      name = cleanLabel(item);
    } else if (item && typeof item === "object" && !Array.isArray(item)) {
      const obj = item as Record<string, unknown>;
      name = cleanLabel(obj.name);
      role = cleanLabel(obj.role, 40);
      aliases = dedupeStrings(obj.aliases, MAX_ALIASES_PER_ENTITY);
    }
    if (!name) continue;
    const key = name.toLowerCase();
    const existing = byKey.get(key);
    if (existing) {
      const mergedAliases = dedupeStrings(
        [...(existing.aliases ?? []), ...aliases].filter((a) => a.toLowerCase() !== key),
        MAX_ALIASES_PER_ENTITY
      );
      existing.role = existing.role || role || undefined;
      existing.aliases = mergedAliases.length > 0 ? mergedAliases : undefined;
      continue;
    }
    if (byKey.size >= MAX_ENTITIES) break;
    const filteredAliases = aliases.filter((a) => a.toLowerCase() !== key);
    byKey.set(key, {
      name,
      ...(role ? { role } : {}),
      ...(filteredAliases.length > 0 ? { aliases: filteredAliases } : {}),
    });
  }
  return [...byKey.values()];
}

/**
 * Normalize and validate an untrusted or partial profile input.
 * Returns null if `channelId` is empty.
 */
export function normalizeCreatorProfile(raw: unknown): CreatorProfile | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const channelId = cleanLabel(obj.channelId, 120);
  if (!channelId) return null;
  const channelName = cleanLabel(obj.channelName, 120) || channelId;
  const notes = cleanLabel(obj.notes, MAX_NOTES_CHARS);
  const updatedAt =
    typeof obj.updatedAt === "string" && obj.updatedAt.trim()
      ? obj.updatedAt.trim()
      : new Date().toISOString();

  return {
    version: CREATOR_PROFILE_VERSION,
    channelId,
    channelName,
    entities: normalizeEntities(obj.entities),
    catchphrases: dedupeStrings(obj.catchphrases, MAX_CATCHPHRASES),
    seriesThemes: dedupeStrings(obj.seriesThemes, MAX_SERIES_THEMES),
    preferredHookStyles: dedupeStrings(obj.preferredHookStyles, MAX_HOOK_STYLES),
    ...(notes ? { notes } : {}),
    updatedAt,
  };
}

/** Merge new channel knowledge onto an existing profile without losing prior entries. */
export function mergeCreatorProfile(
  existing: CreatorProfile | null,
  patch: CreatorProfileInput
): CreatorProfile {
  const normalized = normalizeCreatorProfile({
    channelId: patch.channelId || existing?.channelId || "",
    channelName: patch.channelName ?? existing?.channelName,
    entities: [...(existing?.entities ?? []), ...(patch.entities ?? [])],
    catchphrases: [...(existing?.catchphrases ?? []), ...(patch.catchphrases ?? [])],
    seriesThemes: [...(existing?.seriesThemes ?? []), ...(patch.seriesThemes ?? [])],
    preferredHookStyles: [...(existing?.preferredHookStyles ?? []), ...(patch.preferredHookStyles ?? [])],
    notes: patch.notes !== undefined ? patch.notes : existing?.notes,
    updatedAt: patch.updatedAt ?? new Date().toISOString(),
  });
  if (!normalized) throw new Error("creator profile requires a non-empty channelId");
  return normalized;
}

/** Convert an arbitrary channel ID (e.g. `UC_xyz`, `@creator`, URLs) into a traversal-safe filename stem. */
export function sanitizeChannelId(channelId: string): string {
  const trimmed = channelId.trim();
  if (!trimmed) throw new Error("channelId must not be empty");
  const slug = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const hash = createHash("sha256").update(trimmed).digest("hex").slice(0, 10);
  return slug ? `${slug}-${hash}` : `channel-${hash}`;
}

function profilesDir(userDataDir: string): string {
  return join(userDataDir, "creator-profiles");
}

/** Deterministic, path-traversal-safe disk path for a channel profile JSON file. */
export function creatorProfilePath(userDataDir: string, channelId: string): string {
  const root = resolve(profilesDir(userDataDir));
  const candidate = resolve(root, `${sanitizeChannelId(channelId)}.json`);
  const rel = relative(root, candidate);
  if (!rel || rel.startsWith(`..${sep}`) || rel === "..") {
    throw new Error("unsafe creator profile path");
  }
  return candidate;
}

/** Load one channel profile from disk; missing or corrupt files fail open to null. */
export async function loadCreatorProfile(
  userDataDir: string,
  channelId: string
): Promise<CreatorProfile | null> {
  let filePath: string;
  try {
    filePath = creatorProfilePath(userDataDir, channelId);
  } catch {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(await readFile(filePath, "utf8"));
    return normalizeCreatorProfile(parsed);
  } catch {
    return null;
  }
}

/** Validate, normalize, and atomically persist a channel profile to disk. */
export async function saveCreatorProfile(
  userDataDir: string,
  input: CreatorProfileInput
): Promise<CreatorProfile> {
  const profile = normalizeCreatorProfile({ ...input, updatedAt: input.updatedAt ?? new Date().toISOString() });
  if (!profile) throw new Error("creator profile requires a non-empty channelId");
  const filePath = creatorProfilePath(userDataDir, profile.channelId);
  await mkdir(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmpPath, JSON.stringify(profile, null, 2), { encoding: "utf8", mode: 0o600 });
  await rename(tmpPath, filePath);
  return profile;
}

/** List all readable creator profiles stored under `userDataDir`, newest first. */
export async function listCreatorProfiles(userDataDir: string): Promise<CreatorProfile[]> {
  const dir = profilesDir(userDataDir);
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return [];
  }
  const profiles: CreatorProfile[] = [];
  for (const name of files) {
    if (!name.endsWith(".json")) continue;
    try {
      const parsed: unknown = JSON.parse(await readFile(join(dir, name), "utf8"));
      const normalized = normalizeCreatorProfile(parsed);
      if (normalized) profiles.push(normalized);
    } catch {
      // Skip corrupt files cleanly
    }
  }
  return profiles.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.channelName.localeCompare(b.channelName));
}

/** Remove one persisted channel profile; returns true if deleted, false if absent. */
export async function deleteCreatorProfile(userDataDir: string, channelId: string): Promise<boolean> {
  let filePath: string;
  try {
    filePath = creatorProfilePath(userDataDir, channelId);
  } catch {
    return false;
  }
  try {
    await rm(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Build a concise, bounded bilingual prompt hint block from a CreatorProfile.
 * Returns "" when profile is null/empty so zero tokens are spent when unused.
 */
export function buildCreatorProfilePromptHint(
  profile: CreatorProfile | null | undefined,
  zh: boolean
): string {
  if (!profile) return "";
  const hasKnowledge =
    profile.entities.length > 0 ||
    profile.catchphrases.length > 0 ||
    profile.seriesThemes.length > 0 ||
    profile.preferredHookStyles.length > 0 ||
    Boolean(profile.notes);
  if (!hasKnowledge) return "";

  const sepChar = zh ? "、" : ", ";
  const lines: string[] = [
    zh
      ? `\n\n【频道知识画像: ${profile.channelName}】(仅作辅助上下文，内容质量仍是第一判据)`
      : `\n\n[Creator Channel Profile: ${profile.channelName}] (advisory context only — standalone clip quality still rules)`,
  ];

  if (profile.entities.length > 0) {
    const rendered = profile.entities
      .slice(0, 12)
      .map((e) => {
        const meta = [e.role, e.aliases?.length ? `aka ${e.aliases.slice(0, 2).join("/")}` : ""]
          .filter(Boolean)
          .join(", ");
        return meta ? `${e.name}(${meta})` : e.name;
      })
      .join(sepChar);
    lines.push(zh ? `- 常驻人物/嘉宾/实体: ${rendered}` : `- Recurring people/guests/entities: ${rendered}`);
  }
  if (profile.catchphrases.length > 0) {
    lines.push(
      zh
        ? `- 频道热梗/口头禅(出现时观众互动高): ${profile.catchphrases.slice(0, 10).join(sepChar)}`
        : `- Signature catchphrases/inside jokes: ${profile.catchphrases.slice(0, 10).join(sepChar)}`
    );
  }
  if (profile.seriesThemes.length > 0) {
    lines.push(
      zh
        ? `- 常设栏目/核心主题: ${profile.seriesThemes.slice(0, 8).join(sepChar)}`
        : `- Recurring series & themes: ${profile.seriesThemes.slice(0, 8).join(sepChar)}`
    );
  }
  if (profile.preferredHookStyles.length > 0) {
    lines.push(
      zh
        ? `- 偏好开场钩子风格: ${profile.preferredHookStyles.slice(0, 6).join(sepChar)}`
        : `- Preferred opening hook styles: ${profile.preferredHookStyles.slice(0, 6).join(sepChar)}`
    );
  }
  if (profile.notes) {
    lines.push(zh ? `- 频道补充说明: ${profile.notes}` : `- Channel notes: ${profile.notes}`);
  }

  const joined = lines.join("\n");
  if (joined.length <= CREATOR_PROFILE_MAX_PROMPT_CHARS) return joined;
  return `${joined.slice(0, CREATOR_PROFILE_MAX_PROMPT_CHARS - 1)}…`;
}

/** Lightweight opening-hook pattern matchers keyed by common style labels. */
const HOOK_STYLE_PATTERNS: Array<{ styleRe: RegExp; hookRe: RegExp }> = [
  {
    styleRe: /contrarian|counterintuitive|myth|debunk|反转|反常识|打脸/i,
    hookRe: /\b(?:actually|wrong|never|stop|nobody|myth|lie|truth|turns out|don'?t)\b|其实|别再|你以为|真相|根本不是|千万别/i,
  },
  {
    styleRe: /question|curiosity|悬念|提问|反问/i,
    hookRe: /[?？]|\b(?:why|how|what if|ever wondered|did you know)\b|为什么|你知道吗|你有没有/i,
  },
  {
    styleRe: /number|stat|data|metric|list|checklist|数字|数据|清单|干货/i,
    hookRe: /\b\d+(?:\.\d+)?[%xXkKmM+]?|\$\d+|(?:\d+\s*(?:steps?|tips?|rules?|ways?|months?|days?|hours?))|(?:\d+%|\d+个|\d+步|\d+招)/i,
  },
  {
    styleRe: /conflict|debate|argument|cold[- ]?open|冲突|争论|翻车/i,
    hookRe: /\b(?:disagree|bullshit|ridiculous|failed|disaster|caught|lied|broke|insane)\b|反对|胡说|翻车|打脸|离谱|吵起来/i,
  },
  {
    styleRe: /reveal|secret|confession|揭秘|坦白|秘密/i,
    hookRe: /\b(?:secret|confess|honestly|admit|nobody tells you|behind the scenes)\b|秘密|坦白|说实话|没人告诉你/i,
  },
];

function containsPhrase(haystackLower: string, needle: string): boolean {
  const n = needle.trim().toLowerCase();
  if (!n) return false;
  // For pure ASCII short tokens (<=3 chars), require word boundary so "ai" doesn't match "wait".
  if (/^[a-z0-9]{1,3}$/.test(n)) {
    const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(haystackLower);
  }
  return haystackLower.includes(n);
}

/**
 * Compute a strictly capped additive highlight boost (0..CREATOR_PROFILE_MAX_BOOST)
 * when a candidate aligns with a channel's recurring entities, catchphrases,
 * series themes, or preferred hook styles. Pure & deterministic.
 */
export function computeCreatorProfileBoost(
  candidate: Pick<HighlightCandidate, "text" | "title" | "hook" | "keywords">,
  profile: CreatorProfile | null | undefined
): CreatorProfileMatch {
  const empty: CreatorProfileMatch = {
    boost: 0,
    matchedEntities: [],
    matchedCatchphrases: [],
    matchedThemes: [],
    matchedHookStyles: [],
  };
  if (!profile) return empty;

  const fullText = [candidate.title, candidate.hook, candidate.text, ...(candidate.keywords ?? [])]
    .join(" ")
    .toLowerCase();
  const hookSurface = `${candidate.hook} ${candidate.title} ${candidate.text.slice(0, 120)}`;

  const matchedEntities: string[] = [];
  for (const entity of profile.entities) {
    const terms = [entity.name, ...(entity.aliases ?? [])];
    if (terms.some((term) => containsPhrase(fullText, term))) {
      matchedEntities.push(entity.name);
    }
  }

  const matchedCatchphrases: string[] = [];
  for (const phrase of profile.catchphrases) {
    if (containsPhrase(fullText, phrase)) matchedCatchphrases.push(phrase);
  }

  const matchedThemes: string[] = [];
  for (const theme of profile.seriesThemes) {
    if (containsPhrase(fullText, theme)) matchedThemes.push(theme);
  }

  const matchedHookStyles: string[] = [];
  for (const style of profile.preferredHookStyles) {
    const matcher = HOOK_STYLE_PATTERNS.find((p) => p.styleRe.test(style));
    if (matcher && matcher.hookRe.test(hookSurface)) {
      matchedHookStyles.push(style);
    }
  }

  // Sub-caps per category + global hard ceiling CREATOR_PROFILE_MAX_BOOST (8).
  const entityPts = Math.min(4, matchedEntities.length * 2);
  const catchphrasePts = Math.min(4, matchedCatchphrases.length * 3);
  const themePts = Math.min(3, matchedThemes.length * 1.5);
  const hookPts = matchedHookStyles.length > 0 ? 2 : 0;

  const boost = Math.min(
    CREATOR_PROFILE_MAX_BOOST,
    Math.max(0, Math.round(entityPts + catchphrasePts + themePts + hookPts))
  );

  return {
    boost,
    matchedEntities,
    matchedCatchphrases,
    matchedThemes,
    matchedHookStyles,
  };
}

/**
 * Apply capped creator-profile score boosts to candidates (skips signal-only
 * candidates; never exceeds 99; appends concise match note to `reason`).
 */
export function applyCreatorProfileBoost(
  candidates: HighlightCandidate[],
  profile: CreatorProfile | null | undefined,
  zh = false
): HighlightCandidate[] {
  if (!profile) return candidates;
  return candidates.map((c) => {
    if (c.boundary === "signal") return c;
    const match = computeCreatorProfileBoost(c, profile);
    if (match.boost <= 0) return c;
    const tags = [
      ...match.matchedCatchphrases.slice(0, 2),
      ...match.matchedEntities.slice(0, 2),
      ...match.matchedThemes.slice(0, 1),
    ];
    const tagSummary = tags.length > 0 ? ` (${tags.join(zh ? "、" : ", ")})` : "";
    const note = zh
      ? `频道画像加成 +${match.boost}${tagSummary}`
      : `channel profile boost +${match.boost}${tagSummary}`;
    return {
      ...c,
      score: Math.min(99, c.score + match.boost),
      reason: c.reason ? `${c.reason}; ${note}` : note,
    };
  });
}

/**
 * 导出阶段应用创作者档案的风格偏好:将命中片段原文的频道口头禅与常驻实体名
 * 确定性并入 keywords(去重保序、不编造片内不存在的词),让关键词字幕与发布文案
 * 自动突出创作者标志性表达。纯函数。
 */
export function mergeCreatorProfileKeywords(
  keywords: string[],
  clipText: string,
  profile: CreatorProfile | null | undefined,
  maxKeywords = 12
): string[] {
  if (!profile || !clipText.trim()) return keywords;
  const lower = clipText.toLowerCase();
  const seen = new Set(keywords.map((k) => k.trim().toLowerCase()).filter(Boolean));
  const merged = [...keywords];
  const tryAdd = (term: string): void => {
    if (merged.length >= maxKeywords) return;
    const clean = term.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    if (containsPhrase(lower, clean)) {
      seen.add(key);
      merged.push(clean);
    }
  };
  for (const phrase of profile.catchphrases) tryAdd(phrase);
  for (const entity of profile.entities) {
    tryAdd(entity.name);
    for (const alias of entity.aliases ?? []) tryAdd(alias);
  }
  return merged;
}
