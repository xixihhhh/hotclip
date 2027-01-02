# hotclip-mcp

Zero-clone local AI video clipping & multi-cam GCC-PHAT Auto-Director MCP server for [HotClip](https://github.com/xixihhhh/hotclip) (`v0.44.0`).
Turn long videos, livestream replays, and podcasts into 9:16 shorts, editable Jianying/CapCut drafts, FCPXML v1.10 NLE timelines, offline phone-frame `review.html` pages, or cross-repo `shot-manifest.json` handoffs. Local files and SRT with manual or recipe-based selections can stay offline. Optional cloud ASR sends audio, vision sends JPEG contact sheets and text models receive transcripts and compact metadata.

> 本地 AI 长视频切片 MCP Server（零克隆即用，通过 GitHub Release 压缩包直接运行 `npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz`），提供 20 个可组合工具：多机位 GCC-PHAT 声波自动同步、活跃发言人自动导播、文稿删词联动剪辑与 CutStudio/CutBridge 导出、公网链接/播客下载、端侧转写、字幕与视觉证据检索、AI 爆点检测、一键出片、多段拼接、剪映草稿导出、FCPXML v1.10 专业后期导出、离线手机框 `review.html` 审片页、跨仓 `shot-manifest.json` 交接、反搬运变形度评分、平台表现反馈闭环、双语字幕光学断行与 CPS 校对、广播级两遍 EBU R128 响度母带与 BGM 自动避让。

## Quick Start (1-Line Install)

> Uses the official GitHub Release tarball directly (no repo clone needed).

### Claude Code
```bash
claude mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz
```

### OpenAI Codex CLI
```bash
codex mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz
```

### Cursor (`~/.cursor/mcp.json`) / Claude Desktop (`claude_desktop_config.json`)
Print a ready-to-paste config snippet:
```bash
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz --print-config
```

Or paste directly:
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

### OpenClaw / ClawHub & Universal Agent Plugins
HotClip ships `.agents/plugins/marketplace.json`, `.claude-plugin/marketplace.json`, `.clawhub/manifest.json`, and `skills/hotclip/SKILL.md` so Codex, Claude Code, Antigravity, Cursor, and OpenClaw agents can install the skill and invoke `hotclip-mcp` out of the box.

## Environment Check
```bash
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz --doctor
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz --version
```

When npm scripts are disabled, a bundled media tool can be missing or have no execute permission. Keep scripts disabled and provide FFmpeg with the subtitles filter and ffprobe on PATH. `--doctor` reports the source of each tool.

## 20 Composable MCP Tools

| Tool | Description | Needs LLM? |
|---|---|---|
| `ingest_url` | Download a public video, livestream replay, or podcast URL via verified `yt-dlp` into local workspace | No |
| `transcribe_video` | On-device ASR (SenseVoice 158 MiB default / Paraformer / FireRedASR / Qwen3) or SRT/VTT import (`text` or `json`) | No |
| `search_evidence` | Search cached transcript (exact + optional fuzzy) and cached visual/OCR notes | No |
| `detect_highlights` | Score viral highlight candidates with multi-signal evidence + LLM (review before cutting) | Yes |
| `clip_video` | Select and render clips with a local `recipe`. `previewRecipe` checks bindings, `clipsPath` plus `subtitlePath` replays reviewed ranges. | AI selection only |
| `stitch_segments` | Cut and concatenate explicit non-contiguous `[startSec, endSec]` segments into one MP4 | No |
| `export_jianying` | Export multi-segment clips + editable captions into Jianying / CapCut desktop draft folders | No |
| `export_shot_manifest` | Export selected clips or pass an existing v1.0 `manifest` object alone for read-only inspection of the primary visual track. Check `ignoredShotCount` before handing off. | No |
| `score_deformation` | Compute anti-repost transformation score (0–100) and top actionable edit upgrades | No |
| `ingest_feedback` | Import platform performance CSV/JSON or inline metrics into local performance memory | No |
| `export_fcpxml` | Export single-span or multi-segment clips, transforms, markers, and caption lanes to FCPXML v1.10 for Final Cut Pro and DaVinci Resolve. For Premiere Pro convert with CutBridge to FCP7 XML (xmeml) or use converted OTIO with a compatible importer. | No |
| `export_review_page` | Set `portable: true` with `clipsDir` for a share-only directory or `feedbackPath` to verify a returned file against the delivered media. | No |
| `inspect_recipe` | Show retained, removed and replaced field names for a local `recipePath` or built-in recipe ID. | No |
| `sanitize_recipe` | Return only the allowlisted recipe and optionally save it to a new `outputPath`. | No |
| `format_bilingual_subtitles` | Align primary/secondary subtitles (JSON/SRT/VTT), apply CJK/Latin optical wrapping & CPS heat alerts, export dual-style ASS / SRT / WebVTT. | No |
| `master_audio_track` | Broadcast-grade two-pass FFmpeg EBU R128 mastering (`youtube`/`bilibili`/`podcast`/`broadcast`) with optional `sidechaincompress` BGM auto-ducking and before/after QC report. | No |
| `export_beatdeck_recipe` | Deterministically convert HotClip word-timed transcripts (`transcript.json`/`edit.json`, SRT/VTT) and highlights into a portable `beatdeck.recipe.v1` JSON with multi-scene `kinetic-captions`/`podcast-audiogram` layouts, bilingual word cards, and `16:9`/`9:16`/`1:1` support. | No |
| `sync_multicam_angles` | Pure-TS Radix-2 FFT + GCC-PHAT multi-cam audio auto-sync over 2–6 camera files (mono 8kHz float32 PCM) or inline PCM buffers returning exact ms offsets, `lagSamples`, `confidence`, and RMS energy curves. | No |
| `plan_multicam_director_cut` | Active-Speaker Auto-Director (J-cut pre-roll, crosstalk-to-`WIDE`, `minShotMs` anti-whiplash lock, `maxContinuousShotMs` cutaways) + optional text-driven ripple edit compilation with 25ms audio crossfade splices. | No |
| `export_multicam_timeline` | Export portable non-destructive `cutbridge.timeline-patch.v1` JSON, `cutstudio.project.v1` JSON, and FFmpeg `filter_complex` graphs preserving `V1`/`V2`/`V3` + `A1` with zero host path leakage. | No |

The package also installs a `hotclip` CLI. Run `hotclip doctor --windows --json` for a real one-second export test. Try the [bundled 60-second synthetic interview](https://github.com/xixihhhh/hotclip/blob/v0.44.0/docs/offline-demo.md) with `hotclip demo-export --out first`. Correct its spelling with `hotclip demo-export --captions-only --clips first/clips.json --out revised`. Use `--brand-style` or [a shared title in a recipe](https://github.com/xixihhhh/hotclip/blob/v0.44.0/docs/brand-style/README.md). Use your own footage for production.

Use `hotclip list-recipes` to see embedded layouts. For caption corrections pass `captionsOnly: true` to `clip_video` with the original `videoPath`, previous `clipsPath` and corrected `subtitlePath` (source SRT, VTT or timed JSON). For a single clip’s own sidecar, use `subtitleTime: "clip"`. Share the new `reviewDirectory` for fresh approval. [Examples](https://github.com/xixihhhh/hotclip/tree/v0.44.0/docs/recipes)

## LLM Environment Variables

`detect_highlights` and AI selection in `clip_video` use an OpenAI-compatible endpoint. The [two-source demo](https://github.com/xixihhhh/hotclip/tree/v0.44.0/docs/recipes) and [review handoff](https://github.com/xixihhhh/hotclip/blob/v0.44.0/docs/review.md) work without a model.

```bash
export HOTCLIP_LLM_BASE_URL=http://localhost:11434/v1   # local Ollama (no API key required)
export HOTCLIP_LLM_MODEL=qwen3:8b
# For cloud endpoints, also set:
export HOTCLIP_LLM_API_KEY=sk-...
```

## License

AGPL-3.0-only — see the main [HotClip repository](https://github.com/xixihhhh/hotclip).
