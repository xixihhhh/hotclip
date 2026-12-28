# 从内置访谈到可核验的竖片

[原始 MP4](../resources/demo/hotclip-demo-60s.mp4) · [带一处拼写错误的 SRT](../resources/demo/source.srt) · [SHA-256](../resources/demo/sha256.json) · [四套标题](brand-style/README.md) · [离线审片](review.md)

安装完成后，无需账号、密钥或模型即可练习剪片、改字和交付。60 秒原片包含两种英语合成声线、章节提示音、真实停顿、源时间码和随声音变化的波形。原片为 540×960、24 fps，共 1,440 帧。随包原片、SRT 和摘要合计约 1.25 MB。成片放大至 1080×1920，适合验证流程。正式创作请换成自己的实拍或授权素材。

## 桌面端

1. 在导入页点「试剪 60 秒有声示例」。可播放、拖动时间线或预览三个选段。热度与评分是模拟数据，句内词级时间为估算。
2. 保持默认勾选的第一段，点「离线导出 1 条」。中文界面显示译文字幕，刻意保留“剪集”供校字。也可先点「标题样式」更改主副标题。
3. 从导出结果返回，点「锁剪点改正‘剪集’并导出」。英文界面对应 `editting` → `editing`。两个版本的审片目录各自独立，请只发送需要审核的那个 `review-...` 文件夹。

示例导出固定使用本地字幕、竖屏和居中构图，保留所选标题样式。它会跳过个人设置中的云端处理、发布文案、模型下载、音乐、水印与自动重剪。随包素材不用于训练个人剪辑偏好。

## CLI

See [installation](../install.md) for the versioned release tarball. Installation can require a network connection. The following commands use local media and FFmpeg after installation. Use a fresh output directory each time.

```sh
hotclip demo-export --out first --json
hotclip demo-export --captions-only --clips first/clips.json --out revised --json
hotclip demo-export --full --brand-style promo-highlight-pill --out minute
```

The first command exports a 24.2-second excerpt from 00:16.4 to 00:40.6. The second uses the original cut list and changes **editting** to **editing**. The third exports all 60 seconds. The CLI uses English captions. This practice package tests the export and review workflow. Replace the synthetic source with your own footage for production.

| File or folder | Purpose |
|---|---|
| `first/source/` | Working copy of the video, SRT, spelling correction, selection and integrity manifest. Keep these local with the original receipt. |
| `first/clips.json` | Original cuts, frame count, effective layout and quality report. Contains local metadata. |
| MP4, JPG and SRT beside the receipt | Captioned vertical clip, cover and editable clip-time subtitles |
| `reviewDirectory` in JSON output | Standalone folder containing `review.html`, `review.json` and `media/01.mp4`. Share only this folder. |

Supply `--subtitles path/to/edited-source.srt` on the correction command to use your own source-time edits. To edit the clip-time SRT beside the first MP4, run the regular command below with the actual SRT filename. Keep the original MP4 and receipt intact.

```sh
hotclip clip first/source/hotclip-demo-60s.mp4 --captions-only --clips first/clips.json --subtitles "first/01-The 3-second rule.srt" --subtitle-time clip --out revision-two
hotclip review path/to/review-folder --feedback feedback.json --json
```

The reviewer opens `review.html`, verifies the delivered media when prompted and saves feedback JSON. The verifier checks the delivery ID, media digest and revision. An earlier approval cannot authorize a new delivery. Confirm the reviewer's identity separately. The [15-second browser challenge](https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en) demonstrates this without installing HotClip.

## First-launch checks

```sh
hotclip doctor --out exports
hotclip doctor --windows --out exports --json
```

The doctor runs both media executables, checks for text and subtitle filters, validates the bundled assets against compiled hashes, writes a temporary file in the target directory and encodes one second of the demo. It reads back H.264 frames and AAC audio, checks that text is visible and removes the temporary files. An error exits with status 1. Optional model or AI configuration warnings do not block the demo. When configured, the existing model endpoint check can contact its `/models` route. Only `--download` requests model installation.

`--windows` adds Windows guidance while `platform` identifies the actual host. If installation scripts are disabled, keep that setting and put executable FFmpeg and ffprobe binaries on PATH. On Windows put the folder containing both `.exe` files on the user Path and open a new terminal. For styled captions, use a build with libass and the `subtitles` filter. Missing `drawtext` alone is fine. Install a font covering your script if captions show missing characters. Keep system protections and sandboxing enabled.

## Rebuild the source

The original demo script, motion graphics, synthetic speech and cue sounds in [the MP4 and SRT](../resources/demo/) are dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). No third-party footage, recorded voices or music are used. This dedication applies only to the demo media. The repository code and generator dependencies keep their respective licenses. The dialogue and performance figures are fictional.

From a source checkout with project dependencies installed, prepare the optional eSpeak NG synthesis runtime once. It is a build tool and is absent from the desktop and CLI distributions. The generator uses the checked-in interview script, the existing Source Han Sans SC font and FFmpeg with libass, H.264 and AAC. It needs no network after setup.

```sh
npm install --prefix release/voice --ignore-scripts --no-save --no-audit --no-fund @echogarden/espeak-ng-emscripten@0.3.5
pnpm demo:build
pnpm test:demo
node tools/smoke-offline-demo.mjs
pnpm build
pnpm test:desktop-demo
```

Rebuilding replaces the two generated media files and their manifest. Codec builds can produce different byte streams. Rebuild HotClip after regenerating the pack so its compiled digests match. The desktop test launches Electron with a temporary profile and substitutes a local destination for the native save dialog.
