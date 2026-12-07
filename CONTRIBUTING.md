# Contributing to HotClip

Thank you for your interest in contributing to **HotClip**! HotClip is a free, open-source (AGPL-3.0-only), local-first AI video clipper for turning long videos, livestream replays, and podcasts into ready-to-post vertical shorts.

> 中文开发者同样欢迎！提交 PR、Issue 或 Discussion 使用英文或简体中文均可。

---

## Development Setup

### Prerequisites

- **Node.js 22+**
- **pnpm 10** (`corepack enable` or `npm i -g pnpm@10`)
- **Git**

FFmpeg, FFprobe, and ONNX runtimes are resolved via project dependencies; local speech/vision models are downloaded on demand and cached outside the repository.

### Quick Start

```bash
git clone https://github.com/xixihhhh/hotclip.git
cd hotclip
pnpm install
```

In CI or headless environments where you do not need the Electron desktop binary:

```bash
ELECTRON_SKIP_BINARY_DOWNLOAD=1 pnpm install --frozen-lockfile
```

### Everyday Commands

```bash
pnpm dev                # Launch Electron desktop app in development mode
pnpm dev:web            # Browser-only renderer preview (no Electron binary required)
pnpm typecheck          # Type-check both Node/main and Web/renderer TypeScript configs
pnpm test               # Run the Vitest unit test suite
pnpm build              # Build production bundles via electron-vite
pnpm cli doctor         # Verify local FFmpeg, models, and LLM connectivity
pnpm quality:eval       # Run local golden-set quality evaluation (CER/WER/recall)
```

---

## Scope & Architecture Guidelines

Before writing significant code, please make sure your change fits HotClip's core design principles:

1. **Local-First, Privacy-First**
   - Transcription, multimodal evidence extraction, cutting, reframing, caption rendering, compliance linting, and encoding run **locally on the user's machine**.
   - **Out of scope**: cloud SaaS rewrites, mandatory user accounts, credit/quota walls, telemetry/analytics beacons, or features that silently upload user media.
   - Optional cloud LLM/vision endpoints must remain strictly opt-in (BYOK) and never persist API keys inside caches, manifests, or task history.

2. **Shared Core Across Entry Points**
   - Desktop UI (Electron + React 19 + Tailwind 4), Headless CLI (`src/cli`), Local MCP Server (`src/mcp` / `hotclip-mcp`), and Watch Folder / Webhooks should share pipeline logic rather than diverging.
   - When adding a pipeline option, keep behavior consistent across desktop, CLI, and MCP wherever practical.

3. **Honest Fallbacks & Auditable Receipts**
   - Optional accelerators and models (hardware encoders, Smart 48k denoise, HDR tone mapping, VLM scanning, style cloning) must degrade gracefully without silently corrupting output.
   - Record what actually happened in machine-readable receipts (`clips.json` / `shot-manifest.json`). Never fabricate timestamps or confidence scores.

4. **Repository Hygiene & Licensing**
   - HotClip is licensed under **AGPL-3.0-only**. New dependencies must be license-compatible.
   - Do **not** commit binary model weights, large sample videos, or personal media paths.
   - HotClip is built for creators' own content or authorized clipping workflows; features aimed at bypassing platform copyright enforcement or pixel-level repost-evasion tricks are out of scope.

---

## Commit & Pull Request Conventions

- **Branch naming**: `feat/<short-name>`, `fix/<short-name>`, or `docs/<short-name>`.
- **Commit messages**: Follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).
- **Keep PRs focused**: One clear problem or feature per PR makes review fast and safe. For large architectural changes, start a thread in [GitHub Discussions](https://github.com/xixihhhh/hotclip/discussions) first.
- **Before opening a PR**:
  1. Run `pnpm typecheck` and fix all type errors.
  2. Run `pnpm test` and add unit tests for new core logic or bug fixes.
  3. Run `pnpm build` to verify bundles compile cleanly.
  4. Attach before/after screenshots or short screen recordings for desktop UI changes.

---

## Need Help?

- Installation or local model issues: [Q&A Discussions](https://github.com/xixihhhh/hotclip/discussions/categories/q-a) or [Issues](https://github.com/xixihhhh/hotclip/issues)
- Roadmap & feature proposals: [Ideas Discussions](https://github.com/xixihhhh/hotclip/discussions/categories/ideas)
