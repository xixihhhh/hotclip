# Changelog

All notable changes to HotClip are documented here and in full per-release notes under [`docs/releases/`](docs/releases/).

## [v0.44.0](docs/releases/v0.44.0.md) — 2027-01-02

### Added
- **Pure-TypeScript GCC-PHAT Multi-Cam Audio Auto-Sync (`src/shared/multicam-sync.ts`, `src/core/multicam-sync.ts`)**: Zero-dependency Radix-2 FFT + Generalized Cross-Correlation with Phase Transform (GCC-PHAT) over FFmpeg-extracted mono 8kHz float32 PCM (`execFile`, `shell: false`) across 2–6 camera/audio files, recovering exact signed millisecond offsets (`offsetMs`, `lagSamples`, `confidence`, `peakToMeanRatio`) and per-angle RMS energy curves.
- **Active-Speaker Auto-Director Engine (`src/shared/multicam-director.ts`)**: Broadcast-paced multi-cam switching with J-cut pre-roll (`120ms`), automatic `WIDE` cut on crosstalk (`both_speaking`), anti-whiplash lock (`minShotMs = 2200ms`), and `maxContinuousShotMs = 14000ms` pacing cutaways (`opening_wide`, `speaker_turn`, `crosstalk_wide`, `pacing_cutaway`, `anti_whiplash_hold`).
- **Text-Driven Multi-Cam Ripple Editor, FFmpeg Switched MP4 Renderer & NLE Export (`src/shared/multicam-edit.ts`, `src/shared/multicam-render.ts`, `src/core/multicam-render.ts`)**: Deleting words or EN/ZH fillers (`um`, `uh`, `like`, `嗯`, `啊`, `那个`) ripples all synced camera tracks, re-times bilingual captions, inserts drift-compensated `25ms` `acrossfade` audio splices, renders real `ffprobe`-verified switched multi-cam MP4s, and exports portable `cutbridge.timeline-patch.v1` and `cutstudio.project.v1` bundles (`V1`/`V2`/`V3` + `A1`, zero host path leaks).
- **CLI (`hotclip multicam sync|direct|render|demo`) & 3 new annotated MCP tools (17 → 20 MCP tools)**: Added `sync_multicam_angles`, `plan_multicam_director_cut`, and `export_multicam_timeline` (all 20 tools carrying full 4-boolean `annotations`).
- **Zero-Upload Multi-Cam Studio Playground (`docs/multicam-studio.html`, `docs/zh/multicam-studio.html`)**: Interactive Quad-View Red Tally broadcast switcher, click-to-delete document transcript, live in-browser GCC-PHAT peak visualization, Auto-Director controls, and one-click CutStudio / CutBridge / CLI export.

## [v0.43.4](docs/releases/v0.43.4.md) — 2027-01-02

### Added
- **One-click BeatDeck motion recipe export (`src/shared/beatdeck-export.ts`, `hotclip export-beatdeck`, MCP #17 `export_beatdeck_recipe`)**: Deterministically converts HotClip word-timed transcripts (`transcript.json` / `edit.json`, honoring `excluded` text cuts) and highlight intervals (`clips.json`) into standard portable `beatdeck.recipe.v1` JSON with multi-scene splitting, kinetic word cards, aligned bilingual subtitles, beat-snapped transitions, `16:9` / `9:16` / `1:1` aspect ratios, and `--template` (`kinetic-captions`, `podcast-audiogram`, `beat-flash`, `alpha-overlay`, etc.) with zero local absolute paths leaked.
- **17th annotated MCP tool (`export_beatdeck_recipe`)**: Shipped with complete boolean `annotations` (`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`) plus full unit and standalone bundle smoke coverage.

## [v0.43.3](docs/releases/v0.43.3.md) — 2027-01-02

### Added
- **100% standard MCP `annotations` across all 16 tools (`src/mcp/protocol.ts`, `src/mcp/__tests__/protocol.test.ts`, `tools/smoke-mcp-bundle.mjs`)**: Added explicit `title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`, and `openWorldHint` to every `hotclip-mcp` tool with automated unit and standalone bundle assertions.
- **512×512 PNG plugin brand icon (`.claude-plugin/icon.png`)**: Added minimalist geometric 512×512 PNG icon and declared `"icon": "./.claude-plugin/icon.png"` across `plugin.json`, `.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, and `.cursor-plugin/plugin.json`; cleaned unknown `metadata` fields from `.claude-plugin/marketplace.json` so `claude plugin validate --strict .` passes with 0 warnings and 0 `ICON_MISSING`.
- **Zero-Upload Playgrounds & Unified Video Suite navigation (`README.md`, `README.zh-CN.md`)**: Added concise cross-suite showcase linking CutStudio, BeatDeck, CutBridge Inspector, MCPTape SkillGate, ClipForge Visual Gallery, and Dramake Animatic & Continuity Labs.

## [v0.43.2](docs/releases/v0.43.2.md) — 2027-01-02

### Security
- **IPv6 / IPv4-mapped SSRF hardening (`src/core/url-import.ts`, `src/core/atlas-media.ts`)**: Implemented zero-dependency `parseIpv6Groups()`, `unwrapIpv4MappedIp()`, and complete bitwise `isPrivateIpv6()` to fix SSRF bypasses caused by Node.js WHATWG URL hex normalization (e.g. `http://[::ffff:127.0.0.1]/` → `::ffff:7f00:1`). Blocks expanded `::`/`::1`, full `fe80::/10` link-local, `fec0::/10` site-local, `fc00::/7` ULA, `ff00::/8` multicast, zone-scoped (`%`) and unparseable IPv6 literals, trailing-dot local hostnames (`localhost.`, `*.local.`), HTTP `3xx` redirects to private endpoints in Podcast RSS and Atlas media downloads, and all 6 transition prefixes embedding private/loopback/metadata IPv4 (`::ffff:0:0/96`, `::/96`, `::ffff:0:0:0/96`, `64:ff9b::/96`, `64:ff9b:1::/48`, and `2002::/16`), while continuing to allow legitimate public IPv6 (e.g. `2606:4700:4700::1111`) and public embedded IPv4 (e.g. `::ffff:8.8.8.8`).
- **Regression tests (`src/core/__tests__/url-import-sources.test.ts`)**: Added 20 regression tests covering IPv6 group parsing, transition-prefix unwrapping, WHATWG hex normalization, zone-scoped/malformed fail-closed handling, public allowlisting, RSS enclosures, and redirect re-validation.
- **Credit**: Thanks to community contributor `@KartikSgh` for reporting the same WHATWG IPv6 normalization SSRF issue in sibling project [ClipForge](https://github.com/xixihhhh/clipforge), enabling proactive cross-project hardening here in HotClip.

## [v0.43.1](docs/releases/v0.43.1.md) — 2026-12-31

### Changed
- Upgraded SiliconFlow default preset from `deepseek-ai/DeepSeek-V3` to `deepseek-ai/DeepSeek-V4-Flash` with exact-match persisted migration that preserves user customizations and API keys.
- Extended `FRONTIER_MODEL_RE` for DeepSeek V4 / Qwen 3.5 Flash / GLM-4.x / Gemini 3.x and refreshed CLI/MCP model examples.
- Pinned `"packageManager": "pnpm@10.34.9"` and unified `pnpm/action-setup` across CI, Release, and Security workflows while preserving all 19 `pnpm.overrides`.

## [v0.43.0](docs/releases/v0.43.0.md) — 2026-12-30

### Added
- Bilingual subtitle optical layout & CPS proofing engine (`src/shared/bilingual-subtitles.ts`, Desktop, `hotclip bilingual`, MCP `format_bilingual_subtitles`).
- Broadcast two-pass FFmpeg EBU R128 loudness mastering with vocal-envelope `sidechaincompress` BGM auto-ducking (Desktop, `hotclip master`, MCP `master_audio_track`).

### Fixed
- Cleared all 33 `oxlint` warnings (`0 errors / 0 warnings`) and upgraded `tar` to `^8.2.3` (`0 vulnerabilities`).

## [v0.42.1](docs/releases/v0.42.1.md) — 2026-12-30

- Preserved inserted words at shared boundaries and speaker boundaries across JSON reimport, SRT export, and `--captions-only` locked-cut renders.

## [v0.42.0](docs/releases/v0.42.0.md) — 2026-12-28

- Bundled 60-second synthetic offline demo interview, shared ClipForge `brand-style.v1` titles, and `hotclip doctor --windows --json` real encode checks.

---

For earlier releases (`v0.16.0` – `v0.41.2`), see [`docs/releases/`](docs/releases/) and [GitHub Releases](https://github.com/xixihhhh/hotclip/releases).
