# Installing HotClip (For AI Agents & Developers)

> **Version**: `v0.44.0` · **License**: `AGPL-3.0-only` · **Runtime**: Node.js `>=20` · **Local-first editing**

This file is the canonical, machine-readable install guide for coding agents (Claude Code, OpenAI Codex, Cursor, Windsurf, OpenClaw, Antigravity) and automation pipelines.

[Try Multi-Cam Studio Playground (Zero-Upload)](https://xixihhhh.github.io/hotclip/multicam-studio.html) · [Try the 15-second browser review](https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en) · [Local CLI](#run-the-bundled-cli) · [Build from source](#source-build)

Local footage, an existing SRT and manual or recipe-based cuts can be exported offline with zero project data sent. Optional cloud transcription sends audio, cloud vision sends JPEG contact sheets and cloud text models receive transcripts and compact metadata. See [privacy by mode](PRIVACY.md).

## 1. Zero-Clone MCP Server (Recommended)

Install directly from the official GitHub Release tarball:

### Claude Code

```bash
claude mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz
```

### OpenAI Codex CLI

```bash
codex mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz
```

### Cursor / Claude Desktop / Generic MCP JSON

Add to `~/.cursor/mcp.json`, `claude_desktop_config.json`, or `.mcp.json`:

```json
{
  "mcpServers": {
    "hotclip": {
      "command": "npx",
      "args": [
        "-y",
        "https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz"
      ],
      "env": {
        "HOTCLIP_LLM_BASE_URL": "http://localhost:11434/v1",
        "HOTCLIP_LLM_MODEL": "qwen3:8b"
      }
    }
  }
}
```

## 2. Verify Installation

```bash
# Check version
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz --version

# Run local environment diagnostics (Node, FFmpeg/FFprobe, MCP bundle, LLM env)
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz --doctor

# Print ready-to-paste client JSON config
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz --print-config
```

### Run the bundled CLI

The release tarball includes both `hotclip-mcp` and `hotclip`. The default command still starts the MCP server. To run the CLI from a clean working directory, use the package flag or install the tarball into a local project.

```sh
pkg=https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz
npx -y --package="$pkg" hotclip doctor --windows --json
npx -y --package="$pkg" hotclip demo-export --out first
npx -y --package="$pkg" hotclip demo-export --captions-only --clips first/clips.json --out revised
npx -y --package="$pkg" hotclip brand-style hook-banner --out studio.brand-style.json
npx -y --package="$pkg" hotclip list-recipes
npx -y --package="$pkg" hotclip inspect-recipe course-chapter-reel
npx -y --package="$pkg" hotclip sanitize-recipe private.json --out public.hotclip.json
npx -y --package="$pkg" hotclip clip episode.mp4 --captions-only --clips previous/clips.json --subtitles revised.srt --out revised
npx -y --package="$pkg" hotclip bilingual primary.srt --secondary translated.json --format all --json
npx -y --package="$pkg" hotclip master episode.mp4 --preset bilibili --bgm music.mp3 --duck-db 12 --json
npx -y --package="$pkg" hotclip multicam demo --out-dir ./multicam-demo --json
npx -y --package="$pkg" hotclip multicam sync cam-a.mp4 cam-b.mp4 wide.mp4 --out sync.json --json
```

For a persistent command, install the same package with `npm install -g "$pkg"`. The renderer prefers executable bundled tools. When installation scripts are disabled, keep that setting and install FFmpeg with subtitle support and ffprobe on the system PATH. The CLI and MCP check each tool independently. Use `hotclip-mcp --doctor` for the MCP launcher check. Run `hotclip doctor --out exports --json` for an actual one-second video, audio and subtitle test. Add `--windows` for Windows-specific fixes. On Windows, open a new terminal after adding the folder containing ffmpeg.exe and ffprobe.exe to Path. The [four recipes and caption examples](docs/recipes/README.md) work with local files and no model credentials.

## 3. Optional Environment Variables

`detect_highlights` and automatic selection in `clip_video` use an OpenAI-compatible endpoint. Preview a recipe with `previewRecipe: true` or pass `recipe`, `clipsPath` and `subtitlePath` to render fixed cuts without model credentials. See the [two-source demo](docs/recipes/README.md) and [review workflow](docs/review.md).

| Variable | Required? | Purpose |
|---|---|---|
| `HOTCLIP_LLM_BASE_URL` | Only for `detect_highlights` / `clip_video` | OpenAI-compatible base URL (e.g. `http://localhost:11434/v1` for local Ollama) |
| `HOTCLIP_LLM_MODEL` | Only for `detect_highlights` / `clip_video` | Model identifier (e.g. `qwen3:8b`, `deepseek-v4-flash`, `gpt-5.6-luna`) |
| `HOTCLIP_LLM_API_KEY` | Cloud LLM endpoints only | API key (omit for local Ollama) |

## 4. Plugin & Skill Manifests

| Ecosystem | Manifest Path |
|---|---|
| Universal Plugin | `plugin.json` |
| OpenAI Codex | `.codex-plugin/plugin.json` & `.agents/plugins/marketplace.json` |
| Claude Code | `.claude-plugin/plugin.json` & `.claude-plugin/marketplace.json` |
| Cursor | `.cursor-plugin/plugin.json` & `.cursor-plugin/marketplace.json` |
| ClawHub / OpenClaw | `.clawhub/manifest.json` |
| skills.sh | `skills.sh.json` & `skills/hotclip/SKILL.md` |
| MCP Registry metadata | `packages/hotclip-mcp/server.json` links to this manual installation guide. The versioned GitHub Release tarball is the supported distribution. |

## 5. Source and desktop options

### Source build

```bash
git clone https://github.com/xixihhhh/hotclip.git
cd hotclip
pnpm install --frozen-lockfile
pnpm build
pnpm mcp:bundle
pnpm cli doctor
```

### Desktop packages

[Current downloads](https://github.com/xixihhhh/hotclip/releases/latest) have these limits.

- macOS 13+ supports Apple Silicon arm64 only. The application is ad-hoc signed, without Developer ID or Apple notarization. [Check integrity](docs/macos-install.md).
- Windows x64 installer and portable application have no Authenticode signature. SmartScreen may block them.
- Linux x86_64 AppImage is experimental. Coverage includes Ubuntu CI build and tests and unpacked contents. Linux desktop launch is unverified.

If blocked, stop and keep system protections and sandboxing enabled. Use the browser challenge or build locally from reviewed source. The [60-second desktop and CLI sample](docs/offline-demo.md) exports a captioned vertical video with synthetic speech and a verifiable review folder without credentials. Try a [portable brand title](docs/brand-style/README.md) and choose **Import my footage** for production. Package managers do not change the signing status.

- **Package managers (Homebrew / Scoop)**:

```bash
# macOS (Homebrew Cask)
brew install --cask xixihhhh/tap/hotclip

# Windows (Scoop)
scoop bucket add xixihhhh https://github.com/xixihhhh/scoop-bucket && scoop install hotclip
```

## 6. Cross-Repo Interop (`Open AI Video Suite`)

HotClip emits canonical `shot-manifest.json` (`schema_version: "1.0"`, `tracks[].kind: "video" | "audio" | "subtitle" | "overlay"`) for downstream tools:

- **Hub**: https://xixihhhh.github.io/
- **HotClip (Clipping)**: https://github.com/xixihhhh/hotclip
- **Dramake (Short-Drama Director)**: https://github.com/xixihhhh/ai-short-drama-skill
- **ClipForge (Commerce Video Factory)**: https://github.com/xixihhhh/clipforge
