import { version } from "../../package.json";
import { existsSync } from "node:fs";
import { localSpeechUrl } from "../core/transcribe/qwen-local";
/**
 * HotClip Headless CLI —— 不开桌面端,终端或 Coding Agent 直接驱动本地
 * 切片管线(与桌面端/MCP/录播监听共用 core/pipeline,产物完全一致):
 *
 *   pnpm cli transcribe <视频>                     端侧逐字转写(带缓存)
 *   pnpm cli highlights <视频> [--max-clips N]      AI 找爆点(候选 JSON)
 *   pnpm cli clip <视频> [选项]                     全托管:转写→找爆点→出片+质检
 *
 * LLM 配置走环境变量(与 MCP Server 同一套):HOTCLIP_LLM_BASE_URL /
 * HOTCLIP_LLM_MODEL / HOTCLIP_LLM_API_KEY(本地 Ollama 免 key)。
 * 模型与转写缓存和桌面 App 共享——下载一次三边都能用。
 */
import { join, basename, dirname, extname, resolve } from "path";
import { mkdir, readFile, writeFile } from "fs/promises";
import { exportDemo } from "../core/demo-export";
import { loadBrandStyle } from "../core/brand-file";
import { transcribeCached, detectForPipeline, autoClip, analyzeReferenceVideo, renderRecipeSelection } from "../core/pipeline";
import { masterAudioTrack } from "../core/audio-mastering";
import { isLoudnessPresetId, LOUDNESS_PRESET_IDS, type LoudnessPresetId } from "../shared/audio-mastering";
import {
  buildBilingualSubtitles,
  exportBilingualAss,
  exportBilingualSrt,
  exportBilingualVtt,
  parseSubtitleCues,
  type BilingualExportFormat,
  type SubtitleTrackFormat,
} from "../shared/bilingual-subtitles";
import {
  BEATDECK_ASPECT_RATIOS,
  BEATDECK_RESOLUTIONS,
  BEATDECK_TEMPLATE_CHOICES,
  BEATDECK_THEMES,
  buildBeatDeckRecipeFromHotClip,
  isBeatDeckAspectRatio,
  isBeatDeckResolution,
  isBeatDeckTemplateChoice,
  isBeatDeckThemeId,
  parseHotClipHighlightsInput,
  type BeatDeckAspectRatio,
  type BeatDeckResolution,
  type BeatDeckTemplateChoice,
  type BeatDeckThemeId,
} from "../shared/beatdeck-export";
import { formatRecipeInspection } from "../core/recipe-inspection";
import { recipeLibrary } from "../core/recipe-library";
import { checkRecipeFile, resolveClipRecipe, type RecipeOptions } from "../core/episode-recipe-file";
import type { ReferenceProfile } from "../core/reference";
import { loadGlossary } from "../core/glossary-store";
import { describeSubtitleImportError } from "../shared/subtitle-import";
import { userDataDir, modelsRoot, cacheDir, renderCacheDir, evidenceCacheDir, llmFromEnv } from "../core/appenv";
import { runDoctor } from "../core/doctor";
import { ensureModel } from "../core/models";
import { loadReviewMemory } from "../core/review-memory";
import { importPerformanceFile, loadPerformanceMemory, performanceReport } from "../core/performance-memory";
import { parseGenre } from "../core/genre";
import { isClipLength } from "../shared/detection-options";
import { ALL_CAPTION_STYLE_CHOICES, isCaptionStyleChoice } from "../shared/caption-templates";
import { writeFcpxml, type FcpxmlClipInput } from "../core/fcpxml";
import { loadReviewPageInputFromDir, verifyReviewFeedback, writePortableReview, writeReviewPage } from "../core/review-page";
import { probeMedia } from "../core/probe";
import { syncMultiCamFiles } from "../core/multicam-sync";
import { renderMultiCamMp4, runMultiCamDemo } from "../core/multicam-render";
import {
  planMultiCamDirectorCut,
  transcriptToSpeakerSegments,
  type MultiCamAngleDefinition,
  type MultiCamDirectorPlan,
  type MultiCamSpeakerSegment,
} from "../shared/multicam-director";
import {
  compileMultiCamRippleEdit,
  exportMultiCamCutBridgePatch,
  exportMultiCamCutStudioBundle,
  transcriptToMultiCamWords,
  type CompiledMultiCamEdit,
  type MultiCamTranscriptWord,
} from "../shared/multicam-edit";
import type { MultiCamSyncReport } from "../shared/multicam-sync";
import type { BrandStyle, CaptionStyleChoice, DetectionOptions, Transcript } from "../shared/api-types";

const USAGE = `HotClip CLI —— 本地剪辑、字幕与审片

用法:
  pnpm cli demo-export [--out 空目录] [--full] [--brand-style 样式] [--json]
      用随包 60 秒合成访谈离线导出 1080×1920 有声片段和审片包，--full 可导出完整一分钟
      demo-export --captions-only --clips 初版/clips.json [--subtitles 原片时间.srt] [--out 新目录]
      按原剪点改正 editting，或使用自己的修订字幕
  pnpm cli brand-style <预设名或文件> [--out 标题.brand-style.json]
      预设为 hook-banner、editorial-lower-third、podcast-speaker-tag、promo-highlight-pill
      clip 和 demo-export 均可通过 --brand-style <预设名或文件> 套用品牌标题

  pnpm cli inspect-recipe <配方.json> [--json]
      逐项列出保留、移除和替换的字段，不显示私人内容
  pnpm cli sanitize-recipe <配方.json> [--out 分享版.hotclip.json]
      输出可分享的配方，不覆盖已有文件
  pnpm cli list-recipes [--json]
      列出内置配方，--recipe 可使用配方名或文件路径

  pnpm cli transcribe <视频路径>
      本地逐字转写(默认 SenseVoice,自动续跑已完成的识别段)
      --engine sensevoice|paraformer|fireredasr|qwen3
      --asr-url http://127.0.0.1:8766   可选 Qwen3 本地服务
      --restart-transcription          丢弃当前引擎的分段进度并重做
      transcribe / highlights / clip 均支持 --subtitles <原文.srt|原文.vtt|词表.json>
      显式导入已有 UTF-8 字幕，跳过转写。SRT 和 WebVTT 的句内字词时间为估算。

  pnpm cli highlights <视频路径> [--max-clips N] [--reference 对标视频] [--json]
      AI 通读全文找爆点,输出候选清单(评分/钩子/切点,先审后剪)
      --reference: 丢一条想对标的爆款切片,实测其节奏(时长/语速/镜头/钩子)
      生成画像,选段向对标节奏靠拢(偏好不是硬约束)

  pnpm cli clip <视频路径> [--recipe 配方.json] [--max-clips N] [--reference 对标视频] [--no-vertical] [--no-captions] [--caption-style 样式] [--auto-enhance] [--denoise|--smart-denoise] [--out 目录] [--json]
      全托管一条龙:转写 → 找爆点 → 出片(竖屏/字幕/跳剪/响度默认全开)
      + 出片质检(黑屏/长静音/响度/时长/切点/平台违禁词复核),报告进 clips.json
      + 可自愈告警自动修复(首尾静音黑屏裁边/响度重归一,修复记录进 qa.repair)
      --recipe <文件.hotclip.json>     读取栏目版式、字幕和节奏，命令行显式选项优先
      --preview-recipe                 仅预览生效字段和待绑定素材，不调用模型
      --clips <选段.json> --subtitles <字幕.srt>   用配方复跑已选区间，跳过转写和模型选段
      --captions-only --clips <选段或之前导出的 clips.json> --subtitles <原片.srt|词表.json>
          仅校字幕，沿用原剪点与停顿，重新生成审片包，无需模型
      --subtitle-time source|clip       校字按原片时间或单条成片时间，修改成片旁的原 SRT 会自动识别
      --music <音频> --logo <图片>     本次绑定的素材，不会按上期文件名自动查找
      --vertical / --no-vertical       覆盖画幅，另可用 --[no-]title-card 和 --[no-]jump-cut
      --caption-style: 字幕样式或 12 套 HTML 动效模板(如 hormozi-kinetic / news-lower-third / podcast-split-seam / minimal-glass)
      --auto-enhance: 本地测量保留画面,仅在明显偏暗/灰/过饱和时克制校正(默认关闭)
      --denoise: 基础固定滤镜降噪;--smart-denoise: 48kHz 本地模型增强人声,失败回退基础档
      --loudness-preset <youtube|bilibili|podcast|broadcast>  EBU R128 响度目标预设
      --two-pass-loudness              启用真两遍 EBU R128 响度母带

  pnpm cli bilingual <主字幕.srt|.vtt|.json> [--secondary <译文.srt|.vtt|.json>] [--format ass|srt|vtt|all] [--vertical|--no-vertical] [--out 文件或目录] [--json]
      双语字幕光学中英混排断行（禁首标点/禁尾左引号/避孤字/双行平衡）、CPS 过快热力校对与双样式 ASS/SRT/VTT 导出（零外部 API）

  pnpm cli master <音视频路径> [--preset youtube|bilibili|podcast|broadcast] [--bgm <背景音乐>] [--bgm-gain -16] [--duck-db 12] [--attack 40] [--release 350] [--out 输出路径] [--json]
      广播级真两遍 EBU R128 响度母带 + 人声包络 BGM 自动避让（sidechaincompress），输出前后实测 LUFS/True Peak 质检报告

  pnpm cli fcpxml <视频路径> --clips <clips.json> [--out timeline.fcpxml] [--no-vertical] [--fps N] [--json]
      导出 FCPXML v1.10，供 Final Cut Pro 和 DaVinci Resolve 原生导入。Premiere Pro 需用 CutBridge 转为 FCP7 XML (xmeml) 或通过兼容的 OTIO 导入器接收转换结果。

  pnpm cli export-beatdeck <transcript.json|edit.json|字幕.srt|.vtt> [--clips <clips.json>] [--secondary <译文.srt|.vtt|.json>] [--aspect 16:9|9:16|1:1] [--template kinetic-captions|podcast-audiogram|beat-flash|...] [--theme slate-pro|ivory-studio|obsidian-mono|vermilion-press] [--resolution 720p|1080p|4k] [--fps N] [--bpm N] [--title 标题] [--max-scenes N] [--out recipe.beatdeck.json] [--json]
      将逐词时间戳字幕与高光区间确定性转换为标准 BeatDeck 动效配方（beatdeck.recipe.v1 JSON），自动切分多场景、对齐双语词卡并设置节拍转场（零本机绝对路径泄漏）

  pnpm cli multicam sync <camA> <camB> [camC ...] [--max-lag 15] [--sample-rate 8000] [--out sync.json] [--json]
      纯本地 Radix-2 FFT + GCC-PHAT 声波多机位自动同步（2–6 机位），恢复毫秒级偏移、置信度与各机位 RMS 能量曲线
  pnpm cli multicam direct --sync <sync.json> [--transcript <transcript.json>] [--pre-roll-ms 120] [--min-shot-ms 2200] [--max-shot-ms 14000] [--no-crosstalk-wide] [--opening-wide-ms 2400] [--auto-cut-fillers] [--delete-words id1,id2] [--crossfade-ms 25] [--out director.json] [--cutbridge-out patch.json] [--cutstudio-out project.json] [--json]
      活跃发言人自动导播（J-cut 预切、抢话自动切全景、防闪烁锁与长镜头反应切镜）+ 文本删词多机位联动波纹重排
  pnpm cli multicam render --plan <compiled-or-director.json> --out <program.mp4> [--width 1280] [--height 720] [--fps 30] [--crossfade-ms 25] [--json]
      调用本地 FFmpeg 渲染可播放的多机位切机成片（自动微淡化拼接音频消除爆音，并经 ffprobe 验片）
  pnpm cli multicam demo --out-dir <目录> [--width 640] [--height 360] [--fps 24] [--json]
      一键合成 3 机位偏置播客素材 → GCC-PHAT 自动同步 → 自动导播 + 去口头禅波纹剪辑 → 输出真切机 MP4 与 CutStudio/CutBridge 工程包

  pnpm cli review <输出目录或 clips.json> [--out review.html] [--platform tiktok|douyin|reels|shorts] [--json]
      生成离线审片页，核对视频后可添加意见
      --portable [--out 新目录]   生成只含审片页、视频和公开元数据的独立目录
      --feedback <意见.json>     按交付目录或 review.html 核对返回意见，只读，不改片

  highlights / clip 共用选项:
      --genre <id>           直播品类;默认 auto,非法值会列出全部可选项
      --genre-custom <文本> 自定义判据,非空时覆盖所选品类的内置判据
      --clip-length <档位>   short=10-30s / standard=8-40s / long=40-90s / extended=60-120s
      --max-clips N          最多 1-12 条(默认 6);不足时保留实际候选,不凑数

  pnpm cli doctor [--windows] [--json] [--out 输出目录] [--download]
      自检媒体工具、字幕滤镜、示例完整性、目录写入和 1 秒编码。--windows 提供 Windows 排障步骤
      --download: 把默认管线要用的模型现在预下载好(断点续传,断网重跑接着下)

  pnpm cli feedback <平台导出的 CSV 或 JSON>
      导入真实播放/点赞/评论/分享/收藏数据,本地学习高低表现模式
      支持中英文字段名与 1.2万/7.8k 等数字格式;同平台同视频重复导入会更新

  pnpm cli feedback-report [--json]
      查看 HotClip 已学到的高/低表现样例;之后桌面/CLI/MCP/监听找爆点都会使用

内置示例与固定选段可离线导出。可选云端转写会发送音频，云端视觉分析会发送抽帧拼图，
云端文字模型会收到文字稿和简要元数据。自动选段可通过以下环境变量配置模型。
  HOTCLIP_LLM_BASE_URL   OpenAI 兼容端点(本地 Ollama: http://localhost:11434/v1)
  HOTCLIP_LLM_MODEL      模型名(如 qwen3:8b)
  HOTCLIP_LLM_API_KEY    云端接口的 key(本地 Ollama 可省)`;

/** 极简参数解析:布尔开关 + 带值选项,首个非选项参数是视频路径。 */
export interface CliArgs extends DetectionOptions, RecipeOptions {
  brandStyle?: string;
  full?: boolean;
  windows?: boolean;
  captionsOnly?: boolean;
  subtitleTime?: "source" | "clip";
  jumpCut?: boolean;
  titleCard?: boolean;
  command: string;
  videoPath: string;
  vertical?: boolean;
  captions: boolean;
  captionStyle?: CaptionStyleChoice;
  autoEnhance: boolean;
  denoiseMode?: "basic" | "smart";
  outDir?: string;
  /** fcpxml 的 clips.json 或配方复跑的固定选段。 */
  clipsPath?: string;
  /** fcpxml 命令专用:覆盖帧率。 */
  fps?: number;
  /** review 命令专用:默认安全区平台。 */
  platform?: string;
  portable?: boolean;
  feedbackPath?: string;
  /** 对标爆款视频路径(参考画像驱动选段)。 */
  referencePath?: string;
  subtitlePath?: string;
  engineId?: string;
  localServiceUrl?: string;
  restart?: boolean;
  json: boolean;
  /** doctor 专用:把缺失的默认管线模型现在预下载好。 */
  download: boolean;
  /** bilingual 专用参数。 */
  secondaryPath?: string;
  bilingualFormat?: BilingualExportFormat | "all";
  maxPrimaryUnits?: number;
  maxSecondaryUnits?: number;
  primarySize?: number;
  secondarySize?: number;
  primaryColor?: string;
  secondaryColor?: string;
  primaryMarginV?: number;
  secondaryMarginV?: number;
  cjkCps?: number;
  latinCps?: number;
  /** master / clip 音频母带参数。 */
  loudnessPreset?: LoudnessPresetId;
  twoPassLoudness?: boolean;
  targetI?: number;
  targetTp?: number;
  targetLra?: number;
  bgmPath?: string;
  bgmGainDb?: number;
  duckDb?: number;
  attackMs?: number;
  releaseMs?: number;
  /** export-beatdeck 专用参数。 */
  beatdeckAspectRatio?: BeatDeckAspectRatio;
  beatdeckTemplate?: BeatDeckTemplateChoice;
  beatdeckTheme?: BeatDeckThemeId;
  beatdeckResolution?: BeatDeckResolution;
  beatdeckBpm?: number;
  beatdeckTitle?: string;
  beatdeckMaxScenes?: number;
  /** multicam 子命令参数。 */
  multicamAction?: "sync" | "direct" | "render" | "demo";
  multicamInputs?: string[];
  multicamSyncPath?: string;
  multicamTranscriptPath?: string;
  multicamPlanPath?: string;
  multicamCutBridgeOut?: string;
  multicamCutStudioOut?: string;
  multicamMaxLagSec?: number;
  multicamSampleRate?: number;
  multicamPreRollMs?: number;
  multicamMinShotMs?: number;
  multicamMaxShotMs?: number;
  multicamOpeningWideMs?: number;
  multicamCrosstalkWide?: boolean;
  multicamAutoCutFillers?: boolean;
  multicamDeleteWords?: string[];
  multicamCrossfadeMs?: number;
  multicamWidth?: number;
  multicamHeight?: number;
}

export function parseCliArgs(argv: string[]): CliArgs {
  const [command, ...rest] = argv;
  if (!command || command === "-h" || command === "--help") {
    throw new Error(USAGE);
  }
  const args: CliArgs = { command, videoPath: "", captions: true, autoEnhance: false, json: false, download: false };
  if (command === "multicam") {
    const [sub, ...subRest] = rest;
    if (sub !== "sync" && sub !== "direct" && sub !== "render" && sub !== "demo") {
      throw new Error("multicam 子命令应为: sync | direct | render | demo\n\n" + USAGE);
    }
    args.multicamAction = sub;
    args.multicamInputs = [];
    args.multicamCrosstalkWide = true;
    for (let i = 0; i < subRest.length; i++) {
      const a = subRest[i];
      if (a === "--json") args.json = true;
      else if (a === "--out" || a === "--out-dir") {
        const v = subRest[++i];
        if (!v?.trim() || v.startsWith("--")) throw new Error(`${a} 需要输出路径`);
        args.outDir = v;
      } else if (a === "--sync") {
        const v = subRest[++i];
        if (!v?.trim() || v.startsWith("--")) throw new Error("--sync 需要同步报告 JSON 路径");
        args.multicamSyncPath = v;
      } else if (a === "--transcript") {
        const v = subRest[++i];
        if (!v?.trim() || v.startsWith("--")) throw new Error("--transcript 需要字幕 JSON 路径");
        args.multicamTranscriptPath = v;
      } else if (a === "--plan") {
        const v = subRest[++i];
        if (!v?.trim() || v.startsWith("--")) throw new Error("--plan 需要导播/剪辑计划 JSON 路径");
        args.multicamPlanPath = v;
      } else if (a === "--cutbridge-out") {
        const v = subRest[++i];
        if (!v?.trim() || v.startsWith("--")) throw new Error("--cutbridge-out 需要输出文件路径");
        args.multicamCutBridgeOut = v;
      } else if (a === "--cutstudio-out") {
        const v = subRest[++i];
        if (!v?.trim() || v.startsWith("--")) throw new Error("--cutstudio-out 需要输出文件路径");
        args.multicamCutStudioOut = v;
      } else if (a === "--no-crosstalk-wide") {
        args.multicamCrosstalkWide = false;
      } else if (a === "--crosstalk-wide") {
        args.multicamCrosstalkWide = true;
      } else if (a === "--auto-cut-fillers") {
        args.multicamAutoCutFillers = true;
      } else if (a === "--delete-words") {
        const v = subRest[++i];
        if (!v?.trim() || v.startsWith("--")) throw new Error("--delete-words 需要逗号分隔的词 ID");
        args.multicamDeleteWords = v.split(",").map((s) => s.trim()).filter(Boolean);
      } else if (
        a === "--max-lag" ||
        a === "--sample-rate" ||
        a === "--pre-roll-ms" ||
        a === "--min-shot-ms" ||
        a === "--max-shot-ms" ||
        a === "--opening-wide-ms" ||
        a === "--crossfade-ms" ||
        a === "--width" ||
        a === "--height" ||
        a === "--fps"
      ) {
        const n = Number(subRest[++i]);
        if (!Number.isFinite(n) || n < 0) throw new Error(`${a} 需要非负数字`);
        if (a === "--max-lag") args.multicamMaxLagSec = n;
        else if (a === "--sample-rate") args.multicamSampleRate = Math.round(n);
        else if (a === "--pre-roll-ms") args.multicamPreRollMs = Math.round(n);
        else if (a === "--min-shot-ms") args.multicamMinShotMs = Math.round(n);
        else if (a === "--max-shot-ms") args.multicamMaxShotMs = Math.round(n);
        else if (a === "--opening-wide-ms") args.multicamOpeningWideMs = Math.round(n);
        else if (a === "--crossfade-ms") args.multicamCrossfadeMs = Math.round(n);
        else if (a === "--width") args.multicamWidth = Math.round(n);
        else if (a === "--height") args.multicamHeight = Math.round(n);
        else if (a === "--fps") args.fps = n;
      } else if (a.startsWith("--")) {
        throw new Error(`multicam ${sub} 未知选项: ${a}`);
      } else {
        args.multicamInputs.push(a);
      }
    }
    if (sub === "sync" && args.multicamInputs.length < 2) {
      throw new Error("multicam sync 至少需要 2 个机位音视频文件");
    }
    if (sub === "direct" && !args.multicamSyncPath) {
      throw new Error("multicam direct 需要 --sync <sync.json>");
    }
    if (sub === "render" && (!args.multicamPlanPath || !args.outDir)) {
      throw new Error("multicam render 需要 --plan <plan.json> 和 --out <output.mp4>");
    }
    if (sub === "demo" && !args.outDir) {
      throw new Error("multicam demo 需要 --out-dir <目录>");
    }
    return args;
  }
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--no-vertical" || a === "--vertical") args.vertical = a === "--vertical";
    else if (a === "--title-card" || a === "--no-title-card") args.titleCard = a === "--title-card";
    else if (a === "--jump-cut" || a === "--no-jump-cut") args.jumpCut = a === "--jump-cut";
    else if (a === "--brand-style") {
      const design = rest[++i];
      if (!design?.trim() || design.startsWith("--")) throw new Error("--brand-style 需要预设名或文件路径");
      args.brandStyle = design;
    }
    else if (a === "--windows") args.windows = true;
    else if (a === "--full") args.full = true;
    else if (a === "--captions-only") args.captionsOnly = true;
    else if (a === "--preview-recipe") args.previewRecipe = true;
    else if (a === "--recipe" || a === "--music" || a === "--logo") {
      const file = rest[++i];
      if (!file?.trim() || file.startsWith("--")) throw new Error(a + " 需要文件路径");
      args[a === "--recipe" ? "recipePath" : a === "--music" ? "musicPath" : "logoPath"] = file;
    }
    else if (a === "--no-captions") args.captions = false;
    else if (a === "--auto-enhance") args.autoEnhance = true;
    else if (a === "--denoise") args.denoiseMode = "basic";
    else if (a === "--smart-denoise") args.denoiseMode = "smart";
    else if (a === "--json") args.json = true;
    else if (a === "--portable") args.portable = true;
    else if (a === "--feedback") {
      const file = rest[++i];
      if (!file?.trim() || file.startsWith("--")) throw new Error("--feedback 需要意见文件路径");
      args.feedbackPath = file;
    }
    else if (a === "--download") args.download = true;
    else if (a === "--restart-transcription") args.restart = true;
    else if (a === "--genre") {
      const value = rest[++i];
      args.genre = parseGenre(!value || value.startsWith("--") ? "" : value, args.genre?.custom);
    } else if (a === "--genre-custom") {
      const value = rest[++i];
      if (value === undefined || value.startsWith("--")) throw new Error("--genre-custom 需要一段判据文本");
      args.genre = parseGenre(args.genre?.id, value);
    } else if (a === "--clip-length") {
      const value = rest[++i];
      if (!isClipLength(value)) throw new Error("--clip-length: short | standard | long | extended (60-120s)");
      args.clipLength = value;
    }
    else if (a === "--engine") {
      const value = rest[++i];
      if (!["sensevoice", "paraformer", "fireredasr", "qwen3"].includes(value)) throw new Error("--engine: sensevoice | paraformer | fireredasr | qwen3");
      args.engineId = value;
    } else if (a === "--asr-url") {
      const value = rest[++i];
      if (!value) throw new Error("--asr-url requires a loopback URL");
      args.localServiceUrl = localSpeechUrl(value);
    }
    else if (a === "--max-clips") {
      const v = Number(rest[++i]);
      if (!Number.isFinite(v)) throw new Error("--max-clips 需要一个数字");
      args.maxClips = Math.max(1, Math.min(12, Math.round(v)));
    } else if (a === "--caption-style") {
      const v = rest[++i];
      if (!isCaptionStyleChoice(v)) {
        throw new Error(`--caption-style 应为: ${ALL_CAPTION_STYLE_CHOICES.join(" | ")}`);
      }
      args.captionStyle = v;
    } else if (a === "--clips") {
      const v = rest[++i];
      if (!v?.trim() || v.startsWith("--")) throw new Error("--clips 需要一个 clips.json 路径");
      args.clipsPath = v;
    } else if (a === "--fps") {
      const v = Number(rest[++i]);
      if (!Number.isFinite(v) || v <= 0) throw new Error("--fps 需要一个正数");
      args.fps = v;
    } else if (a === "--platform") {
      const v = rest[++i];
      if (!v?.trim() || v.startsWith("--")) throw new Error("--platform 需要一个平台标识");
      args.platform = v.trim();
    } else if (a === "--out") {
      const v = rest[++i];
      if (!v?.trim() || v.startsWith("--")) throw new Error("--out 需要输出路径");
      args.outDir = v;
    } else if (a === "--reference") {
      const v = rest[++i];
      if (!v) throw new Error("--reference 需要一个对标视频路径");
      args.referencePath = v;
    } else if (a === "--subtitle-time") {
      const timing = rest[++i];
      if (timing !== "source" && timing !== "clip") throw new Error("--subtitle-time source | clip");
      args.subtitleTime = timing;
    } else if (a === "--subtitles" || a === "--words") {
      if (args.subtitlePath) throw new Error("请只提供一份字幕或词表");
      const v = rest[++i];
      if (!v?.trim() || v.startsWith("--")) throw new Error("--subtitles 需要一个 SRT、WebVTT 或 JSON 词表文件路径");
      args.subtitlePath = v;
    } else if (a === "--secondary") {
      const v = rest[++i];
      if (!v?.trim() || v.startsWith("--")) throw new Error("--secondary 需要译文字幕文件路径");
      args.secondaryPath = v;
    } else if (a === "--format") {
      const v = rest[++i];
      if (v !== "ass" && v !== "srt" && v !== "vtt" && v !== "all") throw new Error("--format 应为 ass | srt | vtt | all");
      args.bilingualFormat = v;
    } else if (a === "--max-primary-units" || a === "--max-secondary-units" || a === "--primary-size" || a === "--secondary-size" || a === "--primary-margin-v" || a === "--secondary-margin-v" || a === "--cjk-cps" || a === "--latin-cps") {
      const n = Number(rest[++i]);
      if (!Number.isFinite(n) || n <= 0) throw new Error(`${a} 需要一个正数`);
      if (a === "--max-primary-units") args.maxPrimaryUnits = Math.round(n);
      else if (a === "--max-secondary-units") args.maxSecondaryUnits = Math.round(n);
      else if (a === "--primary-size") args.primarySize = Math.round(n);
      else if (a === "--secondary-size") args.secondarySize = Math.round(n);
      else if (a === "--primary-margin-v") args.primaryMarginV = Math.round(n);
      else if (a === "--secondary-margin-v") args.secondaryMarginV = Math.round(n);
      else if (a === "--cjk-cps") args.cjkCps = n;
      else if (a === "--latin-cps") args.latinCps = n;
    } else if (a === "--primary-color" || a === "--secondary-color") {
      const v = rest[++i];
      if (!v || !/^#[0-9a-fA-F]{6}$/.test(v)) throw new Error(`${a} 需要 #RRGGBB 十六进制颜色`);
      if (a === "--primary-color") args.primaryColor = v;
      else args.secondaryColor = v;
    } else if (a === "--preset" || a === "--loudness-preset") {
      const v = rest[++i];
      if (!isLoudnessPresetId(v)) throw new Error(`${a} 应为: ${LOUDNESS_PRESET_IDS.join(" | ")}`);
      args.loudnessPreset = v;
    } else if (a === "--two-pass-loudness") {
      args.twoPassLoudness = true;
    } else if (a === "--bgm") {
      const v = rest[++i];
      if (!v?.trim() || v.startsWith("--")) throw new Error("--bgm 需要背景音乐文件路径");
      args.bgmPath = v;
    } else if (a === "--target-i" || a === "--target-tp" || a === "--target-lra" || a === "--bgm-gain" || a === "--duck-db" || a === "--attack" || a === "--release") {
      const n = Number(rest[++i]);
      if (!Number.isFinite(n)) throw new Error(`${a} 需要一个有效数字`);
      if (a === "--target-i") args.targetI = n;
      else if (a === "--target-tp") args.targetTp = n;
      else if (a === "--target-lra") args.targetLra = n;
      else if (a === "--bgm-gain") args.bgmGainDb = n;
      else if (a === "--duck-db") args.duckDb = n;
      else if (a === "--attack") args.attackMs = n;
      else if (a === "--release") args.releaseMs = n;
    } else if (a === "--aspect" || a === "--aspect-ratio") {
      const v = rest[++i];
      if (!isBeatDeckAspectRatio(v)) throw new Error(`${a} 应为: ${BEATDECK_ASPECT_RATIOS.join(" | ")}`);
      args.beatdeckAspectRatio = v;
    } else if (a === "--template") {
      const v = rest[++i];
      if (!isBeatDeckTemplateChoice(v)) throw new Error(`--template 应为: ${BEATDECK_TEMPLATE_CHOICES.join(" | ")}`);
      args.beatdeckTemplate = v;
    } else if (a === "--theme") {
      const v = rest[++i];
      if (!isBeatDeckThemeId(v)) throw new Error(`--theme 应为: ${BEATDECK_THEMES.join(" | ")}`);
      args.beatdeckTheme = v;
    } else if (a === "--resolution") {
      const v = rest[++i];
      if (!isBeatDeckResolution(v)) throw new Error(`--resolution 应为: ${BEATDECK_RESOLUTIONS.join(" | ")}`);
      args.beatdeckResolution = v;
    } else if (a === "--bpm") {
      const n = Number(rest[++i]);
      if (!Number.isFinite(n) || n < 60 || n > 200) throw new Error("--bpm 需要 60-200 之间的数字");
      args.beatdeckBpm = Math.round(n);
    } else if (a === "--title") {
      const v = rest[++i];
      if (!v?.trim() || v.startsWith("--")) throw new Error("--title 需要一段标题文本");
      args.beatdeckTitle = v.trim();
    } else if (a === "--max-scenes") {
      const n = Number(rest[++i]);
      if (!Number.isFinite(n) || n < 1 || n > 32) throw new Error("--max-scenes 需要 1-32 之间的数字");
      args.beatdeckMaxScenes = Math.round(n);
    } else if (a.startsWith("--")) {
      throw new Error(`未知选项: ${a}\n\n${USAGE}`);
    } else if (!args.videoPath) {
      args.videoPath = a;
    }
  }
  if (args.windows && command !== "doctor") throw new Error("--windows 仅用于 doctor");
  if (args.full && command !== "demo-export") throw new Error("--full 仅用于 demo-export");
  if (args.brandStyle && !["clip", "demo-export"].includes(command)) throw new Error("--brand-style 仅用于 clip 或 demo-export");
  if (command === "demo-export") {
    if (args.videoPath || args.previewRecipe || args.referencePath || args.engineId || args.localServiceUrl ||
        args.musicPath || args.logoPath || args.autoEnhance || args.denoiseMode || args.jumpCut !== undefined ||
        !args.captions || args.captionStyle === "none" || args.titleCard === false || args.vertical === false ||
        args.subtitleTime || args.portable || args.feedbackPath || args.maxClips || args.genre || args.clipLength ||
        args.restart || args.download || args.fps || args.platform) throw new Error("示例仅使用内置素材，使用自己的视频请用 clip。");
    if (args.captionsOnly && (!args.clipsPath || args.full)) throw new Error("仅校字幕请用 --clips 选择初版 clips.json，移除 --full。");
    if (!args.captionsOnly && (args.clipsPath || args.subtitlePath)) throw new Error("校字请使用 --captions-only 和 --clips。");
    return args;
  }
  // doctor/feedback-report 不吃路径;feedback 的位置参数是指标文件路径
  if (args.captionsOnly) {
    if (command !== "clip" || !args.clipsPath || !args.subtitlePath || !args.captions ||
        args.captionStyle === "none" || args.referencePath || args.previewRecipe || args.restart || args.jumpCut ||
        args.engineId || args.localServiceUrl || args.maxClips !== undefined || args.genre || args.clipLength) {
      throw new Error("仅校字幕需用 clip、--clips 和 --subtitles。请移除转写、选段、跳剪或关闭字幕的选项。");
    }
  }
  if (args.subtitleTime && !args.captionsOnly) throw new Error("--subtitle-time 仅用于 --captions-only");
  if (command === "inspect-recipe" || command === "sanitize-recipe") {
    if (args.recipePath && args.videoPath) throw new Error("请只指定一份配方");
    args.videoPath ||= args.recipePath ?? "";
    args.recipePath = undefined;
    if (!args.videoPath || (args.outDir && command === "inspect-recipe")) throw new Error("请指定要检查的配方，另存文件请用 sanitize-recipe");
  }
  if (args.vertical === undefined && !args.recipePath && !args.captionsOnly && command !== "bilingual" && command !== "master" && command !== "export-beatdeck") args.vertical = true;
  if (args.secondaryPath && command !== "bilingual" && command !== "export-beatdeck") {
    throw new Error("--secondary 仅用于 bilingual 或 export-beatdeck 命令");
  }
  if ((args.bilingualFormat || args.maxPrimaryUnits !== undefined || args.maxSecondaryUnits !== undefined ||
      args.primarySize !== undefined || args.secondarySize !== undefined || args.primaryColor || args.secondaryColor ||
      args.primaryMarginV !== undefined || args.secondaryMarginV !== undefined || args.cjkCps !== undefined || args.latinCps !== undefined) &&
      command !== "bilingual") {
    throw new Error("双语排版选项仅用于 bilingual 命令");
  }
  if ((args.beatdeckAspectRatio || args.beatdeckTemplate || args.beatdeckTheme || args.beatdeckResolution ||
      args.beatdeckBpm !== undefined || args.beatdeckTitle || args.beatdeckMaxScenes !== undefined) &&
      command !== "export-beatdeck") {
    throw new Error("BeatDeck 配方参数仅用于 export-beatdeck 命令");
  }
  if ((args.bgmPath || args.bgmGainDb !== undefined || args.duckDb !== undefined || args.attackMs !== undefined ||
      args.releaseMs !== undefined || args.targetI !== undefined || args.targetTp !== undefined || args.targetLra !== undefined) &&
      command !== "master") {
    throw new Error("音频母带与 BGM 避让参数仅用于 master 命令");
  }
  if ((args.loudnessPreset || args.twoPassLoudness) && command !== "master" && command !== "clip") {
    throw new Error("--loudness-preset / --two-pass-loudness 仅用于 master 或 clip 命令");
  }
  if ((args.recipePath || args.musicPath || args.logoPath || args.previewRecipe || args.jumpCut !== undefined ||
      args.titleCard !== undefined) && args.command !== "clip") throw new Error("--recipe 及其选项仅用于 clip");
  if ((args.musicPath || args.logoPath || args.previewRecipe) && !args.recipePath) throw new Error("请先指定 --recipe 配方文件");
  if (!args.videoPath && !args.previewRecipe && !["doctor", "feedback-report", "list-recipes"].includes(args.command)) throw new Error(`缺少视频路径或数据文件路径\n\n${USAGE}`);
  if (args.subtitlePath && !["transcribe", "highlights", "clip"].includes(args.command)) throw new Error("--subtitles 仅用于 transcribe / highlights / clip");
  if ((args.genre || args.clipLength) && !["highlights", "clip"].includes(args.command)) throw new Error("--genre / --genre-custom / --clip-length 仅用于 highlights / clip");
  if (args.captionStyle && args.command !== "clip") throw new Error("--caption-style 仅用于 clip");
  if ((args.portable || args.feedbackPath) && args.command !== "review") throw new Error("--portable / --feedback 仅用于 review");
  if (args.feedbackPath && (args.portable || args.outDir)) throw new Error("核对意见时无需指定输出位置或生成新交付");
  if (args.command === "clip" && !args.captionsOnly && args.clipsPath && ((!args.recipePath && !args.brandStyle) || !args.subtitlePath || args.referencePath)) {
    throw new Error("固定选段需要 --subtitles 和 --recipe 或 --brand-style，无需 --reference");
  }
  if (args.command === "fcpxml" && !args.clipsPath) throw new Error("fcpxml 命令需要 --clips <clips.json>");
  return args;
}

export async function cliRecipeOptions(args: CliArgs) {
  const result = await resolveClipRecipe(args, {
    vertical: args.vertical, maxClips: args.maxClips, clipLength: args.clipLength,
    captionStyle: args.captions ? args.captionStyle : "none", titleCard: args.titleCard, jumpCut: args.jumpCut,
  });
  if (!args.brandStyle) return result;
  const prior = "brand" in result.options ? result.options.brand as BrandStyle : undefined;
  const brand = { ...prior, titleDesign: await loadBrandStyle(args.brandStyle) };
  const titleCard = args.titleCard ?? true;
  if (result.preview) {
    result.preview.brand = { ...result.preview.brand, titleDesign: brand.titleDesign };
    result.preview.settings.titleCard = titleCard;
  }
  return { options: { ...result.options, brand, titleCard }, preview: result.preview };
}

function fmtClock(sec: number): string {
  const m = Math.floor(sec / 60);
  return `${String(m).padStart(2, "0")}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
}

async function main(signal?: AbortSignal): Promise<void> {
  if (process.argv[2] === "--version") { process.stdout.write("hotclip " + version + "\n"); return; }
  if (process.argv[2] === "--help" || process.argv[2] === "-h") { process.stdout.write(USAGE + "\n"); return; }
  const fontPath = join(__dirname, "..", "..", "resources", "fonts");
  const fontsDir = existsSync(fontPath) ? fontPath : undefined;
  const args = parseCliArgs(process.argv.slice(2));

  if (args.command === "brand-style") {
    const design = await loadBrandStyle(args.videoPath);
    const text = JSON.stringify(design, null, 2) + "\n";
    if (args.outDir) {
      if (!args.outDir.endsWith(".brand-style.json")) throw new Error("请使用 .brand-style.json 文件后缀。");
      await writeFile(resolve(args.outDir), text, { mode: 0o600, flag: "wx" })
        .catch(() => { throw new Error("无法保存样式，请选择一个可写的新文件名。"); });
    }
    process.stdout.write(text);
    return;
  }
  if (args.command === "demo-export") {
    const { options } = await cliRecipeOptions(args);
    const result = await exportDemo({
      ...args, fontsDir, signal, brand: "brand" in options ? options.brand as BrandStyle : undefined,
      captionStyle: options.captionStyle === "none" ? "keyword" : options.captionStyle,
    });
    process.stdout.write(args.json ? JSON.stringify(result, null, 2) + "\n"
      : "已离线导出 " + result.clips[0].path + "\n仅分享审片目录 " + result.reviewDirectory + "\n" +
      (args.captionsOnly ? "已沿用原剪点，请核对新版字幕。\n" :
        "试试锁剪点校字  hotclip demo-export --captions-only --clips " + JSON.stringify(result.receipt) + "\n"));
    return;
  }
  if (args.command === "list-recipes") {
    process.stdout.write((args.json ? JSON.stringify(recipeLibrary, null, 2)
      : recipeLibrary.map(({ id, recipe }) => id.padEnd(24) + recipe.name).join("\n")) + "\n");
    return;
  }
  if (args.command === "inspect-recipe" || args.command === "sanitize-recipe") {
    const report = await checkRecipeFile(args.videoPath, args.outDir);
    if (args.command === "inspect-recipe") {
      process.stdout.write(args.json ? JSON.stringify(report, null, 2) + "\n" : formatRecipeInspection(report));
    } else {
      if (!args.json) process.stderr.write(formatRecipeInspection(report));
      process.stdout.write(JSON.stringify(report.recipe, null, 2) + "\n");
    }
    return;
  }

  if (args.command === "doctor") {
    // LLM 未配置不是错误(transcribe 用不到),按"未配置"呈现
    let llm = null;
    try {
      llm = llmFromEnv();
    } catch {
      // 保持 null
    }
    const windows = args.windows || process.platform === "win32";
    const diagnose = () => runDoctor({ modelsRoot: modelsRoot(), cacheDir: cacheDir(), renderCacheDir: renderCacheDir(),
      evidenceCacheDir: evidenceCacheDir(), llm, windows, outDir: args.outDir });
    let report = await diagnose();
    const icon = { ok: "✅", warn: "⚠️", fail: "❌" } as const;
    if (!args.json && windows) process.stdout.write("Windows 排障模式 · 当前系统 " + process.platform +
      "。如果找不到工具，请确认 ffmpeg.exe 和 ffprobe.exe 位于用户 Path。\n");
    if (!args.json) for (const c of report.checks) {
      process.stdout.write(`${icon[c.status]} ${c.name}:${c.detail}\n`);
      if (c.fix) process.stdout.write(`   ↳ ${c.fix}\n`);
    }
    if (args.download && report.missingCoreModels.length > 0) {
      const mb = (n: number): number => Math.round(n / (1024 * 1024));
      for (const asset of report.missingCoreModels) {
        await ensureModel(modelsRoot(), asset, (p) => {
          const pct = Math.min(100, Math.round((p.downloadedBytes / p.totalBytes) * 100));
          const verb = p.phase === "extract" ? "解压" : "下载";
          process.stderr.write(`\r${verb} ${asset.id}:${pct}%(${mb(p.downloadedBytes)}/${mb(p.totalBytes)}MB)   `);
        });
        process.stderr.write(`\r✅ ${asset.id} 已就绪${" ".repeat(24)}\n`);
      }
      report = await diagnose();
      if (!args.json) process.stdout.write("默认管线模型下载完成，已重新检查。\n");
    } else if (!args.json && report.missingCoreModels.length > 0) {
      process.stdout.write(`有 ${report.missingCoreModels.length} 个默认管线模型未安装,可加 --download 现在下好。\n`);
    }
    const ok = !report.checks.some((c) => c.status === "fail");
    if (args.json) process.stdout.write(JSON.stringify({ ok, platform: process.platform, windows,
      ignoreScripts: /^(1|true)$/i.test(process.env.npm_config_ignore_scripts ?? ""),
      checks: report.checks, missingCoreModels: report.missingCoreModels.map(model => model.id) }, null, 2) + "\n");
    if (!ok) process.exitCode = 1;
    return;
  }

  if (args.command === "feedback") {
    const result = await importPerformanceFile(userDataDir(), args.videoPath);
    process.stdout.write(`已导入 ${result.imported} 条发布表现,跳过 ${result.skipped} 条无效记录;本地共学习 ${result.total} 条。\n`);
    process.stdout.write(`${performanceReport(result.entries)}\n`);
    return;
  }

  if (args.command === "feedback-report") {
    const entries = await loadPerformanceMemory(userDataDir());
    process.stdout.write(args.json ? `${JSON.stringify(entries, null, 2)}\n` : `${performanceReport(entries)}\n`);
    return;
  }

  if (args.command === "review") {
    const target = resolve(args.videoPath);
    if (args.feedbackPath) {
      const result = await verifyReviewFeedback(target, resolve(args.feedbackPath));
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
      return;
    }
    const reviewInput = await loadReviewPageInputFromDir(target, { defaultPlatform: args.platform });
    if (args.portable) {
      const receipt = await writePortableReview(reviewInput, args.outDir);
      process.stdout.write(args.json ? JSON.stringify(receipt, null, 2) + "\n"
        : "仅分享这个审片目录 " + receipt.directory + "\n" + receipt.files.join("\n") + "\n");
      return;
    }
    const defaultOut = join(target.toLowerCase().endsWith(".json") ? dirname(target) : target, "review.html");
    const outPath = args.outDir ? resolve(args.outDir) : defaultOut;
    const receipt = await writeReviewPage(outPath, reviewInput);
    if (args.json) process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
    else process.stdout.write(`已生成离线手机框审阅页(${receipt.clipCount} 条切片): ${receipt.outputPath}\n`);
    return;
  }

  if (args.command === "bilingual") {
    const primaryFile = resolve(args.videoPath);
    const primaryRaw = await readFile(primaryFile, "utf8");
    const inferExt = (p: string): SubtitleTrackFormat | undefined => {
      const ext = extname(p).toLowerCase();
      if (ext === ".srt") return "srt";
      if (ext === ".vtt") return "vtt";
      if (ext === ".json") return "json";
      return undefined;
    };
    const primaryCues = parseSubtitleCues(primaryRaw, inferExt(primaryFile));
    const secondaryCues = args.secondaryPath
      ? parseSubtitleCues(await readFile(resolve(args.secondaryPath), "utf8"), inferExt(args.secondaryPath))
      : undefined;
    const doc = buildBilingualSubtitles(primaryCues, secondaryCues, {
      vertical: args.vertical === true,
      maxPrimaryUnits: args.maxPrimaryUnits,
      maxSecondaryUnits: args.maxSecondaryUnits,
      cjkCpsWarn: args.cjkCps,
      latinCpsWarn: args.latinCps,
      primaryStyle: {
        ...(args.primarySize !== undefined ? { fontSize: args.primarySize } : {}),
        ...(args.primaryColor ? { primaryColor: args.primaryColor } : {}),
        ...(args.primaryMarginV !== undefined ? { marginV: args.primaryMarginV } : {}),
      },
      secondaryStyle: {
        ...(args.secondarySize !== undefined ? { fontSize: args.secondarySize } : {}),
        ...(args.secondaryColor ? { primaryColor: args.secondaryColor } : {}),
        ...(args.secondaryMarginV !== undefined ? { marginV: args.secondaryMarginV } : {}),
      },
    });
    const format = args.bilingualFormat ?? "ass";
    const stem = basename(primaryFile, extname(primaryFile));
    const outputs: Record<string, string> = {};
    const writeOne = async (fmt: BilingualExportFormat, content: string): Promise<void> => {
      let targetPath: string;
      if (args.outDir && format !== "all" && args.outDir.toLowerCase().endsWith(`.${fmt}`)) {
        targetPath = resolve(args.outDir);
      } else {
        const dir = args.outDir ? resolve(args.outDir) : dirname(primaryFile);
        await mkdir(dir, { recursive: true });
        targetPath = join(dir, `${stem}.bilingual.${fmt}`);
      }
      await mkdir(dirname(targetPath), { recursive: true });
      await writeFile(targetPath, content, "utf8");
      outputs[fmt] = targetPath;
    };
    if (format === "ass" || format === "all") await writeOne("ass", exportBilingualAss(doc));
    if (format === "srt" || format === "all") await writeOne("srt", exportBilingualSrt(doc));
    if (format === "vtt" || format === "all") await writeOne("vtt", exportBilingualVtt(doc));

    if (args.json) {
      process.stdout.write(`${JSON.stringify({ outputs, report: doc.report, style: doc.style, cues: doc.cues }, null, 2)}\n`);
    } else {
      const files = Object.entries(outputs).map(([k, v]) => `${k.toUpperCase()}: ${v}`).join("\n");
      process.stdout.write(
        `双语字幕光学排版完成（${doc.report.cueCount} 条，已对齐 ${doc.report.alignedCount} 条）\n` +
          `阅读速率: 主轨平均 ${doc.report.avgPrimaryCps} / 峰值 ${doc.report.maxPrimaryCps} CPS` +
          (doc.report.alignedCount > 0 ? ` · 副轨平均 ${doc.report.avgSecondaryCps} / 峰值 ${doc.report.maxSecondaryCps} CPS` : "") + "\n" +
          (doc.report.hotspotCueIds.length > 0
            ? `⚠ 过快热力提醒（${doc.report.fastCueCount} 偏快 / ${doc.report.criticalCueCount} 严重）: 第 ${doc.report.hotspotCueIds.join(", ")} 条\n`
            : "✅ 阅读速率全部处于舒适区间\n") +
          `${files}\n`
      );
    }
    return;
  }

  if (args.command === "master") {
    const inputPath = resolve(args.videoPath);
    const ext = extname(inputPath) || ".mp4";
    const stem = basename(inputPath, ext);
    const outputPath = args.outDir ? resolve(args.outDir) : join(dirname(inputPath), `${stem}-mastered${ext}`);
    const report = await masterAudioTrack({
      inputPath,
      outputPath,
      preset: args.loudnessPreset ?? "youtube",
      targetI: args.targetI,
      targetTp: args.targetTp,
      targetLra: args.targetLra,
      bgm: args.bgmPath
        ? {
            bgmPath: resolve(args.bgmPath),
            bgmGainDb: args.bgmGainDb,
            duckDb: args.duckDb,
            attackMs: args.attackMs,
            releaseMs: args.releaseMs,
          }
        : undefined,
      signal,
    });
    if (args.json) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      const b = report.before ? `${report.before.integratedLufs} LUFS / ${report.before.truePeakDb} dBTP` : "N/A";
      const a = report.after ? `${report.after.integratedLufs} LUFS / ${report.after.truePeakDb} dBTP` : "N/A";
      process.stdout.write(
        `音频母带完成 (${report.preset}, ${report.mode}): ${report.outputPath}\n` +
          `实测前: ${b} → 实测后: ${a} (目标 ${report.target.integratedLufs} LUFS / ${report.target.truePeakDb} dBTP)\n` +
          (report.ducking ? `BGM 自动避让: ${basename(report.ducking.bgmPath)} (电平 ${report.ducking.bgmGainDb}dB, 避让 -${report.ducking.duckDb}dB, ${report.ducking.attackMs}/${report.ducking.releaseMs}ms)\n` : "") +
          (report.withinTolerance ? "✅ 实测响度落在广播容差内\n" : "⚠ 实测响度超出容差，请检查源音频\n")
      );
    }
    return;
  }

  if (args.command === "fcpxml") {
    const sourcePath = resolve(args.videoPath);
    const clipsJson = JSON.parse(await readFile(resolve(args.clipsPath!), "utf8")) as
      | { clips?: Array<Record<string, unknown>> }
      | Array<Record<string, unknown>>;
    const rawList = Array.isArray(clipsJson) ? clipsJson : (clipsJson.clips ?? []);
    const fcpxmlClips: FcpxmlClipInput[] = rawList
      .map((c, idx): FcpxmlClipInput | null => {
        const title = String(c.title ?? `Clip ${idx + 1}`).trim() || `Clip ${idx + 1}`;
        const rawPieces = Array.isArray(c.sourcePieces)
          ? c.sourcePieces
          : Array.isArray(c.segments)
            ? c.segments
            : null;
        if (rawPieces && rawPieces.length > 0) {
          const segments = (rawPieces as Array<{ startSec?: unknown; endSec?: unknown }>)
            .map((s) => ({ startSec: Number(s.startSec), endSec: Number(s.endSec) }))
            .filter((s) => Number.isFinite(s.startSec) && Number.isFinite(s.endSec) && s.endSec > s.startSec);
          if (segments.length === 0) return null;
          return {
            title,
            segments,
            hook: typeof c.hook === "string" ? c.hook : undefined,
            score: typeof c.score === "number" ? c.score : undefined,
            reason: typeof c.reason === "string" ? c.reason : undefined,
          };
        }
        const startSec = Number(c.sourceStartSec ?? c.startSec);
        const endSec = Number(c.sourceEndSec ?? c.endSec);
        if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) return null;
        return {
          title,
          startSec,
          endSec,
          hook: typeof c.hook === "string" ? c.hook : undefined,
          score: typeof c.score === "number" ? c.score : undefined,
          reason: typeof c.reason === "string" ? c.reason : undefined,
        };
      })
      .filter((c): c is FcpxmlClipInput => c !== null);

    if (fcpxmlClips.length === 0) throw new Error("clips.json 中没有有效的时间区间");
    const media = await probeMedia(sourcePath).catch(() => null);
    const fps = args.fps ?? (media?.timelineFps || media?.fps || 30);
    const stem = basename(sourcePath, extname(sourcePath));
    const outPath = args.outDir ? resolve(args.outDir) : join(dirname(sourcePath), `${stem}-hotclip.fcpxml`);
    const { xml } = await writeFcpxml(outPath, {
      sourcePath,
      sourceName: basename(sourcePath),
      sourceDurationSec: media?.durationSec ?? 0,
      fps,
      width: args.vertical ? 1080 : (media?.width || 1920),
      height: args.vertical ? 1920 : (media?.height || 1080),
      sourceWidth: media?.width || undefined,
      sourceHeight: media?.height || undefined,
      hasVideo: media?.hasVideo ?? true,
      hasAudio: media?.hasAudio ?? true,
      clips: fcpxmlClips,
    });
    if (args.json) {
      process.stdout.write(
        `${JSON.stringify({ outputPath: outPath, clipCount: fcpxmlClips.length, fps, xmlBytes: Buffer.byteLength(xml, "utf8") }, null, 2)}\n`
      );
    } else {
      process.stdout.write(`已导出 FCPXML v1.10 时间线(${fcpxmlClips.length} 条切片): ${outPath}\n`);
    }
    return;
  }

  if (args.command === "export-beatdeck") {
    const transcriptFile = resolve(args.videoPath);
    const transcriptRaw = await readFile(transcriptFile, "utf8");
    const inferExt = (p: string): SubtitleTrackFormat | undefined => {
      const ext = extname(p).toLowerCase();
      if (ext === ".srt") return "srt";
      if (ext === ".vtt") return "vtt";
      if (ext === ".json") return "json";
      return undefined;
    };
    const highlights = args.clipsPath
      ? parseHotClipHighlightsInput(await readFile(resolve(args.clipsPath), "utf8"))
      : undefined;
    const secondaryCues = args.secondaryPath
      ? parseSubtitleCues(await readFile(resolve(args.secondaryPath), "utf8"), inferExt(args.secondaryPath))
      : undefined;
    const aspectRatio =
      args.beatdeckAspectRatio ??
      (args.vertical === false ? "16:9" : args.vertical === true ? "9:16" : undefined);

    const exported = buildBeatDeckRecipeFromHotClip(transcriptRaw, {
      title: args.beatdeckTitle,
      template: args.beatdeckTemplate,
      aspectRatio,
      theme: args.beatdeckTheme,
      resolution: args.beatdeckResolution,
      fps: args.fps,
      bpm: args.beatdeckBpm,
      highlights,
      secondaryCues,
      maxScenes: args.beatdeckMaxScenes,
    });

    let writtenPath: string | null = null;
    if (args.outDir) {
      writtenPath = resolve(args.outDir);
      await mkdir(dirname(writtenPath), { recursive: true });
      await writeFile(writtenPath, `${JSON.stringify(exported.recipe, null, 2)}\n`, "utf8");
    }

    if (args.json) {
      process.stdout.write(
        `${JSON.stringify(
          {
            outputPath: writtenPath,
            summary: exported.summary,
            transitions: exported.transitions,
            recipe: exported.recipe,
          },
          null,
          2,
        )}\n`,
      );
    } else if (writtenPath) {
      process.stdout.write(
        `已导出 BeatDeck 动效配方 (${exported.summary.requestedTemplate} → ${exported.summary.resolvedTemplate}, ` +
          `${exported.summary.aspectRatio} ${exported.summary.width}×${exported.summary.height}@${exported.summary.fps}fps, ` +
          `${exported.summary.sceneCount} 个场景, ${exported.summary.bpm} BPM): ${writtenPath}\n`,
      );
    } else {
      process.stdout.write(`${JSON.stringify(exported.recipe, null, 2)}\n`);
    }
    return;
  }

  if (args.command === "multicam") {
    if (args.multicamAction === "sync") {
      const files = args.multicamInputs ?? [];
      const angleInputs = files.map((filePath, idx) => {
        const id = idx === 0 ? "CAM_A" : idx === 1 ? "CAM_B" : idx === 2 ? "WIDE" : `CAM_${idx + 1}`;
        const role = id === "WIDE" ? ("wide" as const) : ("speaker" as const);
        const speakerId = role === "speaker" ? `SPK_${String(idx + 1).padStart(2, "0")}` : undefined;
        return { id, label: `${id} (${basename(filePath)})`, role, speakerId, filePath };
      });
      const report = await syncMultiCamFiles(angleInputs, {
        maxLagSec: args.multicamMaxLagSec,
        sampleRate: args.multicamSampleRate,
        signal,
      });
      // Include source file paths sidecar when writing sync.json so direct/render can chain seamlessly
      const reportWithSources = {
        ...report,
        angles: report.angles.map((a, idx) => ({ ...a, filePath: resolve(files[idx]) })),
      };
      if (args.outDir) {
        const outPath = resolve(args.outDir);
        await mkdir(dirname(outPath), { recursive: true });
        await writeFile(outPath, `${JSON.stringify(reportWithSources, null, 2)}\n`, "utf8");
      }
      if (args.json) {
        process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      } else {
        process.stdout.write(`GCC-PHAT 多机位同步完成 (参考机位: ${report.referenceAngleId}, 共同重叠: ${report.sharedOverlapMs}ms)\n`);
        for (const a of report.angles) {
          const sign = a.offsetMs >= 0 ? "+" : "";
          process.stdout.write(
            `  - ${a.id} [${a.role}]: ${sign}${a.offsetMs}ms (lag=${a.lagSamples}, conf=${a.confidence}, p2m=${a.peakToMeanRatio}, ${a.locked ? "LOCKED" : "LOW_CONF"})\n`
          );
        }
      }
      return;
    }

    if (args.multicamAction === "direct") {
      type SyncFileAngle = MultiCamSyncReport["angles"][number] & { filePath?: string };
      const syncRaw = JSON.parse(await readFile(resolve(args.multicamSyncPath!), "utf8")) as Omit<MultiCamSyncReport, "angles"> & {
        angles: SyncFileAngle[];
      };
      let speakerSegments: MultiCamSpeakerSegment[] = [];
      let transcriptWords: MultiCamTranscriptWord[] = [];
      if (args.multicamTranscriptPath) {
        const tRaw = JSON.parse(await readFile(resolve(args.multicamTranscriptPath), "utf8")) as unknown;
        const obj = tRaw as { segments?: unknown[]; words?: MultiCamTranscriptWord[] };
        if (Array.isArray(obj.segments) && obj.segments.length > 0) {
          const first = obj.segments[0] as Record<string, unknown>;
          if (typeof first.startSec === "number") {
            speakerSegments = transcriptToSpeakerSegments(tRaw as Transcript);
            transcriptWords = transcriptToMultiCamWords(tRaw as Transcript);
          } else {
            speakerSegments = obj.segments as MultiCamSpeakerSegment[];
            transcriptWords = Array.isArray(obj.words) ? obj.words : [];
          }
        }
      }

      const angleDefs: MultiCamAngleDefinition[] = syncRaw.angles.map((a) => ({
        id: a.id,
        label: a.label,
        role: a.role,
        speakerId: a.speakerId,
        mediaFile: a.mediaFile,
        filePath: a.filePath,
        offsetMs: a.offsetMs,
        confidence: a.confidence,
        durationMs: a.durationMs,
        rmsEnergy: a.rmsEnergy,
        rmsHopMs: a.rmsHopMs,
      }));
      const directorPlan = planMultiCamDirectorCut(angleDefs, speakerSegments, {
        preRollMs: args.multicamPreRollMs,
        minShotMs: args.multicamMinShotMs,
        maxContinuousShotMs: args.multicamMaxShotMs,
        crosstalkToWide: args.multicamCrosstalkWide,
        openingWideMs: args.multicamOpeningWideMs,
      });

      const compiledEdit = compileMultiCamRippleEdit(
        directorPlan,
        transcriptWords,
        args.multicamDeleteWords ?? [],
        {
          autoCutFillers: args.multicamAutoCutFillers === true,
          crossfadeMs: args.multicamCrossfadeMs,
        }
      );

      if (args.outDir) {
        const outPath = resolve(args.outDir);
        await mkdir(dirname(outPath), { recursive: true });
        await writeFile(outPath, `${JSON.stringify({ directorPlan, compiledEdit }, null, 2)}\n`, "utf8");
      }
      if (args.multicamCutBridgeOut) {
        const p = resolve(args.multicamCutBridgeOut);
        await mkdir(dirname(p), { recursive: true });
        await writeFile(p, `${JSON.stringify(exportMultiCamCutBridgePatch(compiledEdit, { fps: args.fps }), null, 2)}\n`, "utf8");
      }
      if (args.multicamCutStudioOut) {
        const p = resolve(args.multicamCutStudioOut);
        await mkdir(dirname(p), { recursive: true });
        await writeFile(
          p,
          `${JSON.stringify(exportMultiCamCutStudioBundle(compiledEdit, { fps: args.fps, width: args.multicamWidth, height: args.multicamHeight }), null, 2)}\n`,
          "utf8"
        );
      }

      if (args.json) {
        process.stdout.write(`${JSON.stringify({ directorPlan, compiledEdit }, null, 2)}\n`);
      } else {
        process.stdout.write(
          `自动导播完成: ${directorPlan.stats.shotCount} 镜 (平均 ${directorPlan.stats.avgShotMs}ms, 抢话全景 ${directorPlan.stats.crosstalkCuts}, 节奏切镜 ${directorPlan.stats.pacingCutaways}), 文本删剪节省 ${compiledEdit.savedMs}ms\n`
        );
      }
      return;
    }

    if (args.multicamAction === "render") {
      const rawPlan = JSON.parse(await readFile(resolve(args.multicamPlanPath!), "utf8")) as
        | CompiledMultiCamEdit
        | MultiCamDirectorPlan
        | { compiledEdit?: CompiledMultiCamEdit; directorPlan?: MultiCamDirectorPlan };
      let compiled: CompiledMultiCamEdit;
      if ("compiledEdit" in rawPlan && rawPlan.compiledEdit) {
        compiled = rawPlan.compiledEdit;
      } else if ("schema" in rawPlan && rawPlan.schema === "hotclip.multicam-edit.v1") {
        compiled = rawPlan;
      } else if ("schema" in rawPlan && rawPlan.schema === "hotclip.multicam-director.v1") {
        compiled = compileMultiCamRippleEdit(rawPlan, [], [], { crossfadeMs: args.multicamCrossfadeMs });
      } else if ("directorPlan" in rawPlan && rawPlan.directorPlan) {
        compiled = compileMultiCamRippleEdit(rawPlan.directorPlan, [], [], { crossfadeMs: args.multicamCrossfadeMs });
      } else {
        throw new Error("无效的多机位计划文件：需要 compiledEdit 或 directorPlan JSON");
      }

      const result = await renderMultiCamMp4(compiled, resolve(args.outDir!), {
        width: args.multicamWidth,
        height: args.multicamHeight,
        fps: args.fps,
        crossfadeMs: args.multicamCrossfadeMs,
        signal,
      });

      if (args.multicamCutBridgeOut) {
        const p = resolve(args.multicamCutBridgeOut);
        await mkdir(dirname(p), { recursive: true });
        await writeFile(p, `${JSON.stringify(exportMultiCamCutBridgePatch(compiled, { fps: result.graph.fps }), null, 2)}\n`, "utf8");
      }
      if (args.multicamCutStudioOut) {
        const p = resolve(args.multicamCutStudioOut);
        await mkdir(dirname(p), { recursive: true });
        await writeFile(
          p,
          `${JSON.stringify(exportMultiCamCutStudioBundle(compiled, { fps: result.graph.fps, width: result.graph.width, height: result.graph.height }), null, 2)}\n`,
          "utf8"
        );
      }

      if (args.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        process.stdout.write(
          `多机位成片已渲染: ${result.outputPath} (${result.probe.width}×${result.probe.height}, ${result.probe.durationSec.toFixed(2)}s, ${(result.sizeBytes / 1024).toFixed(1)} KB)\n`
        );
      }
      return;
    }

    if (args.multicamAction === "demo") {
      const demo = await runMultiCamDemo(resolve(args.outDir!), {
        width: args.multicamWidth,
        height: args.multicamHeight,
        fps: args.fps,
        signal,
      });
      if (args.json) {
        process.stdout.write(`${JSON.stringify(demo, null, 2)}\n`);
      } else {
        const camB = demo.syncReport.angles.find((a) => a.id === "CAM_B");
        const wide = demo.syncReport.angles.find((a) => a.id === "WIDE");
        process.stdout.write(
          `HotClip Multi-Cam Demo 完成 → ${demo.outDir}\n` +
            `  GCC-PHAT 同步: CAM_B ${camB?.offsetMs ?? 0}ms (真值 +420ms, conf=${camB?.confidence ?? 0}), WIDE ${wide?.offsetMs ?? 0}ms (真值 -180ms, conf=${wide?.confidence ?? 0})\n` +
            `  自动导播 + 文本删词: ${demo.compiledEdit.segments.length} 段切机, 删词 ${demo.compiledEdit.deletedWordCount} 个, 省 ${demo.compiledEdit.savedMs}ms, 音频微淡化 ${demo.compiledEdit.audioSplices.length} 处\n` +
            `  成片 MP4: ${demo.files.programMp4} (${demo.renderResult.probe.width}×${demo.renderResult.probe.height}, ${demo.renderResult.probe.durationSec.toFixed(2)}s)\n` +
            `  工程包: cutbridge.timeline-patch.v1.json & cutstudio.project.v1.json\n`
        );
      }
      return;
    }
  }

  const glossary = args.clipsPath || args.previewRecipe ? [] : await loadGlossary(userDataDir());

  // 参考画像:用户显式给的输入,分析失败要说清并按无参考继续(不静默丢)
  const loadReference = async (): Promise<ReferenceProfile | undefined> => {
    if (!args.referencePath) return undefined;
    process.stderr.write("分析对标视频节奏…\n");
    try {
      const p = await analyzeReferenceVideo(args.referencePath, {
        modelsRoot: modelsRoot(),
        cacheDir: cacheDir(),
        evidenceCacheDir: evidenceCacheDir(),
        glossary,
        signal,
      });
      const cuts = p.cutsPerMin !== null ? `·镜头 ${p.cutsPerMin} 切/分` : "";
      const unit = p.zh ? "字" : "词";
      process.stderr.write(
        `参考画像:时长 ${Math.round(p.durationSec)}s·语速 ${p.speechRate}${unit}/秒·句长 ${p.avgSentenceLen}${unit}${cuts}·钩子「${p.hookLine.slice(0, 20)}」\n`
      );
      return p;
    } catch (e) {
      process.stderr.write(`⚠ 对标视频分析失败,按无参考继续:${e instanceof Error ? e.message : String(e)}\n`);
      return undefined;
    }
  };

  if (args.command === "transcribe") {
    const t = await transcribeCached(args.videoPath, modelsRoot(), cacheDir(), glossary, signal, args.subtitlePath, { engineId: args.engineId, localServiceUrl: args.localServiceUrl, restart: args.restart });
    if (args.json) process.stdout.write(`${JSON.stringify(t, null, 2)}\n`);
    else for (const s of t.segments) process.stdout.write(`[${fmtClock(s.startSec)}] ${s.text}\n`);
    if (args.subtitlePath) process.stderr.write(t.engine === "subtitle-json" ? "已导入字幕词表。\n" :
      "已导入字幕，句内字词时间为估算，请复核字幕时间与自动切点。\n");
    process.stderr.write(`语言:${t.language} 时长:${fmtClock(t.durationSec)} 共 ${t.segments.length} 句\n`);
    return;
  }

  if (args.command === "highlights") {
    const llm = llmFromEnv();
    const reference = await loadReference();
    process.stderr.write(args.subtitlePath ? "导入字幕中(字词时间为估算)…\n" : "转写中(带缓存)…\n");
    const transcript = await transcribeCached(args.videoPath, modelsRoot(), cacheDir(), glossary, signal, args.subtitlePath, { engineId: args.engineId, localServiceUrl: args.localServiceUrl, restart: args.restart });
    process.stderr.write("AI 找爆点中…\n");
    const candidates = await detectForPipeline(args.videoPath, transcript, {
      modelsRoot: modelsRoot(),
      evidenceCacheDir: evidenceCacheDir(),
      llm,
      maxClips: args.maxClips,
      genre: args.genre,
      clipLength: args.clipLength,
      reference,
      // 桌面审阅台积累的本机偏好,CLI 检测同享(只读)
      reviewMemory: await loadReviewMemory(userDataDir()),
      performanceMemory: await loadPerformanceMemory(userDataDir()),
      signal,
    });
    if (candidates.length === 0) {
      process.stderr.write("没有找到值得切的爆点候选。\n");
      return;
    }
    const rows = candidates.map((c) => ({
      id: c.id,
      start: fmtClock(c.startSec),
      end: fmtClock(c.endSec),
      startSec: c.startSec,
      endSec: c.endSec,
      title: c.title,
      hook: c.hook,
      score: c.score,
      reason: c.reason,
      recommended: c.recommended,
      reviewNote: c.reviewNote || undefined,
      visualEvidence: c.visualEvidence,
    }));
    if (args.json) {
      process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
    } else {
      for (const r of rows) {
        const mark = r.recommended ? "✅" : "⚠️ 不建议发布";
        process.stdout.write(`#${r.id} [${r.start}-${r.end}] 评分 ${r.score} ${mark}\n  ${r.title}\n  钩子:${r.hook}\n`);
      }
    }
    return;
  }

  if (args.command === "clip") {
    const { options, preview } = await cliRecipeOptions(args);
    if (args.previewRecipe) {
      process.stdout.write(JSON.stringify(preview, null, 2) + "\n");
      return;
    }
    for (const warning of preview?.warnings ?? []) process.stderr.write(warning + "\n");
    if (args.clipsPath && args.subtitlePath) {
      const result = await renderRecipeSelection(args.videoPath, args.clipsPath, args.subtitlePath, {
        ...options, captionsOnly: args.captionsOnly, subtitleTime: args.subtitleTime, autoEnhance: args.autoEnhance, denoiseMode: args.denoiseMode,
        loudnessPreset: args.loudnessPreset, twoPassMastering: args.twoPassLoudness, outDir: args.outDir,
        fontsDir, signal,
      });
      process.stdout.write(args.json ? JSON.stringify(result, null, 2) + "\n"
        : "已按固定选段导出 " + result.clips.length + " 条视频到 " + result.outDir + "\n" +
          (result.reviewDirectory ? "仅分享新的审片目录 " + result.reviewDirectory + "\n" : ""));
      return;
    }
    const llm = llmFromEnv();
    const reference = await loadReference();
    const outcome = await autoClip(args.videoPath, {
      modelsRoot: modelsRoot(),
      cacheDir: cacheDir(),
      renderCacheDir: renderCacheDir(),
      evidenceCacheDir: evidenceCacheDir(),
      llm,
      ...options,
      genre: args.genre,
      captions: args.captions,
      autoEnhance: args.autoEnhance,
      denoiseMode: args.denoiseMode,
      loudnessPreset: args.loudnessPreset,
      twoPassMastering: args.twoPassLoudness,
      subtitlePath: args.subtitlePath,
      asr: { engineId: args.engineId, localServiceUrl: args.localServiceUrl, restart: args.restart },
      signal,
      outDir: args.outDir,
      reference,
      reviewMemory: await loadReviewMemory(userDataDir()),
      performanceMemory: await loadPerformanceMemory(userDataDir()),
      fontsDir,
      glossary,
      onStage: (stage) => {
        const label = { transcribing: args.subtitlePath ? "导入字幕中(字词时间为估算)…" : "转写中(带缓存)…", detecting: "AI 找爆点中…", exporting: "出片中…" }[stage];
        process.stderr.write(`${label}\n`);
      },
    });
    if (outcome.exported.length === 0) {
      process.stderr.write("AI 复评后没有建议发布的切片(候选都被判定为弱钩子)。可用 highlights 命令查看全部候选与复评意见。\n");
      return;
    }
    if (args.json) {
      process.stdout.write(
        `${JSON.stringify(
          {
            outDir: outcome.outDir,
            clips: outcome.exported.map((r) => ({
              file: basename(r.path),
              path: r.path,
              durationSec: Math.round(r.durationSec * 1000) / 1000,
              colorConverted: Boolean(r.colorConverted),
              colorConversionSkipped: Boolean(r.colorConversionSkipped),
              colorInspectionFailed: Boolean(r.colorInspectionFailed),
              audioEnhancement: r.audioEnhancement ?? null,
              qa: r.qa ?? null,
            })),
          },
          null,
          2
        )}\n`
      );
      return;
    }
    process.stdout.write(`已导出 ${outcome.exported.length} 条切片到 ${outcome.outDir}\n`);
    for (const r of outcome.exported) {
      const c = outcome.candidates.find((x) => x.id === r.id);
      const colorNote = r.colorConverted
        ? " · HDR→SDR"
        : r.colorConversionSkipped
          ? " · HDR 色彩路径不支持,未转换"
          : r.colorInspectionFailed
            ? " · 色彩信息检查失败"
            : "";
      const audioNote = r.audioEnhancement ? ` · 音频:${r.audioEnhancement}` : "";
      process.stdout.write(`- ${basename(r.path)} (${Math.round(r.durationSec)}s, 评分 ${c?.score ?? "?"}${colorNote}${audioNote}) ${c?.title ?? ""}\n`);
      if (r.qa && r.qa.status === "warn") {
        process.stdout.write(`  ⚠ 质检:${r.qa.issues.join(";")}\n`);
      }
      if (r.qa?.repair?.applied) {
        process.stdout.write(`  🔧 已自动修复:${r.qa.repair.actions.join("、")}\n`);
      }
    }
    const warned = outcome.exported.filter((r) => r.qa?.status === "warn").length;
    process.stdout.write(
      warned > 0
        ? `出片质检:${warned} 条有告警(详见 clips.json 的 qa 字段)\n`
        : "出片质检:全部通过(黑屏/长静音/响度/时长/切点/违禁词复核)\n"
    );
    process.stdout.write("附带 clips.json(标题/评分/时间码/回执/质检)与每条封面 JPG。\n");
    return;
  }

  throw new Error(`未知命令: ${args.command}\n\n${USAGE}`);
}

// 仅作为入口执行时才跑主流程(单测只 import parseCliArgs)
if (require.main === module) {
  const abort = new AbortController();
  const cancel = (): void => abort.abort();
  const cancellable = ["transcribe", "highlights", "clip", "demo-export"].includes(process.argv[2]);
  if (cancellable) { process.once("SIGINT", cancel); process.once("SIGTERM", cancel); }
  main(abort.signal).catch((e) => {
    const stopped = process.argv[2] === "demo-export" ? "示例导出已停止。\n"
      : "Stopped. Completed local transcription windows can resume on the next run.\n";
    process.stderr.write(abort.signal.aborted ? stopped : `${describeSubtitleImportError(e)}\n`);
    process.exitCode = abort.signal.aborted ? 130 : 1;
  }).finally(() => { process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel); });
}
