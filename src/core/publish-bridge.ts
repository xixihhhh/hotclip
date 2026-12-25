/**
 * Opt-in Auto-Publish & Analytics-Loop Bridge (`src/core/publish-bridge.ts`).
 *
 * Bridges HotClip exported clips with external publishing ecosystems while
 * maintaining strict compliance safety:
 *  - Defaults strictly to `draft: true` — clips are created as drafts for human
 *    approval unless a caller explicitly opts into `draft: false`.
 *  - Validates all endpoint URLs (HTTP/HTTPS only, no embedded credentials) and
 *    outbound payloads before any network call.
 *  - Adapter 1: **Postiz REST API** (`postiz-app`) — create draft/scheduled posts
 *    for TikTok / YouTube / Instagram Reels and pull post analytics back into
 *    HotClip's `performance-memory.ts` format (`PerformanceEntry[]`).
 *  - Adapter 2: **Generic Webhook / `social-auto-upload` Local Bridge** — push
 *    draft/scheduled jobs to local uploaders or n8n/Make workflows for Douyin,
 *    Xiaohongshu (RedNote), WeChat Channels, and Bilibili.
 */
import type {
  PerformanceEntry,
  PublishBridgeConfig,
  PublishBridgePushInput,
  PublishBridgePushResult,
  PublishBridgeTestResult,
} from "../shared/api-types";
import { metricNumber, savePerformanceMemory } from "./performance-memory";
import { correlatePerformanceEntries } from "./publish-ledger";

export const SUPPORTED_PUBLISH_PLATFORMS = [
  "tiktok",
  "youtube",
  "reels",
  "instagram",
  "douyin",
  "xiaohongshu",
  "channels",
  "bilibili",
  "kuaishou",
  "x",
  "linkedin",
] as const;

export type PublishPlatform = (typeof SUPPORTED_PUBLISH_PLATFORMS)[number];

const SUPPORTED_PLATFORM_SET = new Set<string>(SUPPORTED_PUBLISH_PLATFORMS);

export type PublishFetchFn = (
  input: string | URL,
  init?: RequestInit
) => Promise<{
  ok: boolean;
  status: number;
  statusText?: string;
  text: () => Promise<string>;
}>;

export interface PublishClipRequest {
  /** Target platform identifier (e.g. "tiktok", "youtube", "reels", "douyin", "xiaohongshu", "channels", "bilibili"). */
  platform: PublishPlatform | string;
  /** Post headline / title (required, trimmed, max 160 chars). */
  title: string;
  /** Optional post caption/body text. */
  description?: string;
  /** Optional hashtags (normalized with `#` prefix). */
  hashtags?: string[];
  /** Optional closing call-to-action line. */
  cta?: string;
  /** Local exported MP4 path (required for local bridges; optional if `mediaUrl` is provided for Postiz). */
  videoPath?: string;
  /** Public/signed media URL (used by cloud APIs like Postiz when media is already hosted). */
  mediaUrl?: string;
  /** Optional cover/thumbnail local path or URL. */
  coverPath?: string;
  /**
   * Compliance safety default: strictly `true` unless explicitly set to `false`.
   * Draft mode queues the post for human review in the target platform/dashboard.
   */
  draft?: boolean;
  /** Optional ISO-8601 scheduled publish timestamp (e.g. "2026-12-20T18:00:00Z"). */
  scheduleAt?: string;
  /** Optional HotClip stable content ID for closed-loop analytics correlation. */
  contentId?: string;
  /** Optional opening hook line (preserved for analytics metadata). */
  hook?: string;
  /** Optional AIGC disclosure flag (passed to Chinese/global bridges). */
  aigcLabel?: boolean;
  /** Optional Postiz integration/channel ID for the target social account. */
  integrationId?: string;
  /** Optional platform-specific extra settings merged cleanly. */
  platformSettings?: Record<string, unknown>;
}

export interface PostizBridgeConfig {
  kind: "postiz";
  /** Postiz API base URL (e.g. "https://api.postiz.com" or "http://127.0.0.1:5000"). */
  baseUrl: string;
  /** Postiz Public API key. */
  apiKey: string;
  /** Default Postiz integration ID when not overridden per request. */
  defaultIntegrationId?: string;
  /** Request timeout in ms (default 30_000). */
  timeoutMs?: number;
}

export interface WebhookBridgeConfig {
  kind: "webhook" | "social-auto-upload";
  /** Target HTTP(S) webhook URL (e.g. "http://127.0.0.1:5409/api/upload" for local social-auto-upload). */
  endpointUrl: string;
  /** Optional auth token sent via `X-HotClip-Token` and `Authorization: Bearer ...`. */
  token?: string;
  /** Optional custom HTTP headers. */
  headers?: Record<string, string>;
  /** Request timeout in ms (default 30_000). */
  timeoutMs?: number;
}

export type PublishBridgeTarget = PostizBridgeConfig | WebhookBridgeConfig;

export interface PublishBridgeResult {
  ok: true;
  adapter: "postiz" | "webhook" | "social-auto-upload";
  platform: PublishPlatform;
  /** True whenever the submission stayed in draft mode (always true unless `draft: false` was explicitly passed). */
  draft: boolean;
  status: "draft" | "scheduled" | "published" | "queued";
  /** Remote post/job ID returned by the target service (when present). */
  remoteId?: string;
  /** Remote dashboard/post URL (when returned). */
  remoteUrl?: string;
  contentId?: string;
  rawResponse?: unknown;
}

export interface PostizAnalyticsQuery {
  /** Postiz post IDs or integration ID to query. */
  postId?: string;
  integrationId?: string;
  /** Optional date range in days (default 30). */
  days?: number;
  /** Optional default platform label when API rows omit platform. */
  defaultPlatform?: string;
}

export interface NormalizedPublishRequest {
  platform: PublishPlatform;
  title: string;
  description: string;
  hashtags: string[];
  cta?: string;
  videoPath?: string;
  mediaUrl?: string;
  coverPath?: string;
  draft: boolean;
  scheduleAt?: string;
  contentId?: string;
  hook?: string;
  aigcLabel: boolean;
  integrationId?: string;
  platformSettings?: Record<string, unknown>;
}

/**
 * Validate an HTTP(S) endpoint URL strictly:
 * - Rejects non-HTTP(S) protocols (`file:`, `javascript:`, `ftp:`, etc.)
 * - Rejects embedded userinfo credentials (`user:pass@host`)
 * - Strips trailing slashes cleanly for base URL normalization.
 */
export function validateBridgeUrl(rawUrl: string, label = "endpointUrl"): URL {
  const trimmed = String(rawUrl ?? "").trim();
  if (!trimmed) throw new Error(`${label} is required`);
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label} is not a valid URL: ${trimmed}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${label} must use http:// or https:// (got ${parsed.protocol})`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label} must not contain embedded URL credentials`);
  }
  if (!parsed.hostname) {
    throw new Error(`${label} must specify a hostname`);
  }
  return parsed;
}

/** Validate and normalize a publish request, strictly enforcing `draft: true` by default. */
export function validatePublishRequest(request: PublishClipRequest): NormalizedPublishRequest {
  if (!request || typeof request !== "object") {
    throw new Error("Publish request must be an object");
  }
  const platformRaw = String(request.platform ?? "").trim().toLowerCase();
  if (!SUPPORTED_PLATFORM_SET.has(platformRaw)) {
    throw new Error(
      `Unsupported publish platform "${request.platform}". Supported: ${SUPPORTED_PUBLISH_PLATFORMS.join(", ")}`
    );
  }
  const title = String(request.title ?? "").trim().slice(0, 160);
  if (!title) throw new Error("Publish request requires a non-empty title");

  const videoPath = typeof request.videoPath === "string" && request.videoPath.trim() ? request.videoPath.trim() : undefined;
  const mediaUrl = typeof request.mediaUrl === "string" && request.mediaUrl.trim() ? request.mediaUrl.trim() : undefined;
  if (!videoPath && !mediaUrl) {
    throw new Error("Publish request requires either videoPath or mediaUrl");
  }
  if (mediaUrl) {
    validateBridgeUrl(mediaUrl, "mediaUrl");
  }

  let scheduleAt: string | undefined;
  if (request.scheduleAt !== undefined && String(request.scheduleAt).trim() !== "") {
    const raw = String(request.scheduleAt).trim();
    const parsedDate = Date.parse(raw);
    if (!Number.isFinite(parsedDate)) {
      throw new Error(`Invalid scheduleAt ISO timestamp: ${raw}`);
    }
    scheduleAt = new Date(parsedDate).toISOString();
  }

  const hashtags = (Array.isArray(request.hashtags) ? request.hashtags : [])
    .map((h) => String(h ?? "").trim())
    .filter(Boolean)
    .map((h) => (h.startsWith("#") ? h : `#${h}`))
    .slice(0, 12);

  // Strict compliance default: draft is ALWAYS true unless explicitly passed as boolean `false`.
  const draft = request.draft !== false;

  return {
    platform: platformRaw as PublishPlatform,
    title,
    description: typeof request.description === "string" ? request.description.trim() : "",
    hashtags,
    cta: typeof request.cta === "string" && request.cta.trim() ? request.cta.trim() : undefined,
    videoPath,
    mediaUrl,
    coverPath: typeof request.coverPath === "string" && request.coverPath.trim() ? request.coverPath.trim() : undefined,
    draft,
    scheduleAt,
    contentId: typeof request.contentId === "string" && request.contentId.trim() ? request.contentId.trim() : undefined,
    hook: typeof request.hook === "string" && request.hook.trim() ? request.hook.trim() : undefined,
    aigcLabel: request.aigcLabel === true,
    integrationId:
      typeof request.integrationId === "string" && request.integrationId.trim() ? request.integrationId.trim() : undefined,
    platformSettings: request.platformSettings,
  };
}

function composePostCaption(req: NormalizedPublishRequest): string {
  const parts = [req.title];
  if (req.description) parts.push(req.description);
  if (req.cta) parts.push(req.cta);
  if (req.hashtags.length > 0) parts.push(req.hashtags.join(" "));
  return parts.join("\n\n");
}

function defaultPostizSettings(req: NormalizedPublishRequest): Record<string, unknown> {
  const base: Record<string, unknown> = { ...(req.platformSettings ?? {}) };
  if (req.platform === "tiktok") {
    return {
      __type: "tiktok",
      privacy_level: req.draft ? "SELF_ONLY" : "PUBLIC_TO_EVERYONE",
      content_posting_method: req.draft ? "UPLOAD" : "DIRECT_POST",
      ...base,
    };
  }
  if (req.platform === "youtube") {
    return {
      __type: "youtube",
      title: req.title.slice(0, 100),
      type: req.draft ? "private" : "public",
      ...base,
    };
  }
  if (req.platform === "reels" || req.platform === "instagram") {
    return {
      __type: "instagram",
      post_type: "reel",
      ...base,
    };
  }
  return { __type: req.platform, ...base };
}

/**
 * Build a Postiz Public API v1 (`POST /public/v1/posts`) request payload.
 * Enforces `type: "draft"` by default so clips are never auto-published live accidentally.
 */
export function buildPostizPostPayload(
  request: PublishClipRequest,
  defaultIntegrationId?: string
): Record<string, unknown> {
  const norm = validatePublishRequest(request);
  const integrationId = norm.integrationId ?? defaultIntegrationId?.trim();
  if (!integrationId) {
    throw new Error("Postiz publish requires integrationId (or config.defaultIntegrationId)");
  }
  const type = norm.draft ? "draft" : norm.scheduleAt ? "schedule" : "now";
  const date = norm.scheduleAt ?? new Date().toISOString();
  const mediaItem = norm.mediaUrl
    ? [{ id: norm.contentId ?? "hotclip-video", path: norm.mediaUrl }]
    : norm.videoPath
      ? [{ id: norm.contentId ?? "hotclip-video", path: norm.videoPath }]
      : [];

  return {
    type,
    date,
    shortLink: false,
    tags: norm.hashtags.map((h) => ({ value: h.replace(/^#/, ""), label: h })),
    posts: [
      {
        integration: { id: integrationId },
        value: [
          {
            content: composePostCaption(norm),
            image: mediaItem,
          },
        ],
        settings: defaultPostizSettings(norm),
      },
    ],
    ...(norm.contentId ? { metadata: { hotclipContentId: norm.contentId, hook: norm.hook } } : {}),
  };
}

/**
 * Build a Generic Webhook or `social-auto-upload` local bridge payload for
 * Douyin / Xiaohongshu / WeChat Channels / Bilibili / custom workflows.
 */
export function buildWebhookPublishPayload(
  request: PublishClipRequest,
  mode: "webhook" | "social-auto-upload" = "webhook"
): Record<string, unknown> {
  const norm = validatePublishRequest(request);
  const plainTags = norm.hashtags.map((h) => h.replace(/^#/, ""));

  if (mode === "social-auto-upload") {
    return {
      source: "hotclip",
      platform: norm.platform,
      draft: norm.draft,
      publish_mode: norm.draft ? "draft" : norm.scheduleAt ? "schedule" : "immediate",
      file_path: norm.videoPath ?? norm.mediaUrl,
      ...(norm.coverPath ? { thumbnail_path: norm.coverPath } : {}),
      title: norm.title,
      description: [norm.description, norm.cta].filter(Boolean).join("\n"),
      tags: plainTags,
      hashtags: norm.hashtags,
      ...(norm.scheduleAt ? { schedule_time: norm.scheduleAt } : {}),
      aigc_disclosure: norm.aigcLabel,
      ...(norm.contentId ? { content_id: norm.contentId } : {}),
      ...(norm.hook ? { hook: norm.hook } : {}),
    };
  }

  return {
    source: "hotclip",
    platform: norm.platform,
    draft: norm.draft,
    status: norm.draft ? "draft" : norm.scheduleAt ? "scheduled" : "publish",
    title: norm.title,
    description: norm.description,
    cta: norm.cta ?? null,
    hashtags: norm.hashtags,
    tags: plainTags,
    videoPath: norm.videoPath ?? null,
    mediaUrl: norm.mediaUrl ?? null,
    coverPath: norm.coverPath ?? null,
    scheduleAt: norm.scheduleAt ?? null,
    aigcLabel: norm.aigcLabel,
    contentId: norm.contentId ?? null,
    hook: norm.hook ?? null,
    ...(norm.platformSettings ? { platformSettings: norm.platformSettings } : {}),
  };
}

function resolveFetch(fetchImpl?: PublishFetchFn): PublishFetchFn {
  if (fetchImpl) return fetchImpl;
  if (typeof globalThis.fetch !== "function") {
    throw new Error("Global fetch is unavailable; inject a custom fetch implementation");
  }
  return globalThis.fetch as unknown as PublishFetchFn;
}

function parseJsonSafe(raw: string): unknown {
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** Submit a clip draft/post to the Postiz Public REST API (`/public/v1/posts`). */
export async function publishToPostiz(
  config: PostizBridgeConfig,
  request: PublishClipRequest,
  fetchImpl?: PublishFetchFn,
  signal?: AbortSignal
): Promise<PublishBridgeResult> {
  const baseUrl = validateBridgeUrl(config.baseUrl, "Postiz baseUrl");
  const apiKey = String(config.apiKey ?? "").trim();
  if (!apiKey) throw new Error("Postiz apiKey is required");

  const norm = validatePublishRequest(request);
  const payload = buildPostizPostPayload(request, config.defaultIntegrationId);
  const endpoint = `${baseUrl.origin}${baseUrl.pathname.replace(/\/+$/, "")}/public/v1/posts`;
  const timeout = AbortSignal.timeout(config.timeoutMs ?? 30_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

  const res = await resolveFetch(fetchImpl)(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: apiKey,
    },
    body: JSON.stringify(payload),
    signal: combined,
  });
  const bodyText = await res.text();
  const parsed = parseJsonSafe(bodyText);
  if (!res.ok) {
    throw new Error(`Postiz API error (${res.status}): ${bodyText.slice(0, 300)}`);
  }

  const firstObj = Array.isArray(parsed)
    ? (parsed[0] as Record<string, unknown> | undefined)
    : (parsed as Record<string, unknown> | null);
  const remoteId =
    firstObj && (typeof firstObj.postId === "string" || typeof firstObj.id === "string")
      ? String(firstObj.postId ?? firstObj.id)
      : undefined;
  const remoteUrl =
    firstObj && typeof firstObj.releaseURL === "string"
      ? firstObj.releaseURL
      : firstObj && typeof firstObj.url === "string"
        ? firstObj.url
        : undefined;

  return {
    ok: true,
    adapter: "postiz",
    platform: norm.platform,
    draft: norm.draft,
    status: norm.draft ? "draft" : norm.scheduleAt ? "scheduled" : "published",
    ...(remoteId ? { remoteId } : {}),
    ...(remoteUrl ? { remoteUrl } : {}),
    ...(norm.contentId ? { contentId: norm.contentId } : {}),
    rawResponse: parsed,
  };
}

/**
 * Convert Postiz analytics response items into HotClip `PerformanceEntry[]`
 * compatible with `src/core/performance-memory.ts`. Pure function.
 */
export function mapPostizAnalyticsToPerformanceEntries(
  rawData: unknown,
  defaultPlatform = "postiz",
  now = new Date().toISOString()
): PerformanceEntry[] {
  const items: Array<Record<string, unknown>> = Array.isArray(rawData)
    ? (rawData as Array<Record<string, unknown>>)
    : rawData && typeof rawData === "object"
      ? ((((rawData as Record<string, unknown>).posts ??
          (rawData as Record<string, unknown>).data ??
          (rawData as Record<string, unknown>).items) as Array<Record<string, unknown>> | undefined) ?? [])
      : [];

  const entries: PerformanceEntry[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const stats =
      item.stats && typeof item.stats === "object"
        ? (item.stats as Record<string, unknown>)
        : item.metrics && typeof item.metrics === "object"
          ? (item.metrics as Record<string, unknown>)
          : item;
    const title = String(item.title ?? item.content ?? item.name ?? "").trim().split("\n")[0]?.slice(0, 160) ?? "";
    const views = metricNumber(stats.views ?? stats.impressions ?? stats.plays ?? stats.reach);
    if (!title || views <= 0) continue;

    const platformRaw = String(
      item.platform ??
        (item.integration && typeof item.integration === "object"
          ? (item.integration as Record<string, unknown>).providerIdentifier
          : undefined) ??
        defaultPlatform
    )
      .trim()
      .toLowerCase();

    const duration = metricNumber(item.durationSec ?? item.duration);
    entries.push({
      contentId: String(item.contentId ?? item.hotclipContentId ?? "").trim() || undefined,
      id: String(item.postId ?? item.id ?? "").trim() || undefined,
      title,
      hook: String(item.hook ?? "").trim().slice(0, 200) || undefined,
      platform: platformRaw || defaultPlatform,
      views,
      likes: metricNumber(stats.likes ?? stats.reactions),
      comments: metricNumber(stats.comments ?? stats.replies),
      shares: metricNumber(stats.shares ?? stats.reposts ?? stats.retweets),
      saves: metricNumber(stats.saves ?? stats.bookmarks ?? stats.favorites),
      durationSec: duration > 0 ? duration : undefined,
      publishedAt: String(item.publishDate ?? item.publishedAt ?? item.createdAt ?? "").trim().slice(0, 40) || undefined,
      importedAt: now,
    });
  }
  return entries;
}

/**
 * Fetch post performance analytics from Postiz REST API and map directly to
 * HotClip `PerformanceEntry[]`.
 */
export async function fetchPostizAnalytics(
  config: PostizBridgeConfig,
  query: PostizAnalyticsQuery = {},
  fetchImpl?: PublishFetchFn,
  signal?: AbortSignal
): Promise<PerformanceEntry[]> {
  const baseUrl = validateBridgeUrl(config.baseUrl, "Postiz baseUrl");
  const apiKey = String(config.apiKey ?? "").trim();
  if (!apiKey) throw new Error("Postiz apiKey is required");

  const days = Math.max(1, Math.min(365, Math.round(query.days ?? 30)));
  const root = `${baseUrl.origin}${baseUrl.pathname.replace(/\/+$/, "")}`;
  let endpoint: string;
  if (query.postId?.trim()) {
    endpoint = `${root}/public/v1/analytics/post/${encodeURIComponent(query.postId.trim())}?date=${days}`;
  } else if (query.integrationId?.trim() || config.defaultIntegrationId?.trim()) {
    const id = (query.integrationId ?? config.defaultIntegrationId ?? "").trim();
    endpoint = `${root}/public/v1/analytics/${encodeURIComponent(id)}?date=${days}`;
  } else {
    endpoint = `${root}/public/v1/posts?date=${days}`;
  }

  const timeout = AbortSignal.timeout(config.timeoutMs ?? 30_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const res = await resolveFetch(fetchImpl)(endpoint, {
    method: "GET",
    headers: { authorization: apiKey, accept: "application/json" },
    signal: combined,
  });
  const bodyText = await res.text();
  if (!res.ok) {
    throw new Error(`Postiz analytics API error (${res.status}): ${bodyText.slice(0, 300)}`);
  }
  return mapPostizAnalyticsToPerformanceEntries(parseJsonSafe(bodyText), query.defaultPlatform ?? "postiz");
}

/** Pull analytics from Postiz and persist directly into HotClip's local performance memory. */
export async function syncPostizAnalyticsToMemory(
  userDataDir: string,
  config: PostizBridgeConfig,
  query: PostizAnalyticsQuery = {},
  fetchImpl?: PublishFetchFn,
  signal?: AbortSignal
): Promise<{ fetched: number; total: number; entries: PerformanceEntry[] }> {
  const fetchedEntries = await fetchPostizAnalytics(config, query, fetchImpl, signal);
  const correlated = await correlatePerformanceEntries(userDataDir, fetchedEntries);
  const saved = await savePerformanceMemory(userDataDir, correlated.entries);
  return { fetched: fetchedEntries.length, total: saved.length, entries: saved };
}

/**
 * Push a clip publish/draft job to a generic webhook or local `social-auto-upload`
 * bridge (Douyin / Xiaohongshu / WeChat Channels / Bilibili).
 */
export async function publishToWebhookBridge(
  config: WebhookBridgeConfig,
  request: PublishClipRequest,
  fetchImpl?: PublishFetchFn,
  signal?: AbortSignal
): Promise<PublishBridgeResult> {
  const endpoint = validateBridgeUrl(config.endpointUrl, "Webhook endpointUrl");
  const norm = validatePublishRequest(request);
  const payload = buildWebhookPublishPayload(request, config.kind);

  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(config.headers ?? {}),
  };
  const token = config.token?.trim();
  if (token) {
    headers["x-hotclip-token"] = token;
    if (!headers.authorization && !headers.Authorization) {
      headers.authorization = `Bearer ${token}`;
    }
  }

  const timeout = AbortSignal.timeout(config.timeoutMs ?? 30_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const res = await resolveFetch(fetchImpl)(endpoint.toString(), {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: combined,
  });
  const bodyText = await res.text();
  const parsed = parseJsonSafe(bodyText);
  if (!res.ok) {
    throw new Error(`Publish webhook error (${res.status}): ${bodyText.slice(0, 300)}`);
  }

  const obj = parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
  const remoteId =
    obj && (typeof obj.jobId === "string" || typeof obj.id === "string")
      ? String(obj.jobId ?? obj.id)
      : undefined;
  const remoteUrl = obj && typeof obj.url === "string" ? obj.url : undefined;

  return {
    ok: true,
    adapter: config.kind,
    platform: norm.platform,
    draft: norm.draft,
    status: norm.draft ? "draft" : norm.scheduleAt ? "scheduled" : "queued",
    ...(remoteId ? { remoteId } : {}),
    ...(remoteUrl ? { remoteUrl } : {}),
    ...(norm.contentId ? { contentId: norm.contentId } : {}),
    rawResponse: parsed,
  };
}

/** Unified publish bridge entry point dispatching by target adapter kind. */
export async function publishClip(
  target: PublishBridgeTarget,
  request: PublishClipRequest,
  fetchImpl?: PublishFetchFn,
  signal?: AbortSignal
): Promise<PublishBridgeResult> {
  if (target.kind === "postiz") {
    return publishToPostiz(target, request, fetchImpl, signal);
  }
  return publishToWebhookBridge(target, request, fetchImpl, signal);
}

/** Convert persisted desktop PublishBridgeConfig into a validated PublishBridgeTarget. */
export function buildPublishBridgeTarget(config: PublishBridgeConfig): PublishBridgeTarget {
  const url = validateBridgeUrl(config?.url ?? "", "Publish bridge URL").toString();
  if (config.kind === "postiz") {
    const apiKey = String(config.apiKey ?? "").trim();
    if (!apiKey) throw new Error("Postiz apiKey is required");
    return {
      kind: "postiz",
      baseUrl: url,
      apiKey,
      ...(config.integrationId?.trim() ? { defaultIntegrationId: config.integrationId.trim() } : {}),
    };
  }
  return {
    kind: config.kind === "social-auto-upload" ? "social-auto-upload" : "webhook",
    endpointUrl: url,
    ...(config.apiKey?.trim() ? { token: config.apiKey.trim() } : {}),
  };
}

/**
 * Read-only connectivity & auth check for the configured Publish Bridge.
 * Never creates a post or mutates remote state.
 */
export async function testPublishBridgeConnection(
  config: PublishBridgeConfig,
  fetchImpl?: PublishFetchFn,
  signal?: AbortSignal
): Promise<PublishBridgeTestResult> {
  let parsedUrl: URL;
  try {
    parsedUrl = validateBridgeUrl(config?.url ?? "", "Publish bridge URL");
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }

  const timeout = AbortSignal.timeout(10_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const doFetch = resolveFetch(fetchImpl);

  try {
    if (config.kind === "postiz") {
      const apiKey = String(config.apiKey ?? "").trim();
      if (!apiKey) return { ok: false, message: "Postiz API Key is required" };
      const probeUrl = `${parsedUrl.origin}${parsedUrl.pathname.replace(/\/+$/, "")}/public/v1/posts?date=1`;
      const res = await doFetch(probeUrl, {
        method: "GET",
        headers: { authorization: apiKey, accept: "application/json" },
        signal: combined,
      });
      if (res.status === 401 || res.status === 403) {
        return { ok: false, status: res.status, message: `Authentication failed (HTTP ${res.status})` };
      }
      if (!res.ok) {
        const snippet = (await res.text()).slice(0, 160);
        return { ok: false, status: res.status, message: `HTTP ${res.status}${snippet ? `: ${snippet}` : ""}` };
      }
      return { ok: true, status: res.status, message: "Postiz API reachable (draft mode ready)" };
    }

    const headers: Record<string, string> = {};
    const token = String(config.apiKey ?? "").trim();
    if (token) {
      headers["x-hotclip-token"] = token;
      headers.authorization = `Bearer ${token}`;
    }
    const res = await doFetch(parsedUrl.toString(), {
      method: "HEAD",
      headers,
      signal: combined,
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: res.status, message: `Authentication failed (HTTP ${res.status})` };
    }
    // Many POST-only webhook / social-auto-upload endpoints answer 405/400 to HEAD;
    // that still proves the endpoint is reachable without creating a dummy draft.
    if (res.ok || res.status === 405 || res.status === 400) {
      return { ok: true, status: res.status, message: `Endpoint reachable (HTTP ${res.status}, draft-first ready)` };
    }
    return { ok: false, status: res.status, message: `Endpoint returned HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Desktop-safe draft push wrapper: strictly enforces `draft: true` regardless of
 * any caller-provided properties so desktop IPC can never bypass draft-first safety.
 */
export async function pushDraftViaBridge(
  config: PublishBridgeConfig,
  input: PublishBridgePushInput,
  fetchImpl?: PublishFetchFn,
  signal?: AbortSignal
): Promise<PublishBridgePushResult> {
  const target = buildPublishBridgeTarget(config);
  const result = await publishClip(
    target,
    {
      platform: input.platform ?? config.platform,
      title: input.title,
      description: input.description,
      hashtags: input.hashtags,
      videoPath: input.videoPath,
      mediaUrl: input.mediaUrl,
      coverPath: input.coverPath,
      contentId: input.contentId,
      hook: input.hook,
      aigcLabel: input.aigcLabel,
      // Hard compliance lock: desktop bridge IPC ALWAYS creates drafts only.
      draft: true,
    },
    fetchImpl,
    signal
  );
  return {
    ok: true,
    adapter: result.adapter,
    platform: result.platform,
    draft: true,
    status: result.status,
    ...(result.remoteId ? { remoteId: result.remoteId } : {}),
    ...(result.remoteUrl ? { remoteUrl: result.remoteUrl } : {}),
    ...(result.contentId ? { contentId: result.contentId } : {}),
  };
}
