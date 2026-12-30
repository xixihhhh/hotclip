# 四套官方栏目配方

首页「官方配方」和工作台的「下一期栏目配方」都能预览、确认导入并应用。CLI 和 MCP 内置相同的四份文件，可直接使用表里的短名，也可以传入 JSON 文件路径。配方不附带客户资料、文件路径、外部音轨或模型密钥。

| 配方 | 适用素材 | 输出 |
|---|---|---|
| [weekly-recap](weekly-recap.hotclip.json) | 周报，开场、主体、收尾按 5 / 20 / 5 秒规划 | 1080 × 1920，绿色标题条与极简字幕 |
| [podcast-dual-speaker](podcast-dual-speaker.hotclip.json) | 双人对谈，主体位于画面中央。带有两位说话人编号的词表可显示换人标签 | 1080 × 1920，固定居中构图与高对比大字 |
| [gaming-facecam-pip](gaming-facecam-pip.hotclip.json) | 游戏录屏，主播摄像头在左上方 | 1080 × 1920，上方 768 像素显示主播，下方 1152 像素保留游戏全画面 |
| [course-chapter-reel](course-chapter-reel.hotclip.json) | 课程金句。选段的 `title` 是章节名，竖版重点内容请放在画面中央 | 1080 × 1920 和 `横屏/` 内的 1920 × 1080，双版保留安全区内的章节条，横版完整保留课件 |

游戏配方默认摄像头中心在画面宽度的 15%、高度的 18%，取景宽度 22%。可以在桌面端调整，或在本地副本里修改 `settings.cameraRegion` 的 `x`、`y` 和 `width`。播客配方不会猜测左右座位，也不会为识别人声额外转写。使用左右分开的广角双人素材时，先检查竖屏取景是否覆盖说话人。

## 检查后分享

可在 `brand.titleDesign` 填入[四套标题预设的 ID 或完整的 brand-style.v1 对象](../brand-style/README.md)，并启用 `settings.titleCard`。配方脱敏会清除自定义标题文案。要带上文字，请单独分享品牌样式文件。没有自己的素材时，可用[内置有声访谈](../offline-demo.md)验证导出和锁剪点校字。

安装 [v0.43.0 的 CLI](../../install.md) 后可直接使用 `hotclip`。源码目录中也可用 `pnpm cli` 代替。

```sh
hotclip list-recipes
hotclip inspect-recipe course-chapter-reel
hotclip inspect-recipe private.json --json
hotclip sanitize-recipe private.json --out public.hotclip.json
hotclip inspect-recipe public.hotclip.json
```

输入可以是第 1 版配方、桌面端保存的单份本地配方或包含版式设置的偏好对象，最大 256 KB。检查结果分成保留、移除、替换三组，不显示私有值。无法识别的字段名也可能包含隐私，统一写成 `[other]`。音乐文件名替换为 `true`，水印仅保留角落和透明度。除内置标题外，自定义名称均替换为 `HotClip style`。只分享新生成的 JSON。省略 `--out` 时可用标准输出保存，字段表写入标准错误。已有文件不会被覆盖。

## 仅校字幕，沿用上一次剪辑

在当前桌面会话中回到工作台，修改逐句稿，或在「全部选项 → 字幕」打开「仅校字幕，锁定剪点」后导入原片字幕。已经导出的选段复用这次会话记录的实际剪点，未导出的选段以当前选中的区间为准。换源或重新检测会清空旧剪点。重新打开项目后要精确复用上次的自动跳剪，可在 CLI 中指定原导出目录的 `clips.json`。

```sh
hotclip clip episode.mp4 --recipe podcast-dual-speaker \
  --clips selected.json --subtitles original.srt --out first
hotclip clip episode.mp4 --captions-only --clips first/clips.json \
  --subtitles corrected.srt --out corrected
hotclip clip episode.mp4 --captions-only --clips first/clips.json \
  --subtitles words.json --out corrected-words
```

`selected.json` 的格式见 [选段示例](weekly-cuts.json)。校字时也可以直接传入已确认的选段数组，此时数组内的起止时间和可选的 `pieces` 为最终剪点。要保留跳剪、前置片头和已采纳的质检裁边，请使用实际导出的 `clips.json`。清单只在本机使用。旧版本只记录删减总量时，无法还原隐藏剪点，程序会要求提供准确选段。原版使用了音乐或 Logo 时，重新指定原配方和本机文件。

默认导入原片时间上的 UTF-8 SRT、WebVTT 或带时间的 JSON 词表，文件最多 5 MB。JSON 支持按时间排序的词数组、`{"words": [...]}` 或 `transcribe --json` 的 `segments`。改整句时保留原 `words`，只改 `text`，未变的词沿用原时间。例子中两词之间的 2.4 秒停顿会保留。

```json
{
  "segments": [{
    "startSec": 1, "endSec": 4.75, "text": "New BrandX",
    "words": [
      { "text": "New", "startSec": 1, "endSec": 1.5, "speaker": 0 },
      { "text": "Brand", "startSec": 3.9, "endSec": 4.75, "speaker": 1 }
    ]
  }]
}
```

如果修改的是导出视频旁、从零计时的 SRT，请用只包含一条切片的清单。保留原文件名和位置时会自动匹配。复制或改名后指定 `--subtitle-time clip`，原片时间可显式指定 `--subtitle-time source`。

```sh
hotclip clip episode.mp4 --captions-only --clips first/clips.json \
  --subtitles edited-sidecar.srt --subtitle-time clip --out corrected-review --json
```

整个校字流程跳过转写、模型选段、镜头吸附、重新对齐、去语气词和新的裁边。新交付有独立的 `deliveryId` 和实际媒体 SHA-256。只发本次的 `reviewDirectory`，上一版审批不能导入新版。[如何回收审片意见](../review.md)

## 同一套周报版式，换两份素材

在桌面端选择「导入配方」，打开 [weekly-recap.hotclip.json](weekly-recap.hotclip.json)。先核对画幅、字幕、配色和时长，再点「确认导入」。导入只保存到本机，点「选新素材做下一期」或「应用到本期」才会生效。

## 无需模型的本地复跑

从 HotClip v0.43.0 源码根目录运行。首次安装需要网络，演示使用随依赖安装的 FFmpeg 和 ffprobe。

```sh
corepack pnpm@10.34.9 install --frozen-lockfile
corepack pnpm@10.34.9 demo:recipe
corepack pnpm@10.34.9 test:recipes
```

`test:recipes` 运行四套配方的真实解码、字幕锁剪点和脱敏回归。`demo:recipe` 在 `release/recipe-demo/weekly-recap-*` 新建目录，生成两段不同配色的 35 秒无声测试视频。脚本通过真实 CLI 分别读取 [第一期字幕](weekly-a.srt)、[第二期字幕](weekly-b.srt)、[同一份选段](weekly-cuts.json) 和同一份配方。源素材由 FFmpeg 在本机计算生成，无需客户文件、音乐授权、API 密钥或模型下载。

| 检查项 | 第一期 | 第二期 |
|---|---|---|
| 源文件 | `a.mp4` | `b.mp4` |
| 固定选段 | 2–32 秒 | 2–32 秒 |
| 开场字幕 | The tide is turning. | The sun is rising. |
| 出片 | `a-output/01-Weekly recap.mp4` | `b-output/01-Weekly recap.mp4` |
| 预期 | 1080 × 1920，30 秒 ± 0.1 秒 | 1080 × 1920，30 秒 ± 0.1 秒 |

脚本检查画幅、时长、字幕样式与两期字幕内容，最后打印两份[便携审片目录](../review.md)。编码器和字体可能随系统变化，不要求不同机器输出相同的文件摘要。

## 换成自己的素材

先预览实际生效的字段。预览不读取视频，也不发模型请求。

```sh
pnpm cli clip --recipe docs/recipes/weekly-recap.hotclip.json --preview-recipe
```

有校对好的字幕和选段时，可按下面的方式复跑。选段文件是由 `startSec`、`endSec`、可选 `title` 构成的数组，每项对应一段连续的原片时间。这个例子要求视频至少 32 秒。关闭跳剪可避免自动裁掉停顿。

```sh
pnpm cli clip episode.mp4 --recipe docs/recipes/weekly-recap.hotclip.json \
  --clips docs/recipes/weekly-cuts.json --subtitles episode.srt \
  --no-jump-cut --out this-week
```

希望自行寻找高光时，去掉 `--clips`，按 [安装说明](../../install.md) 配置本地模型或自选服务。5 / 20 / 5 秒是选段目标，不能保证每份素材都恰好满足。显式参数优先，例如 `--max-clips 1`、`--no-vertical`、`--caption-style keyword`。

```sh
pnpm cli clip episode.mp4 --recipe docs/recipes/weekly-recap.hotclip.json --max-clips 1
```

## 分享与素材绑定

「导出分享配方」只保存结构、画幅、字幕、颜色、标题样式、镜头节奏和必要的素材槽位。配方的私有名称、商品、敏感词、判断文本、频道、路径、文件名和付费服务偏好留在原机器。导入旧版文件时也会过滤这些字段。当前机器的云端设置仍由使用者管理。

有音乐或水印槽位时，分别选择自己的文件。CLI 使用 `--music track.wav --logo mark.png`。音乐必须有音轨，水印使用 PNG、JPEG 或 WebP。缺少的文件会逐项提示。动态网页字幕依赖桌面渲染器，命令行配方会给出提示并使用关键词字幕。如需与桌面演示一致，可选 `minimal`。

## MCP and CLI replay

The four files above are embedded in the app and release tarball. Use `inspect_recipe` with `recipePath` to see field names, then `sanitize_recipe` with the same input and an optional new `outputPath`. The returned JSON is the shareable recipe. Each tool also accepts `recipe` as an alias for `recipePath`.

For corrections, call `clip_video` with `captionsOnly: true`, `videoPath`, the previous `clipsPath`, an updated `subtitlePath` and a fresh `outDir`. Use source timing by default or `subtitleTime: "clip"` for a single rendered clip’s sidecar. Check the new `reviewDirectory` and request fresh approval. No transcription or LLM is required.

Use `clip_video` with a local `recipe` path or built-in ID. Explicit fields take precedence. Set `previewRecipe` to `true` to inspect settings and missing files. For a local replay, use the following arguments with the paths for your machine. Remove `clipsPath` for model-assisted selection. Supply `musicPath` and `logoPath` only for assets you choose locally.

```json
{
  "videoPath": "/work/a.mp4",
  "recipe": "/work/hotclip/docs/recipes/weekly-recap.hotclip.json",
  "clipsPath": "/work/hotclip/docs/recipes/weekly-cuts.json",
  "subtitlePath": "/work/hotclip/docs/recipes/weekly-a.srt",
  "jumpCut": false,
  "outDir": "/work/a-output"
}
```

Run `pnpm demo:recipe` from the repository root for a two-input, no-model check. Both generated 35-second sources should produce one 30-second vertical clip per episode. Each output has its own captions and review directory.
