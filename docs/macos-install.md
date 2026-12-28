# Installing HotClip on macOS

> **System requirement**: **macOS 13 (Ventura) or newer** on Apple Silicon (`arm64`).

Try the [15-second browser review](https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en) or use the [local CLI or source build](../install.md) before choosing a desktop package.

Download the Apple Silicon DMG from the [official releases](https://github.com/xixihhhh/hotclip/releases/latest), open it, and drag **HotClip.app** into **Applications**. Eject the disk image before launching the installed app.

## First launch

HotClip does not currently have an Apple Developer ID signature or Apple notarization. Starting with v0.32.1, the app bundle and its nested binaries are ad-hoc signed, and the release workflow verifies the bundle signature. This repairs the invalid resource seal in v0.32.0; it does **not** make the app trusted by Gatekeeper.

If Gatekeeper blocks launch or reports a damaged app, stop. Keep the system protections enabled. Use the browser challenge or build locally from reviewed source.

## Check bundle integrity

An ad-hoc signature checks bundle consistency. It cannot establish publisher identity or Apple approval. To check an installed copy, run

```bash
codesign --verify --deep --strict --verbose=2 "/Applications/HotClip.app"
```

Do not run a copy that fails verification. If the issue persists, [report it](https://github.com/xixihhhh/hotclip/issues/14) with your macOS version, HotClip version and the verification output. Remove personal paths and account details first.
