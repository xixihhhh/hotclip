## Summary / 变更说明

<!-- Briefly describe what this PR changes and why. / 简要说明本次 PR 的改动内容与原因。 -->

- **Related issue / discussion**: Closes #

## Scope / 影响范围

- [ ] Desktop UI (`src/renderer` / `src/main`)
- [ ] Core pipeline (ASR, multimodal signals, highlight detection, reframing, export)
- [ ] Headless CLI (`src/cli`)
- [ ] MCP server / Agent skills (`src/mcp`, `packages/`, `skills/`)
- [ ] Docs / CI / Governance

## Local-First & Safety Checks / 本地优先与边界检查

- [ ] Keeps media processing local-first (no silent footage upload, no mandatory login, no telemetry)
- [ ] No API keys, credentials, or personal paths persisted to caches, logs, or manifests
- [ ] Optional models/encoders degrade cleanly with truthful receipts (`clips.json` / `shot-manifest.json`)

## Verification / 验证清单

- [ ] `pnpm typecheck` passes
- [ ] `pnpm test` passes (new/updated tests added where applicable)
- [ ] `pnpm build` passes
- [ ] Manual verification completed (attach screenshots/clips below if UI or render output changed)

### Screenshots / Notes (optional)
