/**
 * Network-video source import. The downloader itself is fetched on first use
 * as an official self-contained yt-dlp release asset and verified against the
 * release SHA-256 manifest. Downloaded media then enters the normal local-file
 * probe/transcribe/export pipeline.
 */
import { createHash } from "crypto";
import { spawn } from "child_process";
import { chmod, mkdir, open, readFile, rename, rm, stat, writeFile } from "fs/promises";
import { isIP } from "net";
import { basename, extname, join, relative, resolve, sep } from "path";
import { resolveFfmpegPath } from "./binaries";
import { danmakuWeight, readDanmakuItems, type DanmakuItem } from "./danmaku";
import {
  parseMediaChapters,
  parseYoutubeHeatmap,
  type HeatmapPoint,
  type MediaChapter,
} from "./signals";
import type { UrlImportProgressEvent, UrlImportResult } from "../shared/api-types";

const RELEASE_BASE = "https://github.com/yt-dlp/yt-dlp/releases/latest/download";
const SHA_FILE = "SHA2-256SUMS";
const MAX_LIVE_CHAT_TIME_SEC = 48 * 3600;

/** High-energy global + CJK livestream chat markers (double weight in danmaku heat). */
const GLOBAL_HYPE_RE =
  /\b(?:lmao+|lmfao+|lol+|pog+|poggers|kekw|omegalul|lul+|gg+|wtf|omg|goat|insane|crazy|sheesh|clip\s+it|no\s+way|hype|fire|clutched?|w+)\b|哈哈|233|666|hhh|草+$|艹|www|泪目|awsl|牛[逼比bB]|离谱|绷不住|笑死|卧槽|[!?]{3,}/i;

export type MediaSourcePlatform =
  | "youtube"
  | "twitch"
  | "kick"
  | "bilibili"
  | "douyin"
  | "podcast-rss"
  | "generic";

export interface PodcastEnclosure {
  /** Validated public HTTP(S) enclosure media URL. */
  url: string;
  /** MIME type declared on the enclosure (e.g. "audio/mpeg", "video/mp4"). */
  type?: string;
  /** Episode title (falls back to feed title when absent). */
  title?: string;
  /** Feed / channel title when present. */
  feedTitle?: string;
}

export interface LiveChatDanmakuEvent {
  timeSec: number;
  text: string;
  weight: number;
  userId?: string;
}

export type YoutubeHeatmapPoint = HeatmapPoint;
export type { MediaChapter };

export interface ExtractedInfoMetadata {
  title?: string;
  channelId?: string;
  channelName?: string;
  durationSec?: number;
  heatmap?: HeatmapPoint[];
  chapters?: MediaChapter[];
  infoJsonPath?: string;
}

export interface MediaUrlImportResult extends UrlImportResult {
  platform?: MediaSourcePlatform;
  title?: string;
  channelId?: string;
  channelName?: string;
  liveChatPath?: string;
  danmakuEvents?: LiveChatDanmakuEvent[];
  infoJsonPath?: string;
  heatmap?: HeatmapPoint[];
  chapters?: MediaChapter[];
}

export interface UrlImportOptions {
  toolsDir: string;
  destDir: string;
  signal?: AbortSignal;
  onProgress?: (event: UrlImportProgressEvent) => void;
  fetchImpl?: typeof fetch;
  /** Request live-chat replay sidecars via yt-dlp (`--write-subs --sub-langs live_chat`). */
  includeLiveChat?: boolean;
  /**
   * Write and parse yt-dlp `.info.json` metadata sidecar for YouTube Most-Replayed
   * heatmap & chapter extraction. Defaults to `true` for YouTube URLs.
   */
  includeInfoJson?: boolean;
}

export function ytDlpAsset(platform = process.platform, arch = process.arch): string {
  if (platform === "darwin") return "yt-dlp_macos";
  if (platform === "win32") return "yt-dlp.exe";
  if (platform === "linux" && arch === "x64") return "yt-dlp_linux";
  if (platform === "linux" && arch === "arm64") return "yt-dlp_linux_aarch64";
  throw new Error(`URL import is not available on ${platform}/${arch}`);
}

function parseDecimalIpv4Octets(host: string): [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    octets.push(n);
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

function groupsToIpv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

export function isPrivateIpv4(host: string): boolean {
  const p = parseDecimalIpv4Octets(host.trim());
  if (!p) return true;
  return (
    p[0] === 0 ||
    p[0] === 10 ||
    p[0] === 127 ||
    (p[0] === 100 && p[1] >= 64 && p[1] <= 127) ||
    (p[0] === 169 && p[1] === 254) ||
    (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) ||
    p[0] >= 224
  );
}

/**
 * Parse a literal IPv6 address (with optional `[...]` brackets or embedded dotted-quad IPv4 tail)
 * into its 8 canonical 16-bit integer groups. Rejects zone-scoped literals (`%eth0`) and any
 * malformed representation by returning `null` so callers can fail closed.
 */
export function parseIpv6Groups(host: string): number[] | null {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!normalized || normalized.includes("%") || !normalized.includes(":")) return null;

  let body = normalized;
  let embeddedIpv4Groups: [number, number] | null = null;
  if (body.includes(".")) {
    const lastColon = body.lastIndexOf(":");
    if (lastColon === -1) return null;
    const octets = parseDecimalIpv4Octets(body.slice(lastColon + 1));
    if (!octets) return null;
    embeddedIpv4Groups = [(octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]];
    // Preserve `::` when lastColon is the second colon of `::` (e.g. `::127.0.0.1`).
    body = lastColon > 0 && body[lastColon - 1] === ":" ? body.slice(0, lastColon + 1) : body.slice(0, lastColon);
    if (body.includes(".")) return null;
  }

  const doubleColonParts = body.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseHexSegment = (segment: string): number[] | null => {
    if (!segment) return [];
    const tokens = segment.split(":");
    const out: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      out.push(parseInt(token, 16));
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const head = parseHexSegment(doubleColonParts[0]);
    if (!head) return null;
    const groups = embeddedIpv4Groups ? [...head, ...embeddedIpv4Groups] : head;
    return groups.length === 8 ? groups : null;
  }

  const left = parseHexSegment(doubleColonParts[0]);
  const right = parseHexSegment(doubleColonParts[1]);
  if (!left || !right) return null;
  const tail = embeddedIpv4Groups ? [...right, ...embeddedIpv4Groups] : right;
  const missing = 8 - (left.length + tail.length);
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...tail];
}

function unwrapIpv4FromGroups(g: number[]): string | null {
  const g0to3Zero = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0;
  // IPv4-mapped (::ffff:0:0/96, including WHATWG hex normalization ::ffff:7f00:1)
  if (g0to3Zero && g[4] === 0 && g[5] === 0xffff) {
    return groupsToIpv4(g[6], g[7]);
  }
  // IPv4-compatible (::/96, excluding unspecified :: and loopback ::1)
  if (g0to3Zero && g[4] === 0 && g[5] === 0 && !(g[6] === 0 && g[7] <= 1)) {
    return groupsToIpv4(g[6], g[7]);
  }
  // IPv4-translated (::ffff:0:0:0/96, RFC 2765)
  if (g0to3Zero && g[4] === 0xffff && g[5] === 0) {
    return groupsToIpv4(g[6], g[7]);
  }
  // NAT64 well-known prefix (64:ff9b::/96, RFC 6052)
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    return groupsToIpv4(g[6], g[7]);
  }
  // NAT64 local-use prefix (64:ff9b:1::/48, RFC 8215 /96-embedded form)
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0x0001 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    return groupsToIpv4(g[6], g[7]);
  }
  // 6to4 (2002::/16, RFC 3056 — embedded IPv4 in bits 16..47)
  if (g[0] === 0x2002) {
    return groupsToIpv4(g[1], g[2]);
  }
  return null;
}

/**
 * Extract an embedded IPv4 address from known IPv4/IPv6 transition prefixes:
 * `::ffff:0:0/96`, `::/96`, `::ffff:0:0:0/96`, `64:ff9b::/96`, `64:ff9b:1::/48`, and `2002::/16`.
 */
export function unwrapIpv4MappedIp(host: string): string | null {
  const g = parseIpv6Groups(host);
  return g ? unwrapIpv4FromGroups(g) : null;
}

export function isPrivateIpv6(host: string): boolean {
  const g = parseIpv6Groups(host);
  // Fail closed on zone-scoped (`%`) or unparseable IPv6 literals.
  if (!g) return true;

  // Unspecified (::) and loopback (::1), including expanded forms such as 0:0:0:0:0:0:0:1
  const allZeroPrefix =
    g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && g[6] === 0;
  if (allZeroPrefix && (g[7] === 0 || g[7] === 1)) return true;

  const first = g[0];
  // fc00::/7 (Unique Local Address: fc00:: - fdff::)
  if ((first & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (Link-Local: fe80:: - febf::) and fec0::/10 (deprecated Site-Local: fec0:: - feff::)
  if ((first & 0xffc0) === 0xfe80 || (first & 0xffc0) === 0xfec0) return true;
  // ff00::/8 (Multicast: ff00:: - ffff::)
  if ((first & 0xff00) === 0xff00) return true;
  // 64:ff9b:1::/48 (RFC 8215 NAT64 Local-Use prefix — non-globally-reachable private translation space)
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0x0001) return true;

  const embeddedIpv4 = unwrapIpv4FromGroups(g);
  if (embeddedIpv4 !== null) {
    return isPrivateIpv4(embeddedIpv4);
  }
  return false;
}

/** Accept only ordinary public HTTP(S) URLs; never pass file/custom schemes or local endpoints to yt-dlp. */
export function validateMediaUrl(input: string): string {
  const raw = input.trim();
  if (!raw) throw new Error("Enter a video URL");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Invalid video URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only HTTP(S) video URLs are supported");
  if (url.username || url.password) throw new Error("Video URLs containing credentials are not supported");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
    throw new Error("Local network video URLs are not supported");
  }
  const family = isIP(host);
  if (family === 4) {
    if (isPrivateIpv4(host)) throw new Error("Local network video URLs are not supported");
  } else if (family === 6 || host.includes(":")) {
    if (isPrivateIpv6(host)) throw new Error("Local network video URLs are not supported");
  }
  return url.toString();
}

const PODCAST_FEED_HOST_PREFIXES = ["feeds.", "rss.", "feed."];
const PODCAST_FEED_HOSTS = new Set([
  "anchor.fm",
  "rss.buzzsprout.com",
  "feeds.transistor.fm",
  "feeds.megaphone.fm",
  "feeds.simplecast.com",
  "feeds.acast.com",
  "feeds.fireside.fm",
  "feeds.captivate.fm",
  "feeds.libsyn.com",
  "feeds.soundcloud.com",
  "feeds.npr.org",
  "omnycontent.com",
]);
const PODCAST_MEDIA_EXTS = new Set([
  ".mp3", ".m4a", ".aac", ".wav", ".ogg", ".opus", ".flac",
  ".mp4", ".m4v", ".mov", ".webm", ".mkv",
]);

function hostMatches(host: string, root: string): boolean {
  return host === root || host.endsWith(`.${root}`);
}

/** Classify a media URL into its source platform for tailored ingestion & chat replay support. */
export function detectMediaSourcePlatform(input: string): MediaSourcePlatform {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return "generic";
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const path = url.pathname.toLowerCase();

  if (
    hostMatches(host, "youtube.com") ||
    hostMatches(host, "youtu.be") ||
    hostMatches(host, "youtube-nocookie.com")
  ) {
    return "youtube";
  }
  if (hostMatches(host, "twitch.tv")) return "twitch";
  if (hostMatches(host, "kick.com")) return "kick";
  if (hostMatches(host, "bilibili.com") || hostMatches(host, "b23.tv")) return "bilibili";
  if (hostMatches(host, "douyin.com") || hostMatches(host, "iesdouyin.com")) return "douyin";

  const formatParam = (url.searchParams.get("format") ?? url.searchParams.get("feed") ?? url.searchParams.get("type") ?? "").toLowerCase();
  const isRssExt = /\.(?:rss|xml|atom)$/.test(path);
  const isRssPath = /(?:^|\/)(?:rss|feed|feeds|atom)(?:\/|$|\.)/.test(path) || /\/podcast\/rss(?:\/|$)/.test(path);
  const isPodcastHost =
    PODCAST_FEED_HOSTS.has(host) ||
    PODCAST_FEED_HOST_PREFIXES.some((prefix) => host.startsWith(prefix));
  const isRssParam = formatParam === "rss" || formatParam === "rss2" || formatParam === "atom" || formatParam === "xml";
  if (isRssExt || isRssPath || isPodcastHost || isRssParam) {
    return "podcast-rss";
  }

  return "generic";
}

function decodeXmlEntities(raw: string): string {
  const unCdata = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  return unCdata
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/<[^>]+>/g, "")
    .trim();
}

function extractXmlAttr(tag: string, name: string): string | undefined {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const match = tag.match(re);
  if (!match) return undefined;
  return decodeXmlEntities(match[1] ?? match[2] ?? "");
}

function extractFirstTagText(xml: string, tagName: string): string | undefined {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const match = xml.match(re);
  if (!match) return undefined;
  const text = decodeXmlEntities(match[1]);
  return text || undefined;
}

function isAudioOrVideoEnclosure(url: string, mimeType?: string): boolean {
  if (mimeType) {
    const normalized = mimeType.toLowerCase().trim();
    if (normalized.startsWith("audio/") || normalized.startsWith("video/")) return true;
    return false;
  }
  try {
    const ext = extname(new URL(url).pathname).toLowerCase();
    return PODCAST_MEDIA_EXTS.has(ext);
  } catch {
    return false;
  }
}

/**
 * Parse the latest audio/video enclosure URL and title from an RSS 2.0 or Atom podcast feed.
 * Always validates the extracted enclosure URL through `validateMediaUrl` to prevent SSRF.
 */
export function extractPodcastEnclosureFromRss(xml: string): PodcastEnclosure | null {
  if (!xml || typeof xml !== "string") return null;

  const isAtom = /<feed\b/i.test(xml) && /<entry\b/i.test(xml);
  const blockTag = isAtom ? "entry" : "item";
  const firstBlockIdx = xml.search(new RegExp(`<${blockTag}\\b`, "i"));
  const headerSlice = firstBlockIdx >= 0 ? xml.slice(0, firstBlockIdx) : xml;
  const feedTitle = extractFirstTagText(headerSlice, "title");

  const blocks: string[] = [];
  const blockRe = new RegExp(`<${blockTag}\\b[^>]*>[\\s\\S]*?<\\/${blockTag}>`, "gi");
  for (const m of xml.matchAll(blockRe)) blocks.push(m[0]);
  if (blocks.length === 0) blocks.push(xml);

  for (const block of blocks) {
    const episodeTitle = extractFirstTagText(block, "title");
    const candidates: Array<{ rawUrl: string; type?: string }> = [];

    for (const m of block.matchAll(/<enclosure\b([^>]*?)\/?\s*>/gi)) {
      const rawUrl = extractXmlAttr(m[1], "url");
      const type = extractXmlAttr(m[1], "type");
      if (rawUrl) candidates.push({ rawUrl, type });
    }
    for (const m of block.matchAll(/<link\b([^>]*?)\/?\s*>/gi)) {
      const rel = (extractXmlAttr(m[1], "rel") ?? "").toLowerCase();
      if (rel !== "enclosure") continue;
      const rawUrl = extractXmlAttr(m[1], "href") ?? extractXmlAttr(m[1], "url");
      const type = extractXmlAttr(m[1], "type");
      if (rawUrl) candidates.push({ rawUrl, type });
    }
    for (const m of block.matchAll(/<media:content\b([^>]*?)\/?\s*>/gi)) {
      const rawUrl = extractXmlAttr(m[1], "url");
      const type = extractXmlAttr(m[1], "type");
      if (rawUrl) candidates.push({ rawUrl, type });
    }

    for (const candidate of candidates) {
      if (!isAudioOrVideoEnclosure(candidate.rawUrl, candidate.type)) continue;
      const validatedUrl = validateMediaUrl(candidate.rawUrl);
      return {
        url: validatedUrl,
        ...(candidate.type ? { type: candidate.type } : {}),
        ...(episodeTitle || feedTitle ? { title: episodeTitle ?? feedTitle } : {}),
        ...(feedTitle ? { feedTitle } : {}),
      };
    }
  }
  return null;
}

function extractYoutubeRunsText(messageObj: unknown): string {
  if (!messageObj || typeof messageObj !== "object") return "";
  const msg = messageObj as Record<string, unknown>;
  if (typeof msg.simpleText === "string") return msg.simpleText.trim();
  if (!Array.isArray(msg.runs)) return "";
  const parts: string[] = [];
  for (const run of msg.runs) {
    if (!run || typeof run !== "object") continue;
    const r = run as Record<string, unknown>;
    if (typeof r.text === "string") {
      parts.push(r.text);
    } else if (r.emoji && typeof r.emoji === "object") {
      const emoji = r.emoji as Record<string, unknown>;
      if (Array.isArray(emoji.shortcuts) && typeof emoji.shortcuts[0] === "string") {
        parts.push(emoji.shortcuts[0]);
      } else if (typeof emoji.emojiId === "string") {
        parts.push(emoji.emojiId);
      }
    }
  }
  return parts.join("").trim();
}

function chatMessageWeight(text: string, paid = false, membership = false): number {
  if (paid) return 6;
  if (membership) return 4;
  return GLOBAL_HYPE_RE.test(text) ? 2 : 1;
}

function parseFiniteNonNegativeSec(value: unknown, divisor = 1): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return null;
  const sec = n / divisor;
  if (sec < 0 || sec > MAX_LIVE_CHAT_TIME_SEC) return null;
  return Number(sec.toFixed(3));
}

function strOrUndefined(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function pushChatRecord(record: unknown, out: LiveChatDanmakuEvent[]): void {
  if (!record || typeof record !== "object" || Array.isArray(record)) return;
  const obj = record as Record<string, unknown>;

  // 1) YouTube live_chat.json (yt-dlp --write-subs --sub-langs live_chat)
  const replayAction = obj.replayChatItemAction as Record<string, unknown> | undefined;
  if (replayAction && typeof replayAction === "object") {
    const timeSec =
      parseFiniteNonNegativeSec(replayAction.videoOffsetTimeMsec, 1000) ??
      parseFiniteNonNegativeSec(obj.videoOffsetTimeMsec, 1000);
    if (timeSec === null) return;
    const actions = Array.isArray(replayAction.actions) ? replayAction.actions : [];
    for (const act of actions) {
      if (!act || typeof act !== "object") continue;
      const addAction = (act as Record<string, unknown>).addChatItemAction as Record<string, unknown> | undefined;
      const item = addAction?.item as Record<string, unknown> | undefined;
      if (!item || typeof item !== "object") continue;

      const textRenderer = item.liveChatTextMessageRenderer as Record<string, unknown> | undefined;
      if (textRenderer) {
        const text = extractYoutubeRunsText(textRenderer.message);
        if (!text) continue;
        const userId =
          strOrUndefined(textRenderer.authorExternalChannelId) ??
          strOrUndefined((textRenderer.authorName as Record<string, unknown> | undefined)?.simpleText);
        out.push({ timeSec, text, weight: chatMessageWeight(text), ...(userId ? { userId } : {}) });
        continue;
      }

      const paidRenderer = item.liveChatPaidMessageRenderer as Record<string, unknown> | undefined;
      if (paidRenderer) {
        const msg = extractYoutubeRunsText(paidRenderer.message);
        const amount = extractYoutubeRunsText(paidRenderer.purchaseAmountText);
        const text = [amount, msg].filter(Boolean).join(" ").trim() || "Super Chat";
        const userId =
          strOrUndefined(paidRenderer.authorExternalChannelId) ??
          strOrUndefined((paidRenderer.authorName as Record<string, unknown> | undefined)?.simpleText);
        out.push({ timeSec, text, weight: chatMessageWeight(text, true), ...(userId ? { userId } : {}) });
        continue;
      }

      const stickerRenderer = item.liveChatPaidStickerRenderer as Record<string, unknown> | undefined;
      if (stickerRenderer) {
        const amount = extractYoutubeRunsText(stickerRenderer.purchaseAmountText);
        const text = amount ? `Super Sticker ${amount}` : "Super Sticker";
        const userId =
          strOrUndefined(stickerRenderer.authorExternalChannelId) ??
          strOrUndefined((stickerRenderer.authorName as Record<string, unknown> | undefined)?.simpleText);
        out.push({ timeSec, text, weight: chatMessageWeight(text, true), ...(userId ? { userId } : {}) });
        continue;
      }

      const memberRenderer = item.liveChatMembershipItemRenderer as Record<string, unknown> | undefined;
      if (memberRenderer) {
        const text =
          extractYoutubeRunsText(memberRenderer.headerSubtext) ||
          extractYoutubeRunsText(memberRenderer.message) ||
          "Member";
        const userId =
          strOrUndefined(memberRenderer.authorExternalChannelId) ??
          strOrUndefined((memberRenderer.authorName as Record<string, unknown> | undefined)?.simpleText);
        out.push({ timeSec, text, weight: chatMessageWeight(text, false, true), ...(userId ? { userId } : {}) });
      }
    }
    return;
  }

  // 2) Twitch chat comment (TwitchDownloader / Twitch GQL / ChatDownloader / generic)
  const timeSec =
    parseFiniteNonNegativeSec(obj.content_offset_seconds) ??
    parseFiniteNonNegativeSec(obj.time_in_seconds) ??
    parseFiniteNonNegativeSec(obj.offset_seconds) ??
    parseFiniteNonNegativeSec(obj.timeSec) ??
    parseFiniteNonNegativeSec(obj.videoOffsetTimeMsec, 1000);
  if (timeSec === null) return;

  let text = "";
  let paid = false;
  let membership = false;
  if (typeof obj.message === "string") {
    text = obj.message.trim();
  } else if (obj.message && typeof obj.message === "object") {
    const msg = obj.message as Record<string, unknown>;
    if (typeof msg.body === "string") {
      text = msg.body.trim();
    } else if (Array.isArray(msg.fragments)) {
      text = msg.fragments
        .map((f) => (f && typeof f === "object" && typeof (f as Record<string, unknown>).text === "string" ? (f as Record<string, unknown>).text : ""))
        .join("")
        .trim();
    }
    const bits = Number(msg.bits_spent ?? 0);
    if (Number.isFinite(bits) && bits > 0) paid = true;
    const noticeParams = msg.user_notice_params as Record<string, unknown> | undefined;
    const noticeId = strOrUndefined(noticeParams?.["msg-id"]);
    if (noticeId && /sub|gift/i.test(noticeId)) membership = true;
  }
  if (!text) {
    text = strOrUndefined(obj.text) ?? strOrUndefined(obj.content) ?? "";
  }
  if (!text) return;

  if (obj.money && typeof obj.money === "object") paid = true;
  const bitsTop = Number(obj.bits ?? obj.bits_spent ?? 0);
  if (Number.isFinite(bitsTop) && bitsTop > 0) paid = true;

  const commenter = obj.commenter as Record<string, unknown> | undefined;
  const author = obj.author as Record<string, unknown> | undefined;
  const userId =
    strOrUndefined(commenter?._id) ??
    strOrUndefined(commenter?.name) ??
    strOrUndefined(commenter?.display_name) ??
    strOrUndefined(author?.id) ??
    strOrUndefined(author?.name) ??
    strOrUndefined(obj.userId) ??
    strOrUndefined(obj.user_id);

  out.push({
    timeSec,
    text,
    weight: chatMessageWeight(text, paid, membership),
    ...(userId ? { userId } : {}),
  });
}

/**
 * Convert YouTube `live_chat.json` (yt-dlp NDJSON) or Twitch chat JSON/JSONL into
 * HotClip's danmaku event format (`{ timeSec, text, weight, userId? }`).
 * Tolerates truncated trailing lines and mixed schemas.
 */
export function convertLiveChatJsonToDanmakuEvents(rawJsonlOrJson: string): LiveChatDanmakuEvent[] {
  const trimmed = rawJsonlOrJson.trim();
  if (!trimmed) return [];

  const out: LiveChatDanmakuEvent[] = [];
  // First try parsing the full payload as a single JSON value (Twitch JSON object or array).
  let parsedFull = false;
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      parsedFull = true;
      if (Array.isArray(parsed)) {
        for (const item of parsed) pushChatRecord(item, out);
      } else if (parsed && typeof parsed === "object") {
        const root = parsed as Record<string, unknown>;
        const container = Array.isArray(root.comments)
          ? root.comments
          : Array.isArray(root.events)
            ? root.events
            : Array.isArray(root.messages)
              ? root.messages
              : null;
        if (container) {
          for (const item of container) pushChatRecord(item, out);
        } else {
          pushChatRecord(root, out);
        }
      }
    } catch {
      parsedFull = false;
    }
  }

  // Fall back to NDJSON / JSONL (YouTube live_chat.json, ChatDownloader jsonl).
  if (!parsedFull) {
    for (const line of trimmed.split(/\r?\n/)) {
      const s = line.trim();
      if (!s) continue;
      try {
        pushChatRecord(JSON.parse(s), out);
      } catch {
        // Ignore truncated/corrupt lines
      }
    }
  }

  return out.sort((a, b) => a.timeSec - b.timeSec);
}

/** Adapt `LiveChatDanmakuEvent` records directly to `danmaku.ts`'s `DanmakuItem[]` for `danmakuPeaks()`. */
export function toHotClipDanmakuItems(events: LiveChatDanmakuEvent[]): DanmakuItem[] {
  return events
    .filter((e) => Number.isFinite(e.timeSec) && e.timeSec >= 0 && e.text.trim().length > 0)
    .map((e) => ({
      t: e.timeSec,
      text: e.text,
      ...(e.weight > 1 ? { boost: e.weight } : {}),
      ...(e.userId ? { uid: e.userId } : {}),
    }))
    .sort((a, b) => a.t - b.t);
}

async function sha256(path: string): Promise<string> {
  const handle = await open(path, "r");
  const hash = createHash("sha256");
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    await handle.close();
  }
  return hash.digest("hex");
}

export function checksumForAsset(manifest: string, asset: string): string {
  for (const line of manifest.split(/\r?\n/)) {
    const match = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (match && basename(match[2]) === asset) return match[1].toLowerCase();
  }
  throw new Error(`yt-dlp checksum is missing for ${asset}`);
}

const MAX_MEDIA_REDIRECTS = 5;

async function fetchChecked(fetchImpl: typeof fetch, url: string, signal?: AbortSignal): Promise<Response> {
  const response = await fetchImpl(url, { redirect: "follow", signal });
  if (!response.ok) throw new Error(`yt-dlp download failed (HTTP ${response.status})`);
  return response;
}

/** Fetch a user-supplied public media/feed URL while re-validating every HTTP redirect hop against SSRF. */
async function fetchPublicChecked(fetchImpl: typeof fetch, url: string, signal?: AbortSignal): Promise<Response> {
  let current = validateMediaUrl(url);
  for (let hop = 0; hop <= MAX_MEDIA_REDIRECTS; hop += 1) {
    const response = await fetchImpl(current, { redirect: "manual", signal });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => {});
      if (!location) throw new Error(`Media download redirect missing Location (HTTP ${response.status})`);
      if (hop === MAX_MEDIA_REDIRECTS) throw new Error("Too many redirects while downloading media");
      current = validateMediaUrl(new URL(location, current).toString());
      continue;
    }
    if (!response.ok) throw new Error(`Media download failed (HTTP ${response.status})`);
    return response;
  }
  throw new Error("Too many redirects while downloading media");
}

async function downloadFile(
  response: Response,
  path: string,
  onProgress?: (downloaded: number, total?: number) => void,
  signal?: AbortSignal
): Promise<void> {
  if (!response.body) throw new Error("yt-dlp download returned an empty body");
  const totalHeader = Number(response.headers.get("content-length"));
  const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : undefined;
  const handle = await open(path, "w");
  const reader = response.body.getReader();
  let downloaded = 0;
  try {
    while (true) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const { done, value } = await reader.read();
      if (done) break;
      await handle.write(value);
      downloaded += value.byteLength;
      onProgress?.(downloaded, total);
    }
  } finally {
    await reader.cancel().catch(() => {});
    await handle.close();
  }
  if (downloaded === 0) throw new Error("yt-dlp download returned an empty file");
}

export async function ensureYtDlp(opts: UrlImportOptions): Promise<string> {
  const asset = ytDlpAsset();
  const binaryPath = join(opts.toolsDir, process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
  const checksumPath = `${binaryPath}.sha256`;
  await mkdir(opts.toolsDir, { recursive: true });

  const [savedChecksum, binaryInfo] = await Promise.all([
    readFile(checksumPath, "utf8").catch(() => ""),
    stat(binaryPath).catch(() => null),
  ]);
  if (binaryInfo?.isFile() && savedChecksum.trim()) {
    if ((await sha256(binaryPath)) === savedChecksum.trim().toLowerCase()) return binaryPath;
    await Promise.all([rm(binaryPath, { force: true }), rm(checksumPath, { force: true })]);
  }

  const fetchImpl = opts.fetchImpl ?? fetch;
  const manifestResponse = await fetchChecked(fetchImpl, `${RELEASE_BASE}/${SHA_FILE}`, opts.signal);
  const expected = checksumForAsset(await manifestResponse.text(), asset);
  const tempPath = `${binaryPath}.part`;
  let lastProgressAt = 0;
  await rm(tempPath, { force: true });
  try {
    const binaryResponse = await fetchChecked(fetchImpl, `${RELEASE_BASE}/${asset}`, opts.signal);
    await downloadFile(
      binaryResponse,
      tempPath,
      (downloadedBytes, totalBytes) => {
        const now = Date.now();
        if (now - lastProgressAt < 100 && downloadedBytes !== totalBytes) return;
        lastProgressAt = now;
        opts.onProgress?.({
          stage: "downloading-tool",
          downloadedBytes,
          totalBytes,
          fraction: totalBytes ? downloadedBytes / totalBytes : undefined,
        });
      },
      opts.signal
    );
    const actual = await sha256(tempPath);
    if (actual !== expected) throw new Error("yt-dlp checksum verification failed");
    if (process.platform !== "win32") await chmod(tempPath, 0o755);
    await rename(tempPath, binaryPath);
    await writeFile(checksumPath, `${expected}\n`, "utf8");
    return binaryPath;
  } catch (error) {
    await rm(tempPath, { force: true });
    throw error;
  }
}

export function parseYtDlpProgress(line: string): UrlImportProgressEvent | null {
  const match = line.match(/hotclip-progress:\s*([\d.]+)%?\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)/);
  if (!match) return null;
  const number = (value: string): number | undefined => {
    const n = Number(value.trim());
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };
  const percent = number(match[1]);
  const downloadedBytes = number(match[2]);
  const totalBytes = number(match[3]);
  return {
    stage: "downloading-media",
    fraction: percent === undefined ? undefined : Math.min(1, percent / 100),
    downloadedBytes,
    totalBytes,
    speedBytesPerSec: number(match[4]),
    etaSec: number(match[5]),
  };
}

function inferPodcastExtension(enclosureUrl: string, mimeType?: string): string {
  try {
    const ext = extname(new URL(enclosureUrl).pathname).toLowerCase();
    if (PODCAST_MEDIA_EXTS.has(ext)) return ext;
  } catch {
    // ignore
  }
  const mime = (mimeType ?? "").toLowerCase();
  if (mime.includes("mpeg") || mime.includes("mp3")) return ".mp3";
  if (mime.includes("mp4") || mime.includes("m4a")) return mime.startsWith("video/") ? ".mp4" : ".m4a";
  if (mime.includes("ogg")) return ".ogg";
  if (mime.includes("opus")) return ".opus";
  if (mime.includes("wav")) return ".wav";
  if (mime.includes("webm")) return ".webm";
  if (mime.includes("aac")) return ".aac";
  return ".mp3";
}

function sanitizePodcastBasename(title: string | undefined, enclosureUrl: string): string {
  const raw =
    title?.trim() ||
    (() => {
      try {
        const name = basename(new URL(enclosureUrl).pathname);
        return name.replace(/\.[^.]+$/, "");
      } catch {
        return "";
      }
    })() ||
    "podcast-episode";
  const cleaned = Array.from(raw, (ch) => (ch.charCodeAt(0) <= 0x1f ? " " : ch))
    .join("")
    .replace(/[<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return cleaned || "podcast-episode";
}

/** Build the yt-dlp argument list (pure, testable). */
export function buildYtDlpArgs(
  url: string,
  opts: {
    outputTemplate: string;
    includeLiveChat?: boolean;
    includeInfoJson?: boolean;
    platform?: MediaSourcePlatform;
    ffmpegPath?: string;
  }
): string[] {
  const effectivePlatform = opts.platform ?? detectMediaSourcePlatform(url);
  const writeInfoJson = opts.includeInfoJson ?? effectivePlatform === "youtube";
  const args = [
    "--newline",
    "--progress",
    "--progress-delta", "0.2",
    "--no-playlist",
    "--continue",
    "--no-overwrites",
    "--retries", "10",
    "--fragment-retries", "10",
    "--windows-filenames",
    "--trim-filenames", "180",
    "--format", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b",
    "--merge-output-format", "mp4",
    "--ffmpeg-location", opts.ffmpegPath ?? resolveFfmpegPath(),
    "--progress-template", "download:hotclip-progress:%(progress._percent_str)s|%(progress.downloaded_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s",
    "--print", "after_move:hotclip-result:%(filepath)s",
    "--output", opts.outputTemplate,
  ];
  if (writeInfoJson) {
    args.push("--write-info-json");
  }
  if (opts.includeLiveChat) {
    // B站 yt-dlp 弹幕轨语言代码为 `danmaku`,输出 `<stem>.danmaku.xml`;
    // YouTube / Twitch 等沿用 `live_chat`,避免影响非 B 站平台参数契约。
    const subLangs = effectivePlatform === "bilibili" ? "danmaku" : "live_chat";
    args.push("--write-subs", "--sub-langs", subLangs);
  }
  args.push(url);
  return args;
}

/**
 * Parse a yt-dlp `.info.json` payload to extract YouTube Most-Replayed `heatmap`,
 * `chapters`, and channel/title metadata. Fail-open: returns null on malformed JSON
 * and omits missing sections cleanly without throwing.
 */
export function parseYtDlpInfoJson(rawJson: string): ExtractedInfoMetadata | null {
  if (!rawJson || typeof rawJson !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;

  const title = strOrUndefined(obj.title);
  const channelId = strOrUndefined(obj.channel_id) ?? strOrUndefined(obj.uploader_id);
  const channelName = strOrUndefined(obj.channel) ?? strOrUndefined(obj.uploader);
  const durationRaw = typeof obj.duration === "number" ? obj.duration : Number(obj.duration);
  const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : undefined;
  const heatmap = parseYoutubeHeatmap(obj.heatmap);
  const chapters = parseMediaChapters(obj.chapters);

  return {
    ...(title ? { title } : {}),
    ...(channelId ? { channelId } : {}),
    ...(channelName ? { channelName } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
    ...(heatmap.length > 0 ? { heatmap } : {}),
    ...(chapters.length > 0 ? { chapters } : {}),
  };
}

/**
 * Discover and parse a yt-dlp `<stem>.info.json` sidecar next to a media file.
 * Fail-open: missing or malformed sidecars return null without throwing.
 */
export async function discoverInfoJsonSidecar(mediaPath: string): Promise<ExtractedInfoMetadata | null> {
  const base = mediaPath.replace(/\.[^./\\]+$/, "");
  const infoPath = `${base}.info.json`;
  try {
    const raw = await readFile(infoPath, "utf8");
    const metadata = parseYtDlpInfoJson(raw);
    if (!metadata) return null;
    return { ...metadata, infoJsonPath: infoPath };
  } catch {
    return null;
  }
}

export async function discoverLiveChatSidecar(
  mediaPath: string
): Promise<{ liveChatPath: string; danmakuEvents: LiveChatDanmakuEvent[] } | null> {
  const base = mediaPath.replace(/\.[^./\\]+$/, "");
  // 1) B站 yt-dlp 自动下载的 `.danmaku.xml` 或同目录标准 `.xml` 弹幕 sidecar
  const xmlCandidates = [`${base}.danmaku.xml`, `${base}.xml`];
  for (const candidate of xmlCandidates) {
    const items = await readDanmakuItems(mediaPath, { path: candidate }).catch(() => null);
    if (!items || items.length === 0) continue;
    let resolvedPath = candidate;
    // 若 yt-dlp 落的是 `<stem>.danmaku.xml`,同步复制一份标准同名 `<stem>.xml`,
    // 确保桌面时间轴、爆点检测、CLI 与 MCP 的 danmaku.ts 零配置自动发现。
    if (candidate.endsWith(".danmaku.xml")) {
      const standardXmlPath = `${base}.xml`;
      const stdExists = await stat(standardXmlPath).then((s) => s.isFile(), () => false);
      if (!stdExists) {
        try {
          const rawXml = await readFile(candidate, "utf8");
          await writeFile(standardXmlPath, rawXml, "utf8");
          resolvedPath = standardXmlPath;
        } catch {
          // 落盘标准副本失败时仍保留原 .danmaku.xml 路径
        }
      } else {
        resolvedPath = standardXmlPath;
      }
    }
    const events: LiveChatDanmakuEvent[] = items.map((item) => ({
      timeSec: item.t,
      text: item.text,
      weight: item.boost ?? danmakuWeight(item.text),
      ...(item.uid ? { userId: item.uid } : {}),
    }));
    return { liveChatPath: resolvedPath, danmakuEvents: events };
  }

  // 2) YouTube / Twitch 直播聊天 JSON / JSONL sidecar
  const jsonCandidates = [`${base}.live_chat.json`, `${base}.live_chat.jsonl`, `${base}.rechat.json`];
  for (const candidate of jsonCandidates) {
    try {
      const raw = await readFile(candidate, "utf8");
      const events = convertLiveChatJsonToDanmakuEvents(raw);
      if (events.length > 0) return { liveChatPath: candidate, danmakuEvents: events };
    } catch {
      // candidate absent or unreadable
    }
  }
  return null;
}

/** Download one URL (never a playlist), resolve Podcast RSS enclosures directly, or invoke yt-dlp and return its verified local path. */
export async function importMediaUrl(input: string, opts: UrlImportOptions): Promise<MediaUrlImportResult> {
  const url = validateMediaUrl(input);
  const platform = detectMediaSourcePlatform(url);
  await mkdir(opts.destDir, { recursive: true });

  if (platform === "podcast-rss") {
    if (opts.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    opts.onProgress?.({ stage: "resolving" });
    const fetchImpl = opts.fetchImpl ?? fetch;
    const feedResponse = await fetchPublicChecked(fetchImpl, url, opts.signal);
    const xml = await feedResponse.text();
    const enclosure = extractPodcastEnclosureFromRss(xml);
    if (!enclosure) throw new Error("Podcast RSS feed does not contain an audio or video enclosure");

    const ext = inferPodcastExtension(enclosure.url, enclosure.type);
    const stem = sanitizePodcastBasename(enclosure.title, enclosure.url);
    const hash = createHash("sha256").update(enclosure.url).digest("hex").slice(0, 8);
    const destPath = join(opts.destDir, `${stem} [${hash}]${ext}`);
    const tempPath = `${destPath}.part`;
    let lastProgressAt = 0;
    await rm(tempPath, { force: true });
    try {
      const mediaResponse = await fetchPublicChecked(fetchImpl, enclosure.url, opts.signal);
      await downloadFile(
        mediaResponse,
        tempPath,
        (downloadedBytes, totalBytes) => {
          const now = Date.now();
          if (now - lastProgressAt < 100 && downloadedBytes !== totalBytes) return;
          lastProgressAt = now;
          opts.onProgress?.({
            stage: "downloading-media",
            downloadedBytes,
            totalBytes,
            fraction: totalBytes ? downloadedBytes / totalBytes : undefined,
          });
        },
        opts.signal
      );
      await rename(tempPath, destPath);
    } catch (error) {
      await rm(tempPath, { force: true });
      throw error;
    }

    const absolute = resolve(destPath);
    const root = resolve(opts.destDir);
    const within = relative(root, absolute);
    if (!within || within.startsWith(`..${sep}`) || within === "..") throw new Error("Podcast download resolved to an unsafe path");
    const info = await stat(absolute);
    if (!info.isFile() || info.size === 0) throw new Error("Downloaded media file is empty");
    opts.onProgress?.({ stage: "done", fraction: 1 });
    return {
      filePath: absolute,
      platform: "podcast-rss",
      ...(enclosure.title ? { title: enclosure.title } : {}),
    };
  }

  const binary = await ensureYtDlp(opts);
  if (opts.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  opts.onProgress?.({ stage: "resolving" });

  const outputTemplate = join(opts.destDir, "%(title).160B [%(id)s].%(ext)s");
  const args = buildYtDlpArgs(url, {
    outputTemplate,
    includeLiveChat: opts.includeLiveChat,
    includeInfoJson: opts.includeInfoJson,
    platform,
  });

  const child = spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"] });
  let outputPath = "";
  let tail = "";
  let lineBuffer = "";
  const consume = (chunk: Buffer | string): void => {
    lineBuffer += chunk.toString();
    const lines = lineBuffer.split(/\r?\n/);
    lineBuffer = lines.pop() ?? "";
    for (const line of lines) {
      const progress = parseYtDlpProgress(line);
      if (progress) opts.onProgress?.(progress);
      if (line.startsWith("hotclip-result:")) outputPath = line.slice("hotclip-result:".length).trim();
      if (/\[(?:Merger|VideoRemuxer|Fixup)/.test(line)) opts.onProgress?.({ stage: "merging" });
      if (line.trim()) tail = `${tail}\n${line.trim()}`.slice(-8000);
    }
  };
  child.stdout.on("data", consume);
  child.stderr.on("data", consume);

  const abort = (): void => {
    child.kill("SIGTERM");
  };
  opts.signal?.addEventListener("abort", abort, { once: true });
  try {
    await new Promise<void>((resolveClose, rejectClose) => {
      child.once("error", rejectClose);
      child.once("close", (code) => {
        consume("\n");
        if (opts.signal?.aborted) rejectClose(new DOMException("Aborted", "AbortError"));
        else if (code === 0) resolveClose();
        else rejectClose(new Error((tail.trim() || `yt-dlp exited with code ${code}`).replaceAll(url, "<URL>")));
      });
    });
  } finally {
    opts.signal?.removeEventListener("abort", abort);
  }

  if (!outputPath) throw new Error("yt-dlp finished without returning a media path");
  const absolute = resolve(outputPath);
  const root = resolve(opts.destDir);
  const within = relative(root, absolute);
  if (!within || within.startsWith(`..${sep}`) || within === "..") throw new Error("yt-dlp returned an unsafe media path");
  const info = await stat(absolute);
  if (!info.isFile() || info.size === 0) throw new Error("Downloaded media file is empty");
  const liveChat = opts.includeLiveChat ? await discoverLiveChatSidecar(absolute) : null;
  const infoMeta = await discoverInfoJsonSidecar(absolute);
  opts.onProgress?.({ stage: "done", fraction: 1 });
  return {
    filePath: absolute,
    platform,
    ...(infoMeta?.title ? { title: infoMeta.title } : {}),
    ...(infoMeta?.channelId ? { channelId: infoMeta.channelId } : {}),
    ...(infoMeta?.channelName ? { channelName: infoMeta.channelName } : {}),
    ...(infoMeta?.infoJsonPath ? { infoJsonPath: infoMeta.infoJsonPath } : {}),
    ...(infoMeta?.heatmap ? { heatmap: infoMeta.heatmap } : {}),
    ...(infoMeta?.chapters ? { chapters: infoMeta.chapters } : {}),
    ...(liveChat ? { liveChatPath: liveChat.liveChatPath, danmakuEvents: liveChat.danmakuEvents } : {}),
  };
}

/** Alias preserving naming parity across CLI/MCP/core callers. */
export const importMediaFromUrl = importMediaUrl;
