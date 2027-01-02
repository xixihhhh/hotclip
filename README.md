<!-- Open AI Video Suite · HotClip -->
> For AI Agents: read [install.md](install.md)

<div align="center">

**Open AI Video Suite**: [Hub](https://xixihhhh.github.io/) · **HotClip (Clipping)** · [Dramake (Short-Drama Director)](https://github.com/xixihhhh/ai-short-drama-skill) · [ClipForge (Commerce Video Factory)](https://github.com/xixihhhh/clipforge)

<a href="https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en">
  <img src="docs/media/review-en.jpg" alt="The old approval is rejected on the corrected cut" width="100%">
</a>

# HotClip · Local video clipping, multi-cam podcast studio & cut-locked review

**[Try Multi-Cam Studio in your browser (Zero-Upload)](https://xixihhhh.github.io/hotclip/multicam-studio.html)** · [15s review challenge](https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en) · [Export the 60s demo](docs/offline-demo.md) · [Local CLI and source build](install.md) · [Desktop packages and signatures](#download)

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md)

[Website](https://xixihhhh.github.io/hotclip/en.html) | [Agent Install](install.md) | [Privacy](PRIVACY.md) | [Security](SECURITY.md) | [Discussions](https://github.com/xixihhhh/hotclip/discussions)

<p>
  <a href="https://github.com/xixihhhh/hotclip/releases/latest"><img src="https://img.shields.io/github/v/release/xixihhhh/hotclip?label=release&color=ff5722" alt="Latest release"></a>
  <a href="https://github.com/xixihhhh/hotclip/releases"><img src="https://img.shields.io/github/downloads/xixihhhh/hotclip/total?label=downloads&color=ff9800" alt="Downloads"></a>
  <a href="skills.sh.json"><img src="https://img.shields.io/badge/skills.sh-hotclip-111827?logo=sparkles&logoColor=ff7043" alt="skills.sh"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue" alt="Platform">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/xixihhhh/hotclip" alt="License"></a>
  <a href="https://github.com/xixihhhh/hotclip/stargazers"><img src="https://img.shields.io/github/stars/xixihhhh/hotclip?style=social" alt="GitHub stars"></a>
</p>

**Multi-cam GCC-PHAT auto-sync & Active-Speaker Auto-Director · Descript-style text ripple editing · 10-signal AI highlights · bilingual optical subtitles & EBU R128 mastering · zero-clone 20-tool MCP**

Local-first · no watermark · no credits · no length caps · no account

<p>
  <a href="docs/media/clip-1.mp4">
    <img src="docs/media/clip-1-preview.gif" width="260" alt="HotClip auto-generated 9:16 vertical short with dynamic keyword captions (click to watch full MP4)">
  </a>
</p>
<sub><b>Real 9:16 output preview</b> — auto-framed vertical short with dynamic word-synced captions · <a href="docs/media/clip-1.mp4">▶ Click to watch full MP4</a></sub>

</div>

## ⚡ At a Glance: Why Creators & Agents Switch to HotClip

| Dimension | **HotClip (AGPL-3.0)** | OpusClip / Klap / Vizard (SaaS) | CapCut / Jianying Smart Clipping | Other Open-Source (`autoclip` / `FunClip`) |
|---|---|---|---|---|
| **Cost & Limits** | **Free forever** · 0 watermark · 0 credits · unlimited length | $15–29+/mo, [OpusClip Pro rolls unused credits over for two months](https://www.opus.pro/pricing), free tier watermark | Smart clipping & auto-captions paywalled | Free & open source |
| **Privacy** | [Offline editing, optional cloud tools](PRIVACY.md) | Mandatory cloud video upload | Mostly cloud-processed | Local / self-hosted |
| **Multimodal & Stitching** | **10 signals** (ASR + global live chat + Bilibili/Douyin danmaku import + YouTube heatmap) + **non-contiguous stitching** | Black-box score, mostly continuous | Continuous ranges only | Primarily transcript text |
| **Pro NLE & Agent Handoff** | **Multi-cam CutStudio / CutBridge · Jianying drafts · FCPXML v1.10 · CMX3600 EDL · offline `review.html` · `shot-manifest.json` v1.0 · 20-tool MCP** | Limited XML on paid plans | Closed ecosystem | MP4 / SRT only |

```
┌─────────────────────────────────────────────────────────────────────────┐
│             Open AI Video Suite · Unified shot-manifest.json            │
└─────────────────────────────────────────────────────────────────────────┘
        │                            │                            │
        ▼                            ▼                            ▼
┌────────────────────┐      ┌─────────────────────┐      ┌────────────────────┐
│     HotClip        │ ───► │  Dramake            │ ───► │     ClipForge      │
│  Ingest · Clip     │      │  Direct · Plan · QA │      │  Generate · Clone  │
│  10-Signal · Feedbk│ ◄─── │  Script & Storybrd  │ ◄─── │  Batch Variants    │
└────────────────────┘      └─────────────────────┘      └────────────────────┘
```

> **[Hub](https://xixihhhh.github.io/)** · **HotClip (Clipping)** · **[Dramake (Short-Drama Director)](https://github.com/xixihhhh/ai-short-drama-skill)** · **[ClipForge (Commerce Video Factory)](https://github.com/xixihhhh/clipforge)** — interoperable via canonical `shot-manifest.json` v1.0 (`tracks[].kind`).

### Zero-Upload Playgrounds & Unified Video Suite

Try the Open AI Video Suite directly in your browser — zero uploads, zero API keys:

| Tool / Lab | What You Can Try Instantly |
|---|---|
| **[HotClip Multi-Cam Studio](https://xixihhhh.github.io/hotclip/multicam-studio.html)** | Zero-upload open-source local Descript: GCC-PHAT 3-camera sync, Red Tally Auto-Director & click-to-delete ripple editor |
| **[CutStudio](https://xixihhhh.github.io/cutstudio/)** | Unified AI video production hub connecting Clipping, Drama, Commerce & NLE tools |
| **[BeatDeck](https://xixihhhh.github.io/beatdeck/)** | Zero-code beat-synced kinetic video engine right in the browser |
| **[CutBridge Inspector](https://xixihhhh.github.io/cutbridge/inspector.html)** | Zero-upload OTIO / FCPXML / Premiere / Jianying timeline diagnostics |
| **[MCPTape SkillGate](https://xixihhhh.github.io/mcptape/skill-audit.html)** | Browser-side Skill & MCP security + annotations audit gate |
| **[ClipForge Visual Gallery](https://xixihhhh.github.io/clipforge/gallery.html)** | Interactive 10 kinetic e-commerce overlay cards & platform safe-zone lab |
| **[Dramake Animatic & Continuity Lab](https://xixihhhh.github.io/ai-short-drama-skill/animatic-lab.html)** | Browser-playable AI short-drama beatboards & [15s continuity lab](https://xixihhhh.github.io/ai-short-drama-skill/continuity-lab.html) |

## ✨ What's New in v0.44.0

**[Open-Source Local Descript: Multi-Cam GCC-PHAT Auto-Sync, Active-Speaker Auto-Director & Text Ripple Workstation (20 MCP Tools)](docs/releases/v0.44.0.md).**
- **Pure-TS Radix-2 FFT + GCC-PHAT Audio Auto-Sync (`src/shared/multicam-sync.ts`, `src/core/multicam-sync.ts`)**: Extracts mono 8kHz float32 PCM from 2–6 camera/audio files via FFmpeg (`execFile`, `shell: false`) and recovers exact signed millisecond offsets (`offsetMs`, `lagSamples`, `confidence`, `peakToMeanRatio`) — verified on real offset MP4 fixtures (`CAM_B: +420ms`, `WIDE: -180ms`) with sub-millisecond accuracy.
- **Active-Speaker Auto-Director (`src/shared/multicam-director.ts`)**: Switches `CAM_A` / `CAM_B` / `WIDE` from speaker-labeled transcripts or per-angle RMS energy curves with J-cut pre-roll (`120ms`), automatic `crosstalk_wide` switching, `minShotMs` (`2200ms`) anti-whiplash lock, and `maxContinuousShotMs` (`14000ms`) pacing cutaways.
- **Text-Driven Multi-Cam Ripple Editor, FFmpeg Switched Renderer & Portable NLE Export (`src/shared/multicam-edit.ts`, `src/shared/multicam-render.ts`, `src/core/multicam-render.ts`)**: Deleting words or EN/ZH fillers (`um`, `uh`, `like`, `嗯`, `啊`, `那个`) ripples every camera track, re-times bilingual captions, attaches drift-compensated `25ms` `acrossfade` audio splices, renders real `ffprobe`-verified switched MP4s, and exports portable `cutbridge.timeline-patch.v1` and `cutstudio.project.v1` bundles (`V1`/`V2`/`V3` + `A1`, zero host path leakage).
- **CLI (`hotclip multicam sync|direct|render|demo`), 20 Annotated MCP Tools & Zero-Upload Browser Studio**: Added `sync_multicam_angles`, `plan_multicam_director_cut`, and `export_multicam_timeline` (all 20 MCP tools carrying complete 4-boolean `annotations`), plus the interactive [Multi-Cam Studio Playground](https://xixihhhh.github.io/hotclip/multicam-studio.html) ([中文版](https://xixihhhh.github.io/hotclip/zh/multicam-studio.html)).

### v0.43.4

**[One-Click BeatDeck Motion Recipe Export: CLI & 17th MCP Tool](docs/releases/v0.43.4.md).** Deterministically convert HotClip word-timed transcripts (`transcript.json` / `edit.json`, honoring struck-through `excluded` words) and highlight intervals (`clips.json`) into standard `beatdeck.recipe.v1` JSON via `src/shared/beatdeck-export.ts`, `hotclip export-beatdeck`, and the 17th annotated MCP tool `export_beatdeck_recipe` (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`). Splits highlight lines into `kinetic-captions` / `podcast-audiogram` multi-scene beats with word highlight cards, aligned bilingual subtitles, `16:9` / `9:16` / `1:1` aspect ratios, and `--template` support — zero local absolute paths leaked, while keeping `oxlint` `0/0`, `"packageManager": "pnpm@10.34.9"`, and all 19 `pnpm.overrides` intact.

### v0.43.3

**[Official Directory Readiness: 100% MCP Tool `annotations` & 512×512 Brand Icon](docs/releases/v0.43.3.md).** Completed standard MCP `annotations` (`title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) across all 16 `hotclip-mcp` tools with strict automated unit + bundle smoke assertions; added a dedicated 512×512 minimalist geometric PNG icon at `.claude-plugin/icon.png` declared across `plugin.json`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, and `.cursor-plugin/plugin.json` while removing non-standard `metadata` keys in `.claude-plugin/marketplace.json` so `claude plugin validate --strict .` passes with **0 warnings** and **0 `ICON_MISSING`**; kept `oxlint` `0/0`, `"packageManager": "pnpm@10.34.9"`, and all 19 `pnpm.overrides` intact.

### v0.43.2

**[Security Patch: IPv6 & IPv4-Mapped SSRF Hardening](docs/releases/v0.43.2.md).** Closed IPv6 / IPv4-mapped SSRF bypasses caused by Node.js WHATWG URL hex normalization (`http://[::ffff:127.0.0.1]/` → `::ffff:7f00:1`) by implementing zero-dependency canonical `parseIpv6Groups()`, `unwrapIpv4MappedIp()`, and bitwise `isPrivateIpv6()` in `src/core/url-import.ts` plus per-hop HTTP redirect validation across Podcast RSS and Atlas media downloads. Blocks expanded `::`/`::1`, full `fe80::/10`/`fec0::/10`/`fc00::/7`/`ff00::/8`, zone-scoped/malformed IPv6, trailing-dot local hostnames, and private/loopback/metadata IPv4 embedded in all 6 transition prefixes (`::ffff:0:0/96`, `::/96`, `::ffff:0:0:0/96`, `64:ff9b::/96`, `64:ff9b:1::/48`, `2002::/16`) while keeping public IPv6 and public embedded IPv4 allowed. Thanks to `@KartikSgh` for surfacing the same WHATWG IPv6 normalization class of issue in sibling project [ClipForge](https://github.com/xixihhhh/clipforge).

### v0.43.1

**[LLM Preset Refresh & Pinned `packageManager`](docs/releases/v0.43.1.md).** Refreshed the SiliconFlow preset default from `deepseek-ai/DeepSeek-V3` to `deepseek-ai/DeepSeek-V4-Flash` with exact-match persisted migration (never overwriting custom user models), expanded frontier rerank guards to recognize DeepSeek V4 / Qwen 3.5 Flash / GLM-4.x, updated CLI/MCP model examples, and pinned `"packageManager": "pnpm@10.34.9"` cleanly across local Corepack and GitHub Actions (`pnpm/action-setup` conflict-free) while keeping all 19 `pnpm.overrides`, 0 lint warnings, and 0 audit advisories.

### v0.43.0

**[Bilingual Subtitle Optical Layout & Broadcast EBU R128 Mastering](docs/releases/v0.43.0.md).** Format primary + translated subtitles offline (JSON/SRT/WebVTT) with CJK/Latin optical line wrapping (kinsoku line-start/line-end punctuation rules, anti-orphan balancing, two-line balance), script-aware CPS heat alerts, and dual-style ASS / SRT / WebVTT export via Desktop, `hotclip bilingual`, or MCP `format_bilingual_subtitles`. Master audio with true two-pass FFmpeg EBU R128 `loudnorm` (`youtube` -14 / `bilibili` & `podcast` -16 / `broadcast` -23 LUFS) plus vocal-envelope `sidechaincompress` BGM auto-ducking and before/after QC telemetry via Desktop, `hotclip master`, or MCP `master_audio_track`. Cleared all 33 lint warnings (`0 errors / 0 warnings`) and upgraded `tar` to `^8.2.3` while preserving all 19 `pnpm.overrides` (`0 vulnerabilities`).

### v0.42.1

**[Reimport a corrected transcript](docs/releases/v0.42.1.md).** When two words meet at 0.5 seconds, an insertion such as “新词” stays at 0.5 seconds. The original words keep their times and speaker IDs. Use timed JSON to keep word metadata or SRT for sentence-level edits. `--captions-only` keeps the corrected text at cut boundaries.

### v0.42.0

**[Export a real video without an API key](docs/offline-demo.md).** The desktop and CLI include a 60-second synthetic interview with two voices, pauses, source timecode and a deliberate subtitle typo. Run `hotclip demo-export --out first`, then `hotclip demo-export --captions-only --clips first/clips.json --out revised`. Each run produces a captioned 1080×1920 MP4 with audio and its own review folder. Use `--full` to export the entire minute. Bring your own footage for production.

**[Share brand titles with ClipForge](docs/brand-style/README.md).** Customize a banner, lower third, pair of speaker tags or highlight pill. Exchange a `.brand-style.json` file or reuse the design in a recipe. Run `hotclip doctor --windows --json` to check the actual media tools, font rendering, sample integrity, output folder and a one-second encode.

[Try the 15-second review challenge in your browser](https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en). Compare two real MP4 exports, submit the old approval to the corrected cut, and save the page to check again offline.

Choose a [weekly recap, two-speaker podcast, gaming facecam or course layout](docs/recipes/README.md) in the app, CLI or MCP. Check private fields with `hotclip inspect-recipe` and share only the output of `hotclip sanitize-recipe`. Correct an SRT or timed JSON transcript with `clip --captions-only` to keep the exact cuts, pauses and frame count. A new review folder requires fresh approval. [Review guide](docs/review.md) · [Release notes](docs/releases/v0.44.0.md)

### v0.39.0

- **Single `<video>` + `<canvas>` Unified Preview Architecture**: Removed the duplicate second `<video>` stream/decode path in non-split preview mode, unifying 9:16 vertical crop rendering onto a single `<video>` + `<canvas>` pipeline (`src/shared/preview-crop.ts`) — cutting CPU & RAM overhead dramatically on long livestream VODs.
- **One-Click Bilibili URL Auto-Danmaku Fetch (Discussion #33)**: Pasting `bilibili.com` / `b23.tv` links now automatically fetches `.danmaku.xml` via `yt-dlp` and writes a standard sibling `.xml` file so the pink timeline heat curve and AI highlight detection light up automatically (enabled by default in both Desktop import and MCP `ingest_url`).
- **Desktop Draft-First Publish Bridge (Hard-Locked `draft: true`)**: Wired Settings & Export panels for **Webhook**, **`social-auto-upload`**, and **Postiz** adapters with read-only connectivity testing and one-click draft push (`bilibili`, `douyin`, `youtube`, `tiktok`, etc.) — strictly locked to `draft: true` with account credentials staying inside your own local uploader.
- **Desktop Creator Profiles**: Create and manage Creator Profiles in Settings, switch active profiles in one click inside the Workbench Inspector, and automatically inject channel catchphrases, entities, and hook preferences into highlight prompts and export caption keyword emphasis.
- **Package Managers, 5-Language Docs & Weekly Security CI**: Added one-line **Homebrew Cask** (`brew install --cask xixihhhh/tap/hotclip`) & **Scoop** (`scoop install hotclip`) install commands, looping hero 9:16 preview GIF, **5-language READMEs** (EN / 简体中文 / 日本語 / 한국어 / Español), `zustand@5.1.1` / `vite@8.4.5` upgrades, and weekly production security audit CI (0 Critical / 0 High / 0 prod advisories).

> See the full [v0.39.0 release notes](docs/releases/v0.39.0.md) (or the [v0.38.1 release notes](docs/releases/v0.38.1.md)).

## Workspace & Sample Output

<p align="center">
  <img src="docs/media/workspace-v0.35.2.webp" width="900" alt="HotClip production editing workspace with source monitor, output framing, filmstrip timeline, motion curve and inspector">
</p>
<p align="center"><sub><b>Production editing workspace</b> — source monitor, live 9:16 output framing, filmstrip + loudness/chat/motion timeline, candidate inspector, and Show Recipe controls in one window.</sub></p>

| Sample Output | Style & Scenario | Preview File |
|---|---|---|
| **Clip 1 — High-Energy Stream Peak** | Vertical 9:16 reframe + dynamic keyword-highlight captions + peak score 95 | [▶ Watch `clip-1.mp4`](docs/media/clip-1.mp4) |
| **Clip 2 — Podcast / Talking-Head Quote** | Comfort-first framing + word-synced captions + silence jump cuts | [▶ Watch `clip-2.mp4`](docs/media/clip-2.mp4) |
| **Clip 3 — Live-Selling / Product Demo** | Conversion-logic cut + title card + -14 LUFS loudness normalization | [▶ Watch `clip-3.mp4`](docs/media/clip-3.mp4) |

> Prefer an in-browser inline video preview? Watch all three clips playing live on the [HotClip showcase page](https://xixihhhh.github.io/hotclip/en.html).

## Why HotClip

- **Actually free, not a trial**: AGPL-3.0 open source — no watermark, no credits, no length caps, no account. No crippled free tier and no quota that expires at month's end.
- **Offline editing** works with local footage, existing SRT and manual or recipe-based cuts. Optional transcription, vision and text services send different data. See [privacy by mode](PRIVACY.md).
- **Every cut comes with receipts**: Virality score + opening hook + reasoning + four-dimension review, plus visible caption-timing provenance and review ranges — the AI never guesses timestamps or fabricates confidence.
- **Automatic cuts listen for speech first**: A sub-1MB local VAD detector independently verifies the word timeline; gaps containing quiet speech stay intact, edge movement is strictly capped, and uncertain evidence preserves the original cut.
- **Live chat & danmaku feed highlight detection**: Automatically discovers or converts chat logs from Twitch, YouTube, Kick, Bilibili (`.xml`), and Douyin (`.jsonl`) — weighting superchats/gifts/subscriptions higher and capping single-user spam.
- **Ready to post — and ready to hand off**: Vertical clips, 12 motion caption templates, covers, post copy, per-platform publish packs, offline phone-frame **`review.html`**, editable **Jianying/CapCut drafts**, **FCPXML v1.10**, **CMX3600 EDL**, and **`shot-manifest.json`** in one run.
- **Publishing teaches the next cut**: Every export gets a stable content ID. Import real CSV/JSON platform performance metrics (or connect the opt-in draft-first Postiz / `social-auto-upload` bridge) to power local A/B experiments and steer the next highlight run with audience proof.
- **Clips while you sleep**: 24/7 watch folder, durable task queue, headless CLI, and zero-clone 16-tool MCP server let creators and coding agents ship clips on autopilot.

## How to Turn a Long Video into Shorts — in Three Steps

1. **Import**: Drop in a local podcast, livestream replay, lecture, or vlog (`MP4 / MKV / MOV / FLV / TS`, or audio-only), or paste a **YouTube, Twitch, Kick, Bilibili, Douyin, or Podcast RSS** URL. The **60-second workbench demo** includes a timecoded MP4, a synthetic English interview and practice captions. Try a real offline export, then choose **Import my footage** for your own project.
2. **Pick highlights**: Local word-level transcription (or import existing SRT/WebVTT) + 10-signal multimodal evidence → the AI nominates single or **multi-segment stitched** highlights, each with a **virality score, opening hook, and reasoning**, word-accurate cut points (plus text strike-through cutting), and full undo/redo review.
3. **Export**: One click produces vertical 9:16 (and optional landscape) clips — comfort-first, Vertical Live Passthrough, or multi-cam active-speaker reframe, dynamic word-synced or 12 hardware-accelerated motion caption templates, HDR-safe SDR BT.709 color, -14 LUFS loudness, covers, post copy, offline phone-frame `review.html`, platform publish packs, and optional Jianying draft / FCPXML v1.10 / EDL / `shot-manifest.json`.

## Screenshots

<p align="center">
  <img src="docs/screenshots/04-highlights.png" width="840" alt="Pro workbench: preview, signal timeline, candidate list and inspector in one screen">
</p>
<p align="center"><sub><b>Signal-driven highlight review</b> — live-chat, loudness, and motion curves sit directly on the timeline so you can see why every segment was nominated, review its 4-dimension scores, and veto or adjust word-by-word.</sub></p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/01-import.png" alt="Import a long video or URL"><br/><sub>① <b>Import</b> local files, URLs, live replays, or Podcast RSS. URL and RSS imports need a connection</sub></td>
    <td width="50%"><img src="docs/screenshots/02-engines.png" alt="Pick a transcription engine"><br/><sub>② <b>Pick an ASR engine</b> — three local CPU-friendly tiers (SenseVoice / Paraformer / FireRedASR2), optional local Qwen3-ASR, or BYOK cloud</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/03-transcript.png" alt="Word-level transcript workbench"><br/><sub>③ <b>Transcript workbench</b> — timestamped, click-to-fix, speaker filtering (S1/S2), similar-speech & visual search, full SRT export</sub></td>
    <td width="50%"><img src="docs/screenshots/05-export.png" alt="One-click export"><br/><sub>④ <b>One-click export</b> — reusable Show Recipes (<code>.hotclip.json</code>), vertical clips ready to post, covers, publish packs, and <code>clips.json</code> receipts</sub></td>
  </tr>
</table>

> Real UI driven with sample footage. **If HotClip saves you from credit-metered tools, a ⭐ helps more creators discover it — and Star + Watch notifies you of new releases.**

## Download

[Try the 15-second review challenge in your browser](https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en) · [Local CLI or source build](install.md)

**[Desktop downloads](https://github.com/xixihhhh/hotclip/releases/latest)**. If your system blocks a package, stop and keep its protections enabled. Use the browser demo or build from reviewed source.

| Platform | File | Notes |
|---|---|---|
| Windows installer | `HotClip-x.y.z-win-x64.exe` | No Authenticode signature. SmartScreen may block launch |
| Windows portable | `HotClip-x.y.z-win-x64.zip` | The packaged application has no Authenticode signature |
| macOS 13+ | `HotClip-x.y.z-mac-arm64.dmg` | Apple Silicon arm64 only. Ad-hoc signed, no Apple notarization. [Verify the signature](docs/macos-install.md) |
| Linux (experimental) | `HotClip-x.y.z-linux-x86_64.AppImage` | Ubuntu CI build and tests, plus unpacked file checks. Desktop launch unverified. Keep sandboxing enabled |

### Package Managers (Homebrew / Scoop)

```bash
# macOS (Homebrew Cask)
brew install --cask xixihhhh/tap/hotclip

# Windows (Scoop)
scoop bucket add xixihhhh https://github.com/xixihhhh/scoop-bucket && scoop install hotclip
```

> Package managers do not change signing or notarization. Local transcription needs an initial model download. Import an existing SRT to skip it.

## Quick Start for AI Agents (Zero-Clone MCP)

Use HotClip's **16-tool local MCP server** directly from Claude Code, Claude Desktop, Cursor, or any MCP-compatible agent — **no repo clone needed**:

```bash
# Claude Code — one-line registration (GitHub Release tarball)
claude mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz

# OpenAI Codex CLI
codex mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz

# Or run directly via stdio
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz
```

Or add to your MCP client JSON config (`claude_desktop_config.json`, `.mcp.json`, etc.):

```json
{
  "mcpServers": {
    "hotclip": {
      "command": "npx",
      "args": ["-y", "https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz"],
      "env": {
        "HOTCLIP_LLM_BASE_URL": "http://localhost:11434/v1",
        "HOTCLIP_LLM_MODEL": "qwen3:8b"
      }
    }
  }
}
```

- **Plugin & Skill Ecosystems**: Ships ready-to-install **`plugin.json`** (universal + `extensions["com.openai"]`), **`.agents/plugins`** (Codex marketplace), **`.codex-plugin`**, **`.claude-plugin`**, **`.cursor-plugin`**, **`.clawhub`**, **`skills.sh.json`**, **`packages/hotclip-mcp/server.json`** (MCP Registry), and **`install.md`** alongside `skills/hotclip/SKILL.md`.
- **16-Tool MCP Suite**: `ingest_url`, `transcribe_video`, `search_evidence`, `detect_highlights`, `clip_video`, `stitch_segments`, `export_jianying`, `export_shot_manifest`, `score_deformation`, `ingest_feedback`, `export_fcpxml`, `export_review_page`, `inspect_recipe`, `sanitize_recipe`, `format_bilingual_subtitles`, and `master_audio_track`.

## How HotClip Compares (And Its 5 Defensible Moats)

Commercial clippers meter **credits per source minute** (a 2-hour podcast can use 120 credits), require **cloud uploads**, and hide selection behind black-box scores. Meanwhile, open-source clippers have evolved quickly — for example, `autoclip` now ships a Tauri desktop app, while `FunClip` offers CLI/Gradio workflows. Here is an honest, side-by-side look at where HotClip stands apart:

| Capability | **HotClip** | OpusClip / Klap / Vizard (SaaS) | CapCut / Jianying Smart Clipping | Open-Source Clippers (`autoclip` / `FunClip`) |
|---|---|---|---|---|
| **Price & Limits** | **Free & open source (AGPL-3.0)** · no credits, no watermark, no length caps | $15–29+/mo, credits per source minute, plan-specific rollover, free tier watermark | Core AI clipping & auto-captions paywalled in Pro/VIP | Free & open source |
| **App Experience** | **Desktop app (Win/macOS/Linux)** + CLI + zero-clone 16-tool MCP | Web SaaS | Desktop / Mobile / Web | `autoclip`: Tauri desktop app; `FunClip`: CLI / Gradio |
| **Footage Privacy** | [Offline editing, optional cloud tools](PRIVACY.md) | Mandatory cloud upload | Mostly cloud-processed | Local / self-hosted |
| **1. Non-Contiguous Multi-Segment Stitching** | **Yes** — connects setup + payoff minutes apart (contradictions, running gags, pain→demo→price) | Rare / continuous segments mostly | Continuous ranges only | Continuous ranges only |
| **2. 10-Signal Multimodal Evidence Chain** | **Yes** — ASR + live chat/danmaku + YouTube Most-Replayed heatmap + loudness + TransNetV2 shots + facial emotion + VLM + OCR + review & platform feedback memory | Proprietary black-box score | Proprietary black-box score | Primarily transcript / LLM text |
| **3. Pro NLE & Pipeline Handoff** | **Editable Jianying/CapCut drafts + FCPXML v1.10 (Final Cut Pro / DaVinci Resolve) + CMX3600 EDL + offline `review.html` + `shot-manifest.json`** | Limited XML on paid tiers | Native CapCut/Jianying only | MP4 / SRT exports |
| **4. Anti-Repost & Compliance Built In** | **Transform score (pre-export warning < 40) + 120+ banned-word lint + AIGC labeling + evidence packs** | None | Basic platform checks | None |
| **5. Closed-Loop Performance Feedback Memory** | **Yes** — imports real CSV/JSON platform metrics, runs local A/B tests, and steers the next detection pass | None | None | None |
| **Global Live Chat & Podcast Automation** | **YouTube / Twitch / Kick / Bilibili / Douyin + Podcast RSS**, multi-cam S1/S2 auto-switching, AI Style Cloner (`.hotclip.json`) | YouTube / Twitch URL import | Limited | Bilibili / YouTube URL import |

<sub>Competitor landscape verified 2026-12. Deep dive: [HotClip vs OpusClip](https://xixihhhh.github.io/hotclip/alternatives/opus-clip.html)</sub>

### HotClip's 5 Moats in Plain English

1. **Non-contiguous multi-segment stitching** — real viral clips often combine a claim at `00:12:04` with the payoff at `00:28:40`. HotClip stitches them cleanly with frame-accurate cuts, remapped captions, and transition SFX.
2. **10-signal multimodal evidence chain** — ASR transcript + live chat/danmaku heat + YouTube Most-Replayed heatmap & chapters + loudness + TransNetV2 shot boundaries + YuNet/FER+ facial emotion + optional VLM visual scan + on-screen OCR + review preferences + real platform feedback memory.
3. **Timeline handoff**. Final Cut Pro and DaVinci Resolve import **FCPXML 1.10** natively. For [Premiere Pro](https://helpx.adobe.com/premiere/desktop/use-premiere-with-other-apps/plug-ins.html), use [CutBridge](https://github.com/xixihhhh/cutbridge) to convert to **FCP7 XML (`xmeml`)** or use converted OTIO with a compatible importer. Check fallback and rework markers. HotClip also exports editable Jianying/CapCut drafts, CMX3600 EDL, offline `review.html` and `shot-manifest.json`.
4. **Built-in transformation & compliance guardrails** — live pre-export **Transform Score** to prevent pixel-level repost takedowns, **120+ local banned-word rules**, AIGC labeling helpers, and source-range evidence packs.
5. **Closed-loop performance memory** — feed real platform CSV/JSON metrics back into HotClip so every new episode learns which hooks, topics, and durations actually hold your audience.

## ⚡ Local Speed & Cost Benchmark

Typical local reference measurements on a **1-hour (1080p, 30fps) livestream / podcast** producing **6 vertical 9:16 clips** with dynamic captions and loudness normalization:

| Pipeline Configuration | Hardware | 1h ASR Time | Highlight Detection | 6-Clip 9:16 Export | Total Wall Time | Marginal Cost (1h / 10h) |
|---|---|---|---|---|---|---|
| **HotClip 100% Offline** (`SenseVoice` int8 + Ollama `qwen3:8b` + VideoToolbox) | Apple Silicon (M2/M3/M4, 16GB+) | ~1.5–2.5 min | ~1–2 min (local) | ~40–90 s (HW encode) | **~4–6 min** | **$0.00 / $0.00** |
| **HotClip Hybrid BYOK** (`Paraformer` / `FireRedASR2` + cloud LLM, transcript and compact metadata) | Apple Silicon or 8-core x86 CPU | ~2–5 min (CPU) | ~20–45 s (cloud text model) | ~1–3 min (NVENC/QSV/x264) | **~4–9 min** | **~$0.02–$0.08 / ~$0.20–$0.80** |
| **Cloud SaaS Clippers** (OpusClip / Klap / Vizard) | Cloud queue | Upload + queue (often 10–30+ min) | Cloud black box | Cloud render + download | **~15–40+ min** | **$15–$29+/mo** (60–120+ credits, rollover depends on plan) |

> **Notes**: Timings vary with codec, bitrate, optional VLM visual scan, Chromium bubble captions, and Smart 48k denoise. Repeat runs on the same recording skip ASR via local transcript cache and reuse bounded local evidence/render caches.

## 🎬 Cross-Repo AI Video Suite Flywheel

HotClip is part of an open-source, local-first **AI Video Suite** wired together through a single portable **`shot-manifest.json`** contract:

```
┌─────────────────────────────────────────────────────────────────────────┐
│                     Unified  shot-manifest.json  Contract               │
└─────────────────────────────────────────────────────────────────────────┘
        │                            │                            │
        ▼                            ▼                            ▼
┌────────────────────┐      ┌─────────────────────┐      ┌────────────────────┐
│     HotClip        │ ───► │  Dramake            │ ───► │     ClipForge      │
│  Ingest · Clip     │      │  Direct · Plan · QA │      │  Generate · Clone  │
│  10-Signal · Feedbk│ ◄─── │  Script & Storybrd  │ ◄─── │  Batch Variants    │
└────────────────────┘      └─────────────────────┘      └────────────────────┘
```

| Repo | Role in the Flywheel | Handoff via `shot-manifest.json` |
|---|---|---|
| **[HotClip](https://github.com/xixihhhh/hotclip)** *(this repo)* | **Ingest · Clip · Feedback** — Turn long videos, live replays & podcasts into scored clips, Show Recipes (`.hotclip.json`), and real-performance feedback memory | Exports `shot-manifest.json`, `.hotclip.json`, Jianying drafts, EDL, and performance-backed hook patterns |
| **[Dramake (`ai-short-drama-skill`)](https://github.com/xixihhhh/ai-short-drama-skill)** | **Direct · Plan · QA** — Script, storyboard, multi-model scene direction (Wan / Seedance / MiniMax), voiceover, editing, and quality inspection | Consumes winning hooks/pacing from HotClip and emits structured shot manifests for generation & assembly |
| **[ClipForge](https://github.com/xixihhhh/clipforge)** | **Generate · Clone · Batch** — Turn a single product photo or topic prompt into shoppable/UGC short videos with style cloning and batch production | Consumes `shot-manifest.json` and `.hotclip.json` recipes to generate on-brand short-form variants at scale |

**Companion Open-Source Tools (Next Steps After HotClip):**
- 🎞️ **[CutBridge](https://github.com/xixihhhh/cutbridge)** converts timelines with fallback and rework markers. For Premiere Pro use converted FCP7 XML (`xmeml`) or an OTIO-compatible importer. Check captions, effects and media links before delivery.
- 🖼️ **[ThumbLab](https://github.com/xixihhhh/thumblab)** previews thumbnails in eight simulated feeds. Check layout and safe zones in the [offline web app](https://xixihhhh.github.io/thumblab/). It does not predict click-through rates.

## Who It's For

- **Streamers & clippers**: Ingest Twitch, YouTube, Kick, Bilibili, or Douyin VODs; live chat converts automatically into heat peaks; run the 24/7 **watch folder** to clip recordings while you sleep.
- **Podcasters**: Pull directly from **Podcast RSS** or local multi-speaker recordings — **Multi-Cam Podcast Auto-Switching** tracks `S1`/`S2` active speakers into 9:16 or 2-up split-screen, and audio-only episodes render as branded **audiograms**.
- **Commerce & multi-account teams (authorized clipping)**: Conversion-logic product mode, **120+ banned-word lint**, **Transform Score**, multi-version variants, and per-platform publish packs ready to upload.
- **Educators, marketers & talking-head creators**: Silence & filler-word removal, inline transcript fixes with a persistent hotword glossary, full SRT export, and **AI Style Cloner** recipes for consistent series branding.
- **AI coding agents & automation pipelines**: Drop in `npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz` and let Claude Code, Codex, or your automation workflow ingest, detect, clone styles, render, export FCPXML / `review.html`, and audit clips locally.

## Features

> The full pipeline — ingest → local ASR → 10-signal AI highlights → vertical clips + 12 motion caption templates + NLE drafts — ships today. Expand each group for details.

### 🎙️ Local Transcription & Global Ingestion

Paste a public **YouTube, Twitch, Kick, Bilibili, Douyin, or Podcast RSS** URL (with automatic live-chat-to-danmaku heat conversion), drop a local video/audio file, or import an existing UTF-8 **SRT / WebVTT** subtitle track (`--subtitles` in CLI, `subtitlePath` in MCP) to skip ASR altogether.

Local CPU-friendly engines: **SenseVoice** (fast 5-language int8 default, **158 MiB**) · **Parakeet TDT v3** (English + 25 European languages, **466 MiB**) · **Whisper Large-v3-Turbo** (99 languages, **538 MiB**) · **Paraformer** (balanced Chinese accuracy) · **FireRedASR2** (highest accuracy for Mandarin, dialects, code-switching) · optional local **Qwen3-ASR** service ([speech guide](docs/local-speech.md)) · optional cloud tier (**ElevenLabs**, BYOK, audio track only). Local transcription checkpoints completed windows so interrupted long jobs resume cleanly.

<details>
<summary><b>Details</b>: transcript cache · click-to-fix & full SRT export · hotword glossary · similar-speech & visual search · speaker diarization</summary>

- **Local transcript cache & checkpointing**: Reopen the same file and jump straight to highlights; interrupted long runs resume from the last completed window.
- **Inline transcript correction & full SRT export**: Hover any sentence to fix it in place; export or copy the complete revised SRT aligned to source timecodes regardless of active search/speaker filters.
- **Hotword glossary**: Fix a name or brand once, apply across the whole transcript, and auto-correct every future episode from cache without re-running ASR.
- **Unified speech + visual + similar-speech search**: Browse dialogue and confirmed visual/OCR hits in time order, opt into 1-character approximate **Similar speech** search when exact search misses, audition context, and send full sentences straight to the clip picker.
- **Speaker diarization (`S1` / `S2`)**: Local `pyannote` + `3D-Speaker` (zero upload) labels every speaker, filters the transcript workspace per speaker, colors bubble/speaker-tag captions per person, and drives **Multi-Cam Podcast Auto-Switching**.
</details>

### 🔥 AI Highlights: 10-Signal Multimodal Evidence Chain

The LLM only chooses *which segments* and must quote the transcript; timestamps are **reverse-aligned** to the word-level timeline so the AI never fabricates times. Supports both continuous clips and **non-contiguous multi-segment stitching** (connecting setup + payoff minutes apart).

<details>
<summary><b>Details</b>: 10 evidence channels · compact-LLM listwise rerank · Creator Profiles · AI Style Cloner · feedback memory · genre & length presets</summary>

- **10 multimodal evidence signals**: (1) Word-level ASR transcript, (2) live-chat/danmaku density & weighted interactions (Twitch/YouTube/Kick/Bilibili/Douyin, anti-spam capped), (3) audio loudness peaks, (4) TransNetV2 shot boundaries & lightweight motion peaks, (5) YuNet + FER+ facial-emotion peaks, (6) optional VLM visual scan (default local Ollama `qwen3.5:4b` with bounded recovery), (7) on-screen OCR text evidence, (8) local human review preference memory, (9) real platform CSV/JSON performance feedback memory, and (10) **YouTube Most-Replayed heatmap & chapter boundary hints**.
- **AI review quality gate**: Strict second-pass blind reviewer scores Hook / Structure / Value / Trend with one-line rationales, a printable opening teaser, and relative-rank normalization (76–99) immune to LLM score drift.
- **Reusable 64MB multimodal evidence index**: Tier-0 signals, TransNetV2 shots, and VLM outcomes are indexed locally by source fingerprint + capability version and shared across Desktop, CLI, MCP, and Watch Folder (API keys are never written to disk).
- **Reference pacing and recipes**. Use `--reference` to analyze a reference video and `--recipe` to load a saved layout and pacing targets. Both can be supplied together.
- **Review + real-performance feedback loops**: Accepted/rejected candidates steer local preferences immediately; `pnpm cli feedback <metrics.csv>` extracts winning/losing topic, hook, and duration patterns from real platform metrics without uploading account data.
- **On-device two-stage funnel & bounded requests**: Local small model shortlists before optional cloud LLM reads; bounded timeouts, single transient retry, cancellation, and redacted API keys in error messages.
- **Genre presets, duration tiers & count ceilings**: Built-in stream genres (`--genre`) plus custom criteria (`--genre-custom`), clip length tiers (`short` 10–30s / `standard` 8–40s / `long` 40–90s / `extended` 60–120s), and 1–12 candidates per run.
</details>

### 📝 Captions & Copy: Dynamic Word-Synced Captions & Publish Copy

Word-timestamp-driven dynamic captions in classic libass styles plus **12 hardware-accelerated HTML/CSS/WAAPI motion templates** (`bubble`, `hormozi-kinetic`, `news-lower-third`, `podcast-split-seam`, `minimal-glass`, `quote-card`, `headline-progress`, `step-counter`, `gaming-gg-pop`, `editorial-serif`, `neon-pulse`, `bilingual-cinema`), with semantic clause line breaking (zero extra LLM calls), bilingual secondary track, SRT export, top title cards, and per-clip publish copy.

<details>
<summary><b>Details</b>: bubble captions · opening hook · cold opens · speaker tags · bilingual · 120+ banned-word lint · AIGC labeling</summary>

- **Semantic line breaking (no API key)**: Wraps cleanly at real clause boundaries from punctuation and syntactic cues.
- **Web-rendered bubble captions**: Offscreen Chromium renders rounded bubbles, gradient keyword highlights, and springy entrances deterministically frame-by-frame.
- **Opening hook, cold open & flash-forward**: Burn the teaser line in the first 2 seconds, splice the payoff line to the front (cold open), or flash the clip's peak 0.3–1s up front (flash-forward) — skipped safely if no clean anchor exists.
- **Speaker-tag & bilingual captions**: Per-speaker colored `A:` / `B:` prefixes and full-sentence translated secondary tracks remapped cleanly across jump cuts.
- **Publish copy & 120+ banned-word lint**: Generates hooky titles, 3–6 tags, and descriptions (8 hook angles × 5 CTA types), then checks titles, copy, and captions locally against 120+ compliance rules before you post.
- **AIGC labeling**: One toggle adds explicit on-frame badges and implicit container metadata.
</details>

### 🎬 Finishing: Edits That Feel Hand-Made

Comfort-first 9:16 reframing, **Multi-Cam Podcast Auto-Switching**, speech-aware silence jump cuts, filler-word removal, HDR-safe SDR BT.709 tone mapping, Smart 48k dialogue cleanup, -14 LUFS loudness normalization, hardware-accelerated export, and automatic render QA + self-repair.

<details>
<summary><b>Details</b>: multi-cam switching · comfort reframe · HDR→SDR · adaptive finish · VAD jump cuts · 48k denoise · SFX & BGM · QA & smart covers</summary>

- **Multi-cam podcast auto-switching**: Driven by local `S1`/`S2` speaker diarization — switches cleanly to the active speaker in vertical 9:16 or renders a balanced **2-up split-screen** for debates and interviews.
- **Comfort-first smart reframing**: Locks the virtual camera whenever a subject or group fits safely inside the frame; pans smoothly only when needed, holds through brief flicker, and records exact shot counts in `clips.json`.
- **HDR-safe color pipeline**: Converts complete, verified PQ (ST 2084) / HLG sources in linear light via Mobius tone mapping to tagged SDR BT.709; incomplete/unsupported HDR tags stay safely unconverted with an explicit receipt.
- **Adaptive picture finish (optional)**: Measures retained clip frames only and applies hard-capped corrections to clearly dark, flat, or oversaturated footage while leaving healthy or monochrome footage untouched.
- **Speech-aware silence jump cuts & filler removal**: Removes pauses only when word-free, acoustically quiet, and VAD-negative (protecting soft words, breaths, and laughter); conservatively trims um/uh fillers and stutters.
- **Two-tier dialogue denoise**: Basic fixed filter or **Smart 48k** (optional ~10MB SHA-256-verified DPDFNet2 local model) applied after edit assembly and before SFX/BGM, with transparent fallback to Basic.
- **SFX cues & voice-ducked BGM**: Rule-based locally synthesized whoosh/ding/pop cues (≤3 per clip) and local BGM looping with automatic speech ducking and stream-copied video.
- **Render QA, self-repair & quality-ranked covers**: Checks black frames, long silences, frozen spans, subject crop coverage, loudness, duration, caption timing quality, and mid-word cuts; ranks cover frames for sharpness, exposure, and stability.
- **Hardware acceleration & safe atomic writes**: Auto-detects VideoToolbox / NVENC / QSV with transparent x264 fallback; writes to staging directories and replaces targets only after encoder close, supporting preparation-stage cancellation and direct retry.
</details>

### 🧰 Review, NLE Handoff & Compliance

AI rough cut, human final cut — plus everything needed to hand off into professional editors or survive 2026 platform distribution rules.

<details>
<summary><b>Details</b>: project workspace · undo/redo · Show Recipes · Jianying drafts · EDL · publish packs · Transform Score · A/B center · watch folder</summary>

- **Project workspace & restart recovery**: Manage multiple projects with offline/changed-source relinking, 60-step persisted undo/redo, pro shortcuts (`Space/K`, `J/L`, `I/O`, `[/]`), and waveform word-snapping review.
- **Portable Show Recipes**. Preview the framing, captions, colors and pacing before importing. Shared recipes carry empty slots for music and logos. [Sample](docs/recipes/weekly-recap.hotclip.json) · [Two-source replay](docs/recipes/README.md)
- **Timeline and review exports** include editable Jianying/CapCut drafts, FCPXML 1.10 for native import in Final Cut Pro and DaVinci Resolve, CMX3600 EDL and a [portable review folder](docs/review.md) with version-checked feedback.
- **Platform publish packs, topic series & multi-version variants**: Per-platform folders (hard-linked video, aspect-cropped covers, length-trimmed copy), automatic topic-series episode grouping, dual-aspect (9:16 + 16:9), one-click highlights compilation with chapters, and 2–3 genuinely differentiated packaging variants.
- **Transform Score & distribution evidence**: Live pre-export **Transform Score** (yellow warning under 40) to avoid pixel-repost flags, transcript-timed sensitive-term audio muting, source-range CSV ledger, and optional ±3-minute source evidence archives.
- **Local A/B experiment center & feedback ledger**: Stable content IDs tie exported variants to imported platform CSV/JSON metrics, comparing same-platform variants published within 72 hours (≥500 views) with honest directional labels.
- **24/7 watch folder, webhooks & durable queue**: Monitors OBS / BililiveRecorder / `blrec` output directories, waits for stable file sizes, and processes clips through a persisted single-concurrency queue with cancel/retry.
</details>

### 🤖 Headless CLI, MCP & Quality Evaluation

<details>
<summary><b>Details</b>: CLI commands · MCP tools · quality eval · local VLM benchmark</summary>

```bash
pnpm cli transcribe vod.mp4                                                  # local word-level ASR (cached)
pnpm cli highlights vod.mp4 --json                                           # 10-signal AI highlight candidates
pnpm cli clip vod.mp4 --genre shopping --clip-length extended --max-clips 10 # full managed export
pnpm cli clip vod.mp4 --reference viral-ref.mp4 --smart-denoise              # reference style + Smart 48k denoise
pnpm cli clip --recipe docs/recipes/weekly-recap.hotclip.json --preview-recipe
pnpm cli clip vod.mp4 --recipe docs/recipes/weekly-recap.hotclip.json --max-clips 1
pnpm cli review vod-hotclip --portable --out weekly-delivery
pnpm cli review weekly-delivery --feedback returned.json
pnpm cli feedback bilibili.csv                                               # import real platform metrics
pnpm cli feedback-report                                                     # inspect learned high/low patterns
pnpm cli doctor --download                                                   # self-check + pre-fetch local models
pnpm quality:eval                                                            # local golden-set CER/WER & recall@K
```

- **Zero-clone MCP**: `npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz` (plus `.agents/plugins`, `.claude-plugin`, and `.clawhub`).
- **Local vision-model benchmark**: `HOTCLIP_VISION_MODELS=qwen3-vl:4b,qwen3.5:4b pnpm quality:eval:vision` compares local Ollama vision models on identical contact sheets.
- **Choose your AI tools**. Local Ollama works offline once models are installed. Optional cloud services receive data as described in the [privacy policy](PRIVACY.md).
</details>

## Recent Releases

- **[v0.43.2](docs/releases/v0.43.2.md)** (2027-01-02) Security patch hardening IPv6 / IPv4-mapped SSRF protection against WHATWG hex normalization (`::ffff:7f00:1`), all 6 transition prefixes, zone-scoped/malformed IPv6, and HTTP redirect hops (thanks to `@KartikSgh` for surfacing the same class of issue in ClipForge); 20 new SSRF regression tests, 0 lint warnings & 0 audit advisories.
- **[v0.43.1](docs/releases/v0.43.1.md)** (2026-12-31) SiliconFlow preset upgrade (`deepseek-ai/DeepSeek-V4-Flash`) with exact-match persisted migration, frontier rerank guard & model example refresh, and pinned `"packageManager": "pnpm@10.34.9"` across local Corepack and CI/Release.
- **[v0.43.0](docs/releases/v0.43.0.md)** (2026-12-30) Bilingual subtitle optical layout & CPS proofing engine, broadcast two-pass EBU R128 loudness mastering with vocal-envelope BGM auto-ducking, 16-tool MCP, 0 lint warnings & 0 audit advisories.
- **[v0.42.1](docs/releases/v0.42.1.md)** (2026-12-30) Reimport edited JSON, preserve speaker boundaries and retain inserted text in SRT exports.
- **[v0.42.0](docs/releases/v0.42.0.md)** (2026-12-28) Exportable synthetic interview, portable brand titles and a one-second encoding check.
- **[v0.41.2](docs/releases/v0.41.2.md)** (2026-12-28) Offline review challenge, import from the desktop demo and corrected audio timing on stitched cuts.
- **[v0.41.1](docs/releases/v0.41.1.md)** (2026-12-27) The CLI and MCP now find system FFmpeg and ffprobe when install scripts are disabled.
- **[v0.41.0](docs/releases/v0.41.0.md)** (2026-12-27) Four built-in recipes, private-field inspection and locked caption revisions with fresh review deliveries.
- **[v0.40.0](docs/releases/v0.40.0.md)** (2026-12-27) Verified offline reviews, portable styles in the desktop app, CLI and MCP, preserved speech pauses and precise timeline interchange.
- **[v0.39.1](docs/releases/v0.39.1.md)** (2026-12-27) Export source captions at the correct output offsets after trims and jump cuts.
- **[v0.39.0](docs/releases/v0.39.0.md)** (2026-12-26): Unified single `<video>` + `<canvas>` vertical preview architecture (eliminating duplicate stream/decode overhead on long VODs); automatic **Bilibili URL danmaku sidecar fetch** (Discussion #33, `.danmaku.xml` → standard `.xml`, default on in Desktop & MCP); desktop **draft-first Publish Bridge** (hard-locked `draft: true` for Webhook / `social-auto-upload` / Postiz with connectivity test & one-click draft push); desktop **Creator Profiles** (Settings management + Workbench one-click switch injecting detection prompts & export keyword emphasis); **Homebrew Cask & Scoop** one-line installs, hero preview GIF, **5-language READMEs** (EN/ZH/JA/KO/ES), and weekly production security audit CI (0 Critical / 0 High / 0 prod).
- **[v0.38.1](docs/releases/v0.38.1.md)** (2026-12-25): Preview media stream backpressure hardening for 4 GB+ VODs (PR #47 by `@LucasLopes1122` + `settled` cancel guard & 0-byte/`HEAD` safety); desktop registration fix for **Parakeet TDT v3** & **Whisper Turbo**; desktop wiring for Zero-Key 60s sample, **FCPXML v1.10** & offline **`review.html`** toggles, YouTube heatmap sidecar auto-discovery, and explicit Bilibili/Douyin danmaku import with offset calibration; security dependency sweep (`vitest@5`, `tar@8`, Dependabot 107 → 2, 0 Critical/High, 0 prod); canonical `shot-manifest.json` v1.0 (`tracks[].kind`), universal agent plugin manifests, 100% Community Health & release-sync CI check.
- **[v0.38.0](docs/releases/v0.38.0.md)** (2026-12-18): Global local ASR (84% smaller **158 MiB** SenseVoice default + **Parakeet TDT v3** + **Whisper Turbo**); YouTube Most-Replayed heatmap (**Signal #10**) & compact-LLM listwise reranking; hardware-accelerated overlay renderer + **12 HTML/CSS/WAAPI motion caption templates**; **FCPXML v1.10** NLE export; text-based VAD-guarded cutting & Vertical Live Passthrough; offline phone-frame **`review.html`** + **12-tool MCP** (`export_fcpxml`, `export_review_page`) + `.agents/plugins`; Creator Profiles, Zero-Key 60s sample project, draft-first Postiz / `social-auto-upload` bridge; **Electron 45.8.2** (macOS 13+), `electron-vite@6`, `sherpa-onnx-node@2.0.4`, `onnxruntime-node@1.31.1`, React 19.3.1, and V8 sandbox stability fixes.
- **[v0.37.0](docs/releases/v0.37.0.md)**: Zero-clone 10-tool MCP server + `.clawhub` & `.claude-plugin`; global URL / live replay / Podcast RSS ingestion with live-chat-to-danmaku heat conversion; AI Style Cloner (`.hotclip.json`); multi-cam podcast auto-switching (`S1`/`S2`); unified `shot-manifest.json` AI Video Suite interop; English-first README & repo governance.
- **[v0.36.0](docs/releases/v0.36.0.md)** (2026-11-30): **Export full SRT** and **Copy SRT** directly from the Transcript panel, retaining revised text and source timecodes across search/speaker filters.
- **[v0.35.2](docs/releases/v0.35.2.md)** (2026-11-21): Production editing workspace with source/output monitors, filmstrip timeline, export inspector, light/dark mode, and keyboard navigation. [Workspace preview](docs/media/workspace-v0.35.2.webp).
- **[v0.35.0 – v0.35.1](docs/releases/v0.35.0.md)** (2026-11-21): Portable next-episode Show Recipes (`.hotclip.json`), independent music/watermark bindings, editable Jianying title/caption tracks, and frame-accurate 29.97 NDF EDLs.
- **[v0.34.0](docs/releases/v0.34.0.md)** (2026-11-20): Streamer/game split layout, three brand title presets, fixed-temperature Kimi support, and bounded recovery for malformed local visual analysis.
- **[v0.33.0](docs/releases/v0.33.0.md)** (2026-10-26): Always-visible duration/count controls, 60–120s extended preset, up to 12 candidates, and shared genre/custom criteria across CLI, MCP, and watchers.
- **[v0.28.0 – v0.32.1](docs/releases/v0.28.0.md)**: Subtitle import (SRT/WebVTT), resumable local ASR + optional Qwen3-ASR, unified speech/visual & similar-speech search, `S1`/`S2` transcript filtering, Windows review playback fixes, and ad-hoc macOS signing.

<details>
<summary><b>Earlier milestones (v0.4.3 → v0.27.0)</b></summary>

- **v0.20 – v0.27**: Smart 48k dialogue denoise (DPDFNet2), local VAD speech-safe edges, selected-stream parity, quality-ranked covers, HDR-safe linear-light SDR BT.709 pipeline, on-screen OCR evidence, adaptive picture finish, frozen-frame & subject-coverage QA, and comfort-first vertical composition.
- **v0.15 – v0.19**: Local 64MB multimodal evidence index, word-timing provenance & caption quality gate, 1GB render cache & keyframe-safe stream copy, project workspace & persisted undo/redo, local A/B experiments, hardware acceleration (VideoToolbox/NVENC/QSV), three-pane workbench, and weighted live-chat signals.
- **v0.4.3 – v0.14.1**: Multi-segment stitching, Transform Score, Jianying draft export, 120+ banned-word lint, platform publish packs, multi-version variants, cold-open & flash-forward hooks, bubble captions, headless CLI, MCP server, and 24/7 watch folder.

</details>

Full changelog in [Releases](https://github.com/xixihhhh/hotclip/releases) · Vote on upcoming features in [Discussions](https://github.com/xixihhhh/hotclip/discussions).

## FAQ

**What is the best free Opus Clip alternative without watermark?**
HotClip is free and open source, without watermarks or credits. Optional cloud services may charge for use.

**Does HotClip upload my video? Do I need an internet connection?**
| Mode | Data sent off-device |
|---|---|
| Default local workflow | Local footage + existing SRT + manual or recipe-based cuts. **0 bytes** of project data sent during offline export |
| Optional cloud transcription, such as ElevenLabs | Extracted audio |
| Optional cloud vision for highlights | JPEG contact sheets of sampled video frames |
| Optional cloud text model | Transcript and compact metadata |

URL imports, model downloads and update checks use the network separately. Optional cloud cover and music generation send prompts. See [privacy by mode](PRIVACY.md).

**How does HotClip differ from `autoclip` or `FunClip`?**
Modern open-source tools like `autoclip` also offer local desktop apps, which is great for the ecosystem. HotClip focuses on five deeper workflow capabilities: **non-contiguous multi-segment stitching**, a **10-signal multimodal evidence chain** (including global live chat, YouTube Most-Replayed heatmaps, TransNetV2 shots, emotion, VLM, OCR, and feedback memory), **editable Jianying/CapCut drafts + FCPXML v1.10 + CMX3600 EDL + `shot-manifest.json`**, **pre-export Transform Score & 120+ banned-word compliance lint**, and **closed-loop CSV/JSON platform performance feedback**.

**Can I clip Twitch, YouTube, Kick, Bilibili, Douyin, or Podcast RSS directly?**
Yes. Paste the URL or RSS feed into HotClip; media downloads locally and live chat replays convert automatically into the unified heat signal on your timeline.

**Do I need a GPU?**
No. Local ASR (`sherpa-onnx` int8) runs smoothly on CPU, and hardware video encoding (VideoToolbox / NVENC / QSV) is used automatically when available with transparent x264 fallback.

**macOS says "HotClip is damaged and can't be opened"?**
Stop if macOS blocks launch. Keep system protections enabled. Check the [signature and installation notes](docs/macos-install.md) or use the [browser review](https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en).

## Developers & Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

```bash
git clone https://github.com/xixihhhh/hotclip.git
cd hotclip
pnpm install
pnpm dev          # start Electron desktop app in dev mode
pnpm dev:web      # browser-only renderer preview
pnpm typecheck    # verify TypeScript across main & renderer
pnpm test         # run Vitest unit tests
pnpm build        # build production bundles
```

**Tech stack**: Electron + React 19 + TypeScript + Tailwind 4 · bundled FFmpeg + libass · `sherpa-onnx` local ASR, VAD & speaker diarization · TransNetV2 / YuNet / FER+ / DPDFNet2 via `onnxruntime-node` · offscreen Chromium bubble caption engine · OpenAI-compatible LLM & VLM endpoints (Ollama / BYOK).

<details>
<summary><b>Standing on the shoulders of open-source projects</b></summary>

| Project | Role in HotClip |
|---|---|
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | Local ASR, VAD & speaker diarization runtime (CPU-friendly) |
| [SenseVoice](https://github.com/FunAudioLLM/SenseVoice) / [FunASR](https://github.com/modelscope/FunASR) | Fast 5-language ASR / Paraformer Chinese ASR & punctuation |
| [FireRedASR](https://github.com/FireRedTeam/FireRedASR) | Highest-accuracy tier: Mandarin, dialects, code-switching |
| [pyannote-audio](https://github.com/pyannote/pyannote-audio) + [3D-Speaker](https://github.com/modelscope/3D-Speaker) | Local speaker diarization (`S1`/`S2` multi-cam switching) |
| [FFmpeg](https://ffmpeg.org/) + [libass](https://github.com/libass/libass) | Frame-accurate cutting, HDR→SDR tone mapping & caption burn-in |
| [onnxruntime](https://github.com/microsoft/onnxruntime) | On-device inference for shots, emotion & 48k dialogue enhancement |

</details>

## License & Boundaries

- **License**: **AGPL-3.0-only** ([LICENSE](LICENSE)) · **Privacy**: [PRIVACY.md](PRIVACY.md) · **Security**: [SECURITY.md](SECURITY.md) · **Code of Conduct**: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- **Intended use**: HotClip is built for **your own content** or **clips you are authorized to make** (such as official streamer clipping programs). Unauthorized re-uploading of copyrighted movies or livestreams is not supported and not welcome.

## Community

- 💬 [Q&A & Local Setup Help](https://github.com/xixihhhh/hotclip/discussions/categories/q-a) · 💡 [Feature Requests & Roadmap Voting](https://github.com/xixihhhh/hotclip/discussions/categories/ideas) · 🐛 [Bug Reports](https://github.com/xixihhhh/hotclip/issues)

<a href="https://star-history.com/#xixihhhh/hotclip&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=xixihhhh/hotclip&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=xixihhhh/hotclip&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=xixihhhh/hotclip&type=Date" />
  </picture>
</a>

<div align="center">

**⭐ Star + Watch to catch new releases first and help more creators escape credit-metered clipping tools.**

</div>
