# hotclip-mcp

Zero-clone local AI video clipping MCP server for [HotClip](https://github.com/xixihhhh/hotclip) (`v0.38.1`).
Turn long videos, livestream replays, and podcasts into viral 9:16 vertical shorts, editable Jianying/CapCut drafts, FCPXML v1.10 NLE timelines, offline phone-frame `review.html` pages, or cross-repo `shot-manifest.json` handoffs — 100% locally. Footage never leaves your machine.

> 本地 AI 长视频切片 MCP Server（零克隆即用，通过 GitHub Release 压缩包直接运行 `npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.38.1/hotclip-mcp-0.38.1.tgz`；待发布至 npm 后可简写为 `npx -y hotclip-mcp`），提供 12 个可组合工具：公网链接/播客下载、端侧转写、字幕与视觉证据检索、AI 爆点检测、一键出片、多段拼接、剪映草稿导出、FCPXML v1.10 专业后期导出、离线手机框 `review.html` 审片页、跨仓 `shot-manifest.json` 交接、反搬运变形度评分、平台表现反馈闭环。

## Quick Start (1-Line Install)

> Uses the official GitHub Release tarball directly (no repo clone needed; once `hotclip-mcp` is published to npm, you can shorten the package argument to `npx -y hotclip-mcp`).

### Claude Code
```bash
claude mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.38.1/hotclip-mcp-0.38.1.tgz
```

### OpenAI Codex CLI
```bash
codex mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.38.1/hotclip-mcp-0.38.1.tgz
```

### Cursor (`~/.cursor/mcp.json`) / Claude Desktop (`claude_desktop_config.json`)
Print a ready-to-paste config snippet:
```bash
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.38.1/hotclip-mcp-0.38.1.tgz --print-config
```

Or paste directly:
```json
{
  "mcpServers": {
    "hotclip": {
      "command": "npx",
      "args": ["-y", "https://github.com/xixihhhh/hotclip/releases/download/v0.38.1/hotclip-mcp-0.38.1.tgz"],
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
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.38.1/hotclip-mcp-0.38.1.tgz --doctor
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.38.1/hotclip-mcp-0.38.1.tgz --version
```

## 12 Composable MCP Tools

| Tool | Description | Needs LLM? |
|---|---|---|
| `ingest_url` | Download a public video, livestream replay, or podcast URL via verified `yt-dlp` into local workspace | No |
| `transcribe_video` | On-device ASR (SenseVoice 158 MiB default / Paraformer / FireRedASR / Qwen3) or SRT/VTT import (`text` or `json`) | No |
| `search_evidence` | Search cached transcript (exact + optional fuzzy) and cached visual/OCR notes | No |
| `detect_highlights` | Score viral highlight candidates with multi-signal evidence + LLM (review before cutting) | Yes |
| `clip_video` | Full managed pipeline: transcribe → detect → 9:16 reframe + captions (classic + 12 motion templates) → render-QA + self-repair | Yes |
| `stitch_segments` | Cut and concatenate explicit non-contiguous `[startSec, endSec]` segments into one MP4 | No |
| `export_jianying` | Export multi-segment clips + editable captions into Jianying / CapCut desktop draft folders | No |
| `export_shot_manifest` | Serialize clips/segments into unified cross-repo `shot-manifest.json` (`schema_version: "1.0"`) | No |
| `score_deformation` | Compute anti-repost transformation score (0–100) and top actionable edit upgrades | No |
| `ingest_feedback` | Import platform performance CSV/JSON or inline metrics into local performance memory | No |
| `export_fcpxml` | Export single-span or multi-segment clips, transforms, markers, and caption lanes to FCPXML v1.10 (DaVinci / FCP / Premiere) | No |
| `export_review_page` | Generate a self-contained offline phone-frame `review.html` with platform safe zones, Transform Score badges, and agent feedback prompt synthesis | No |

## LLM Environment Variables

Only `detect_highlights` and `clip_video` require an OpenAI-compatible LLM endpoint (only transcript text is sent, never video):

```bash
export HOTCLIP_LLM_BASE_URL=http://localhost:11434/v1   # local Ollama (no API key required)
export HOTCLIP_LLM_MODEL=qwen3:8b
# For cloud endpoints, also set:
export HOTCLIP_LLM_API_KEY=sk-...
```

## License

AGPL-3.0-only — see the main [HotClip repository](https://github.com/xixihhhh/hotclip).
