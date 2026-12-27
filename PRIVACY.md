# Privacy & Data Boundary Policy

HotClip is a **local-first** video clipping application and MCP server. It has **no user accounts, no analytics beacons, and no telemetry**.

## What Runs Where

| Capability | Where It Runs | Data Sent Off-Device | Can Run 100% Offline? |
| --- | --- | --- | --- |
| Media probing, cutting, 9:16 reframing, captions, HDR→SDR, encoding (`FFmpeg` / `libass` / Chromium overlay) | **100% Local** | None | Yes |
| Local ASR (`SenseVoice`, `Parakeet TDT v3`, `Whisper Turbo`, `Paraformer`, `FireRedASR2`, `Qwen3-ASR`) | **100% Local** | One-time model download from GitHub/mirror | Yes (after model download) |
| Multimodal signals (loudness, TransNetV2 shots, YuNet face tracking, FER+ emotion, Silero VAD, DPDFNet2 48k denoise, Bilibili/Douyin danmaku) | **100% Local** | One-time model download (where applicable) | Yes |
| Highlight detection, bilingual translation, post copy & variants | **Local Ollama** *or* **Opt-in BYOK Cloud LLM** | **Transcript text & compact metadata only** (never raw video/audio) to the endpoint you configure | Yes (with local Ollama) |
| Visual scan / candidate frame review | **Local Ollama VLM** *or* **Opt-in BYOK Cloud VLM** | Contact-sheet JPEGs **only when you explicitly configure a cloud vision endpoint** | Yes (with local Ollama VLM) |
| Cloud ASR (`ElevenLabs`) | **Opt-in BYOK Cloud** | Extracted audio track only (never video), only when explicitly chosen | N/A (opt-in alternative) |
| AI Cover / AI BGM (`Atlas Cloud`) | **Opt-in BYOK Cloud** | Text prompt (title/hook/genre) only when explicitly enabled | N/A (opt-in alternative) |
| Public URL / Podcast RSS import (`yt-dlp`) | **Local download from source URL** | Standard HTTP fetch to the URL you pasted | No (network ingest) |
| Update check (`check-update`) | **GitHub Releases API** | Version check GET request (no identifiers, fail-open) | Yes (safely skipped offline) |
| Performance feedback memory & A/B experiments | **100% Local** (`userData`) | None — platform CSV/JSON metrics stay on your disk | Yes |
| Exports (`MP4`, `SRT`, `EDL`, `FCPXML`, `Jianying`, `review.html`, `shot-manifest.json`, `clips.json`) | **100% Local** | None | Yes |

## Local Storage & Credential Handling

- **Where files live**: Models, transcript caches, evidence indexes, projects, and settings are stored inside your OS user-data directory (and any custom export/model folders you pick).
- **No silent uploads**: Raw footage is never transmitted to HotClip maintainers or third-party servers.
- **Secret isolation**: User-supplied API keys are never written to `clips.json`, `shot-manifest.json`, `review.html`, `timeline.fcpxml`, evidence caches, or diagnostic logs.
- **Deletion**: Deleting a project in HotClip only removes the app-managed `.hotclip` project file and never deletes your source media.

## Sharing styles and review files

The [shareable style](docs/recipes/README.md) omits raw text preferences, file names, local paths, customer terms, channel IDs and cloud execution settings. Local saved styles can retain personal preferences. Recipients bind their own music and logos.

Use `inspect-recipe` locally to see which field names will change. Unknown keys are masked. The CLI and MCP sanitizer rebuild the shareable file from allowed fields without resolving local assets. A working `clips.json` includes source identity, file references and actual cut positions. Keep it local when exchanging recipes or collecting feedback.

Share only a newly created [portable review directory](docs/review.md). Its allowlisted metadata includes the visible titles, captions, time ranges, status and scores. Check the picture, sound, titles and captions before distribution. The working folder can contain internal notes and source paths. Review decisions stay in the browser until the reviewer explicitly saves a feedback JSON file. Content verification does not authenticate a signer.
