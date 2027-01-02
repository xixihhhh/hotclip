<!-- Open AI Video Suite · HotClip -->
> For AI Agents: read [install.md](install.md)

<div align="center">

**Open AI Video Suite**：[Hub](https://xixihhhh.github.io/) · **HotClip (切片)** · [Dramake (短剧导演)](https://github.com/xixihhhh/ai-short-drama-skill) · [ClipForge (带货工厂)](https://github.com/xixihhhh/clipforge)

<a href="https://xixihhhh.github.io/hotclip/review-challenge.html">
  <img src="docs/media/review-zh.jpg" alt="实测旧批准不能用于校字后的新版" width="100%">
</a>

# HotClip · 本地视频切片、多机位播客演播室与锁剪点审片

**[浏览器零上传体验多机位工作台](https://xixihhhh.github.io/hotclip/zh/multicam-studio.html)** · [15 秒免安装审片挑战](https://xixihhhh.github.io/hotclip/review-challenge.html) · [试剪有声示例](docs/offline-demo.md) · [本地 CLI 与源码构建](install.md) · [桌面包与签名说明](#下载安装)

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md)

[官网](https://xixihhhh.github.io/hotclip/) | [Agent 安装](install.md) | [隐私边界](PRIVACY.md) | [安全政策](SECURITY.md) | [社区讨论](https://github.com/xixihhhh/hotclip/discussions)

<p>
  <a href="https://github.com/xixihhhh/hotclip/releases/latest"><img src="https://img.shields.io/github/v/release/xixihhhh/hotclip?label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC&color=ff5722" alt="最新版本"></a>
  <a href="https://github.com/xixihhhh/hotclip/releases"><img src="https://img.shields.io/github/downloads/xixihhhh/hotclip/total?label=%E4%B8%8B%E8%BD%BD%E9%87%8F&color=ff9800" alt="下载量"></a>
  <a href="skills.sh.json"><img src="https://img.shields.io/badge/skills.sh-hotclip-111827?logo=sparkles&logoColor=ff7043" alt="skills.sh"></a>
  <img src="https://img.shields.io/badge/%E5%B9%B3%E5%8F%B0-Windows%20%7C%20macOS%20%7C%20Linux-blue" alt="平台">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/xixihhhh/hotclip?label=%E5%BC%80%E6%BA%90%E5%8D%8F%E8%AE%AE" alt="License"></a>
  <a href="https://github.com/xixihhhh/hotclip/stargazers"><img src="https://img.shields.io/github/stars/xixihhhh/hotclip?style=social" alt="GitHub stars"></a>
</p>

**多机位 GCC-PHAT 声波自动同步与自动导播 · 文稿删词联动剪辑 · 十路证据找爆点 · 双语光学断行与广播级 EBU R128 母带 · 零克隆 20 工具 MCP**

本地优先 · 无水印 · 无积分制 · 不限时长 · 无需注册

<p>
  <a href="docs/media/clip-1.mp4">
    <img src="docs/media/clip-1-preview.gif" width="260" alt="HotClip 自动生成的 9:16 竖屏切片与动态逐字字幕预览（点击观看原片 MP4）">
  </a>
</p>
<sub><b>真实 9:16 成片直出预览</b> —— 自动竖屏取景 + 关键词高亮动态字幕 · <a href="docs/media/clip-1.mp4">▶ 点击观看原 MP4</a></sub>

</div>

## ⚡ 一眼看懂：为什么创作者与 AI Agent 选择 HotClip

| 维度 | **HotClip（AGPL-3.0）** | OpusClip / Klap / Vizard | 剪映 / CapCut 智能切片 | 其他开源（`autoclip` / `FunClip`） |
|---|---|---|---|---|
| **价格与限制** | **永久免费开源** · 无水印 · 无积分 · 不限时长 | $15–29+/月，按源分钟扣积分，[OpusClip Pro 未用额度可结转两个月](https://www.opus.pro/pricing)，免费档带水印 | 核心智能切片与字幕进会员 | 免费开源 |
| **隐私边界** | [可离线剪辑，云端功能按需启用](PRIVACY.md) | 必须上传云端 | 云端处理为主 | 本地 / 自部署 |
| **多模态与拼接** | **十路证据链**（ASR + 全球聊天 + B站/抖音显式弹幕导入与偏移 + YouTube 回放热区）+ **跨时段多片段拼接** | 黑盒打分，以连续区间为主 | 仅连续区间 | 主要依赖文本逐字稿 |
| **后期与 Agent 接力** | **多机位 CutStudio / CutBridge · 剪映草稿 · FCPXML v1.10 · CMX3600 EDL · 离线 `review.html` · `shot-manifest.json` v1.0 · 20 工具 MCP** | 付费档有限 XML | 封闭生态 | 仅 MP4 / SRT |

```
┌─────────────────────────────────────────────────────────────────────────┐
│            Open AI Video Suite · 统一清单契约 shot-manifest.json         │
└─────────────────────────────────────────────────────────────────────────┘
        │                            │                            │
        ▼                            ▼                            ▼
┌────────────────────┐      ┌─────────────────────┐      ┌────────────────────┐
│     HotClip        │ ───► │  Dramake            │ ───► │     ClipForge      │
│  导入 · 切片       │      │  导演 · 规划 · 质检 │      │  生成 · 克隆       │
│  十路证据 · 回流   │ ◄─── │  剧本与分镜编排     │ ◄─── │  批量变体出片      │
└────────────────────┘      └─────────────────────┘      └────────────────────┘
```

> **[Hub](https://xixihhhh.github.io/)** · **HotClip (切片)** · **[Dramake (短剧导演)](https://github.com/xixihhhh/ai-short-drama-skill)** · **[ClipForge (带货工厂)](https://github.com/xixihhhh/clipforge)** —— 全部通过标准 `shot-manifest.json` v1.0（`tracks[].kind`）无缝互通。

### 零上传在线试玩 & 统一制片生态

无需上传素材、无需 API Key，浏览器直接体验整套 Open AI Video Suite：

| 在线实验室 / 生态总台 | 零上传即刻体验 |
|---|---|
| **[HotClip 多机位演播室](https://xixihhhh.github.io/hotclip/zh/multicam-studio.html)** | 零上传开源本地 Descript：GCC-PHAT 三机位声波同步、红框 Tally 自动导播与点词即删三路联动重排 |
| **[CutStudio](https://xixihhhh.github.io/cutstudio/)** | 统一 AI 制片总台，一键串联切片、短剧导演、带货工厂与非编工具 |
| **[BeatDeck](https://xixihhhh.github.io/beatdeck/)** | 无代码卡点动态视频引擎，浏览器直出踩点视觉成片 |
| **[CutBridge Inspector](https://xixihhhh.github.io/cutbridge/inspector.html)** | 零上传时间线诊断台（OTIO / FCPXML / Premiere / 剪映工程体检） |
| **[MCPTape SkillGate](https://xixihhhh.github.io/mcptape/skill-audit.html)** | Skill / MCP 安全与工具 `annotations` 浏览器审计台 |
| **[ClipForge 交互画廊](https://xixihhhh.github.io/clipforge/gallery.html)** | 10 款带货动效贴片卡与多平台安全区在线交互实验室 |
| **[Dramake 动态分镜 & 连续性实验室](https://xixihhhh.github.io/ai-short-drama-skill/animatic-lab.html?lang=zh)** | 在线播放与导出离线故事板 · [15 秒连续性穿帮挑战](https://xixihhhh.github.io/ai-short-drama-skill/continuity-lab.html?lang=zh) |

## ✨ v0.44.0 更新亮点

**[开源本地 Descript：多机位 GCC-PHAT 声波自动同步 + 活跃发言人自动导播 + 文稿删词联动剪辑工作台（20 个 MCP 工具）](docs/releases/v0.44.0.md)**。
- **纯 TypeScript 频域多机位声波自动同步（`src/shared/multicam-sync.ts`、`src/core/multicam-sync.ts`）**：零新增运行时依赖实现 Radix-2 FFT + GCC-PHAT，经 FFmpeg `execFile`（`shell: false`）提取 2–6 路单声道 8kHz PCM，精确恢复正负毫秒级偏移（实测偏置三机位 MP4 `CAM_B: +420ms` / `WIDE: -180ms` 误差 `0.00ms`）。
- **活跃发言人自动导播（`src/shared/multicam-director.ts`）**：支持 `120ms` J-Cut 预切、抢话（`both_speaking`）自动切全景 `WIDE`、`minShotMs = 2200ms` 防闪烁锁与 `maxContinuousShotMs = 14000ms` 长镜头反应切镜，每段显式标注切镜理由。
- **文稿删词联动波纹剪辑 + 真 FFmpeg 切机渲染与无损多轨导出（`src/shared/multicam-edit.ts`、`src/shared/multicam-render.ts`、`src/core/multicam-render.ts`）**：点删任意词或口头禅（`um`/`uh`/`like`/`嗯`/`啊`/`那个`）即同步重排全部机位入出点与双语字幕、补 `25ms` `acrossfade` 音频微淡化防爆音，真 FFmpeg 渲染 `ffprobe` 校验 MP4，并导出零路径泄漏的 `cutbridge.timeline-patch.v1` 与 `cutstudio.project.v1`（完整保留 `V1`/`V2`/`V3` + `A1`）。
- **CLI（`hotclip multicam sync|direct|render|demo`）、20 个标准注解 MCP 工具与零上传在线工作台**：新增 `sync_multicam_angles`、`plan_multicam_director_cut`、`export_multicam_timeline`（全部 20 工具完整 4-boolean `annotations`），并上线零上传中英双语 [多机位演播室试玩台](https://xixihhhh.github.io/hotclip/zh/multicam-studio.html)（[English](https://xixihhhh.github.io/hotclip/multicam-studio.html)）。

### v0.43.4

**[一键导出 BeatDeck 卡点动效配方：CLI + 第 17 个 MCP 工具](docs/releases/v0.43.4.md)**。新增纯函数导出模块 `src/shared/beatdeck-export.ts`、CLI 命令 `hotclip export-beatdeck` 与第 17 个标准注解 MCP 工具 `export_beatdeck_recipe`（`readOnlyHint: true`、`destructiveHint: false`、`idempotentHint: true`、`openWorldHint: false`），将 HotClip 逐词时间戳字幕（`transcript.json` / `edit.json`，自动过滤划删词）与高光区间确定性转换为标准 `beatdeck.recipe.v1` JSON，自动切分 `kinetic-captions` / `podcast-audiogram` 多场景、设置节拍转场与双语字幕词卡，支持 `16:9` / `9:16` / `1:1` 与 `--template` 参数且零本机绝对路径泄漏；持续保持 `oxlint` `0/0`、`"packageManager": "pnpm@10.34.9"` 与全部 19 条 `pnpm.overrides` 完整。

### v0.43.3

**[官方插件目录就绪：MCP 全量标准 `annotations`、512×512 品牌图标与生态互导](docs/releases/v0.43.3.md)**。为全部 16 个 `hotclip-mcp` 工具补齐标准 MCP `annotations`（唯一 `title` + `readOnlyHint` / `destructiveHint` / `idempotentHint` / `openWorldHint`）并配套单测与打包冒烟强制断言；新增极简几何 512×512 PNG 图标 `.claude-plugin/icon.png` 并同步声明到全部 4 份插件清单、清理 `.claude-plugin/marketplace.json` 中未知 `metadata` 字段，实跑 `claude plugin validate --strict .` 零警告通过且消除 `ICON_MISSING`；持续保持 `oxlint` `0/0`、`"packageManager": "pnpm@10.34.9"` 与全部 19 条 `pnpm.overrides` 完整。

### v0.43.2

**[安全加固：彻底修复 IPv6 / IPv4-mapped SSRF 绕过漏洞](docs/releases/v0.43.2.md)**。针对 Node.js WHATWG URL 将 `http://[::ffff:127.0.0.1]/` 规范化为十六进制 `::ffff:7f00:1` 导致的校验绕过，在 `src/core/url-import.ts` 以零外部依赖实现 `parseIpv6Groups()`、`unwrapIpv4MappedIp()` 与完整 `isPrivateIpv6()`，并对 Podcast RSS 与 Atlas 媒体下载的 HTTP 重定向跳点逐跳复核。全面拦截展开 `::`/`::1`、完整 `fe80::/10`/`fec0::/10`/`fc00::/7`/`ff00::/8`、zone-scoped 及非法 IPv6、尾随点号本地域名以及 6 类过渡前缀（`::ffff:0:0/96`、`::/96`、`::ffff:0:0:0/96`、`64:ff9b::/96`、`64:ff9b:1::/48`、`2002::/16`）嵌入的私有/回环/云元数据 IPv4，同时保持公网 IPv6 与公网嵌入 IPv4 正常放行。诚挚致谢社区贡献者 `@KartikSgh` 在兄弟项目 [ClipForge](https://github.com/xixihhhh/clipforge) 中发现的同类规范化问题。

### v0.43.1

**[LLM 默认预设刷新与 `packageManager` 统一锁定](docs/releases/v0.43.1.md)**。将硅基流动（SiliconFlow）预设从已过时的 `deepseek-ai/DeepSeek-V3` 升级至 `deepseek-ai/DeepSeek-V4-Flash` 并补齐精确命中旧默认时的平滑迁移（不覆盖用户自定义选型）；同步扩展小模型重排门控与 CLI/MCP 示例；在根 `package.json` 固定 `"packageManager": "pnpm@10.34.9"` 并消除 GitHub Actions 中 `pnpm/action-setup` 的双版本冲突，持续保持 19 条 `pnpm.overrides` 完整、0 lint 警告与 0 安全漏洞。

### v0.43.0

**[双语字幕光学断行校对引擎与广播级 EBU R128 响度母带](docs/releases/v0.43.0.md)**。零外部 API 对齐主副字幕（JSON / SRT / WebVTT），内置中英混排光学断行（禁首标点绝不落行首、左引号/左括号绝不挂行尾、避孤字、双行平衡）、分语言 CPS 过快热力提醒与独立双样式 ASS / SRT / WebVTT 导出；支持真两遍 FFmpeg EBU R128 响度母带（`youtube` -14 / `bilibili` & `podcast` -16 / `broadcast` -23 LUFS）与 `sidechaincompress` 人声包络 BGM 自动避让，全面接入桌面导出面板、CLI（`hotclip bilingual` / `hotclip master`）与 16 工具 MCP（`format_bilingual_subtitles` / `master_audio_track`），同时清零全部 33 条 lint 警告并升级 `tar` 保持 19 条 `pnpm.overrides` 0 漏洞。

### v0.42.1

**[改完字幕可以再次导入](docs/releases/v0.42.1.md)**。两个词在第 0.5 秒相接时，补上的“新词”会留在第 0.5 秒，原词的时间和说话人编号保持不变。要保留逐词信息就用带时间的 JSON，按句改字可以用 SRT。锁定剪点导出时，片头和片尾补的字也会保留。

### v0.42.0

**[零密钥试剪有声示例](docs/offline-demo.md)**。桌面和 CLI 内置 60 秒双人合成访谈，有源时间码、提示音、停顿和一处字幕错字。运行 `hotclip demo-export --out first`，再运行 `hotclip demo-export --captions-only --clips first/clips.json --out revised`，即可得到剪点一致的两版 1080×1920 有声字幕竖片和各自的审片包。加 `--full` 可导出完整一分钟。正式创作请换自己的实拍素材。

**[与 ClipForge 共享品牌标题](docs/brand-style/README.md)**。钩子横幅、杂志下三分之一条、播客双人标签、要点胶囊均可编辑，支持独立导入导出 `.brand-style.json` 或通过配方复用。运行 `hotclip doctor --windows --json` 可检查工具、实际字幕渲染、示例完整性、输出目录与 1 秒试编码。

打开[15 秒免安装审片挑战](https://xixihhhh.github.io/hotclip/review-challenge.html)，把旧批准交给只改了一个数字的新片。页面下载后可离线复验。

从[每周回顾、双人播客、游戏分屏和课程横竖双版](docs/recipes/README.md)中选择配方。分享前用 `inspect-recipe` 检查，再用 `sanitize-recipe` 生成脱敏 JSON。改错字时打开「仅校字幕，锁定剪点」，或运行 `clip --captions-only`，保留原剪点与停顿，自动生成新的审片包。[审片与回导](docs/review.md) · [发布说明](docs/releases/v0.44.0.md)

### v0.39.0

- **单 `<video>` + `<canvas>` 统一预览架构**：彻底移除非分屏模式下第二个 `<video>` 的重复拉流与解码路径，由统一 `<canvas>` 管线（`src/shared/preview-crop.ts`）实时渲染 9:16 竖屏取景，长录播预览 CPU 与内存占用显著下降。
- **B站 URL 一键自动拉弹幕（Discussion #33）**：粘贴 `bilibili.com` / `b23.tv` 链接导入时自动拉取 `.danmaku.xml` 弹幕轨并同步落盘标准同名 `.xml`，自动点亮时间轴粉色弹幕热度曲线并接入 AI 找爆点，桌面端与 MCP `ingest_url` 默认开启。
- **桌面端接通草稿优先 Publish Bridge（硬锁定 `draft: true`）**：设置页与导出页全面接通 **Webhook**、**`social-auto-upload`** 与 **Postiz** 连通性检测及一键推送草稿（支持 `bilibili` / `douyin` / `youtube` / `tiktok` 等），IPC 层硬锁定仅建草稿，账号凭据留在用户本地上传工具内。
- **桌面端接通 Creator Profiles（创作者风格档案）**：支持在设置页创建与管理频道档案，在工作台一键切换当前档案，自动将频道口头禅、常驻嘉宾/实体与钩子偏好注入爆点检测提示词及导出关键词字幕强调。
- **包管理器分发、5 国语言文档与每周安全扫描 CI**：新增 **Homebrew Cask**（`brew install --cask xixihhhh/tap/hotclip`）与 **Scoop**（`scoop install hotclip`）一行安装、首屏 9:16 循环预览动图、**5 国语言 README**（英/简中/日/韩/西）、升级 `zustand@5.1.1` / `vite@8.4.5` 并上线每周生产依赖安全审计 CI（0 Critical / 0 High / 0 生产告警）。

> 完整更新细节见 [v0.39.0 发布说明](docs/releases/v0.39.0.md)（上一版详情见 [v0.38.1 发布说明](docs/releases/v0.38.1.md)）。

## 工作台与成片效果

<p align="center">
  <img src="docs/media/workspace-v0.35.2.webp" width="900" alt="HotClip 专业剪辑工作台：源监视器、输出取景、胶片时间线、运动曲线与检查器一屏工作">
</p>
<p align="center"><sub><b>专业剪辑工作台</b> —— 源监视器、9:16 实时取景、胶片时间线与弹幕/响度/运动曲线、候选检查器与栏目配方一屏协同。</sub></p>

| 成片样例 | 风格与场景 | 预览文件 |
|---|---|---|
| **样例 1 — 直播高能爆发** | 竖屏 9:16 智能取景 + 关键词高亮动态字幕 + 爆款分 95 | [▶ 查看 `clip-1.mp4`](docs/media/clip-1.mp4) |
| **样例 2 — 播客 / 口播金句** | 舒适锁定构图 + 逐字同步字幕 + 语音感知气口跳剪 | [▶ 查看 `clip-2.mp4`](docs/media/clip-2.mp4) |
| **样例 3 — 带货讲解 / 产品演示** | 商品转化逻辑选段 + 顶部标题贴片 + -14 LUFS 响度归一 | [▶ 查看 `clip-3.mp4`](docs/media/clip-3.mp4) |

> 想在浏览器里直接页内循环播放这三条竖屏成片？打开 [HotClip 官网演示页](https://xixihhhh.github.io/hotclip/) 即可在线观看。

## 为什么选 HotClip

- **真免费，不是试用**：开源 AGPL-3.0，无水印、无积分制、不限时长、无需注册——本地剪辑无需购买处理分钟数。
- **可离线剪辑**。本地素材、现成 SRT 和手动或配方选段足以导出 MP4。云端转写、视觉分析和文本处理各自发送的数据不同，见[隐私说明](PRIVACY.md)。
- **AI 每一刀都有理由**：爆款分 + 开场钩子 + 推荐理由 + 四维盲评，切点反向对齐到逐字时间轴；字幕时间来源与需复核区间透明可查，AI 不猜时间戳。
- **自动切点先听人声**：不到 1MB 的本地语音活动检测（VAD）给逐字时间加一道独立证据，词间轻声与尾音不被误删，异常证据自动回退原切点。
- **弹幕与直播聊天直接进爆点判断**：自动识别并转换 Twitch、YouTube、Kick、B站录播姬（`.xml`）与抖音录制（`.jsonl`）聊天记录——礼物/SC/点赞高权重计分、单人刷屏封顶。
- **切完能直接发，也能进专业软件接力**：一次产出竖屏成片、12 套动效字幕、封面、文案、分平台发布包、离线手机框 **`review.html`**、可编辑**剪映/CapCut 草稿**、**FCPXML v1.10**、**CMX3600 EDL** 及 **`shot-manifest.json`**。
- **发出去还会越切越准**：每条成片带稳定内容 ID，导入平台真实播放/互动 CSV 或 JSON（或接入默认仅建草稿的 Postiz / `social-auto-upload` 桥接）后，自动运行本地 A/B 实验并把高/低表现规律回流下一轮选段。
- **睡觉也在出片**：7×24 录播监听、持久任务队列、Headless CLI 与零克隆 16 工具 MCP，让创作者与 AI Agent 一句话完成交付。

## 直播切片怎么做？三步出片

1. **导入**：拖入本地播客、直播回放、课程或 Vlog（`MP4 / MKV / MOV / FLV / TS` 及纯音频），或直接粘贴 **YouTube / Twitch / Kick / B站 / 抖音 / 播客 RSS** 地址。**60 秒工作台示例**可直接播放并离线导出，练习后点「导入自己的素材」开始正式剪片。
2. **AI 找爆点**：本地逐字转写（或直接导入已有 SRT / WebVTT）+ 十路多模态证据 → AI 选出连续段或**跨时段多片段拼接**的高光候选，每条附**爆款分、开场钩子和推荐理由**，切点精确到词（支持文本划删剪辑），并带完整撤销/重做审阅。
3. **一键出片**：导出竖屏 9:16（及可选横屏）成片——舒适取景、竖屏直播直通或多机位播客自动切镜、动态逐字或 12 套硬件加速动效字幕、HDR 安全转 SDR BT.709、-14 LUFS 响度归一、智能封面、发布文案、离线手机框 `review.html`、平台发布包，以及可选的剪映草稿 / FCPXML v1.10 / EDL / `shot-manifest.json`。

## 界面预览

<p align="center">
  <img src="docs/screenshots/04-highlights.png" width="840" alt="专业工作台：预览 + 信号时间轴 + 候选列表 + 详情栏一屏工作">
</p>
<p align="center"><sub><b>信号驱动的爆点审阅台</b> —— 弹幕、响度与运动曲线直接画在时间轴上，「为什么选这段」一眼可见；四维分项打分与逐字切点支持随时微调或否决。</sub></p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/01-import.png" alt="导入长视频与链接"><br/><sub>① <b>导入</b> 本地视频、全球平台链接、直播回放或播客 RSS。链接和 RSS 导入需要联网</sub></td>
    <td width="50%"><img src="docs/screenshots/02-engines.png" alt="选择转写引擎"><br/><sub>② <b>选转写引擎</b> —— 三档 CPU 友好本地引擎（SenseVoice / Paraformer / FireRedASR2）+ 可选 Qwen3-ASR 或自带 Key 云端档</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/03-transcript.png" alt="逐字转写工作台"><br/><sub>③ <b>逐句稿工作台</b> —— 带时间戳即点即改、S1/S2 说话人筛选、相近台词与画面统一搜索、一键导出完整 SRT</sub></td>
    <td width="50%"><img src="docs/screenshots/05-export.png" alt="一键出片"><br/><sub>④ <b>一键出片</b> —— 复用 <code>.hotclip.json</code> 栏目配方，竖屏成片直接发，附封面、发布包与 <code>clips.json</code> 处理回执</sub></td>
  </tr>
</table>

> 以上均为真实运行界面截图。**觉得好用就点个 ⭐——每颗星都是让更多人告别按分钟扣积分的一票，Star + Watch 第一时间收到新版本通知。**

## 下载安装

[15 秒免安装审片挑战](https://xixihhhh.github.io/hotclip/review-challenge.html) · [本地 CLI 与源码构建](install.md)

**[桌面包下载](https://github.com/xixihhhh/hotclip/releases/latest)**。如系统拦截，请停止安装，保留系统安全保护，改用上面的浏览器示例或本地构建。

| 平台 | 文件 | 说明 |
|---|---|---|
| Windows 安装版 | `HotClip-x.y.z-win-x64.exe` | 未做 Authenticode 签名，SmartScreen 可能拦截 |
| Windows 便携版 | `HotClip-x.y.z-win-x64.zip` | 内含的应用未做 Authenticode 签名 |
| macOS 13+ | `HotClip-x.y.z-mac-arm64.dmg` | 仅 Apple Silicon arm64，临时签名，未做 Apple 公证。[校验说明](docs/macos-install.md) |
| Linux 实验版 | `HotClip-x.y.z-linux-x86_64.AppImage` | Ubuntu CI 构建和测试、解包检查，未验证 Linux 桌面首启。请保留沙箱 |

### 包管理器（Homebrew / Scoop）

```bash
# macOS（Homebrew）
brew install --cask xixihhhh/tap/hotclip

# Windows（Scoop）
scoop bucket add xixihhhh https://github.com/xixihhhh/scoop-bucket && scoop install hotclip
```

> 包管理器不会改变签名或公证状态。首次使用本地转写需下载模型，已有字幕可以直接导入。

## 🤖 AI Agent 快速接入（零克隆 MCP）

无需克隆仓库，直接通过 **16 工具本地 MCP Server** 接入 Claude Code、Claude Desktop、Cursor 或任意 MCP 客户端：

```bash
# Claude Code 一行注册（直接拉取 GitHub Release 压缩包）
claude mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz

# OpenAI Codex CLI 一行注册
codex mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz

# 或直接通过 stdio 启动
npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz
```

也可直接写入 MCP 客户端配置（`claude_desktop_config.json` / `.mcp.json` 等）：

```json
{
  "mcpServers": {
    "hotclip": {
      "command": "npx",
      "args": ["-y", "https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz"],
      "env": {
        "HOTCLIP_LLM_BASE_URL": "http://localhost:11434/v1",
        "HOTCLIP_LLM_MODEL": "qwen3:8b"
      }
    }
  }
}
```

- **插件与技能生态**：仓库同步提供 **`plugin.json`**（通用插件含 `extensions["com.openai"]`）、**`.agents/plugins`**（Codex 插件市场）、**`.codex-plugin`**、**`.claude-plugin`**、**`.cursor-plugin`**、**`.clawhub`**、**`skills.sh.json`**、**`packages/hotclip-mcp/server.json`**（官方 MCP Registry）与 **`install.md`**，并保留 `skills/hotclip/SKILL.md`。
- **16 工具完整能力**：`ingest_url`、`transcribe_video`、`search_evidence`、`detect_highlights`、`clip_video`、`stitch_segments`、`export_jianying`、`export_shot_manifest`、`score_deformation`、`ingest_feedback`、`export_fcpxml`、`export_review_page`、`inspect_recipe`、`sanitize_recipe`、`format_bilingual_subtitles` 与 `master_audio_track`。

## 竞品对比与 HotClip 的五大护城河

商业切片 SaaS 通常按**源视频分钟扣积分**（一期 2 小时播客就烧光月度额度）、**强制上传云端**且打分黑盒；与此同时，开源生态也在快速演进（例如 `autoclip` 现已提供 Tauri 桌面端，`FunClip` 提供 CLI / Gradio）。以下是截至 2026-12 的客观对比：

| 维度 | **HotClip** | OpusClip / Klap / Vizard 等 SaaS | 剪映 / CapCut 智能切片 | 开源切片工具（`autoclip` / `FunClip`） |
|---|---|---|---|---|
| **价格与限制** | **免费开源（AGPL-3.0）** · 无积分、无水印、不限时长 | $15–29+/月，按源分钟扣积分，结转期限取决于套餐，免费档有水印 | 核心智能切片与自动字幕进会员 / Pro | 免费开源 |
| **产品形态** | **桌面端（Win/macOS/Linux）** + CLI + 零克隆 16 工具 MCP | 网页 SaaS | 桌面 / 移动 / 网页 | `autoclip`：Tauri 桌面端；`FunClip`：CLI / Gradio |
| **素材隐私** | [可离线剪辑，云端功能按需启用](PRIVACY.md) | 必须上传云端 | 云端处理为主 | 本地 / 自部署 |
| **1. 非连续多片段拼接** | **支持** — 把相隔十几分钟的铺垫与反转/痛点→实测→价格拼成一条 | 极少 / 连续区间为主 | 仅支持连续区间 | 仅支持连续区间 |
| **2. 十路多模态证据链** | **支持** — ASR + 全球弹幕/聊天 + YouTube 最多重播热力图 + 响度 + TransNetV2 镜头 + 表情 + VLM + OCR + 审阅偏好与平台表现记忆 | 黑盒打分 | 黑盒打分 | 主要依赖文本逐字稿 |
| **3. 专业后期与工作流接力** | **可编辑剪映/CapCut 草稿 + FCPXML v1.10（Final Cut Pro / DaVinci Resolve）+ CMX3600 EDL + 离线 `review.html` + `shot-manifest.json`** | 付费档有限 XML | 仅限剪映/CapCut 内部 | MP4 / SRT 导出 |
| **4. 防搬运与发布合规内建** | **变形度评分（低于 40 黄牌提醒）+ 120+ 违禁词扫描 + AIGC 标识 + 分发留证包** | 无 | 基础平台校验 | 无 |
| **5. 真实数据闭环反哺记忆** | **支持** — 导入真实平台 CSV/JSON 数据，跑本地 A/B 实验并反哺下一轮选段 | 无 | 无 | 无 |
| **全球回放与播客自动化** | **YouTube / Twitch / Kick / B站 / 抖音 + 播客 RSS**、多机位 S1/S2 自动切镜、AI 风格克隆（`.hotclip.json`） | YouTube / Twitch 链接 | 有限 | B站 / YouTube 链接 |

<sub>竞品信息核对于 2026-12，具体以各家官网为准。详细英文对比：[HotClip vs OpusClip](https://xixihhhh.github.io/hotclip/alternatives/opus-clip.html)</sub>

### HotClip 的五大核心护城河

1. **跨时段多片段拼接**：真正的爆款经常是 `00:12:04` 的立 Flag 拼上 `00:28:40` 的现场打脸，或是带货的痛点→演示→价格机制。HotClip 帧精确拼接、自动重映射字幕时间轴并配转场音效。
2. **十路多模态证据链**：逐字稿 + 弹幕/直播聊天热度 + YouTube 最多重播热力图与章节 + 响度 + TransNetV2 镜头边界 + YuNet/FER+ 表情峰值 + 可选 VLM 视觉扫描 + 屏显 OCR + 本地审阅偏好 + 平台真实表现记忆。
3. **后期交接**。Final Cut Pro 和 DaVinci Resolve 可原生导入 HotClip 导出的 **FCPXML 1.10**。Premiere Pro 需先用 [CutBridge](https://github.com/xixihhhh/cutbridge) 转为 **FCP7 XML（`xmeml`）**，或将转换后的 OTIO 交给兼容的导入器。请核对降级与返工标记。另可导出剪映草稿、CMX3600 EDL、离线 `review.html` 和 `shot-manifest.json`。
4. **内建变形度与发布合规护栏**：出片前实时给出**变形度评分**防范像素级搬运判定，自带 **120+ 平台违禁词本地扫描**、AIGC 显隐式标识与分发留证包。
5. **真实表现闭环记忆**：把各平台导出的播放、完播、互动 CSV/JSON 喂回 HotClip，本地沉淀高/低表现题材、钩子与时长规律，越剪越懂你的观众。

## ⚡ 本机速度与成本基准参考

以一条 **1 小时（1080p / 30fps）直播回放或播客** 导出 **6 条 9:16 竖屏带动态字幕成片** 为例，数据发送范围随模式变化：

| 运行方案 | 参考硬件 | 1 小时转写耗时 | 爆点检测耗时 | 6 条竖屏导出耗时 | 总耗时 | 边际成本（1 小时 / 10 小时） |
|---|---|---|---|---|---|---|
| **HotClip 100% 全离线**（`SenseVoice` int8 + Ollama `qwen3:8b` + VideoToolbox） | Apple Silicon（M2/M3/M4，16GB+） | 约 1.5–2.5 分钟 | 约 1–2 分钟（本机） | 约 40–90 秒（硬件加速） | **约 4–6 分钟** | **¥0 / ¥0** |
| **HotClip 混合自带 Key**（`Paraformer` / `FireRedASR2` + 云端 LLM，发送文字稿和简要元数据） | Apple Silicon 或 8 核 x86 CPU | 约 2–5 分钟（CPU） | 约 20–45 秒（云端文本模型） | 约 1–3 分钟（NVENC/QSV/x264） | **约 4–9 分钟** | **约 ¥0.15–0.60 / ¥1.5–6** |
| **云端切片 SaaS**（OpusClip / Klap / Vizard） | 云端排队 | 上传 + 排队（常 10–30+ 分钟） | 云端黑盒 | 云端渲染 + 下载 | **约 15–40+ 分钟** | **$15–29+/月**（按源分钟扣 60–120+ 积分，结转期限见各套餐） |

> **说明**：实际耗时随编码格式、码率、是否开启 VLM 全场视觉扫描、Chromium 气泡字幕与 48k 智能人声增强而变化；同一素材二次操作会命中本地转写缓存、多模态证据索引与基础渲染缓存，速度大幅提升。

## 🎬 跨仓库 AI 视频三件套飞轮

HotClip 与另外两个同作者开源项目通过统一的 **`shot-manifest.json`** 契约打通，形成完整的本地优先 AI 视频创作闭环：

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    统一清单契约  shot-manifest.json                      │
└─────────────────────────────────────────────────────────────────────────┘
        │                            │                            │
        ▼                            ▼                            ▼
┌────────────────────┐      ┌─────────────────────┐      ┌────────────────────┐
│     HotClip        │ ───► │  Dramake            │ ───► │     ClipForge      │
│  导入 · 切片       │      │  导演 · 规划 · 质检 │      │  生成 · 克隆       │
│  十路证据 · 回流   │ ◄─── │  剧本与分镜编排     │ ◄─── │  批量变体出片      │
└────────────────────┘      └─────────────────────┘      └────────────────────┘
```

| 仓库 | 在飞轮中的定位 | 通过 `shot-manifest.json` 衔接 |
|---|---|---|
| **[HotClip](https://github.com/xixihhhh/hotclip)** *（本仓库）* | **导入 · 切片 · 数据回流** — 将长视频、直播回放与播客切成高光短片，沉淀 `.hotclip.json` 栏目配方与真实表现规律 | 输出 `shot-manifest.json`、`.hotclip.json`、剪映草稿、EDL 与实测高转化钩子模式 |
| **[Dramake (`ai-short-drama-skill`)](https://github.com/xixihhhh/ai-short-drama-skill)** | **导演 · 规划 · 质检** — 串联剧本、分镜、Wan / Seedance / MiniMax 生成、配音、剪辑与质检 | 读取 HotClip 的高光节奏与钩子模式，输出结构化分镜清单驱动生成与成片 |
| **[ClipForge](https://github.com/xixihhhh/clipforge)** | **生成 · 克隆 · 批量出片** — 一张商品图或一句话主题批量生成带货 / UGC 短视频 | 消费 `shot-manifest.json` 与 `.hotclip.json` 配方，按统一品牌风格批量扩产变体 |

**配套开源工具（HotClip 出片后的自然下一棒）：**
- 🎞️ **[CutBridge](https://github.com/xixihhhh/cutbridge)** 提供附带降级与返工标记的时间线转换。Premiere Pro 可使用转换后的 FCP7 XML（`xmeml`），或搭配兼容的 OTIO 导入器。跨软件交接前请复核字幕、特效和媒体链接。
- 🖼️ **[ThumbLab](https://github.com/xixihhhh/thumblab)** 可在[离线网页](https://xixihhhh.github.io/thumblab/)中用八种模拟信息流检查封面版式和安全区，不预测点击率。

## 适用人群

- **主播 / 直播切片手**：导入 Twitch、YouTube、Kick、B站、抖音录播，聊天/弹幕热度自动进爆点判断；开启 7×24 **录播监听**，下播自动出片。
- **播客主 / 访谈节目**：支持直接订阅 **播客 RSS** 或导入多人对谈视频——**多机位播客自动切镜**按 `S1`/`S2` 发言人自动切竖屏或双人分屏，纯音频自动合成波形 **Audiogram** 视频。
- **带货与多账号矩阵团队（已授权）**：商品转化逻辑选段、**120+ 违禁词扫描**、**变形度评分**、一片多版差异化包装与分平台发布包一次齐套。
- **知识区 UP 主 / 口播创作者**：自动去气口剪口头禅、逐句稿即点即改与热词词表、完整 SRT 导出，以及 **AI 风格克隆**保持系列栏目统一调性。
- **AI Agent 与自动化管线**：一行接入 `npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz`，让 Claude Code、Codex 或自动化工作流全本地完成拉片、选段、克隆风格、导出 FCPXML / `review.html` 与出片。

## 功能一览

> 「导入 → 本地转写 → 十路 AI 找爆点 → 竖屏 12 套动效字幕与专业草稿出片」全流程开箱即用。点开各组查看技术细节。

### 🎙️ 本地转写与全球素材导入

支持本地音视频、**YouTube / Twitch / Kick / B站 / 抖音 / 播客 RSS** 在线导入（含直播聊天转弹幕热度），也支持在转写页、CLI（`--subtitles`）与 MCP（`subtitlePath`）直接导入已有 UTF-8 **SRT / WebVTT** 字幕跳过 ASR。

本地 CPU 友好引擎：**SenseVoice**（五语种纯 int8 默认档，**158 MiB**）· **Parakeet TDT v3**（英语 + 25 种欧洲语言，**466 MiB**）· **Whisper Large-v3-Turbo**（99 种语言，**538 MiB**）· **Paraformer**（中文均衡档）· **FireRedASR2**（普通话/方言/中英混说最准）· 可选本地 **Qwen3-ASR** 服务（见 [语音与长稿指南](docs/local-speech.md)）· 可选云端 **ElevenLabs**（自带 Key，仅传音轨）。长片本地转写支持分段保存与中断续跑。

<details>
<summary><b>展开细节</b>：转写缓存与续跑 · 逐句稿纠错与完整 SRT 导出 · 热词词表 · 相近台词与画面统一搜索 · 说话人分离</summary>

- **转写缓存与分段续跑**：同一文件秒进挑爆点，长片中断后自动从已完成分段续跑。
- **逐句稿即点即改与完整 SRT 导出**：点铅笔当场修订文本，字幕/翻译/文案全部联动；支持一键导出或复制完整 SRT（保持源时间码，不受搜索或说话人筛选范围影响）。
- **热词词表**：人名/品牌/术语改一处自动同步全片并沉淀词表，后续每期直接缓存重放纠错。
- **台词 + 画面 + 相近台词统一搜索**：按时间线同时检索对白和确认的画面描述/屏显文字；精确搜索无结果时可开启仅差一字的「相近台词」近似检索，试听确认后直接选段。
- **说话人分离（`S1` / `S2`）**：本地 `pyannote` + `3D-Speaker` 零上传标注发言人，支持按人筛选逐句稿、按人上色字幕，并直接驱动**多机位播客自动切镜**。
</details>

### 🔥 AI 找爆点：十路多模态证据链

LLM 只负责决定「选哪段」并引用原文，时间戳由逐字稿**反向对齐**，绝不猜时间。原生支持连续选段与**跨时段多片段拼接**。

<details>
<summary><b>展开细节</b>：十路证据 · 小模型两两重排 · 创作者画像 · AI 风格克隆 · 表现回流 · 品类与时长档</summary>

- **十路多模态证据**：① 逐字稿文本、② 弹幕/直播聊天热度与互动加权（Twitch/YouTube/Kick/B站/抖音，防单人刷屏）、③ 响度峰值、④ TransNetV2 镜头切换与轻量运动峰、⑤ YuNet + FER+ 表情情绪峰、⑥ 可选 VLM 视觉扫描（默认本机 Ollama `qwen3.5:4b`，坏格式有限重试恢复）、⑦ 屏显 OCR 文字证据、⑧ 本地人工审阅偏好记忆、⑨ 真实平台 CSV/JSON 表现反馈记忆、⑩ **YouTube 最多重播热力图与章节边界提示**。
- **AI 复评质量门**：严格二次盲评，输出钩子/结构/价值/热点四维分项理由与开场悬念句，批次内相对排名归一（76–99），不受分数漂移影响。
- **本地 64MB 多模态证据索引**：按源文件指纹 + 能力版本原子缓存，桌面、CLI、MCP 与录播监听共享复用，API Key 从不落盘。
- **参考视频与栏目配方**。用 `--reference` 分析参考片的节奏，用 `--recipe` 读取已保存的版式和选段结构。两者可以配合使用。

- **审阅偏好 + 真实表现双回流**：采用/否决实时更新本地偏好；`pnpm cli feedback <metrics.csv>` 本地归纳高/低表现题材、钩子与时长共性，数据不出本机。
- **端侧两级漏斗与有界请求**：本机小模型先初筛再由云端精读；所有文本/视觉请求带超时、可取消、短暂限流最多重试一次且错误日志隐藏密钥。
- **直播品类、自定义判据与时长档**：支持内置品类（`--genre`）、自定义判据（`--genre-custom`）、四档时长（`short` 10–30s / `standard` 8–40s / `long` 40–90s / `extended` 60–120s）与 1–12 条候选上限。
</details>

### 📝 字幕与文案：动态逐字字幕与合规发布

经典 libass 字幕样式加 **12 套硬件加速 HTML/CSS/WAAPI 动效模板**（`bubble`、`hormozi-kinetic`、`news-lower-third`、`podcast-split-seam`、`minimal-glass`、`quote-card`、`headline-progress`、`step-counter`、`gaming-gg-pop`、`editorial-serif`、`neon-pulse`、`bilingual-cinema`）一档切换；免 Key 语义断行、双语副轨、SRT 导出、顶部标题贴片与每条发布文案一步到位。

<details>
<summary><b>展开细节</b>：气泡字幕 · 黄金 3 秒钩子 · 高潮前置与爆点闪现 · 说话人标签 · 双语 · 120+ 违禁词 · AIGC 标识</summary>

- **语义断行（免额外调用）**：基于标点与结构助词自然断行，不把短语拦腰截断。
- **离屏 Chromium 气泡特效字幕**：逐帧渲染自适应圆角气泡底、关键词渐变与弹性入场，确定性输出。
- **开场钩子 / 高潮前置 / 爆点闪现**：自动在开头 2 秒烧录悬念句，或把最炸金句前置（cold-open）/ 闪现 0.3–1 秒高能画面（flash-forward），无安全锚点自动跳过。
- **说话人标签与双语字幕**：多人对谈行首彩色 `A:` / `B:` 标签，整句语境翻译副轨随跳剪同步重映射。
- **发布文案与 120+ 违禁词 lint**：按 8 种钩子角度 × 5 类 CTA 生成标题、标签与简介；发布前本地扫描 120+ 违禁词规则，零上传。
- **AIGC 标识**：一键添加显式画面标识与隐式容器元数据。
</details>

### 🎬 成片质量：像人剪的，不是机切的

舒适优先智能取景、**多机位播客自动切镜**、语音感知气口跳剪、剪口头禅、HDR 安全转 SDR BT.709、48k 智能人声增强、-14 LUFS 响度归一、硬件加速与成片质检自修复。

<details>
<summary><b>展开细节</b>：多机位切镜 · 舒适取景 · HDR 安全转 SDR · 智能画面校正 · VAD 跳剪 · 48k 降噪 · 音效与 BGM · 质检与智能封面</summary>

- **多机位播客自动切镜**：依据本地 `S1`/`S2` 说话人分离结果，自动在当前发言人竖屏特写与双人上下分屏间切换，对谈节奏自然稳定。
- **舒适优先智能取景**：单人微动或多人同框能装下即锁住机位，绝不追脸乱晃；镜头统计如实写入 `clips.json`。
- **HDR 安全转 SDR**：完整合规的 PQ / HLG 素材在线性光域克制映射到 BT.709 SDR；色彩路径不完整时保持原样并在回执中明示。
- **智能画面校正（可选，默认关）**：仅针对最终保留帧实测亮度/反差/饱和度，明显偏暗/发灰/过饱和才设上限轻调，正常与黑白素材不乱动。
- **语音感知气口跳剪与剪口头禅**：结合「无词 + 低响度 + 本地 VAD 无人声」三重门控，保护轻声、尾音与笑声掌声，可选保留 0.25s 呼吸口；保守剪除嗯/呃与结巴。
- **双档人声降噪**：基础固定滤镜或 **智能 48k**（按需下载约 10MB、SHA-256 校验的 DPDFNet2 本地模型），在组装完成后、音效/BGM 混入前处理原声，失败透明回退基础档。
- **音效打点与 BGM 闪避**：本地合成 whoosh / ding / pop 轻点缀（每条 ≤3 个，零版权）；本地 BGM 自动循环、说话闪避、结尾淡出，视频流直拷零损。
- **出片质检自修复与质量排序封面**：自动检测黑屏、长静音、冻结帧、主体出框、响度、时长与字幕质量门；多指标本地排序挑出最清晰封面帧。
- **硬件加速与原子安全写入**：自动探测 VideoToolbox / NVENC / QSV 并无缝兜底 x264；写入临时目录成功后再替换目标，支持准备阶段取消与直接重试。
</details>

### 🧰 审阅、后期接力与发布合规

<details>
<summary><b>展开细节</b>：项目工作区 · 撤销重做 · 栏目配方 · 剪映草稿 · EDL · 发布包 · 变形度评分 · 本地 A/B · 录播监听</summary>

- **项目工作区与重启恢复**：多工程管理、离线素材安全重连、60 步持久撤销/重做、专业快捷键（`Space/K`、`J/L`、`I/O`、`[/]`）与波形逐词微调。
- **便携栏目配方**。先预览画幅、字幕、配色和分段，再确认导入。分享文件用空的素材槽代替音乐和水印文件名。[下载示例](docs/recipes/weekly-recap.hotclip.json) · [两期复跑](docs/recipes/README.md)
- **时间线与审片**。可导出可编辑剪映草稿、供 Final Cut Pro 和 DaVinci Resolve 原生导入的 FCPXML 1.10、CMX3600 EDL，以及[便携审片目录](docs/review.md)。
- **平台发布包、主题系列与一片多版**：分平台文件夹（硬链接视频、按平台画幅重裁封面、按字数上限裁文案）、同主题自动分集、一键双画幅（9:16 + 16:9）、流复制精华合集（带章节）、以及 2–3 版真差异包装变体。
- **变形度评分与留证包**：出片前实时预估变形度（低于 40 黄牌提醒）、逐字敏感词音频静音、源片区间 CSV 台账与可选 ±3 分钟留证存档。
- **本地 A/B 实验中心与发布台账**：稳定内容 ID 关联导入的真实平台数据，在同平台、72 小时内、单版 ≥500 播放门槛下给出谨慎方向判断。
- **7×24 录播监听、Webhook 与持久任务队列**：盯住 OBS / 录播姬 / `blrec` 目录，文件写稳后自动转写→找爆点→出片，支持取消与重试且凭据不落盘。
</details>

### 🤖 Headless CLI、MCP 与质量基准

<details>
<summary><b>展开细节</b>：CLI 命令 · MCP 工具 · 黄金集评测 · 本机视觉对比</summary>

```bash
pnpm cli transcribe 直播回放.mp4                                                  # 端侧逐字转写（带缓存）
pnpm cli highlights 直播回放.mp4 --json                                           # 十路证据链爆点候选
pnpm cli clip 直播回放.mp4 --genre shopping --clip-length extended --max-clips 10 # 全托管带货长切片
pnpm cli clip 直播回放.mp4 --reference viral-ref.mp4 --smart-denoise              # 参考爆款 + 48k 智能人声
pnpm cli clip --recipe docs/recipes/weekly-recap.hotclip.json --preview-recipe # 查看配方，不调用模型
pnpm cli clip 本期.mp4 --recipe docs/recipes/weekly-recap.hotclip.json --max-clips 1
pnpm cli review 本期-hotclip --portable --out 本期送审
pnpm cli review 本期送审 --feedback 返回意见.json
pnpm cli feedback bilibili.csv                                                    # 导入平台真实表现数据
pnpm cli feedback-report                                                          # 查看已学到的高/低表现规律
pnpm cli doctor --download                                                        # 环境自检 + 预下载本地模型
pnpm quality:eval                                                                 # 本地黄金集 CER/WER 与 recall@K
```

- **零克隆 MCP**：`npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.44.0/hotclip-mcp-0.44.0.tgz`（附 `.agents/plugins`、`.claude-plugin` 与 `.clawhub`）。
- **本机视觉模型对比**：`HOTCLIP_VISION_MODELS=qwen3-vl:4b,qwen3.5:4b pnpm quality:eval:vision` 在同一组接触表上横向评测本机 Ollama 视觉模型。
- **自带模型更自由**：默认免费本地模型，也可一键接 [Atlas Cloud](https://www.atlascloud.ai)、DeepSeek、百炼、GLM、Kimi、硅基流动、OpenRouter、OpenAI、fal.ai 或本机 Ollama 全离线运行。
</details>

## 最近更新

- **[v0.43.2](docs/releases/v0.43.2.md)** (2027-01-02) 安全补丁：零依赖重构 IPv6 / IPv4-mapped SSRF 防护（拦截 WHATWG 十六进制规范化、6 类过渡前缀、zone-scoped/非法 IPv6 及 HTTP 重定向跳点，致谢 `@KartikSgh` 在 ClipForge 中发现的同类问题），补齐 20 组 SSRF 回归测试，持续保持 0 lint 警告与 0 安全漏洞。
- **[v0.43.1](docs/releases/v0.43.1.md)** (2026-12-31) 硅基流动预设升级至 `deepseek-ai/DeepSeek-V4-Flash`（仅精确命中旧默认时平滑迁移，保留用户自定义选型）、小模型重排门控与模型示例更新、固定 `"packageManager": "pnpm@10.34.9"` 并消除 CI/Release 双版本冲突。
- **[v0.43.0](docs/releases/v0.43.0.md)** (2026-12-30) 双语字幕光学断行与 CPS 校对引擎、广播级两遍 EBU R128 响度母带与人声包络 BGM 自动避让、16 工具 MCP、33 条 lint 警告与安全漏洞清零。
- **[v0.42.1](docs/releases/v0.42.1.md)** (2026-12-30) 修复改字后 JSON 无法回导、剪点处丢字和 SRT 跨说话人合行。
- **[v0.42.0](docs/releases/v0.42.0.md)** (2026-12-28) 内置有声示例和锁剪点校字、跨项目品牌标题、首启试编码。
- **[v0.41.2](docs/releases/v0.41.2.md)** (2026-12-28) 离线审片挑战、示例转真实素材、拼接音轨时间修复。
- **[v0.41.1](docs/releases/v0.41.1.md)** (2026-12-27) 禁用安装脚本时，CLI 和 MCP 会自动使用系统可执行的 FFmpeg 与 ffprobe。
- **[v0.41.0](docs/releases/v0.41.0.md)** (2026-12-27) 四套官方配方、配方检查和脱敏、锁剪点校字幕与独立审片包。
- **[v0.40.0](docs/releases/v0.40.0.md)** (2026-12-27) 同名换片撤销旧审批、便携审片包与意见核验、桌面和命令行通用配方、校字保留停顿及精确帧率交接。
- **[v0.39.1](docs/releases/v0.39.1.md)** (2026-12-27) 按剪辑段裁剪并映射源片字幕，修复跳剪后字幕错位或丢失。
- **[v0.39.0](docs/releases/v0.39.0.md)**（2026-12-26）：单 `<video>` + `<canvas>` 统一预览架构（彻底移除非分屏重复拉流解码，显著降低长录播 CPU/内存占用）；**B站 URL 一键自动拉弹幕**（Discussion #33，自动拉取 `.danmaku.xml` 并同步落盘 `.xml` 接入热度曲线与爆点检测，桌面端与 MCP 默认开启）；桌面端接通**草稿优先 Publish Bridge**（硬锁定 `draft: true`，支持 Webhook / `social-auto-upload` / Postiz 连通性检测与一键推送草稿）；桌面端接通 **Creator Profiles 创作者风格档案**（设置页管理 + 工作台一键切换，自动注入检测提示词与导出关键词强调）；新增 **Homebrew Cask / Scoop** 一行安装、首屏预览动图、**5 国语言 README**（英/简中/日/韩/西）与每周生产安全扫描 CI（0 Critical / 0 High / 0 prod 告警）。
- **[v0.38.1](docs/releases/v0.38.1.md)**（2026-12-25）：大视频预览流背压加固（合并 PR #47 by `@LucasLopes1122` + `settled` 取消守卫与 0 字节/`HEAD` 保护，解决 4GB+ 长录播内存飙升卡死）；修复 **Parakeet TDT v3** 与 **Whisper Turbo** 桌面端未注册静默回退问题；桌面端接通免 Key 60 秒示例工程、**FCPXML v1.10** 与离线 **`review.html`** 导出开关、YouTube Heatmap 自动发现与本地 B站/抖音弹幕导入及偏移校准；安全依赖治理（`vitest@5`、`tar@8`、`pnpm.overrides`，Dependabot 107 → 2，0 Critical/High，生产依赖 0 告警）；三仓统一 `shot-manifest.json` v1.0（`tracks[].kind`）、全端 Agent 插件清单、Community Health 100% 与发布同步 CI 校验。
- **[v0.38.0](docs/releases/v0.38.0.md)**（2026-12-18）：全球本地 ASR（**158 MiB** 纯 int8 SenseVoice 体积缩小 84% + **Parakeet TDT v3** + **Whisper Turbo**）；YouTube 最多重播热力图（**Signal #10**）与紧凑小模型 Listwise 重排；硬件加速离屏字幕渲染器 + **12 套 HTML/CSS/WAAPI 动效模板**；**FCPXML v1.10** 专业后期导出；文本划删剪辑（VAD 守卫）与竖屏直播直通；离线手机框 **`review.html`** + **12 工具 MCP**（`export_fcpxml`、`export_review_page`）+ `.agents/plugins`；创作者画像、免 Key 60 秒示例工程、默认建草稿的 Postiz / `social-auto-upload` 桥接；升级 **Electron 45.8.2**（macOS 13+）、`electron-vite@6`、`sherpa-onnx-node@2.0.4`、`onnxruntime-node@1.31.1`、React 19.3.1 与 V8 沙箱稳定性修复。
- **[v0.37.0](docs/releases/v0.37.0.md)**：零克隆 10 工具 MCP Server+ `.clawhub` / `.claude-plugin`；全球链接 / 直播回放 / 播客 RSS 导入与直播聊天转弹幕热度；AI 风格克隆导出 `.hotclip.json`；多机位播客自动切镜（`S1`/`S2`）；统一 `shot-manifest.json` 跨仓库互通；英文优先文档与社区治理完善。
- **[v0.36.0](docs/releases/v0.36.0.md)**（2026-11-30）：逐句稿新增「导出完整 SRT」与「复制 SRT」，保留最新修订稿与源时间码，不受搜索与说话人筛选影响。
- **[v0.35.2](docs/releases/v0.35.2.md)**（2026-11-21）：全新专业剪辑工作区，分区呈现源监视器、输出取景、胶片时间线与检查器，支持浅深色与键盘操作。[工作台截图](docs/media/workspace-v0.35.2.webp)。
- **[v0.35.0 – v0.35.1](docs/releases/v0.35.0.md)**（2026-11-21）：便携「下一期栏目配方」（`.hotclip.json`）、音乐与水印独立绑定、剪映草稿可编辑标题/字幕轨、29.97 NDF 帧精确 EDL。
- **[v0.34.0](docs/releases/v0.34.0.md)**（2026-11-20）：主播与游戏分屏、三种品牌标题样式、Kimi 固定温度兼容、本机视觉模型坏格式有限恢复。
- **[v0.33.0](docs/releases/v0.33.0.md)**（2026-10-26）：时长与数量控件常驻，新增 1–2 分钟档与最多 12 条候选；CLI / MCP / 录播监听全面打通品类与自定义判据。
- **[v0.28.0 – v0.32.1](docs/releases/v0.28.0.md)**：SRT/WebVTT 字幕导入、本地语音分段续跑与可选 Qwen3-ASR、台词与画面统一搜索、相近台词、`S1`/`S2` 筛选、Windows 审阅台修复与 macOS 临时签名。

<details>
<summary><b>更早里程碑（v0.4.3 → v0.27.0）</b></summary>

- **v0.20 – v0.27**：48k 智能人声增强（DPDFNet2）、本地 VAD 语音安全切点、全链路同轨分析、质量排序智能封面、HDR 安全转 SDR BT.709、屏显 OCR 证据、智能画面校正、冻结帧与主体覆盖质检、舒适优先竖屏构图。
- **v0.15 – v0.19**：64MB 多模态证据索引、逐词时间来源与字幕质量门、1GB 渲染缓存与关键帧安全直拷、项目工作区与可逆编辑、本地 A/B 实验、硬件加速、三栏工作台与互动加权弹幕信号。
- **v0.4.3 – v0.14.1**：多片段跨时段拼接、变形度评分、剪映草稿导出、120+ 违禁词扫描、平台发布包、一片多版、高潮前置与爆点闪现、气泡字幕、Headless CLI、MCP 与 7×24 录播监听。

</details>

完整更新历史见 [Releases](https://github.com/xixihhhh/hotclip/releases) · 想投票决定下一版先做什么？欢迎前往 [Discussions](https://github.com/xixihhhh/hotclip/discussions)。

## 常见问题

**有什么免费无水印的 AI 切片 / 剪辑软件？**
HotClip 免费开源，无水印、无积分制。可选云服务按提供方的规则计费。

**会把我的视频上传到云端吗？**
| 使用模式 | 发往设备外的数据 |
|---|---|
| 默认纯本地剪辑 | 本地素材 + 现成 SRT + 手工或配方选段，离线导出时项目数据外发 **0 字节** |
| 可选云端转写，如 ElevenLabs | 提取的音频 |
| 可选云端视觉高光分析 | 从视频抽帧拼成的 JPEG 拼图 |
| 可选云端文本模型 | 文字稿和简要元数据 |

网址导入、模型下载和更新检查另需联网。选择云端封面或配乐时会发送提示词。详见[隐私政策](PRIVACY.md)。

**和 `autoclip`、`FunClip` 这类开源切片工具有什么区别？**
像 `autoclip` 这样的新一代开源项目如今也提供了本地桌面端，这对开源社区是好事。HotClip 重点深耕五条差异化能力：**跨时段多片段拼接**、**十路多模态证据链**（含全球弹幕/聊天、YouTube 最多重播热力图、TransNetV2、表情、VLM、OCR 与表现记忆）、**可编辑剪映/CapCut 草稿 + FCPXML v1.10 + CMX3600 EDL + `shot-manifest.json`**、**变形度评分与 120+ 违禁词合规护栏**，以及**平台真实 CSV/JSON 数据闭环反哺**。

**能直接导入 Twitch、YouTube、Kick、B站、抖音或播客 RSS 吗？**
可以。直接粘贴链接或 RSS 地址即可落盘本地处理，支持平台的直播聊天回放还会自动转为时间轴弹幕热度信号。

**需要独立显卡吗？**
不需要。本地 `sherpa-onnx` int8 语音模型纯 CPU 即可流畅运行；导出阶段会自动探测 VideoToolbox / NVENC / QSV 硬件加速，不可用时透明回退 x264。

**macOS 提示「应用已损坏，无法打开」怎么办？**
遇到系统警告请停止安装并保留安全保护。可按 [macOS 安装指南](docs/macos-install.md) 检查签名，或使用[15 秒免安装审片挑战](https://xixihhhh.github.io/hotclip/review-challenge.html)。

## 开发者与贡献

欢迎参与贡献！提交 PR 前请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

```bash
git clone https://github.com/xixihhhh/hotclip.git
cd hotclip
pnpm install
pnpm dev          # 启动桌面应用（开发模式）
pnpm dev:web      # 浏览器独立渲染预览
pnpm typecheck    # 主进程与渲染进程 TypeScript 类型检查
pnpm test         # 运行 Vitest 单元测试
pnpm build        # 构建生产产物
```

**技术栈**：Electron + React 19 + TypeScript + Tailwind 4 · 内置 FFmpeg + libass · `sherpa-onnx` 本地转写 / VAD / 说话人分离 · TransNetV2 / YuNet / FER+ / DPDFNet2（`onnxruntime-node`）· 离屏 Chromium 气泡字幕引擎 · OpenAI 兼容 LLM/VLM（Ollama / BYOK）。

<details>
<summary><b>站在这些开源项目的肩膀上</b></summary>

| 项目 | 在 HotClip 中的角色 |
|---|---|
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | 本地语音识别、VAD 与说话人分离运行时（CPU 友好） |
| [SenseVoice](https://github.com/FunAudioLLM/SenseVoice) / [FunASR](https://github.com/modelscope/FunASR) | 五语种快速转写 / Paraformer 中文转写与标点 |
| [FireRedASR](https://github.com/FireRedTeam/FireRedASR) | 最高精度档：普通话 / 方言 / 中英混说 |
| [pyannote-audio](https://github.com/pyannote/pyannote-audio) + [3D-Speaker](https://github.com/modelscope/3D-Speaker) | 本地说话人分离（驱动 `S1`/`S2` 多机位播客切镜） |
| [FFmpeg](https://ffmpeg.org/) + [libass](https://github.com/libass/libass) | 帧精确切割、HDR→SDR 映射与动态字幕烧录 |
| [onnxruntime](https://github.com/microsoft/onnxruntime) | 镜头、表情与 48k 智能人声增强端侧推理 |

</details>

## 授权与边界

- **开源协议**：**AGPL-3.0-only**（[LICENSE](LICENSE)）· **隐私边界**：[PRIVACY.md](PRIVACY.md) · **安全政策**：[SECURITY.md](SECURITY.md) · **行为准则**：[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- **使用边界**：HotClip 面向**你自己的内容**或**已获授权的切片**（如官方主播切片授权计划）。请遵守各平台二创与版权规则——未经授权的影视/直播搬运不受支持，也不欢迎。

## 社区交流

- 💬 [安装与本地配置求助 (Q&A)](https://github.com/xixihhhh/hotclip/discussions/categories/q-a) · 💡 [功能建议与路线图投票 (Ideas)](https://github.com/xixihhhh/hotclip/discussions/categories/ideas) · 🐛 [Bug 反馈](https://github.com/xixihhhh/hotclip/issues)

<a href="https://star-history.com/#xixihhhh/hotclip&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=xixihhhh/hotclip&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=xixihhhh/hotclip&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=xixihhhh/hotclip&type=Date" />
  </picture>
</a>

<div align="center">

**⭐ 觉得有用就点个 Star——Star + Watch 第一时间收到新版本通知，每颗星都是让更多人不再给积分制付费的一票。**

</div>
