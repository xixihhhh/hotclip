# 同一套周报版式，换两份素材

在桌面端选择「导入配方」，打开 [weekly-recap.hotclip.json](weekly-recap.hotclip.json)。先核对画幅、字幕、配色和时长，再点「确认导入」。导入只保存到本机，点「选新素材做下一期」或「应用到本期」才会生效。

## 无需模型的本地复跑

从 HotClip v0.40.0 源码根目录运行。首次安装需要网络，演示使用随依赖安装的 FFmpeg 和 ffprobe。

```sh
corepack pnpm@10.34.9 install --frozen-lockfile
corepack pnpm@10.34.9 demo:recipe
```

脚本在 `release/recipe-demo/weekly-recap-*` 新建目录，生成两段不同配色的 35 秒无声测试视频。脚本通过真实 CLI 分别读取 [第一期字幕](weekly-a.srt)、[第二期字幕](weekly-b.srt)、[同一份选段](weekly-cuts.json) 和同一份配方。源素材由 FFmpeg 在本机计算生成，无需客户文件、音乐授权、API 密钥或模型下载。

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

Use `clip_video` with a local `recipe` path. Explicit fields take precedence. Set `previewRecipe` to `true` to inspect settings and missing files. For a local replay, use the following arguments with the paths for your machine. Remove `clipsPath` for model-assisted selection. Supply `musicPath` and `logoPath` only for assets you choose locally.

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
