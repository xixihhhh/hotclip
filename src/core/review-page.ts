/**
 * Offline Phone-Frame Review Page Generator (`src/core/review-page.ts`).
 *
 * Generates a single self-contained, zero-CDN offline HTML file (`review.html`)
 * that displays every exported HotClip short inside an interactive 9:16 phone
 * frame with:
 *  - Toggleable TikTok / Douyin / Instagram Reels / YouTube Shorts (and more)
 *    safe-zone overlays sourced from `src/shared/safe-zones.ts`
 *  - Transform Score (anti-repost) badge + hook / virality / QA inspector
 *  - Live synced caption preview
 *  - Click-to-annotate feedback controls (Approve / Revise / Drop, one-click
 *    issue tags, timestamped notes) that synthesize a structured revision prompt
 *    ready to paste directly into Claude Code, Cursor, or `hotclip-mcp`.
 */
import { mkdir, readFile, writeFile } from "fs/promises";
import { basename, dirname, join } from "path";
import { withAtomicOutput } from "./atomic-output";
import { SAFE_ZONE_PLATFORMS } from "../shared/safe-zones";
import { TRANSFORM_WARN_BELOW } from "../shared/transform-score";

export interface ReviewPageCaption {
  startSec: number;
  endSec: number;
  text: string;
}

export interface ReviewPageClip {
  id: string | number;
  title: string;
  /** Relative filename (e.g. "01-hook.mp4") or file:/// URL for the <video> player. */
  videoSrc: string;
  /** Optional cover poster filename or URL. */
  posterSrc?: string;
  durationSec?: number;
  sourceStartSec?: number | null;
  sourceEndSec?: number | null;
  hook?: string;
  teaser?: string;
  score?: number;
  scoreDims?: { hook: number; flow: number; value: number; trend: number };
  reason?: string;
  reviewNote?: string;
  transform?: { score: number; level: "warn" | "ok" | "strong" } | null;
  qa?: { status: "pass" | "warn"; issues?: string[] } | null;
  captionStyle?: string;
  transcriptText?: string;
  captions?: ReviewPageCaption[];
  keywords?: string[];
}

export interface ReviewPageInput {
  projectTitle?: string;
  sourcePath?: string;
  generatedAt?: string;
  /** Default safe-zone platform overlay id ("off" | "tiktok" | "douyin" | "reels" | "shorts" | ...). */
  defaultPlatform?: string;
  clips: ReviewPageClip[];
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Safely serialize JSON for inline `<script>` embedding: escapes `<`, `>`, `&`,
 * and JS line separators so arbitrary clip text can never break out of `<script>`.
 */
export function serializeEmbeddedJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function parseSrtTime(stamp: string): number | null {
  const m = stamp.trim().match(/^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
}

/** Lightweight SRT parser for hydrating live caption preview from sibling `.srt` files. */
export function parseSimpleSrt(raw: string): ReviewPageCaption[] {
  const blocks = raw.replace(/\r\n/g, "\n").split(/\n{2,}/);
  const cues: ReviewPageCaption[] = [];
  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;
    const timeIdx = lines.findIndex((l) => l.includes("-->"));
    if (timeIdx < 0) continue;
    const [a, b] = lines[timeIdx].split("-->");
    const startSec = parseSrtTime(a ?? "");
    const endSec = parseSrtTime((b ?? "").trim().split(/\s+/)[0] ?? "");
    const text = lines.slice(timeIdx + 1).join(" ").trim();
    if (startSec !== null && endSec !== null && endSec > startSec && text) {
      cues.push({ startSec, endSec, text });
    }
  }
  return cues;
}

/**
 * Build a complete, zero-dependency offline HTML review workstation page.
 * Pure function — opens directly via `file://` in any modern browser.
 */
export function buildReviewPageHtml(input: ReviewPageInput): string {
  const projectTitle = input.projectTitle?.trim() || (input.sourcePath ? basename(input.sourcePath) : "HotClip Review");
  const generatedAt = input.generatedAt || new Date().toISOString();
  const validPlatformIds = new Set(["off", ...SAFE_ZONE_PLATFORMS.map((p) => p.id)]);
  const defaultPlatform =
    input.defaultPlatform && validPlatformIds.has(input.defaultPlatform) ? input.defaultPlatform : "tiktok";

  const payload = {
    projectTitle,
    sourcePath: input.sourcePath ?? null,
    generatedAt,
    defaultPlatform,
    transformWarnBelow: TRANSFORM_WARN_BELOW,
    platforms: SAFE_ZONE_PLATFORMS,
    clips: input.clips.map((c, idx) => ({
      index: idx + 1,
      id: c.id ?? idx + 1,
      title: c.title || `Clip ${idx + 1}`,
      videoSrc: c.videoSrc,
      posterSrc: c.posterSrc ?? null,
      durationSec: typeof c.durationSec === "number" && Number.isFinite(c.durationSec) ? c.durationSec : null,
      sourceStartSec: typeof c.sourceStartSec === "number" && Number.isFinite(c.sourceStartSec) ? c.sourceStartSec : null,
      sourceEndSec: typeof c.sourceEndSec === "number" && Number.isFinite(c.sourceEndSec) ? c.sourceEndSec : null,
      hook: c.hook ?? "",
      teaser: c.teaser ?? "",
      score: typeof c.score === "number" && Number.isFinite(c.score) ? c.score : null,
      scoreDims: c.scoreDims ?? null,
      reason: c.reason ?? "",
      reviewNote: c.reviewNote ?? "",
      transform: c.transform ?? null,
      qa: c.qa ?? null,
      captionStyle: c.captionStyle ?? null,
      transcriptText: c.transcriptText ?? "",
      captions: Array.isArray(c.captions) ? c.captions : [],
      keywords: Array.isArray(c.keywords) ? c.keywords : [],
    })),
  };

  const embeddedData = serializeEmbeddedJson(payload);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(projectTitle)} — HotClip Offline Review</title>
<style>
  :root {
    --bg: #0b0c10;
    --panel: #13161d;
    --panel-2: #191d27;
    --line: rgba(255, 255, 255, 0.1);
    --fg: #f3f5f8;
    --mut: #98a2b3;
    --accent: #ff5c1a;
    --accent-ink: #0c0e12;
    --ok: #22c55e;
    --warn: #f59e0b;
    --danger: #ef4444;
    --info: #38bdf8;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    min-height: 100%;
    background: var(--bg);
    color: var(--fg);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 14px;
    line-height: 1.5;
  }
  header.topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 20px;
    border-bottom: 1px solid var(--line);
    background: rgba(19, 22, 29, 0.92);
    position: sticky;
    top: 0;
    z-index: 20;
    backdrop-filter: blur(12px);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .brand-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 12px var(--accent);
  }
  .brand h1 {
    margin: 0;
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 0.01em;
  }
  .brand .sub {
    font-size: 12px;
    color: var(--mut);
  }
  .zone-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .zone-label {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--mut);
    margin-right: 4px;
  }
  button.chip {
    appearance: none;
    border: 1px solid var(--line);
    background: var(--panel-2);
    color: var(--mut);
    padding: 5px 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s, color 0.15s;
  }
  button.chip:hover { color: var(--fg); border-color: rgba(255, 255, 255, 0.25); }
  button.chip.active {
    background: var(--accent);
    color: var(--accent-ink);
    border-color: var(--accent);
  }
  main.layout {
    display: grid;
    grid-template-columns: 270px minmax(300px, 380px) minmax(320px, 1fr);
    gap: 20px;
    max-width: 1460px;
    margin: 0 auto;
    padding: 20px;
    align-items: start;
  }
  @media (max-width: 1060px) {
    main.layout { grid-template-columns: 1fr; }
  }
  .card {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 14px;
  }
  .card h2 {
    margin: 0 0 10px;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--mut);
  }
  .clip-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .clip-item {
    text-align: left;
    width: 100%;
    border: 1px solid var(--line);
    background: var(--panel-2);
    color: var(--fg);
    border-radius: 10px;
    padding: 10px 12px;
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s;
  }
  .clip-item:hover { border-color: rgba(255, 255, 255, 0.26); }
  .clip-item.selected {
    border-color: var(--accent);
    background: rgba(255, 92, 26, 0.11);
  }
  .clip-item-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-bottom: 4px;
  }
  .clip-title {
    font-weight: 700;
    font-size: 13px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .clip-meta-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    color: var(--mut);
  }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .badge.strong { background: rgba(34, 197, 94, 0.16); color: #4ade80; }
  .badge.ok { background: rgba(56, 189, 248, 0.16); color: #7dd3fc; }
  .badge.warn { background: rgba(245, 158, 11, 0.18); color: #fbbf24; }
  .badge.drop { background: rgba(239, 68, 68, 0.18); color: #f87171; }
  .badge.neutral { background: rgba(255, 255, 255, 0.08); color: var(--mut); }

  /* 9:16 Phone Frame */
  .phone-stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }
  .phone-shell {
    width: 100%;
    max-width: 344px;
    padding: 12px;
    border-radius: 36px;
    background: linear-gradient(160deg, #242936 0%, #10131a 100%);
    border: 2px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
  }
  .phone-screen {
    position: relative;
    width: 100%;
    aspect-ratio: 9 / 16;
    border-radius: 26px;
    overflow: hidden;
    background: #050608;
  }
  .phone-notch {
    position: absolute;
    top: 8px;
    left: 50%;
    transform: translateX(-50%);
    width: 78px;
    height: 18px;
    border-radius: 999px;
    background: #000000;
    z-index: 6;
    pointer-events: none;
  }
  .phone-screen video {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    background: #000;
  }
  .safe-overlay {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 4;
  }
  .safe-rect {
    position: absolute;
    background: rgba(239, 68, 68, 0.24);
    border: 1px dashed rgba(248, 113, 113, 0.85);
    display: flex;
    align-items: center;
    justify-content: center;
    color: rgba(255, 255, 255, 0.9);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .live-caption-bar {
    position: absolute;
    left: 8%;
    right: 8%;
    bottom: 24%;
    z-index: 5;
    pointer-events: none;
    text-align: center;
    padding: 6px 10px;
    border-radius: 8px;
    background: rgba(0, 0, 0, 0.68);
    color: #fff;
    font-weight: 700;
    font-size: 13px;
    display: none;
  }
  .time-strip {
    width: 100%;
    max-width: 344px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    color: var(--mut);
    font-variant-numeric: tabular-nums;
  }

  /* Inspector + Annotation Panel */
  .inspector {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .meta-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 8px;
    margin-top: 8px;
  }
  .metric-box {
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 8px 10px;
  }
  .metric-box .k { font-size: 11px; color: var(--mut); }
  .metric-box .v { font-size: 15px; font-weight: 800; margin-top: 2px; font-variant-numeric: tabular-nums; }
  .hook-quote {
    margin: 8px 0 0;
    padding: 10px 12px;
    border-left: 3px solid var(--accent);
    background: rgba(255, 92, 26, 0.08);
    border-radius: 0 8px 8px 0;
    font-weight: 600;
  }
  .verdict-row {
    display: flex;
    gap: 8px;
    margin-bottom: 10px;
  }
  .verdict-btn {
    flex: 1;
    padding: 8px 10px;
    border-radius: 8px;
    border: 1px solid var(--line);
    background: var(--panel-2);
    color: var(--fg);
    font-weight: 700;
    cursor: pointer;
  }
  .verdict-btn.active[data-verdict="approve"] { background: rgba(34, 197, 94, 0.2); border-color: var(--ok); color: #4ade80; }
  .verdict-btn.active[data-verdict="revise"] { background: rgba(245, 158, 11, 0.2); border-color: var(--warn); color: #fbbf24; }
  .verdict-btn.active[data-verdict="drop"] { background: rgba(239, 68, 68, 0.2); border-color: var(--danger); color: #f87171; }
  .tag-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 10px;
  }
  .note-composer {
    display: flex;
    gap: 8px;
    margin-bottom: 8px;
  }
  .note-composer input {
    flex: 1;
    background: var(--panel-2);
    border: 1px solid var(--line);
    color: var(--fg);
    border-radius: 8px;
    padding: 8px 10px;
    font-size: 13px;
  }
  .btn-primary {
    border: none;
    border-radius: 8px;
    padding: 8px 14px;
    background: var(--accent);
    color: var(--accent-ink);
    font-weight: 800;
    cursor: pointer;
    white-space: nowrap;
  }
  .btn-secondary {
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 8px 12px;
    background: var(--panel-2);
    color: var(--fg);
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }
  .notes-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .notes-list li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 6px 10px;
    font-size: 12px;
  }
  .prompt-area {
    width: 100%;
    min-height: 150px;
    resize: vertical;
    background: #0a0c10;
    color: #e5e7eb;
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 10px 12px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12px;
    line-height: 1.5;
  }
  .prompt-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 8px;
  }
  .caption-preview {
    max-height: 140px;
    overflow-y: auto;
    font-size: 12px;
    color: #d1d5db;
    background: var(--panel-2);
    border-radius: 8px;
    padding: 8px 10px;
    border: 1px solid var(--line);
  }
  .empty-state {
    padding: 40px 20px;
    text-align: center;
    color: var(--mut);
  }
</style>
</head>
<body>
<header class="topbar">
  <div class="brand">
    <span class="brand-dot"></span>
    <div>
      <h1 id="project-title">${escapeHtml(projectTitle)}</h1>
      <div class="sub" id="project-sub">Offline Phone-Frame Review &middot; ${input.clips.length} clip(s)</div>
    </div>
  </div>
  <div class="zone-bar" id="zone-bar">
    <span class="zone-label">Safe Zones:</span>
  </div>
</header>

<main class="layout">
  <aside class="card">
    <h2>Exported Clips</h2>
    <div class="clip-list" id="clip-list"></div>
  </aside>

  <section class="phone-stage">
    <div class="phone-shell">
      <div class="phone-screen" id="phone-screen">
        <div class="phone-notch"></div>
        <video id="player" controls playsinline preload="metadata"></video>
        <div class="safe-overlay" id="safe-overlay"></div>
        <div class="live-caption-bar" id="live-caption"></div>
      </div>
    </div>
    <div class="time-strip">
      <span id="clock-readout">00:00.0</span>
      <button type="button" class="btn-secondary" id="pin-time-btn">+ Pin Timestamp</button>
    </div>
  </section>

  <section class="inspector">
    <div class="card" id="meta-card">
      <h2>Clip Metadata &amp; Scores</h2>
      <div id="meta-body"></div>
    </div>

    <div class="card">
      <h2>Click-to-Annotate Feedback</h2>
      <div class="verdict-row" id="verdict-row">
        <button type="button" class="verdict-btn" data-verdict="approve">Approve</button>
        <button type="button" class="verdict-btn" data-verdict="revise">Revise</button>
        <button type="button" class="verdict-btn" data-verdict="drop">Drop</button>
      </div>
      <div class="tag-grid" id="issue-tags"></div>
      <div class="note-composer">
        <input id="note-input" type="text" placeholder="Add timestamped revision note (e.g. tighten opening 1.5s)..." />
        <button type="button" class="btn-primary" id="add-note-btn">Add Note</button>
      </div>
      <ul class="notes-list" id="notes-list"></ul>
    </div>

    <div class="card">
      <h2>Synthesized Revision Prompt (Claude Code / Cursor / hotclip-mcp)</h2>
      <textarea id="revision-prompt" class="prompt-area" readonly></textarea>
      <div class="prompt-actions">
        <span id="copy-status" style="font-size:12px;color:var(--mut)">Select verdicts, tags, or timestamped notes above.</span>
        <div style="display:flex;gap:8px">
          <button type="button" class="btn-secondary" id="reset-feedback-btn">Reset All</button>
          <button type="button" class="btn-primary" id="copy-prompt-btn">Copy Revision Prompt</button>
        </div>
      </div>
    </div>
  </section>
</main>

<script id="hotclip-review-data" type="application/json">${embeddedData}</script>
<script>
(function () {
  "use strict";
  var data = JSON.parse(document.getElementById("hotclip-review-data").textContent || "{}");
  var ISSUE_PRESETS = [
    "Hook too slow",
    "Trim start",
    "Trim end",
    "Caption blocked by safe zone",
    "Caption typo",
    "Reframe off-center",
    "Too long",
    "Switch caption template",
    "Boost transform score"
  ];
  var PRIMARY_PLATFORMS = ["off", "tiktok", "douyin", "reels", "shorts", "channels", "xiaohongshu", "bilibili", "generic"];
  var STORAGE_KEY = "hotclip-review-v1:" + (data.projectTitle || "default");

  var state = {
    selectedIndex: 0,
    platformId: data.defaultPlatform || "tiktok",
    feedback: {}
  };

  try {
    var saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      var parsed = JSON.parse(saved);
      if (parsed && typeof parsed === "object" && parsed.feedback) state.feedback = parsed.feedback;
    }
  } catch (e) {}

  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ feedback: state.feedback })); } catch (e) {}
  }

  function fmtTime(sec) {
    if (typeof sec !== "number" || !isFinite(sec) || sec < 0) return "00:00.0";
    var m = Math.floor(sec / 60);
    var s = (sec % 60).toFixed(1);
    return String(m).padStart(2, "0") + ":" + (Number(s) < 10 ? "0" + s : s);
  }

  function clipKey(clip) {
    return String(clip.id) + ":" + clip.videoSrc;
  }

  function getFeedback(clip) {
    var k = clipKey(clip);
    if (!state.feedback[k]) {
      state.feedback[k] = { verdict: "pending", tags: [], notes: [] };
    }
    return state.feedback[k];
  }

  var zoneBarEl = document.getElementById("zone-bar");
  var clipListEl = document.getElementById("clip-list");
  var playerEl = document.getElementById("player");
  var safeOverlayEl = document.getElementById("safe-overlay");
  var liveCaptionEl = document.getElementById("live-caption");
  var clockEl = document.getElementById("clock-readout");
  var metaBodyEl = document.getElementById("meta-body");
  var verdictRowEl = document.getElementById("verdict-row");
  var issueTagsEl = document.getElementById("issue-tags");
  var noteInputEl = document.getElementById("note-input");
  var notesListEl = document.getElementById("notes-list");
  var promptEl = document.getElementById("revision-prompt");
  var copyStatusEl = document.getElementById("copy-status");

  function renderZoneBar() {
    zoneBarEl.innerHTML = '<span class="zone-label">Safe Zones:</span>';
    PRIMARY_PLATFORMS.forEach(function (pid) {
      var p = pid === "off" ? { id: "off", name: { en: "Off", zh: "关" } } : data.platforms.find(function (x) { return x.id === pid; });
      if (!p) return;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip" + (state.platformId === p.id ? " active" : "");
      btn.textContent = p.id === "douyin" ? "Douyin / 抖音" : p.name.en;
      btn.addEventListener("click", function () {
        state.platformId = p.id;
        renderZoneBar();
        renderSafeOverlay();
        renderPrompt();
      });
      zoneBarEl.appendChild(btn);
    });
  }

  function renderSafeOverlay() {
    safeOverlayEl.innerHTML = "";
    if (state.platformId === "off") return;
    var platform = data.platforms.find(function (p) { return p.id === state.platformId; });
    if (!platform) return;
    platform.zones.forEach(function (z, idx) {
      var div = document.createElement("div");
      div.className = "safe-rect";
      div.style.left = (z.x * 100).toFixed(2) + "%";
      div.style.top = (z.y * 100).toFixed(2) + "%";
      div.style.width = (z.w * 100).toFixed(2) + "%";
      div.style.height = (z.h * 100).toFixed(2) + "%";
      div.textContent = idx === 0 ? "TOP UI" : z.x > 0.5 ? "ACTIONS" : "CAPTION / DESC UI";
      safeOverlayEl.appendChild(div);
    });
  }

  function renderClipList() {
    clipListEl.innerHTML = "";
    if (!data.clips || data.clips.length === 0) {
      clipListEl.innerHTML = '<div class="empty-state">No clips included in this review page.</div>';
      return;
    }
    data.clips.forEach(function (clip, idx) {
      var fb = getFeedback(clip);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "clip-item" + (idx === state.selectedIndex ? " selected" : "");
      var tfBadge = clip.transform
        ? '<span class="badge ' + clip.transform.level + '">TF ' + clip.transform.score + '</span>'
        : "";
      var scoreBadge = clip.score !== null ? '<span class="badge neutral">Score ' + Math.round(clip.score) + '</span>' : "";
      var verdictBadge =
        fb.verdict !== "pending"
          ? '<span class="badge ' + (fb.verdict === "approve" ? "strong" : fb.verdict === "revise" ? "warn" : "drop") + '">' + fb.verdict.toUpperCase() + "</span>"
          : "";
      btn.innerHTML =
        '<div class="clip-item-top"><span class="clip-title">#' + clip.index + " " + escapeText(clip.title) + "</span>" + verdictBadge + "</div>" +
        '<div class="clip-meta-row">' +
        (clip.durationSec !== null ? "<span>" + Math.round(clip.durationSec) + "s</span>" : "") +
        scoreBadge + tfBadge +
        (fb.tags.length + fb.notes.length > 0 ? "<span>&middot; " + (fb.tags.length + fb.notes.length) + " note(s)</span>" : "") +
        "</div>";
      btn.addEventListener("click", function () {
        state.selectedIndex = idx;
        renderAll();
      });
      clipListEl.appendChild(btn);
    });
  }

  function escapeText(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderSelectedClip() {
    var clip = data.clips[state.selectedIndex];
    if (!clip) {
      metaBodyEl.innerHTML = '<div class="empty-state">No clip selected.</div>';
      return;
    }
    if (playerEl.getAttribute("data-src") !== clip.videoSrc) {
      playerEl.setAttribute("data-src", clip.videoSrc);
      playerEl.src = clip.videoSrc;
      if (clip.posterSrc) playerEl.poster = clip.posterSrc;
      else playerEl.removeAttribute("poster");
    }

    var tf = clip.transform;
    var tfHtml = tf
      ? '<span class="badge ' + tf.level + '">' + tf.score + "/100 (" + tf.level.toUpperCase() + ")</span>"
      : '<span class="badge neutral">N/A</span>';
    var qaHtml = clip.qa
      ? '<span class="badge ' + (clip.qa.status === "pass" ? "strong" : "warn") + '">' + clip.qa.status.toUpperCase() + "</span>"
      : '<span class="badge neutral">Not run</span>';
    var sourceSpan =
      clip.sourceStartSec !== null && clip.sourceEndSec !== null
        ? fmtTime(clip.sourceStartSec) + " - " + fmtTime(clip.sourceEndSec)
        : "—";

    var captionPreviewHtml = "";
    if (clip.captions && clip.captions.length > 0) {
      captionPreviewHtml =
        '<div style="margin-top:10px"><div style="font-size:11px;color:var(--mut);margin-bottom:4px">CAPTION PREVIEW (' + clip.captions.length + ' cues)</div>' +
        '<div class="caption-preview">' +
        clip.captions.map(function (c) { return "<div><strong>[" + fmtTime(c.startSec) + "]</strong> " + escapeText(c.text) + "</div>"; }).join("") +
        "</div></div>";
    } else if (clip.transcriptText) {
      captionPreviewHtml =
        '<div style="margin-top:10px"><div style="font-size:11px;color:var(--mut);margin-bottom:4px">TRANSCRIPT</div>' +
        '<div class="caption-preview">' + escapeText(clip.transcriptText) + "</div></div>";
    }

    metaBodyEl.innerHTML =
      '<div style="font-size:16px;font-weight:800">' + escapeText(clip.title) + "</div>" +
      (clip.hook ? '<div class="hook-quote">Hook: ' + escapeText(clip.hook) + "</div>" : "") +
      (clip.reason ? '<p style="margin:8px 0 0;color:var(--mut);font-size:12.5px">' + escapeText(clip.reason) + "</p>" : "") +
      '<div class="meta-grid">' +
        '<div class="metric-box"><div class="k">Virality Score</div><div class="v">' + (clip.score !== null ? Math.round(clip.score) + "/100" : "—") + "</div></div>" +
        '<div class="metric-box"><div class="k">Transform Score</div><div class="v">' + tfHtml + "</div></div>" +
        '<div class="metric-box"><div class="k">Render QA</div><div class="v">' + qaHtml + "</div></div>" +
        '<div class="metric-box"><div class="k">Source Window</div><div class="v" style="font-size:12px">' + sourceSpan + "</div></div>" +
      "</div>" +
      (clip.qa && clip.qa.issues && clip.qa.issues.length > 0
        ? '<div style="margin-top:8px;font-size:12px;color:#fbbf24">QA warnings: ' + escapeText(clip.qa.issues.join("; ")) + "</div>"
        : "") +
      captionPreviewHtml;

    renderFeedbackControls(clip);
  }

  function renderFeedbackControls(clip) {
    var fb = getFeedback(clip);
    Array.prototype.forEach.call(verdictRowEl.querySelectorAll("button"), function (btn) {
      var v = btn.getAttribute("data-verdict");
      btn.className = "verdict-btn" + (fb.verdict === v ? " active" : "");
      btn.onclick = function () {
        fb.verdict = fb.verdict === v ? "pending" : v;
        persist();
        renderClipList();
        renderFeedbackControls(clip);
        renderPrompt();
      };
    });

    issueTagsEl.innerHTML = "";
    ISSUE_PRESETS.forEach(function (tag) {
      var btn = document.createElement("button");
      btn.type = "button";
      var active = fb.tags.indexOf(tag) >= 0;
      btn.className = "chip" + (active ? " active" : "");
      btn.textContent = tag;
      btn.addEventListener("click", function () {
        var idx = fb.tags.indexOf(tag);
        if (idx >= 0) fb.tags.splice(idx, 1);
        else {
          fb.tags.push(tag);
          if (fb.verdict === "pending") fb.verdict = "revise";
        }
        persist();
        renderClipList();
        renderFeedbackControls(clip);
        renderPrompt();
      });
      issueTagsEl.appendChild(btn);
    });

    notesListEl.innerHTML = "";
    fb.notes.forEach(function (note, idx) {
      var li = document.createElement("li");
      li.innerHTML =
        '<span><strong>' + (note.atSec !== null ? "@" + fmtTime(note.atSec) + " " : "") + "</strong>" + escapeText(note.text) + "</span>" +
        '<button type="button" class="chip" style="padding:2px 7px">Remove</button>';
      li.querySelector("button").addEventListener("click", function () {
        fb.notes.splice(idx, 1);
        persist();
        renderClipList();
        renderFeedbackControls(clip);
        renderPrompt();
      });
      notesListEl.appendChild(li);
    });
  }

  function buildRevisionPrompt() {
    var lines = [
      "# HotClip Revision Request",
      "Project: " + (data.projectTitle || "Untitled"),
      "Target Safe-Zone Check: " + state.platformId,
      ""
    ];
    var actionCount = 0;
    data.clips.forEach(function (clip) {
      var fb = getFeedback(clip);
      if (fb.verdict === "pending" && fb.tags.length === 0 && fb.notes.length === 0) return;
      actionCount++;
      lines.push("## Clip #" + clip.index + " (" + clip.videoSrc + ") — " + fb.verdict.toUpperCase());
      lines.push("- Title: " + clip.title);
      if (clip.sourceStartSec !== null && clip.sourceEndSec !== null) {
        lines.push("- Source Range: " + clip.sourceStartSec.toFixed(2) + "s -> " + clip.sourceEndSec.toFixed(2) + "s");
      }
      if (clip.transform) {
        lines.push("- Transform Score: " + clip.transform.score + "/100 (" + clip.transform.level + ")");
      }
      if (fb.tags.length > 0) {
        lines.push("- Requested Fixes: " + fb.tags.join(", "));
      }
      fb.notes.forEach(function (n) {
        lines.push("- Note" + (n.atSec !== null ? " @" + fmtTime(n.atSec) : "") + ": " + n.text);
      });
      lines.push("");
    });
    if (actionCount === 0) {
      lines.push("No clip annotations yet. Mark clips as Approve / Revise / Drop or click issue tags above to synthesize an actionable prompt for Claude Code, Cursor, or hotclip-mcp.");
    } else {
      lines.push("Please apply the requested revisions using hotclip-mcp (or update clip bounds / caption template / FCPXML export) and re-export updated clips.");
    }
    return lines.join("\\n");
  }

  function renderPrompt() {
    promptEl.value = buildRevisionPrompt();
  }

  function addNote(atSec) {
    var clip = data.clips[state.selectedIndex];
    if (!clip) return;
    var text = (noteInputEl.value || "").trim();
    if (!text) return;
    var fb = getFeedback(clip);
    fb.notes.push({ atSec: typeof atSec === "number" ? Number(atSec.toFixed(2)) : null, text: text });
    if (fb.verdict === "pending") fb.verdict = "revise";
    noteInputEl.value = "";
    persist();
    renderClipList();
    renderFeedbackControls(clip);
    renderPrompt();
  }

  document.getElementById("add-note-btn").addEventListener("click", function () {
    addNote(playerEl.currentTime > 0 ? playerEl.currentTime : null);
  });
  noteInputEl.addEventListener("keydown", function (e) {
    if (e.key === "Enter") addNote(playerEl.currentTime > 0 ? playerEl.currentTime : null);
  });
  document.getElementById("pin-time-btn").addEventListener("click", function () {
    var t = playerEl.currentTime || 0;
    if (!noteInputEl.value.trim()) {
      noteInputEl.value = "Check framing/caption at " + fmtTime(t);
    }
    addNote(t);
  });
  document.getElementById("copy-prompt-btn").addEventListener("click", function () {
    var text = promptEl.value;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        copyStatusEl.textContent = "Copied revision prompt to clipboard!";
      }, function () {
        promptEl.select();
        document.execCommand("copy");
        copyStatusEl.textContent = "Copied revision prompt!";
      });
    } else {
      promptEl.select();
      document.execCommand("copy");
      copyStatusEl.textContent = "Copied revision prompt!";
    }
  });
  document.getElementById("reset-feedback-btn").addEventListener("click", function () {
    state.feedback = {};
    persist();
    renderAll();
    copyStatusEl.textContent = "Feedback cleared.";
  });

  playerEl.addEventListener("timeupdate", function () {
    var t = playerEl.currentTime || 0;
    clockEl.textContent = fmtTime(t);
    var clip = data.clips[state.selectedIndex];
    if (!clip || !clip.captions || clip.captions.length === 0) {
      liveCaptionEl.style.display = "none";
      return;
    }
    var cue = clip.captions.find(function (c) { return t >= c.startSec && t < c.endSec; });
    if (cue) {
      liveCaptionEl.textContent = cue.text;
      liveCaptionEl.style.display = "block";
    } else {
      liveCaptionEl.style.display = "none";
    }
  });

  function renderAll() {
    renderZoneBar();
    renderSafeOverlay();
    renderClipList();
    renderSelectedClip();
    renderPrompt();
  }

  renderAll();
})();
</script>
</body>
</html>
`;
}

/**
 * Load a `ReviewPageInput` from an exported HotClip output directory containing `clips.json`
 * (and optional sibling `.srt` subtitle files for live caption preview).
 */
export async function loadReviewPageInputFromDir(
  clipsDirOrJsonPath: string,
  options: { defaultPlatform?: string; projectTitle?: string } = {}
): Promise<ReviewPageInput> {
  const isJsonFile = clipsDirOrJsonPath.toLowerCase().endsWith(".json");
  const jsonPath = isJsonFile ? clipsDirOrJsonPath : join(clipsDirOrJsonPath, "clips.json");
  const baseDir = dirname(jsonPath);
  const raw = JSON.parse(await readFile(jsonPath, "utf8")) as {
    source?: string;
    exportedAt?: string;
    clips?: Array<Record<string, unknown>>;
  };
  const rawClips = Array.isArray(raw.clips) ? raw.clips : [];
  const clips: ReviewPageClip[] = [];

  for (let i = 0; i < rawClips.length; i++) {
    const c = rawClips[i];
    const file = typeof c.file === "string" ? c.file : "";
    if (!file) continue;
    let captions: ReviewPageCaption[] | undefined;
    const srtPath = join(baseDir, file.replace(/\.mp4$/i, ".srt"));
    try {
      const srtText = await readFile(srtPath, "utf8");
      const parsed = parseSimpleSrt(srtText);
      if (parsed.length > 0) captions = parsed;
    } catch {
      // Optional sibling SRT
    }
    const render = c.render as { captionStyle?: string } | null | undefined;
    clips.push({
      id: i + 1,
      title: typeof c.title === "string" ? c.title : file,
      videoSrc: file,
      posterSrc: typeof c.cover === "string" ? c.cover : undefined,
      durationSec: typeof c.durationSec === "number" ? c.durationSec : undefined,
      sourceStartSec: typeof c.sourceStartSec === "number" ? c.sourceStartSec : null,
      sourceEndSec: typeof c.sourceEndSec === "number" ? c.sourceEndSec : null,
      hook: typeof c.hook === "string" ? c.hook : undefined,
      teaser: typeof c.teaser === "string" ? c.teaser : undefined,
      score: typeof c.score === "number" ? c.score : undefined,
      scoreDims: c.scoreDims as ReviewPageClip["scoreDims"],
      reason: typeof c.reason === "string" ? c.reason : undefined,
      reviewNote: typeof c.reviewNote === "string" ? c.reviewNote : undefined,
      transform: c.transform as ReviewPageClip["transform"],
      qa: c.qa as ReviewPageClip["qa"],
      captionStyle: render?.captionStyle,
      transcriptText: typeof c.text === "string" ? c.text : undefined,
      captions,
      keywords: Array.isArray(c.keywords) ? (c.keywords.filter((x) => typeof x === "string") as string[]) : undefined,
    });
  }

  return {
    projectTitle: options.projectTitle ?? (raw.source ? basename(raw.source) : basename(baseDir)),
    sourcePath: raw.source,
    generatedAt: raw.exportedAt,
    defaultPlatform: options.defaultPlatform,
    clips,
  };
}

/** Atomically generate and write a standalone offline `review.html` file to disk. */
export async function writeReviewPage(
  outputPath: string,
  input: ReviewPageInput
): Promise<{ outputPath: string; clipCount: number; htmlBytes: number }> {
  const html = buildReviewPageHtml(input);
  await mkdir(dirname(outputPath), { recursive: true });
  await withAtomicOutput(outputPath, async (temporaryPath) => {
    await writeFile(temporaryPath, html, "utf8");
  });
  return {
    outputPath,
    clipCount: input.clips.length,
    htmlBytes: Buffer.byteLength(html, "utf8"),
  };
}
