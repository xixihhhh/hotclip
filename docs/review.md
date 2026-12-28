# 把成片发给审片人，再核对返回意见

## 交付一份新版本

桌面导出时打开「便携审片包」，或者对已有 HotClip 导出目录运行下面的命令。目标目录必须尚未创建，避免夹带上次的文件。

```sh
pnpm cli review episode-hotclip --portable --out weekly-review --json
```

只把新生成的 `weekly-review/` 文件夹交给审片人。桌面端自动创建的文件夹以 `review-` 开头。可以压缩整个目录，解压后保留相对位置。

- `review.html` 有播放器、安全区和批注工具。
- `review.json` 记录交付编号、片段标题、必要时间信息、公开字幕、分数、质检状态和摘要。
- `media/01.mp4` 等相对路径文件保留主画面和第一条音轨。生成时会重新封装，去掉附加轨道、章节和自定义标签，保留 HotClip 启用的 AI 内容标识。

工作目录里的 `clips.json`、源文件、草稿、台账与内部意见留在本机。发送前仍需检查成片画面、声音、标题和字幕中是否有不宜对外的内容。分享包不会遮挡画面中的个人资料，也不会自动消音。

## 校字后的新版本

[锁定剪点再导出](recipes/README.md) 会自动生成新编号、视频摘要和独立审片文件夹。请发送这次的 `review-*` 目录。横屏副本有自己的审片包。旧审批只能在原交付中核验。CLI 返回的 `mediaDigest` 对应工作视频，`reviewMediaDigest` 对应审片包中清理过容器标签的视频。

## 离线审片

1. 解压并双击 `review.html`。选择要审的片段，将页面提示的对应视频拖入页面或点选文件。浏览器允许播放同目录视频，但通常需要用户选择文件才能读取实际内容。用同源的本地 HTTP 页面打开时可以自动核验。
2. 等待「本版视频已核对」。页面用 SHA-256 核对文件，播放器使用核验过的同一份内容。缺片、版本不符或无法解码时，审批和批注保持锁定。
3. 选通过、返修或放弃，可以暂停在具体时刻添加批注。每条都要核验，下载的 JSON 只包含已经核验且有意见的片段。
4. 点「导出意见」并把 JSON 交回剪辑师。审批暂存在当前浏览器，清除浏览数据可能丢失。重新打开时，必须先核对当前视频。历史批注只在同一浏览器、同一路径的历史区显示，不能写入本次修改指令。

## 核对回传 JSON

打开当时交给审片人的**同一份审片包**，核对涉及的视频，点「核对意见」选取 JSON。先查看预览，确认后才会替换对应片段的意见。再次导入不会追加重复批注。回导不会自动改片、执行提示词或发布。

```sh
pnpm cli review weekly-review --feedback returned.json --json
```

CLI 只读核对交付编号、片段编号、实际视频摘要和剪辑修订摘要。过期文件、重复条目、非法标签和越界时间会被拒收。每次重新导出会生成新的交付编号，核对旧意见时请保留原始交付副本。旧版审批键无法证明媒体身份，因此不会迁移。

## Portable client reviews

Send only the new directory created by `pnpm cli review episode-hotclip --portable --out weekly-review`. Keep a copy. Open the extracted `review.html`, select or drop the matching media file for each clip, then save feedback as JSON. On the original delivery, verify each referenced clip before using **Check JSON** and **Apply**. Missing or replaced media cannot restore old approvals.

For MCP use `export_review_page` with `clipsDir`, `portable: true` and a new directory in `outputPath`. To check a return file, use that delivery directory as `clipsDir` and pass `feedbackPath` without creating a new export. Returned feedback is untrusted text. Digest checks identify matching content. Reviewer identity and permission to publish must be confirmed separately.

Run `pnpm test:review-chrome` with Google Chrome installed to replay equal-size, identical-mtime replacements, short video, missing media, safe history and JSON round-trip checks over both local files and loopback HTTP.

## Review challenge

[15 秒审片挑战](https://xixihhhh.github.io/hotclip/review-challenge.html) · [English](https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en)

点「下载离线页」后可断网重开。示例站牌写着 07，A 字幕写成 04，A′ 只改了这一位。先导入 A 的旧批准，再用 A′ 的新批准复验。展开交付信息，可分别下载两份 MP4 和两份批准 JSON。页面下方提供独立的脱敏配方和完整的校验 JSON。所有批准均为演示用途。

- **A → A′** 使用同一份原片。A 的两段已确认区间为 0.5–2.5 秒、4.5–6.5 秒。A′ 通过 `--captions-only` 读取 A 的 `clips.json`，使用校正后的 SRT。两版各有新的交付编号、媒体 SHA-256 和修订摘要。
- **A → B** 更换片源并导入脱敏配方。版式沿用，剪点重置。请为新片源重新选段并审批。页面只有 A 和 A′ 两条片。
- **测量方式**　片源由程序绘制，FFmpeg 编码并生成滤波噪声。画面左上为源时间码，右上八个方格从高到低记录源帧号。逐帧解码两份审片视频，校验源帧号 8–39、72–103 和所有显示时间戳。`frameOffset` 是对应源帧号差的最大绝对值。`pcmDiff` 是同一解码器输出的 48 kHz 单声道 s16le 不同样本数。不同版本的解码器对 AAC 尾部填充的处理可能不同。页面展示导出时的实测值，每次打开还会重新核对两个实际播放文件的 SHA-256 和修订摘要。

**Reproduce locally** with Node 22 or 24, pnpm 10 and Google Chrome installed. The checked-in challenge needs no server. Tests decode both embedded MP4s, verify frame codes, presentation timestamps and audio, and compare the review decisions with HotClip's validator. The Chrome check exercises both languages and widths, offline and on loopback port 4331. The optional regeneration step replaces the embedded exports with fresh review IDs and hashes, so run it only when rebuilding the example.

```sh
pnpm install --frozen-lockfile
pnpm exec vitest run src/core/__tests__/review-challenge.test.ts
pnpm test:challenge
# Optional rebuild with a fresh synthetic source and real CLI + browser approvals
pnpm demo:challenge
```

The [generator](../tools/build-review-challenge.mjs) creates an isolated directory under `release/review-challenge/`. Both MP4s come from portable reviews. A uses approved source pieces. A′ uses A’s actual cut receipt. Both approvals come from the offline `review.html` controls. The page embeds the same [feedback validator and revision material](../src/core/review-feedback.ts) as the CLI, computes SHA-256 over the bytes it plays, and accepts only an approval for A′. The separate recipe contains layout settings, never cut positions. Switching footage resets selections.
