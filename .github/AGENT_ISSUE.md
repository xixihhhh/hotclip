# Agent Issue Filing Guide

This document tells AI coding agents how to diagnose and report reproducible issues against **HotClip** (`xixihhhh/hotclip`).

## Before Filing an Issue

1. Run local diagnostics first:
   ```bash
   npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.38.0/hotclip-mcp-0.38.0.tgz --doctor
   # or inside a repo checkout:
   pnpm cli doctor
   ```
2. Verify you are on the latest release (`v0.38.0`) and search existing Issues / Discussions for duplicates.
3. Redact all secrets (`HOTCLIP_LLM_API_KEY`, tokens, local usernames/private paths) before submitting.

## Required Payload for Agent Reports

Use `.github/ISSUE_TEMPLATE/agent_report.yml` and include:

- **Agent & Client**: e.g., `Claude Code`, `Codex CLI`, `Cursor`, `OpenClaw`, plus version.
- **Entry Point**: `hotclip-mcp` tool name, `pnpm cli` subcommand, or Desktop IPC surface.
- **Exact Version**: output of `hotclip-mcp --version` or `package.json` version.
- **Doctor Output**: full sanitized output of `--doctor` or `pnpm cli doctor`.
- **Minimal Input & Receipt**: sanitized tool arguments + returned JSON error or `clips.json` / `shot-manifest.json` excerpt.
- **Expected vs. Actual**: deterministic behavior mismatch or schema violation.

## Out of Scope

- Requests to bypass platform copyright enforcement or strip watermarks from unauthorized streams.
- Bug reports that omit sanitized error text or tool input parameters.
