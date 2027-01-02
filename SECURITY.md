# Security Policy

## Supported Versions

Security fixes are released on the latest `0.x` minor version:

| Version | Supported |
| --- | --- |
| `0.43.x` (latest) | Yes |
| `< 0.43.0` | No — please upgrade to the latest release |

## Reporting a Vulnerability

Please **do not** open a public GitHub Issue for security vulnerabilities.

Instead, report vulnerabilities privately through:

- **GitHub Security Advisories**: https://github.com/xixihhhh/hotclip/security/advisories/new

Please include:

1. Affected component (`desktop`, `hotclip-mcp`, `cli`, or `core`).
2. HotClip version and operating system.
3. Minimal reproduction steps or proof-of-concept input (e.g., malformed subtitle/danmaku/manifest file, protocol URL, or webhook payload).
4. Expected vs. actual security impact.

We aim to acknowledge reports within **3 business days** and share a remediation timeline once reproduced.

## Security Architecture Highlights

- **Local-first media isolation**: Video/audio files are never uploaded by default; `hotclip-media://` only serves files explicitly probed in the active session (`allowedMedia` allowlist).
- **Loopback-only local servers**: Watch/recording webhooks bind exclusively to `127.0.0.1`, enforce directory containment under the user-configured recording folder, and support optional bearer tokens.
- **Credential hygiene**: API keys are never persisted into transcript caches, evidence indexes, `clips.json`, `shot-manifest.json`, or error logs (echoed credentials are redacted).
- **Model & tool integrity**: Downloaded single-file models (`silero_vad.onnx`, `dpdfnet2_48khz_hr.onnx`) and managed `yt-dlp` binaries are verified with SHA-256 checksums before execution.
- **Zero-CDN offline artifacts**: Generated `review.html` pages embed all CSS/JS locally and HTML/JSON-escape every clip string to prevent script injection.
- **IPv4/IPv6 SSRF protection**: Media URL ingestion (`validateMediaUrl()`) and HTTP redirect hops canonically parse IPv6 into 8 16-bit groups, unwrap embedded IPv4 across transition prefixes (`::ffff:0:0/96`, `::/96`, `::ffff:0:0:0/96`, `64:ff9b::/96`, `64:ff9b:1::/48`, `2002::/16`), and fail closed on private/loopback/metadata/link-local/ULA/multicast/zone-scoped literals.
