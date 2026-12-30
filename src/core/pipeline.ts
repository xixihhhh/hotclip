import { QwenLocalEngine } from "./transcribe/qwen-local";
import { createLocalAsrEngine, isLocalAsrEngineId } from "./transcribe/registry";
import type { RecipeSettings } from "./episode-recipes";
import { clipTimelineWords, readCaptionCuts } from "./caption-lock";
import { DEFAULT_CAMERA } from "../shared/game-camera";
import type { SpeechRunOptions, DetectionOptions, BrandStyle } from "../shared/api-types";
import { parseGenre } from "./genre";
import { isClipLength, normalizeMaxClips } from "../shared/detection-options";
/**
 * 自动切片公共管线(无 UI 依赖):转写(带缓存)→ 信号采集 → LLM 找爆点 →
 * 导出推荐切片。MCP Server 与录播监听(watch 文件夹)共用同一条路径,
 * 与桌面端"一键全自动"产出保持一致。
 */
import { join, dirname, basename, extname, resolve } from "path";
import { readFile, stat } from "fs/promises";
import type { GlossaryEntry, LlmConfig, Transcript, HighlightCandidate } from "../shared/api-types";
import { applyGlossaryToTranscript } from "../shared/glossary";
import { importSubtitleFile } from "./subtitle-import";
import { readTranscriptCache, writeTranscriptCache } from "./transcribe/cache";
import { detectHighlights } from "./highlight/detect";
import { collectSignalsEvidence, detectShotBoundariesEvidence } from "./media-evidence";
import { buildReferenceProfile, type ReferenceProfile } from "./reference";
import type { ReviewRecord } from "./review-memory";
import type { PerformanceEntry } from "./performance-memory";
import type { CreatorProfile } from "./creator-profile";
import { collectEmotionSignal } from "./emotion";
import { collectDanmakuSignal } from "./danmaku";
import { collectVoiceEmotionSignal } from "./voice-emotion";
import { discoverInfoJsonSidecar } from "./url-import";
import { youtubeHeatmapPeaks } from "./signals";
import { exportClips, sanitizeFilename, type ExportedClip, type ExportRenderOptions } from "./export";
import { sliceWords } from "./subtitle";
import { wordsInPieces } from "../shared/pieces";
import { probeMedia } from "./probe";
import { planColorRender } from "./color";
import type { AnalysisVideoOptions } from "./analysis-video";

export interface AutoClipConfig extends DetectionOptions, RecipeSettings {
  brand?: BrandStyle;
  bgmPath?: string;
  modelsRoot: string;
  cacheDir: string;
  /** Explicit UTF-8 SRT/WebVTT transcript for this source; bypasses ASR/cache. */
  subtitlePath?: string;
  asr?: SpeechRunOptions & { engineId?: string };
  /** Reusable bounded base-render cache; omit to disable. */
  renderCacheDir?: string;
  /** Reusable bounded source-analysis evidence; omit to disable. */
  evidenceCacheDir?: string;
  llm: LlmConfig;
  /** 输出目录;缺省源视频旁 `<名>-hotclip/`。 */
  outDir?: string;
  /** 字幕字体目录(烧录 CJK 一致性)。 */
  fontsDir?: string;
  /** 热词词表(转写后自动应用;字幕/找爆点/文案全用修正后文本)。 */
  glossary?: GlossaryEntry[];
  captions?: boolean;
  /** Opt-in local signalstats-based picture correction; neutral footage is untouched. */
  autoEnhance?: boolean;
  /** Optional audio cleanup for unattended/headless exports; omitted means unchanged/off. */
  denoiseMode?: "basic" | "smart";
  /** EBU R128 loudness target preset (youtube | bilibili | podcast | broadcast). */
  loudnessPreset?: import("../shared/audio-mastering").LoudnessPresetId;
  /** Enable true two-pass EBU R128 mastering. */
  twoPassMastering?: boolean;
  /** Optional BGM auto-ducking tuning. */
  bgmDucking?: { bgmGainDb?: number; duckDb?: number; attackMs?: number; releaseMs?: number };
  /** 参考爆款画像(analyzeReferenceVideo 的产物);选段向它的节奏靠拢。 */
  reference?: ReferenceProfile;
  /** 本机审阅记忆(桌面审阅台积累的采用/否决样例);选段向用户口味靠拢。 */
  reviewMemory?: ReviewRecord[];
  /** 真实发布表现记忆(CSV/JSON 导入);选段向观众验证过的模式靠拢。 */
  performanceMemory?: PerformanceEntry[];
  /** 创作者频道风格档案(人物/热梗/栏目主题/开场钩子偏好)。 */
  creatorProfile?: CreatorProfile | null;
  onStage?: (stage: "transcribing" | "detecting" | "exporting") => void;
  signal?: AbortSignal;
}

export interface AutoClipResult {
  outDir: string;
  transcript: Transcript;
  candidates: HighlightCandidate[];
  /** AI 复评后建议发布并成功导出的切片。 */
  exported: ExportedClip[];
}

/**
 * 端侧转写(SenseVoice,带缓存;首次自动下载模型)。缓存永远存 ASR 原始
 * 结果,词表在读取侧应用——词表更新后同素材重放替换即可,不重跑 ASR。
 */
export async function transcribeCached(
  videoPath: string,
  modelsRoot: string,
  cacheDir: string,
  glossary?: GlossaryEntry[],
  signal?: AbortSignal,
  subtitlePath?: string,
  asr: SpeechRunOptions & { engineId?: string } = {}
): Promise<Transcript> {
  signal?.throwIfAborted();
  // User-supplied text is authoritative, including on failure. Never silently
  // replace it with ASR or run ASR glossary corrections over reviewed subtitles.
  if (subtitlePath !== undefined) return importSubtitleFile(videoPath, subtitlePath, signal);
  const s = await stat(videoPath).catch(() => null);
  if (!s || !s.isFile()) throw new Error(`文件不存在或不可读: ${videoPath}`);
  const fileStat = { size: s.size, mtimeMs: s.mtimeMs };
  const applied = (t: Transcript): Transcript => applyGlossaryToTranscript(t, glossary ?? []).transcript;
  const engineId = asr.engineId ?? "sensevoice";
  if (engineId !== "qwen3" && !isLocalAsrEngineId(engineId)) throw new Error("Unknown local ASR engine");
  const cached = !asr.restart && engineId !== "qwen3" ? await readTranscriptCache(cacheDir, videoPath, fileStat, engineId) : undefined;
  if (cached) return applied(cached);
  const engine = engineId === "qwen3" ? new QwenLocalEngine(asr.localServiceUrl) : createLocalAsrEngine(engineId, modelsRoot);
  const t = await engine.transcribe(videoPath, { ...asr, signal, cacheDir });
  if (engineId !== "qwen3") await writeTranscriptCache(cacheDir, videoPath, fileStat, engineId, t).catch(() => {});
  return applied(t);
}

/**
 * 分析参考爆款 → 风格画像:端侧转写(带缓存)+ 全片镜头检测。
 * 转写失败上抛(用户显式给的输入,静默丢弃是坑);镜头检测失败退 null 维度。
 */
export async function analyzeReferenceVideo(
  refPath: string,
  cfg: Pick<AutoClipConfig, "modelsRoot" | "cacheDir" | "evidenceCacheDir" | "glossary" | "signal">
): Promise<ReferenceProfile> {
  const transcript = await transcribeCached(refPath, cfg.modelsRoot, cfg.cacheDir, cfg.glossary, cfg.signal);
  const durationSec =
    transcript.durationSec > 0
      ? transcript.durationSec
      : transcript.segments[transcript.segments.length - 1]?.endSec ?? 0;
  const media = await probeMedia(refPath).catch(() => null);
  const analysis: AnalysisVideoOptions = media?.hasVideo
    ? { videoStreamIndex: media.videoStreamIndex, color: planColorRender(media) }
    : {};
  const boundaries = await detectShotBoundariesEvidence({
    videoPath: refPath,
    startSec: 0,
    endSec: durationSec,
    modelsRoot: cfg.modelsRoot,
    evidenceDir: cfg.evidenceCacheDir,
    signal: cfg.signal,
    analysis,
  }).catch(() => null);
  return buildReferenceProfile(transcript, boundaries);
}

/** 找爆点(与桌面端同款证据链:响度/镜头 + 表情峰值,全部 fail-open)。 */
export async function detectForPipeline(
  videoPath: string,
  transcript: Transcript,
  cfg: Pick<AutoClipConfig, "modelsRoot" | "evidenceCacheDir" | "llm" | "maxClips" | "clipLength" | "genre" | "episode" | "reference" | "reviewMemory" | "performanceMemory" | "creatorProfile" | "signal">
): Promise<HighlightCandidate[]> {
  const selection = validateDetectionOptions(cfg);
  if (transcript.segments.length === 0) throw new Error("转写结果为空(可能是无人声素材)");
  const media = await probeMedia(videoPath).catch(() => null);
  const analysis: AnalysisVideoOptions = media?.hasVideo
    ? { videoStreamIndex: media.videoStreamIndex, color: planColorRender(media) }
    : {};
  const signals = await collectSignalsEvidence({
    videoPath,
    evidenceDir: cfg.evidenceCacheDir,
    signal: cfg.signal,
    analysis,
  }).catch((error) => {
    if (cfg.signal?.aborted) throw error;
    return undefined;
  });
  // 弹幕热度(零配置):录播姬随录播落的同名 .xml 自动发现——录播监听场景的
  // 主证据。它只是读个文件,先于贵信号采集:弹幕峰值(观众逐秒投的票)要
  // 参与引导表情/语音情绪的采样预算,笑声和表情最该去观众炸锅的地方找
  const danmaku = await collectDanmakuSignal(videoPath, transcript.durationSec);
  // Signal #10 (fail-open): discover yt-dlp `.info.json` sidecar for YouTube Most-Replayed
  // heatmap & chapters so audience replay peaks guide sampling & highlight scoring.
  const ytMeta = await discoverInfoJsonSidecar(videoPath).catch(() => null);
  const ytHeatmapPeaks = ytMeta?.heatmap
    ? youtubeHeatmapPeaks(ytMeta.heatmap, transcript.durationSec)
    : [];
  const guided =
    danmaku || ytHeatmapPeaks.length > 0 || (ytMeta?.chapters && ytMeta.chapters.length > 0)
      ? {
          loudPeaks: [],
          cutDense: [],
          ...signals,
          ...(danmaku ? { danmakuPeaks: danmaku.danmakuPeaks } : {}),
          ...(ytMeta?.heatmap ? { heatmapSamples: ytMeta.heatmap } : {}),
          ...(ytHeatmapPeaks.length > 0 ? { heatmapPeaks: ytHeatmapPeaks } : {}),
          ...(ytMeta?.chapters && ytMeta.chapters.length > 0 ? { chapters: ytMeta.chapters } : {}),
        }
      : signals;
  const emotion = await collectEmotionSignal({
    videoPath,
    durationSec: transcript.durationSec,
    modelsRoot: cfg.modelsRoot,
    signals: guided,
    analysis,
  }).catch(() => null);
  // 语音情绪/笑声掌声(零配置,复用已装的 SenseVoice 权重):文字稿看不见的那半条证据
  const voice = await collectVoiceEmotionSignal({
    videoPath,
    durationSec: transcript.durationSec,
    modelsRoot: cfg.modelsRoot,
    signals: guided,
  }).catch(() => null);
  const merged =
    emotion || voice
      ? {
          loudPeaks: [],
          cutDense: [],
          ...guided,
          ...(emotion ? { emotionPeaks: emotion.emotionPeaks } : {}),
          ...(voice
            ? { voiceEmotionPeaks: voice.voiceEmotionPeaks, audioEventPeaks: voice.audioEventPeaks }
            : {}),
        }
      : guided;
  const outcome = await detectHighlights(
    transcript, cfg.llm, cfg.signal, merged,
    undefined, selection.clipLength, undefined, cfg.reference, cfg.reviewMemory,
    selection.genre, cfg.episode ? { episode: cfg.episode } : undefined, cfg.performanceMemory, cfg.maxClips, cfg.creatorProfile
  );
  return outcome.candidates.slice(0, selection.maxClips);
}

/** Validate before ASR/model work; also used by recording IPC entry points. */
export function validateDetectionOptions(value: unknown = {}): DetectionOptions & { maxClips: number } {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid detection options");
  const options = value as DetectionOptions;
  if (options.clipLength !== undefined && !isClipLength(options.clipLength)) {
    throw new Error("clipLength: short | standard | long | extended");
  }
  if (options.genre !== undefined && (!options.genre || typeof options.genre !== "object" || Array.isArray(options.genre))) throw new Error("genre must be an object");
  if (options.genre?.id !== undefined && typeof options.genre.id !== "string") throw new Error("genre.id must be a string");
  if (options.genre?.custom !== undefined && typeof options.genre.custom !== "string") throw new Error("genre.custom must be a string");
  return {
    clipLength: options.clipLength,
    maxClips: normalizeMaxClips(options.maxClips),
    genre: parseGenre(options.genre?.id, options.genre?.custom),
  };
}

type ClipRenderConfig = RecipeSettings & { reviewPage?: boolean; captionsOnly?: boolean; subtitleTime?: "source" | "clip" } & Pick<AutoClipConfig, "bgmPath" | "brand" | "captions" |
  "fontsDir" | "autoEnhance" | "denoiseMode" | "loudnessPreset" | "twoPassMastering" | "bgmDucking" | "signal" | "outDir">;

function headlessRenderOptions(cfg: ClipRenderConfig): ExportRenderOptions {
  const vertical = cfg.vertical !== false;
  return {
    vertical,
    alsoLandscape: vertical && cfg.alsoLandscape,
    chapterLayout: cfg.chapterLayout,
    captionStyle: cfg.captions === false || cfg.captionStyle === "none" ? undefined : cfg.captionStyle ?? "keyword",
    jumpCut: cfg.jumpCut ?? true,
    cleanFillers: cfg.cleanFillers ?? true,
    titleCard: cfg.titleCard ?? true,
    keepBreath: cfg.keepBreath,
    cutRetakes: cfg.cutRetakes,
    templateJitter: cfg.templateJitter,
    speakerLabels: cfg.speakerLabels,
    openingHook: cfg.openingHook,
    autoZoom: cfg.autoZoom,
    trimUi: cfg.trimUi,
    gameCamera: vertical && cfg.gameCameraEnabled ? cfg.cameraRegion ?? DEFAULT_CAMERA : undefined,
    brand: cfg.brand,
    bgmPath: cfg.bgmPath || undefined,
    normalizeLoudness: true,
    loudnessPreset: cfg.loudnessPreset,
    twoPassMastering: cfg.twoPassMastering,
    bgmDucking: cfg.bgmDucking,
    autoEnhance: Boolean(cfg.autoEnhance),
    denoise: Boolean(cfg.denoiseMode),
    denoiseMode: cfg.denoiseMode,
    fontsDir: cfg.fontsDir,
  };
}

/** Replay manually chosen ranges with a reviewed subtitle track. No model,
 * reference analysis or automatic shot snapping is needed in this mode. */
export async function renderRecipeSelection(videoPath: string, clipsPath: string, subtitlePath: string, cfg: ClipRenderConfig) {
  const file = await stat(clipsPath);
  if (!file.isFile() || file.size > 1024 * 1024) throw new Error("请使用不超过 1 MB 的选段清单");
  let selection;
  try { selection = JSON.parse(await readFile(clipsPath, "utf8")); }
  catch { throw new Error("选段清单无法读取，请检查 JSON 格式"); }
  if (!cfg.captionsOnly && (!Array.isArray(selection) || !selection.length)) throw new Error("请提供已确认起止秒数的选段列表");
  // A clip sidecar is safe to infer only at the exact path in a single-clip
  // receipt. A renamed copy uses an explicit time base, never a duration guess.
  const sameSidecar = cfg.captionsOnly && selection?.clips?.length === 1 &&
    selection.clips[0]?.subtitleFile === basename(subtitlePath) && resolve(dirname(subtitlePath)) === resolve(dirname(clipsPath));
  const relative = cfg.subtitleTime === "clip" || (cfg.subtitleTime === undefined && sameSidecar);
  const mediaDuration = cfg.captionsOnly ? (await probeMedia(videoPath, cfg.signal)).durationSec : undefined;
  const locked = mediaDuration !== undefined ? readCaptionCuts(selection, mediaDuration) : undefined;
  let timelineDuration = mediaDuration;
  if (relative) {
    if (locked?.clips.length !== 1) throw new Error("成片时间字幕需对应一个选段，请使用单条选段的清单");
    const { trim, segments, intro } = locked.clips[0].cutLock;
    timelineDuration = trim ? trim.endSec - trim.startSec : segments.reduce((sum, p) => sum + p.endSec - p.startSec, 0)
      + (intro ? intro.endSec - intro.startSec : 0);
  }
  const transcript = await importSubtitleFile(videoPath, subtitlePath, cfg.signal, timelineDuration);
  if (locked && !Array.isArray(selection)) {
    const identity = selection.sourceIdentity;
    const src = await stat(videoPath);
    if ((identity && (identity.size !== src.size || identity.mtimeMs !== src.mtimeMs)) ||
        (!identity && typeof selection.source === "string" && resolve(selection.source) !== resolve(videoPath))) {
      throw new Error("选段清单与当前原片不匹配，请选用原素材");
    }
    if ((selection.options?.bgm && !cfg.bgmPath) || (selection.options?.brand?.watermark && !cfg.brand?.watermark)) {
      throw new Error("原版使用了音乐或水印，请用 --recipe 和 --music / --logo 重新绑定原文件");
    }
  }
  const effective = { ...locked?.layout, ...Object.fromEntries(Object.entries(cfg).filter(([, value]) => value !== undefined)) };
  const options = headlessRenderOptions(effective);
  const clips = locked ? locked.clips.map((clip) => ({
    ...clip, ...(relative ? clipTimelineWords(clip.cutLock, transcript.segments.flatMap((s) => s.words))
      : { words: sliceWords(transcript, clip.startSec, clip.endSec) }),
  })) : (selection as Array<Record<string, unknown>>).slice(0, normalizeMaxClips(cfg.maxClips)).map((row, i) => {
    const { startSec, endSec, title } = row ?? {};
    if (typeof startSec !== "number" || typeof endSec !== "number" || !Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec ||
        endSec > transcript.durationSec || row.pieces || row.segments) throw new Error("请检查第 " + (i + 1) + " 条的起止秒数");
    return { id: i + 1, startSec, endSec, manualBounds: true,
      title: typeof title === "string" && title.trim() ? title.trim().slice(0, 100) : "Clip " + (i + 1),
      words: options.captionStyle ? sliceWords(transcript, startSec, endSec) : undefined };
  });
  const outDir = cfg.outDir ?? join(dirname(videoPath), sanitizeFilename(basename(videoPath, extname(videoPath)), "video") +
    (locked ? "-hotclip-captions" : "-hotclip"));
  const exported = await exportClips(videoPath, clips, outDir, { ...options, reviewPage: cfg.reviewPage, captionsOnly: cfg.captionsOnly, subtitleFile: true }, undefined, cfg.signal);
  const deliveryId = exported[0]?.deliveryId;
  return {
    outDir,
    ...(deliveryId ? { deliveryId, reviewDirectory: exported[0].reviewDirectory } : {}),
    clips: exported.map(({ path, durationSec, qa, cutLock, deliveryId, mediaDigest, reviewDirectory, reviewMediaDigest }) => ({
      path, durationSec, qa: qa ?? null, cutLock, deliveryId, mediaDigest, reviewDirectory, reviewMediaDigest,
    })),
  };
}

/** 全托管一条龙:转写 → 找爆点 → 导出推荐条(竖屏/字幕/跳剪/响度默认全开)。 */
export async function autoClip(videoPath: string, cfg: AutoClipConfig): Promise<AutoClipResult> {
  const selection = validateDetectionOptions(cfg);
  cfg.signal?.throwIfAborted();
  cfg.onStage?.("transcribing");
  const transcript = await transcribeCached(videoPath, cfg.modelsRoot, cfg.cacheDir, cfg.glossary, cfg.signal, cfg.subtitlePath, cfg.asr);
  cfg.signal?.throwIfAborted();
  cfg.onStage?.("detecting");
  const candidates = await detectForPipeline(videoPath, transcript, cfg);
  cfg.signal?.throwIfAborted();
  // 无人值守只发「建议发」档:质量门判需人审/弃的没有人看过,不能自动发出去
  // (gate 缺省 = 信号候选/复评没跑,沿用 recommended 的老语义)
  const publishable = candidates.filter((c) => c.recommended && (c.gate === undefined || c.gate === "publish"));
  const outDir =
    cfg.outDir ?? join(dirname(videoPath), `${sanitizeFilename(basename(videoPath, extname(videoPath)), "video")}-hotclip`);
  if (publishable.length === 0) return { outDir, transcript, candidates, exported: [] };
  cfg.onStage?.("exporting");
  const render = headlessRenderOptions(cfg);
  const exported = await exportClips(
    videoPath,
    publishable.map((c) => ({
      id: c.id,
      title: c.title,
      startSec: c.startSec,
      endSec: c.endSec,
      // 多片段拼接:段清单带下去,词表只取真正剪进去的那几段
      pieces: c.pieces && c.pieces.length > 1 ? c.pieces : undefined,
      words: render.captionStyle
        ? c.pieces && c.pieces.length > 1
          ? wordsInPieces(sliceWords(transcript, c.startSec, c.endSec), c.pieces)
          : sliceWords(transcript, c.startSec, c.endSec)
        : undefined,
      keywords: c.keywords,
      meta: {
        hook: c.hook,
        score: c.score,
        reason: c.reason,
        text: c.text,
        recommended: c.recommended,
        reviewNote: c.reviewNote,
        teaser: c.teaser,
        visualEvidence: c.visualEvidence,
      },
    })),
    outDir,
    {
      ...render,
      faceTrack: render.vertical && !cfg.centerCrop,
      snapToShots: true,
      modelsRoot: cfg.modelsRoot,
      renderCacheDir: cfg.renderCacheDir,
      evidenceCacheDir: cfg.evidenceCacheDir,
      genreId: selection.genre?.id,
    },
    undefined,
    cfg.signal
  );
  return { outDir, transcript, candidates, exported };
}
