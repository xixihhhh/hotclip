---
name: hotclip
version: 0.44.0
description: Turn long videos, livestream replays, and multi-cam podcasts into 9:16 shorts, GCC-PHAT synced Auto-Director multi-cam edits, editable Jianying/CapCut drafts, FCPXML v1.10 NLE timelines, CutStudio/CutBridge bundles, offline phone-frame review.html pages, or cross-repo shot-manifest.json handoffs via 20 composable MCP tools from the GitHub Release tarball or the CLI. Covers GCC-PHAT multi-cam audio sync, Active-Speaker Auto-Director, text-driven ripple multi-cam editing, URL/podcast ingest, on-device ASR, transcript & OCR evidence search, bilingual optical subtitle layout & CPS proofing, broadcast two-pass EBU R128 mastering with BGM auto-ducking, AI style cloner, highlight detection, anti-repost deformation scoring, render-QA self-repair, FCPXML v1.10 export, offline review pages, and performance feedback loops. Use when the user asks to clip / cut / 切片 / 剪 a long video, multi-cam podcast, or stream replay into short clips, sync multi-cam audio, auto-direct speaker switches, ripple-edit by deleting transcript words, find highlights / 爆点, format bilingual subtitles, master audio loudness with BGM ducking, stitch segments, export Jianying/CapCut drafts, CutStudio/CutBridge bundles, or FCPXML. Cloud services are optional and have separate data boundaries.
---

# HotClip v0.44.0 — Local AI Clipping, Multi-Cam Podcast Workstation & 20-Tool MCP Server

HotClip (AGPL-3.0) turns multi-hour livestream replays, podcasts, and long-form videos into publish-ready vertical shorts, editable Jianying/CapCut drafts, FCPXML v1.10 timelines, offline phone-frame `review.html` pages, or unified `shot-manifest.json` handoffs. Local media, an existing SRT and manual selections can be processed offline.

> 中文速览：HotClip 本地长视频/直播回放/播客切片管线。按下方安装步骤使用 GitHub Release 压缩包即可接入 20 个可组合 MCP 工具（多机位 GCC-PHAT 声波自动同步、活跃发言人自动导播、文稿删词三机位联动重排与 CutStudio/CutBridge 导出、公网链接/播客抓取、端侧转写、证据检索、AI 爆点检测与风格克隆、多机位播客自动切镜头、双语字幕光学断行与 CPS 校对、广播级两遍 EBU R128 响度母带与 BGM 自动避让、一键出片与质检自修复、多段拼接、剪映草稿导出、FCPXML v1.10 专业后期导出、离线手机框 `review.html` 审片页、`shot-manifest.json` 跨仓交接给 `clipforge` / `dramake`、反搬运变形度评分、平台表现反馈闭环）。本地素材和已有字幕可离线剪辑。云端转写发送音频，云端视觉发送抽帧 JPEG 拼图，云端文本模型接收文字稿和简要元数据。

## Zero-Clone Setup (Preferred: GitHub Release Tarball)

Register the standalone MCP server using the versioned GitHub Release tarball. No repository checkout is required.

```bash
# Claude Code
claude mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz

# OpenAI Codex CLI
codex mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz

# Print ready-to-paste JSON for Cursor / Claude Desktop, or run diagnostics
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz --print-config
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz --doctor
```

### Offline first run

Use the companion CLI from the same package to verify a workstation. Run `hotclip doctor --out exports --json` and add `--windows` for Windows guidance. The [included 60-second synthetic interview](https://github.com/xixihhhh/hotclip/blob/v0.44.0/docs/offline-demo.md) needs no model or key. Run `hotclip demo-export --out first`, then `hotclip demo-export --captions-only --clips first/clips.json --out revised`. Keep the working directories private and share only the new review folder. For production use the creator's authorized source. The [shared title contract](https://github.com/xixihhhh/hotclip/tree/v0.44.0/docs/brand-style) accepts a preset ID or v1 object in `brand.titleDesign` inside a recipe.

### LLM configuration for automatic highlight selection

Choose an OpenAI-compatible endpoint. Cloud text models receive transcripts and compact metadata. For local processing use Ollama on this machine.

```bash
export HOTCLIP_LLM_BASE_URL=http://localhost:11434/v1   # local Ollama (no key needed)
export HOTCLIP_LLM_MODEL=qwen3:8b
# Cloud endpoints additionally need:
export HOTCLIP_LLM_API_KEY=sk-...
```

If missing when calling `detect_highlights` or `clip_video`, ask the user which endpoint/model to use — never guess API keys. The other 18 tools work without any LLM configuration.

First `transcribe_video` / `clip_video` run auto-downloads the default int8 SenseVoice ASR model (~158 MiB, CN mirror first). Warn the user once that initial model download may take a minute.

## 20 Composable MCP Tools

1. **`ingest_url`** — Download a public HTTP(S) video, livestream replay, or podcast URL (YouTube, Bilibili, Twitch, X, RSS audio, etc.) into the local workspace via SHA-256-verified `yt-dlp`. Returns `{ filePath, media }`.
2. **`transcribe_video`** — On-device word-aligned ASR (`sensevoice` / `paraformer` / `fireredasr` / `qwen3`, cached by file fingerprint) or SRT/WebVTT subtitle import. Supports `format: "text" | "json"`.
3. **`search_evidence`** — Search cached transcript (exact + optional 1-edit `fuzzy` search) and cached visual/OCR notes for keywords, quotes, or on-screen text.
4. **`detect_highlights`** — Score viral highlight candidates without rendering. Returns timestamps, title, hook, score, reason, `recommended`, and AI review notes. Supports **AI Style Cloner** via `referencePath`.
5. **`clip_video`** — End-to-end local pipeline: transcribe → detect → 9:16 vertical reframe (including multi-cam podcast speaker auto-switch / Vertical Live Passthrough / face tracking) → dynamic captions (classic + 12 motion templates) → render-QA + automatic self-repair → export MP4 + cover JPG + `.post.txt` + `clips.json`.
6. **`stitch_segments`** — Cut and concatenate explicit non-contiguous `segments: [{ startSec, endSec }]` from a source video into a single MP4 with 30 ms anti-pop edge fades, optional 9:16 reframe, denoise, and `-14 LUFS` loudness normalization.
7. **`export_jianying`** — Export multi-segment clips + optional editable text cues (`Title` / `Caption` / `Hook` / `Trans` / `Aigc`) directly into Jianying / CapCut desktop draft folders (`draft_content.json` + `draft_meta_info.json`).
8. **`export_shot_manifest`** — Serialize clips/segments (with optional `title`, `hook`, `score`, `reason`, `subtitles`) into the unified cross-repo `shot-manifest.json` (`schema_version: "1.0"`, `source_tool: "hotclip"`).
9. **`score_deformation`** — Compute HotClip's anti-repost transformation score (`0–100`) across 11 edit signals (9:16 reframe, captions, jump-cuts, cold open, title overlay, auto-zoom, BGM, multi-segment stitch, SFX, translation, watermark) and return top upgrades when below `40`.
10. **`ingest_feedback`** — Import real platform post-performance metrics (CSV/JSON file or inline `metrics` array) into local performance memory so future highlight detection learns what audiences actually watched.
11. **`export_fcpxml`** — Export single-span or multi-segment stitched/jump-cut clips with rational frame math, `CropPlan` reframe transforms, hook/score/reason markers, and connected editable caption lanes into Final Cut Pro XML v1.10 (`.fcpxml`) for direct import in Final Cut Pro and DaVinci Resolve. For Premiere Pro, convert with CutBridge to FCP7 XML (xmeml) or use OTIO with a compatible importer. Check fallback and rework markers.
12. **`export_review_page`** uses `clipsDir` with `portable: true` to create a share-only folder. Give the recipient only that folder. Reopen the same delivery with `feedbackPath` to verify returned feedback before proposing any change. A matching hash checks content and cannot authenticate the reviewer.
13. **`inspect_recipe`** checks the public fields of one local `recipePath` or an official ID. Read `removed` and `replaced` before sharing.
14. **`sanitize_recipe`** returns a clean recipe and optionally writes a new JSON file at `outputPath`. Share only the clean output.
15. **`format_bilingual_subtitles`** aligns primary and secondary tracks (JSON/SRT/WebVTT), applies CJK/Latin optical line wrapping (kinsoku line-start/line-end rules, anti-orphan, two-line balance), computes script-aware CPS heat alerts, and exports dual-style ASS, bilingual SRT, or bilingual WebVTT locally with zero external APIs.
16. **`master_audio_track`** runs broadcast-grade two-pass FFmpeg EBU R128 loudness mastering (`youtube` -14 LUFS / `bilibili` & `podcast` -16 LUFS / `broadcast` -23 LUFS) with optional vocal-envelope BGM auto-ducking (`sidechaincompress`), lossless `-c:v copy` video passthrough, and before/after measured LUFS/True Peak QC telemetry.
17. **`export_beatdeck_recipe`** deterministically converts HotClip word-timed transcripts (`transcript.json` / `edit.json`, SRT/WebVTT) and highlight intervals (`clips.json`) into a standard portable `beatdeck.recipe.v1` JSON recipe (`kinetic-captions`, `podcast-audiogram`, `beat-flash`, `alpha-overlay`, etc.) across `16:9` / `9:16` / `1:1` with beat-snapped transitions and aligned bilingual word cards (`readOnlyHint: true`, zero local absolute paths leaked).
18. **`sync_multicam_angles`** runs pure-TS Radix-2 FFT + GCC-PHAT audio cross-correlation across 2–6 camera/audio files (via FFmpeg mono 8kHz float32 PCM extraction) or inline PCM buffers to recover exact signed millisecond offsets, `lagSamples`, `confidence`, `peakToMeanRatio`, and per-angle RMS energy curves (`readOnlyHint: true`).
19. **`plan_multicam_director_cut`** runs the Active-Speaker Auto-Director (J-cut pre-roll, crosstalk-to-`WIDE`, `minShotMs` anti-whiplash lock, `maxContinuousShotMs` pacing cutaways) and optionally compiles Descript-style text deletion ripple edits with `25ms` audio crossfade splice specs (`readOnlyHint: true`).
20. **`export_multicam_timeline`** exports non-destructive multi-track `cutbridge.timeline-patch.v1` JSON, `cutstudio.project.v1` JSON, and FFmpeg switched `filter_complex` graphs preserving all camera tracks (`V1`/`V2`/`V3` + master audio `A1`) with zero host absolute paths leaked (`readOnlyHint: true`).

For a caption correction, use `clip_video` with `captionsOnly: true`, `videoPath`, the prior `clipsPath`, a corrected `subtitlePath` and a fresh `outDir`. Use source time or `subtitleTime: "clip"` for one finished clip. Keep old approvals with their original delivery. The official `recipe` IDs are `weekly-recap`, `podcast-dual-speaker`, `gaming-facecam-pip`, and `course-chapter-reel`.

## Key Capabilities & Composable Workflows

### 1. Review-First Clipping (Default for Interactive Sessions)
1. If given a public URL or podcast link, call `ingest_url` first to obtain a local `filePath`.
2. Call `detect_highlights` (optionally passing `referencePath`, `genre`, `clipLength`, `maxClips`). Present candidates (title / timestamps / hook / score / `recommended`) for user approval.
3. Call `clip_video` (or `stitch_segments` for custom segment assembly) and check `score_deformation` before publishing to avoid platform repost throttling.
4. For "just do it" requests, call `clip_video` directly.

### 2. AI Style Cloner (`referencePath` / `--reference`)
Pass a viral reference clip in `referencePath` (MCP) or `--reference <video>` (CLI). HotClip measures its local pacing profile — duration, speech rate, sentence length, shot-cut frequency, and hook shape — and steers candidate selection toward that style as a preference (never a brittle hard rule). Use whenever the user says "cut it like this clip" / "切得像这条".

### 3. Multi-Cam Podcast Auto-Switch & Audio-Only Podcasts
- Multi-speaker video podcasts automatically track active speakers and frame switches during 9:16 reframing in `clip_video`, keeping faces centered without manual keyframing.
- Audio-only podcasts (MP3/M4A/WAV or downloaded RSS episodes) automatically receive a waveform video render.

### 4. Cross-Repo Handoff (`shot-manifest.json` → `clipforge` / `dramake`)
Use `export_shot_manifest` to emit a deterministic `shot-manifest.json` (`schema_version: "1.0"`, `source_tool: "hotclip"`):
- **HotClip → ClipForge**: hand off curated highlight timestamps, jump-cut segments, and subtitles to `clipforge` for timeline compositing, motion graphics, or Remotion/FFmpeg polish.
- **HotClip → DraMake**: hand off extracted hooks/scenes and dialogue cues to `dramake` for dramatic storyboard remixing or multi-shot video generation.

### 5. Render-QA & Self-Repair
Every `clip_video` export writes `clips.json` containing `render` provenance and `qa` (`status: "pass" | "warn"`):
- Checks black frames, long silences, loudness deviation, duration mismatch, mid-word cuts, and platform-risk words (`qa.contentHits` for Douyin / Xiaohongshu / WeChat Channels / TikTok).
- Fixable issues (leading/trailing silence or black frames, loudness drift) are automatically repaired and re-verified (`qa.repair`).
- **Always surface remaining `qa.status === "warn"` items** to the user before shipping.

### 6. Performance Feedback Loop
After clips are published, call `ingest_feedback` with the platform analytics CSV/JSON export (or inline metrics array). Future `detect_highlights` and `clip_video` calls automatically inject top winners and laggards as trend context.

## CLI Alternative (Inside Monorepo)

```bash
pnpm cli transcribe <video>
pnpm cli highlights <video> [--max-clips N] [--reference REF] [--json]
pnpm cli clip --recipe <file.hotclip.json> --preview-recipe
pnpm cli review <export-dir> --portable --out <new-folder>
pnpm cli review <delivery-folder> --feedback <returned.json>
pnpm cli export-beatdeck <transcript.json|edit.json> [--clips clips.json] [--secondary en.srt] [--aspect 9:16|16:9|1:1] [--template kinetic-captions|podcast-audiogram] [--out recipe.beatdeck.json] [--json]
pnpm cli multicam sync <camA.mp4> <camB.mp4> [wide.mp4] [--out sync.json] [--json]
pnpm cli multicam direct --sync sync.json --transcript transcript.json [--auto-cut-fillers] [--crossfade-ms 25] --out plan.json --cutstudio-out studio.json --cutbridge-out patch.json
pnpm cli multicam render --plan plan.json --out program-multicam.mp4
pnpm cli multicam demo --out-dir ./multicam-demo --json
pnpm cli clip <video> [--recipe FILE] [--music PATH] [--logo PATH] [--max-clips N] [--reference REF] [--no-vertical] [--no-captions] [--out DIR] [--json]
```

## Hard Rules

- **Never guess timestamps.** Cut boundaries must come from `transcribe_video`, `search_evidence`, or `detect_highlights` — never invent `startSec`/`endSec` or hand-roll raw ffmpeg commands when the MCP tools cover it.
- **Local-first privacy.** Use local media, existing SRT and manual or recipe-based cuts to keep project data offline. Cloud features are opt-in. ElevenLabs receives extracted audio, cloud vision receives JPEG contact sheets and cloud text models receive transcripts and compact metadata. Confirm the intended mode before sending data.
- **Never silently ship warned clips.** Always report `qa.status === "warn"` and `score_deformation.level === "warn"` with concrete fixes.
- **Report absolute output paths** whenever clips, Jianying drafts, FCPXML timelines, `review.html` pages, stitched MP4s, or `shot-manifest.json` files are created.
