/**
 * The platform-agnostic API contract between the UI and the pipeline backend.
 *
 * The renderer depends ONLY on this interface — never on Electron directly.
 * Implementations:
 *  - Electron: preload bridges these calls over IPC to src/main (current).
 *  - Browser dev / future web platform: an HTTP or mock implementation
 *    (see renderer/src/api/provider.ts). This seam is what makes a future
 *    web deployment a new adapter, not a rewrite.
 */

/** Normalized description of an imported media file. */
export interface MediaInfo {
  durationSec: number;
  hasVideo: boolean;
  hasAudio: boolean;
  width: number;
  height: number;
  fps: number;
  bitRate: number;
  videoCodec: string;
  /** Global stream index selected for rendering; optional for legacy checkpoints/adapters. */
  videoStreamIndex?: number;
  audioCodec: string;
  /** Global stream index selected for audio; optional for legacy checkpoints/adapters. */
  audioStreamIndex?: number;
  /** Optional for backwards compatibility with persisted sessions and adapters. */
  pixelFormat?: string;
  bitDepth?: number;
  colorPrimaries?: string;
  colorTransfer?: string;
  colorSpace?: string;
  colorRange?: string;
  hdrPeakNits?: number;
}

/** How a word's time range was obtained. Absent means a legacy transcript. */
export type WordTimingSource = "native" | "aligned" | "interpolated" | "edited" | "estimated";

/** One timed token/word (zh engines emit per-character tokens — same shape). */
export interface TranscriptWord {
  text: string;
  startSec: number;
  endSec: number;
  /** Diarization speaker id (0-based); absent when diarization didn't run. */
  speaker?: number;
  /** Categorical timing provenance; never presented as fabricated numeric confidence. */
  timingSource?: WordTimingSource;
  /** Descript-style text-based cutting: true when struck through for deletion. */
  excluded?: boolean;
}

export interface TimingQualitySpan {
  startSec: number;
  endSec: number;
  text: string;
  wordCount: number;
}

export interface AlignmentQualityReport {
  matchedFrac: number;
  alignedWords: number;
  interpolatedWords: number;
  /** Absolute source-media time ranges that still relied on interpolation. */
  uncertainSpans: TimingQualitySpan[];
}

export type SubtitleQualityIssueCode =
  | "invalid-timing"
  | "overlap"
  | "reading-speed"
  | "short-display"
  | "oversize-token"
  | "uncertain-timing";

export interface SubtitleQualityIssue {
  code: SubtitleQualityIssueCode;
  severity: "warning" | "error";
  startSec: number;
  endSec: number;
  value?: number;
  wordCount?: number;
}

export interface SubtitleQualityReport {
  status: "pass" | "warn" | "error";
  lineCount: number;
  maxCps: number;
  uncertainWords: number;
  issues: SubtitleQualityIssue[];
}

/** A sentence-ish unit built from words; the granularity shown in the editor. */
export interface TranscriptSegment {
  id: number;
  startSec: number;
  endSec: number;
  text: string;
  words: TranscriptWord[];
  /** Dominant diarization speaker id (0-based); absent when not diarized. */
  speaker?: number;
  /** 本句被热词词表自动修正过(逐句稿/审阅台打标记用)。 */
  glossaryApplied?: boolean;
  /** Descript-style text-based cutting: true when the whole segment is struck through. */
  excluded?: boolean;
}

/** 热词词表词条:ASR 惯性错词 → 正确写法(人名/品牌/术语)。 */
export interface GlossaryEntry {
  wrong: string;
  right: string;
}

export interface Transcript {
  /** Primary language detected/used, e.g. "zh", "en". */
  language: string;
  segments: TranscriptSegment[];
  /** Engine id that produced this (e.g. "sensevoice-local"). */
  engine: string;
  durationSec: number;
}

export type TranscribeStage =
  | "preparing"
  | "downloading-model"
  | "extracting-model"
  | "decoding"
  | "transcribing"
  | "finalizing";

/** Catalog facts + runtime state for one transcription engine choice. */
export interface AsrEngineInfo {
  id: string;
  kind: "local" | "cloud";
  langs: string[];
  sizeMB?: number;
  speed: 1 | 2 | 3;
  accuracy: 1 | 2 | 3;
  uploads: boolean;
  experimental?: boolean;
  /** Local model already on disk (no download needed). */
  installed: boolean;
}

export interface TranscribeProgressEvent {
  /** 0..1 fraction of the current stage's work. */
  fraction: number;
  stage: TranscribeStage;
  downloadedBytes?: number;
  totalBytes?: number;
  completedWindows?: number;
  totalWindows?: number;
  resumedWindows?: number;
}

export interface SpeechRunOptions {
  localServiceUrl?: string;
  restart?: boolean;
  language?: string;
}

export interface AlignmentRequest {
  segmentIds: number[];
  engine: "paraformer" | "qwen3";
  language?: string;
  localServiceUrl?: string;
}

export interface AlignmentPreview {
  segments: TranscriptSegment[];
  skipped: Array<{ id: number; reason: "unsupported-language" | "low-match" | "invalid-timing" }>;
  alignedWords: number;
  uncertainWords: number;
}

/** LLM connection settings (OpenAI-compatible endpoint; Atlas Cloud preset default). */
export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** 切片时长档:不同平台/账号定位的节奏(短=快节奏竖屏,长=B站/播客金句段)。 */
export type ClipLength = "short" | "standard" | "long" | "extended";

/** Shared selection settings for desktop, CLI, MCP and unattended tasks. */
export interface DetectionOptions {
  clipLength?: ClipLength;
  maxClips?: number;
  genre?: { id?: string; custom?: string };
}

/** 用户点题(v0.13):自然语言告诉 AI 本场重点找什么/明确不要什么。 */
export interface DetectBrief {
  episode?: import("./episode-structure").EpisodeStructure;
  /** 重点找:「只要讲到售后的部分」「重点找他聊创业失败的段落」。 */
  focus?: string;
  /** 明确排除:「不要抽奖和念弹幕」「排除开头暖场」。 */
  exclude?: string;
}

/** 两级漏斗第一级:本地小模型端点(Ollama 等 OpenAI 兼容接口,通常免 Key)。 */
export interface PrefilterConfig {
  baseUrl: string;
  model: string;
  /** 云端端点的 API Key(本地 Ollama 缺省)。 */
  apiKey?: string;
}

/** 漏斗省了多少:全文 vs 入围云端的部分(UI 展示与审计)。 */
export interface FunnelStats {
  totalSegments: number;
  keptSegments: number;
  totalChars: number;
  keptChars: number;
}

/** 视觉爆点信号的抽帧统计(UI 展示"看了多少帧、圈出几段")。 */
export interface VisionStats {
  framesTotal: number;
  framesScored: number;
  peakCount: number;
  /** 本轮跑的是全场扫描档(v0.13;快扫档缺省)。 */
  fullScan?: boolean;
  /** 全场扫描带出画面描述的时刻数(画面时刻线进了选段证据)。 */
  notedMoments?: number;
  /** Bounded full-scan notes retained for timestamped evidence search. */
  notes?: Array<{ t: number; energy: number; note: string; visibleText?: string[] }>;
  /** 候选段画面复核:复核条数(v0.12;未跑复核缺省)。 */
  candidatesReviewed?: number;
  /** 候选段画面复核:被加分/降分的条数。 */
  candidatesAdjusted?: number;
}

/** 表情峰值信号统计(零配置自动跑;UI 展示"看了几张脸、圈出几段")。 */
export interface EmotionStats {
  framesTotal: number;
  facesScored: number;
  peakCount: number;
}

/** 弹幕热度信号统计(自动发现同名 .xml;UI 展示"读了几条、圈出几段")。 */
export interface DanmakuStats {
  count: number;
  peakCount: number;
}

/** 语音情绪/音频事件信号统计(SenseVoice 短窗重扫;UI 展示"听了几窗、圈出几段")。 */
export interface VoiceTagStats {
  windowsPlanned: number;
  windowsScored: number;
  emotionPeakCount: number;
  eventPeakCount: number;
}

/** LLM 端点当前提供的模型清单(GET /models 的结果;失败时 ids 为空、error 有原因)。 */
export interface ModelListResult {
  ids: string[];
  error: string | null;
}

/** 多片段拼接里的一段源片区间(绝对源片时间);详见 core/pieces.ts。 */
export interface ClipPiece {
  startSec: number;
  endSec: number;
}

/** One AI-nominated clip candidate with frame-accurate boundaries. */
export interface HighlightCandidate {
  id: number;
  /** 跨度起点:多段拼接时 = 第一段的起点。 */
  startSec: number;
  /** 跨度终点:多段拼接时 = 最后一段的终点(≠ 成片时长)。 */
  endSec: number;
  /**
   * 多片段拼接的段清单(按时间序)。缺省或只有 1 段 = 普通连续切片。
   * 成片时长是各段之和,不是 endSec-startSec —— 一律用 clipDurationSec() 取。
   */
  pieces?: ClipPiece[];
  /** Verbatim transcript text covered by the clip. */
  text: string;
  /** Suggested post title (transcript language). */
  title: string;
  /** The opening hook line the clip leads with. */
  hook: string;
  /** Virality ranking score 0-100 — a RANKER, not a truth claim. */
  score: number;
  /** One-line reason ("why this clip") — the evidence chain seed. */
  reason: string;
  /**
   * How boundaries were located (match quality signal for the UI).
   * "signal" = 这条不是按原话切的,时间来自视听信号融合(跳舞/萌宠/户外这类
   * 文字稿没内容的品类只能这么来;见 core/highlight/moments.ts)。
   */
  boundary: "exact" | "anchored" | "segment" | "signal";
  /** 信号候选命中的证据种类(boundary="signal" 才有);UI 与回执展示证据链。 */
  signalEvidence?: string[];
  /** Verbatim in-clip keywords (caption emphasis); may be empty. */
  keywords: string[];
  /** Four-dimension virality breakdown (0-100 each) from the stage-2 reviewer. */
  scoreDims?: { hook: number; flow: number; value: number; trend: number };
  /** One-line reviewer reason per dimension; may be empty strings. */
  dimNotes?: { hook: string; flow: string; value: string; trend: string };
  /** Short suspense line (≤15 chars) usable as an on-video text hook. */
  teaser?: string;
  /** Stage-2 review verdict: false = the AI reviewer advises against publishing. */
  recommended: boolean;
  /** One-line reviewer note (why weak / why strong); may be empty. */
  reviewNote: string;
  /** Optional structured evidence from the already-enabled candidate vision review. */
  visualEvidence?: {
    score: number;
    scene: string;
    match: boolean;
    /** Short strings confidently readable in sampled frames; empty/absent means uncertain. */
    visibleText?: string[];
  };
  /**
   * 质量门三档(v0.13):publish=建议发 / review=有硬伤需人工确认 / drop=不建议发。
   * 缺省 = 没过质量门(信号候选/复评失败/老数据),UI 按普通候选对待。
   */
  gate?: "publish" | "review" | "drop";
  /** 质量门原因清单(LLM 复评 + 规则层硬伤,给人看的证据链)。 */
  gateNotes?: string[];
  /** 实用密度(v0.14 第十路):达线即「值得收藏」,发布文案转收藏/搜索导向。 */
  utility?: { score: number; hits: string[] };
  /** 用户手动调过切点(审阅台/微调按钮):导出时跳过镜头吸附,尊重人的决定。 */
  manualBounds?: boolean;
}

/** 审阅反馈回流:一条被审阅候选的最小特征(本地偏好档;够 LLM 认出"同类"即可)。 */
export interface ReviewedCandidate {
  title: string;
  hook: string;
  score: number;
  /** 片长(秒,取整)——时长偏好也是偏好。 */
  durationSec: number;
  keywords?: string[];
}

/** 一条平台发布结果;只含内容表现,不含账号凭据或本地目录。 */
export interface PerformanceEntry {
  /** HotClip 导出时生成的稳定内容 ID;与平台作品 id 分开。 */
  contentId?: string;
  id?: string;
  title: string;
  hook?: string;
  platform: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  durationSec?: number;
  keywords?: string[];
  publishedAt?: string;
  importedAt: string;
  matchConfidence?: "id" | "title-platform" | "title" | "ambiguous" | "unmatched";
}

export interface PerformanceMatchSummary {
  matched: number;
  unmatched: number;
  ambiguous: number;
  unmatchedTitles: string[];
  ambiguousTitles: string[];
}

export interface PerformanceImportResult {
  imported: number;
  skipped: number;
  total: number;
  correlation: PerformanceMatchSummary;
}

export interface PublishLedgerItem {
  contentId: string;
  filePath: string;
  title: string;
  hook?: string;
  platform: string;
  durationSec: number;
  keywords?: string[];
  exportedAt: string;
  metricsImportedAt?: string;
  /** Present only when this export belongs to a multi-version packaging experiment. */
  experimentId?: string;
  variantIndex?: number;
  variantTotal?: number;
  variantRole?: "control" | "challenger";
  experimentDimensions?: Array<"packaging" | "opening">;
}

export type PerformanceExperimentStatus =
  | "awaiting-metrics"
  | "incomplete-group"
  | "ambiguous-metrics"
  | "platform-mismatch"
  | "missing-publish-time"
  | "outside-window"
  | "low-sample"
  | "inconclusive"
  | "directional";

export interface PerformanceExperimentVariant {
  contentId: string;
  title: string;
  index: number;
  role: "control" | "challenger";
  views?: number;
  weightedEngagementRate?: number;
  publishedAt?: string;
}

/** Conservative local comparison; "directional" is evidence, never a causal claim. */
export interface PerformanceExperiment {
  experimentId: string;
  platform: string;
  dimensions: Array<"packaging" | "opening">;
  variantTotal: number;
  measuredVariants: number;
  status: PerformanceExperimentStatus;
  createdAt: string;
  leaderContentId?: string;
  relativeLiftPct?: number;
  absoluteLiftPoints?: number;
  variants: PerformanceExperimentVariant[];
}

/** 设置中心展示的数据摘要;赢家/弱项使用同一套本地质量分排序。 */
export interface PerformanceSummary {
  total: number;
  platforms: string[];
  winners: PerformanceEntry[];
  laggards: PerformanceEntry[];
  publishing: {
    total: number;
    awaitingMetrics: number;
    measured: number;
    recent: PublishLedgerItem[];
  };
  experiments: {
    total: number;
    ready: number;
    awaiting: number;
    insufficient: number;
    recent: PerformanceExperiment[];
  };
}

/** Burned-in caption style choices (none = no captions; web styles = Chromium overlay templates). */
export type CaptionStyleChoice =
  | "none"
  | "karaoke"
  | "keyword"
  | "pop"
  | "hormozi"
  | "minimal"
  | import("./caption-templates").WebCaptionStyle;

/** 水印配置:PNG 烧进画面一角。 */
export interface BrandWatermark {
  /** 图片绝对路径(建议透明底 PNG)。 */
  path: string;
  corner: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  /** 不透明度 0..1。 */
  opacity: number;
}

export const TITLE_STYLES = ["plate", "outline", "brandPlate"] as const;
export type TitleStyle = (typeof TITLE_STYLES)[number];

/**
 * 品牌样式预设:一次配置,每条切片复用——竞品把这个锁在付费墙后。
 * 全部可选;缺省字段走内置默认,输出与未配置时逐字节一致。
 */
export interface BrandStyle {
  /** 主高亮色 "#RRGGBB":卡拉OK点亮/关键词强调/开场钩子/气泡渐变同源。 */
  highlightColor?: string;
  /** 字号缩放(三档 0.68/1/1.18,自由数值也接受)。 */
  fontScale?: number;
  /** Top title overlay; older presets use the translucent dark plate. */
  titleStyle?: TitleStyle;
  /** Self-contained HotClip / ClipForge title, independent of caption styling. */
  titleDesign?: import("./portable-brand").PortableBrand;
  /** 字幕高低位置(安全区内三档)。 */
  captionPosition?: "low" | "standard" | "high";
  /** logo 水印;不设则不烧。 */
  watermark?: BrandWatermark;
}

/** 品牌字幕字号三档;渲染层和导出管线共用,避免 Windows 安装版出现档位漂移。 */
export const FONT_SCALE_CHOICES = { small: 0.68, standard: 1, large: 1.18 } as const;

/**
 * 导出画质档 → x264 CRF。数值越小越清晰、文件越大;
 * high 保持历史默认(18),换档只影响体积与清晰度,不改变任何剪辑决策。
 */
export type ExportQuality = "high" | "standard" | "compact";

export const QUALITY_CRF: Record<ExportQuality, number> = {
  high: 18,
  standard: 23,
  compact: 28,
};

/** Local edit receipt. Exact source seconds are kept without rounding. */
export interface CutLock {
  startSec: number;
  endSec: number;
  segments: ClipPiece[];
  intro?: ClipPiece;
  trim?: { startSec: number; endSec: number; loudness: boolean };
  frameCount?: number;
}

/** Render options for the export step (UI toggles on the highlight list). */
export interface ExportOptions {
  /** Lock to the centre of a two-person shot instead of following faces. */
  centerCrop?: boolean;
  /** Keep the chapter plate and fit the full slide into the 16:9 companion. */
  chapterLayout?: boolean;
  captionsOnly?: boolean;
  cutLocks?: Record<number, CutLock>;
  /** Capture a manually positioned streamer camera above the full gameplay frame. */
  gameCamera?: import("./game-camera").CameraRegion;
  /** Center-crop reframe to 9:16 vertical (1080×1920) — short-video ready. */
  vertical: boolean;
  /** Caption style to burn into the picture. */
  captionStyle: CaptionStyleChoice;
  /** Splice out intra-clip silences for a tighter, hand-edited rhythm. */
  jumpCut: boolean;
  /** 保留呼吸口:跳剪剪长停顿时每个剪口多留一口气(~0.25s),不无缝贴死。 */
  keepBreath?: boolean;
  /** 说话人标签:多说话人切片换人时字幕行首加彩色「A:」(开了多人对谈才有标注)。 */
  speakerLabels?: boolean;
  /** 模板受控微扰:按切片种子小幅抖动字幕几何,批量出片不共享模板指纹。 */
  templateJitter?: boolean;
  /** Splice out hesitation sounds (嗯/呃/um/uh) and stutter repeats. */
  cleanFillers?: boolean;
  /** 剪掉重录废稿:同一句紧挨着说了两遍时只留最后一遍。 */
  cutRetakes?: boolean;
  /** 自动运镜:竖屏成片叠一层缓慢推拉镜头,固定机位不再死板。 */
  autoZoom?: boolean;
  /** 智能画面校正:按最终保留画面测量并克制修正明暗/反差/饱和度;默认关闭。 */
  autoEnhance?: boolean;
  /** 音效打点:whoosh 卡拼接缝/ding 卡情绪峰/pop 卡开场钩子,每条 ≤3 个。 */
  sfx?: boolean;
  /** BGM 文件路径:循环铺满全片、对人声闪避混入;空/缺省 = 不加。 */
  bgmPath?: string;
  /** 直播品类 id(genre.ts):导出侧用于跳剪静音阈值分档。 */
  genreId?: string;
  /** 精准切点:候选段用 Paraformer 二遍对齐修正词级时间戳(首次需下载 ~240MB 模型)。 */
  preciseAlign?: boolean;
  /** Auto-crop static screen-recording chrome (status bar, app UI, letterbox). */
  trimUi: boolean;
  /** Burn each clip's title into the top safe zone. */
  titleCard: boolean;
  /** Burn the AI teaser (悬念句) as a big opening hook over the first seconds. */
  openingHook?: boolean;
  /** Match audio to the -14 LUFS social loudness target (EBU R128). */
  normalizeLoudness?: boolean;
  /** EBU R128 target preset: youtube (-14), bilibili/podcast (-16), broadcast (-23). */
  loudnessPreset?: import("./audio-mastering").LoudnessPresetId;
  /** Run true two-pass EBU R128 mastering (measure Pass 1 + linear Pass 2). */
  twoPassMastering?: boolean;
  /** Vocal-envelope BGM auto-ducking parameters (gain/duck depth/attack/release). */
  bgmDucking?: { bgmGainDb?: number; duckDb?: number; attackMs?: number; releaseMs?: number };
  /** Enable bilingual optical wrapping, CPS proofing, and dual-style export. */
  bilingualOptical?: boolean;
  /** Bilingual sidecar export format (ass | srt | vtt). */
  bilingualFormat?: import("./bilingual-subtitles").BilingualExportFormat;
  /** Optional primary/secondary style overrides for dual-style ASS export. */
  bilingualStyle?: {
    primaryFontSize?: number;
    secondaryFontSize?: number;
    primaryColor?: string;
    secondaryColor?: string;
    primaryMarginV?: number;
    secondaryMarginV?: number;
  };
  /** 基础降噪:压直播回放常见底噪/电流声(高通×2+afftdn,先于响度标准化)。 */
  denoise?: boolean;
  /** `smart` runs the optional 48 kHz local speech enhancer; legacy callers default to `basic`. */
  denoiseMode?: "basic" | "smart";
  /** Mute transcript-timed occurrences of these user-controlled terms. */
  muteTerms?: string[];
  /** 精华合集:切片按时间序流复制拼成一支合集,附章节时间戳文本。 */
  compilation?: boolean;
  /** 高潮前置:钩子句剪成迷你片拼到切片开头再接完整正片(cold-open)。 */
  coldOpen?: boolean;
  /** 爆点闪现:情绪峰值的 0.3-1s 画面闪到开头再切回(视觉钩子版高潮前置)。 */
  flashForward?: boolean;
  /** 多画幅:竖屏之外再出一版横屏原画幅(竖版发抖音,横版发B站/YouTube)。 */
  alsoLandscape?: boolean;
  /** 品牌样式预设(高亮色/字号/位置/水印);缺省走内置默认。 */
  brand?: BrandStyle;
  /** 双语字幕:整句译文烧成主字幕下方的小号翻译轨;翻译失败静默跳过。 */
  translate?: { targetLang: string; llm: LlmConfig };
  /** 发布文案:每条切片生成标题+话题+简介,落 .post.txt 与 clips.json;失败静默跳过。 */
  publishCopy?: { llm: LlmConfig };
  /** 每条切片旁落同名 .srt 字幕文件(平台字幕上传/二次精修;双语时含译文行)。 */
  subtitleFile?: boolean;
  /** 输出目录落 timeline.edl——AI 切点交给 DaVinci/Premiere 重链源片精修。 */
  timeline?: boolean;
  /** 输出目录落 timeline.fcpxml(FCPXML v1.10)——导入 DaVinci Resolve / Final Cut Pro 精修。 */
  fcpxml?: boolean;
  /** 输出目录落离线手机壳审阅页 review.html(安全区叠层、变形度评分、一键批注反馈)。 */
  reviewPage?: boolean;
  /** 剪映草稿:每条切片一个草稿文件夹,拷进剪映草稿目录即可打开精修。 */
  jianyingDraft?: boolean;
  /** Text-based cutting: source-absolute [startSec, endSec] spans struck through for removal. */
  excludedRanges?: Array<{ startSec: number; endSec: number }>;
  /** AI 封面双档:volume=Seedream 走量 / premium=Nano Banana Pro 精品;需 Atlas 档 Key。 */
  aiCover?: { tier: "volume" | "premium"; llm: LlmConfig };
  /** AIGC 标识:画面显式标识 + 元数据隐式标识(发布平台要求 AIGC 声明时开启)。 */
  aigcLabel?: boolean;
  /** 留证包:每条切片流复制源片前后各 3 分钟(授权审核的原始录屏留存)。 */
  evidencePack?: boolean;
  /** 平台发布包:选中的平台 id 清单(platform-specs.ts);每平台落一个齐套文件夹。 */
  publishPack?: string[];
  /** 主题系列包:按重复关键词整理原版成片并生成顺序清单。 */
  seriesPack?: boolean;
  /** 一片多版:同一切片出 count 版差异化包装(含原版,2 或 3);需要 LLM。 */
  variants?: { count: number; llm: LlmConfig };
  /** 成片导出根目录(成片仍落其下的 <片名>/ 子目录);空/缺省 = 系统默认 ~/影片/HotClip。 */
  outDir?: string;
  /** 导出画质档;缺省 high——与历史默认(CRF 18)一致,升级不改变成片。 */
  quality?: ExportQuality;
  /** 可选创作者档案 ID:导出时自动应用档案中的口头禅/实体关键词强调偏好。 */
  creatorProfileId?: string;
  /** Needed for captions/jump-cut: source of word-level timestamps. */
  transcript?: Transcript;
}

/** UI 选出的渲染开关(ExportOptions 去掉 transcript 的可序列化子集)。 */
export type RenderToggles = Omit<ExportOptions, "transcript">;

/**
 * Detection result: the ranked candidates, plus the diarization-labeled
 * transcript when multi-speaker attribution ran — so the export path can
 * carry per-word speaker ids through to caption coloring.
 */
export interface DetectHighlightsResult {
  candidates: HighlightCandidate[];
  /** Present only when diarization labeled the transcript this run. */
  transcript?: Transcript;
  /** 本地初筛生效时的漏斗统计;未启用/回退全文时缺省。 */
  funnel?: FunnelStats;
  /** 视觉爆点信号生效时的抽帧统计;未启用/回退时缺省。 */
  vision?: VisionStats;
  /** 表情峰值信号生效时的统计;无人脸/模型不可用时缺省。 */
  emotion?: EmotionStats;
  /** 弹幕热度信号生效时的统计;视频旁没有同名弹幕 .xml 时缺省。 */
  danmaku?: DanmakuStats;
  /** 语音情绪/音频事件信号生效时的统计;未装本地转写模型时缺省。 */
  voice?: VoiceTagStats;
  /** 参考爆款画像(传了 referencePath 且分析成功才有)。 */
  reference?: ReferenceInfo | null;
  /** 参考视频分析失败原因(fail-open 按无参考继续,但失败必须让用户看见)。 */
  referenceError?: string;
}

/** 参考爆款画像(桌面端「参考爆款」入口;与 core/reference 的 ReferenceProfile 同构)。 */
export interface ReferenceInfo {
  durationSec: number;
  /** 语速:中文按字/秒,英文按词/秒。 */
  speechRate: number;
  avgSentenceLen: number;
  /** 镜头切换频率(次/分钟);检测失败或纯音频为 null。 */
  cutsPerMin: number | null;
  hookLine: string;
  zh: boolean;
}

/** One reversible human edit. AI detection/transcription results establish a new baseline instead. */
export type SessionEditCommand =
  | {
      kind: "selection";
      before: number[];
      after: number[];
    }
  | {
      kind: "candidate-update";
      candidateId: number;
      before: HighlightCandidate;
      after: HighlightCandidate;
    }
  | {
      kind: "candidate-add";
      candidate: HighlightCandidate;
      beforeSelected: number[];
      afterSelected: number[];
      beforeFocusedId: number | null;
      afterFocusedId: number | null;
    }
  | {
      kind: "transcript-update";
      changes: Array<{
        segmentId: number;
        before: TranscriptSegment;
        after: TranscriptSegment;
      }>;
    };

/** Two JSON-safe stacks; the final item in each array is the next command to replay. */
export interface SessionEditHistory {
  undo: SessionEditCommand[];
  redo: SessionEditCommand[];
}

/** Stable, restart-safe subset of the renderer's active editing session. */
export interface SessionCheckpoint {
  file: MediaInfo & { path: string };
  transcript: Transcript | null;
  candidates: HighlightCandidate[] | null;
  selected: number[];
  focusedId: number | null;
  stats: {
    funnel: FunnelStats | null;
    vision: VisionStats | null;
    emotion: EmotionStats | null;
    danmaku: DanmakuStats | null;
    voice: VoiceTagStats | null;
    reference: ReferenceInfo | null;
    referenceError: string | null;
  };
  diarize: boolean;
  referencePath: string | null;
  paramsDirty: boolean;
  /** Optional for backward compatibility with pre-v0.16 projects/checkpoints. */
  editHistory?: SessionEditHistory;
  savedAt: string;
}

/** Current relationship between a saved project and its source media. */
export type ProjectSourceStatus = "ready" | "offline" | "changed" | "corrupt";

/** Lightweight project metadata used by the workspace list. */
export interface ProjectSummary {
  id: string;
  name: string;
  sourcePath: string;
  sourceName: string;
  status: ProjectSourceStatus;
  hasTranscript: boolean;
  candidateCount: number;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
}

/** Opening an offline/changed/corrupt project returns metadata but no live session. */
export interface ProjectOpenResult {
  project: ProjectSummary;
  checkpoint: SessionCheckpoint | null;
}

/** One-shot startup payload, including idempotent legacy-session migration. */
export interface ProjectWorkspaceBootstrap {
  projects: ProjectSummary[];
  activeProjectId: string | null;
  active: ProjectOpenResult | null;
}

/** One exported clip file on disk. */
export interface ExportedClip {
  cutLock?: CutLock;
  deliveryId?: string;
  mediaDigest?: string;
  reviewDirectory?: string;
  reviewMediaDigest?: string;
  id: number;
  title: string;
  path: string;
  /** Cover JPG exported next to the clip (may be absent on failure). */
  coverPath?: string;
  sizeBytes: number;
  durationSec: number;
  /** Explicit PQ/HLG source was converted to social-compatible SDR BT.709. */
  colorConverted?: boolean;
  /** HDR was detected but its input colour path was incomplete or unsupported. */
  colorConversionSkipped?: boolean;
  /** Source probing failed, so HDR colour safety could not be evaluated. */
  colorInspectionFailed?: boolean;
  /** Effective audio cleanup tier; absent when disabled or from legacy adapters. */
  audioEnhancement?: "basic" | "learned" | "fallback" | "skipped";
  /** Two-pass EBU R128 loudness mastering & auto-ducking QC report. */
  audioMastering?: import("./audio-mastering").AudioMasteringReport | null;
  /** Bilingual optical layout & CPS proofing summary when bilingual export ran. */
  bilingualReport?: import("./bilingual-subtitles").BilingualSubtitleReport | null;
}

/** 审阅台时间轴的波形数据:每块的峰值振幅(0..1)。 */
export interface AudioPeaks {
  values: number[];
  /** 首块对应的源片绝对时间。 */
  startSec: number;
  /** 每块的秒数。 */
  hopSec: number;
}

/**
 * 工作台时间轴数据:全场响度/运动/弹幕热度曲线(每格 0..1)+ 缩略图胶片带。
 * 曲线画在时间轴上,「为什么选这段」从一段文字变成一眼可见的峰。
 * 各路 fail-open:没有的信号给空数组,时间轴照常渲染其余部分。
 */
export interface TimelineData {
  /** 每格一个值(0..1);空数组 = 无此信号。 */
  loudness: number[];
  motion: number[];
  danmaku: number[];
  /** 均匀抽帧的 JPEG base64(无 data: 前缀);空串格 = 该帧抽取失败。 */
  thumbs: string[];
  /** 曲线每格对应的秒数。 */
  binSec: number;
}

/** 录播监听的过程事件(渲染层控制面板展示)。 */
export interface WatchEvent {
  type: "found" | "transcribing" | "detecting" | "exporting" | "done" | "error";
  /** 文件名(展示用)。 */
  file: string;
  path: string;
  /** done:导出条数。 */
  clips?: number;
  outDir?: string;
  /** error:一句话原因。 */
  message?: string;
  at: number;
  /** Durable automation task correlated with this live event. */
  taskId?: string;
}

export type AutomationTaskStatus = "queued" | "running" | "completed" | "failed" | "cancelled" | "interrupted";
export type AutomationTaskStage = "queued" | "transcribing" | "detecting" | "exporting";

/** Local-only task/history item for unattended recording processing. */
export interface AutomationTask {
  id: string;
  sourcePath: string;
  sourceName: string;
  sourceSize: number;
  sourceMtimeMs: number;
  trigger: "folder" | "webhook" | "retry";
  status: AutomationTaskStatus;
  stage: AutomationTaskStage;
  attempts: number;
  /** Snapshot retained when retrying, even after desktop preferences change. */
  detection?: DetectionOptions;
  clips?: number;
  outDir?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExportProgressEvent {
  /** 1-based index of the clip currently being cut. */
  current: number;
  total: number;
  clipId: number;
  stage: "preparing" | "cutting" | "finalizing" | "done";
  preparation?: "translation" | "publish" | "variants" | "media";
  /** 当前切片的编码进度 0-1(ffmpeg 实时回报);切片间事件缺省。 */
  fraction?: number;
}

export interface UrlImportProgressEvent {
  stage: "downloading-tool" | "resolving" | "downloading-media" | "merging" | "done";
  /** 已知总量时为 0..1；解析或合并阶段可能省略。 */
  fraction?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  speedBytesPerSec?: number;
  etaSec?: number;
}

export interface UrlImportResult {
  /** 下载并合并后的本地媒体路径，后续完全复用本地文件管线。 */
  filePath: string;
}

export interface DiagnosticsCheck {
  id: string;
  name: string;
  status: "ok" | "warn" | "fail";
  detail: string;
  fix?: string;
}

export interface DiagnosticsReport {
  checks: DiagnosticsCheck[];
  missingCoreModels: number;
  generatedAt: string;
}

export interface DiagnosticsProgressEvent {
  modelId: string;
  current: number;
  total: number;
  phase: "download" | "extract";
  fraction: number;
}

export interface SampleProjectOpenResult {
  id: string;
  name: string;
  checkpoint: SessionCheckpoint;
  timeline: TimelineData;
}

export interface DanmakuAttachResult {
  path: string;
  offsetSec: number;
  stats: DanmakuStats;
}

export type PublishBridgeKind = "webhook" | "social-auto-upload" | "postiz";

export type PublishBridgePlatform =
  | "bilibili"
  | "douyin"
  | "youtube"
  | "tiktok"
  | "xiaohongshu"
  | "channels"
  | "reels";

export interface PublishBridgeConfig {
  enabled: boolean;
  kind: PublishBridgeKind;
  /** Webhook endpoint URL or Postiz API base URL. */
  url: string;
  /** Postiz API Key or Webhook auth token. */
  apiKey: string;
  /** Default Postiz integration ID (optional; only for Postiz). */
  integrationId?: string;
  /** Default target platform. */
  platform: PublishBridgePlatform;
}

export interface PublishBridgeTestResult {
  ok: boolean;
  status?: number;
  message: string;
}

export interface PublishBridgePushInput {
  title: string;
  description?: string;
  hashtags?: string[];
  videoPath?: string;
  mediaUrl?: string;
  coverPath?: string;
  platform?: PublishBridgePlatform;
  contentId?: string;
  hook?: string;
  aigcLabel?: boolean;
  /** 桌面端推送严格锁定草稿模式(主进程始终强制 draft: true)。 */
  draft?: true;
}

export interface PublishBridgePushResult {
  ok: true;
  adapter: PublishBridgeKind;
  platform: string;
  draft: true;
  status: "draft" | "scheduled" | "published" | "queued";
  remoteId?: string;
  remoteUrl?: string;
  contentId?: string;
}

export interface CreatorEntityInfo {
  name: string;
  role?: string;
  aliases?: string[];
}

export interface CreatorProfileInfo {
  version: 1;
  channelId: string;
  channelName: string;
  entities: CreatorEntityInfo[];
  catchphrases: string[];
  seriesThemes: string[];
  preferredHookStyles: string[];
  notes?: string;
  updatedAt: string;
}

export interface CreatorProfileSaveInput {
  channelId: string;
  channelName?: string;
  entities?: Array<string | CreatorEntityInfo>;
  catchphrases?: string[];
  seriesThemes?: string[];
  preferredHookStyles?: string[];
  notes?: string;
}

export interface HotClipApi {
  /** Open a file picker; resolves to a path/handle or null when cancelled. */
  selectMedia: () => Promise<string | null>;
  /** Open the built-in 60s zero-API-key interactive demo project. */
  openSampleProject: (locale?: "zh" | "en") => Promise<SampleProjectOpenResult>;
  /** Explicitly attach a Bilibili (.xml) or Douyin (.jsonl) danmaku file to the current video. */
  importDanmaku: (filePath: string, durationSec: number, offsetSec?: number) => Promise<DanmakuAttachResult | null>;
  /** Adjust the time offset (seconds) of the current video's danmaku signal and refresh stats. */
  setDanmakuOffset: (filePath: string, durationSec: number, offsetSec: number) => Promise<DanmakuAttachResult | null>;
  /** 下载 HTTP(S) 视频页面/直链到应用管理目录。 */
  importMediaUrl: (url: string) => Promise<UrlImportResult>;
  /** 订阅下载器安装、解析、媒体下载与合并进度。 */
  onUrlImportProgress: (cb: (p: UrlImportProgressEvent) => void) => () => void;
  /** 取消当前地址导入；已完整下载的旧文件不受影响。 */
  cancelUrlImport: () => void;
  /** Load the project library and restore the last active project when its source is valid. */
  projectWorkspaceGet: () => Promise<ProjectWorkspaceBootstrap>;
  /** Create and activate a project from a freshly probed source session. */
  projectCreate: (checkpoint: SessionCheckpoint, name?: string) => Promise<ProjectOpenResult | null>;
  /** Activate a saved project; offline/changed projects return no checkpoint until relinked. */
  projectOpen: (id: string) => Promise<ProjectOpenResult | null>;
  /** Save stable editing state into a specific project, guarded by its source fingerprint. */
  projectSave: (id: string, checkpoint: SessionCheckpoint) => Promise<boolean>;
  /** Rename project metadata without renaming or moving source media. */
  projectRename: (id: string, name: string) => Promise<ProjectSummary | null>;
  /** Delete only the app-managed project document; source media is never deleted. */
  projectDelete: (id: string) => Promise<boolean>;
  /** Reconnect an offline/changed project to a compatible, freshly probed media file. */
  projectRelink: (id: string, filePath: string) => Promise<ProjectOpenResult | null>;
  /** Leave the current project while keeping it in the library. */
  projectClose: () => Promise<void>;
  /** Restore the last stable editing session when the source fingerprint still matches. */
  sessionCheckpointGet: () => Promise<SessionCheckpoint | null>;
  /** Atomically save one active editing session; false means it exceeded the safety cap. */
  sessionCheckpointSave: (checkpoint: SessionCheckpoint) => Promise<boolean>;
  /** Forget the active session after the user deliberately starts over. */
  sessionCheckpointClear: () => Promise<void>;
  /** Probe a media file (duration/streams/fps); throws on unreadable input. */
  probeMedia: (filePath: string) => Promise<MediaInfo>;
  /** List selectable transcription engines with install state. */
  listAsrEngines: () => Promise<AsrEngineInfo[]>;
  /** Transcribe with the chosen engine; cloud engines need the user's API key. */
  transcribeMedia: (filePath: string, engineId?: string, apiKey?: string, options?: SpeechRunOptions) => Promise<Transcript>;
  cancelTranscribe: () => void;
  checkLocalSpeech: (url: string) => Promise<{ model: string; aligner: boolean; device: string }>;
  previewAlignment: (filePath: string, transcript: Transcript, request: AlignmentRequest) => Promise<AlignmentPreview>;
  cancelAlignment: () => void;
  /** Import existing subtitle text against the source duration, without ASR. */
  importSubtitle: (filePath: string, text: string, format: "srt" | "vtt" | "json") => Promise<Transcript>;
  /** Save the current full transcript as SRT. False means the save dialog was canceled. */
  saveTranscriptSrt: (sourcePath: string, srt: string) => Promise<boolean>;
  /** Subscribe to transcription progress; returns an unsubscribe function. */
  onTranscribeProgress: (cb: (p: TranscribeProgressEvent) => void) => () => void;
  /** Detect highlight candidates via the configured LLM; filePath enables audiovisual-signal evidence. */
  detectHighlights: (
    transcript: Transcript,
    llm: LlmConfig,
    filePath?: string,
    diarize?: boolean,
    prefilter?: PrefilterConfig | null,
    vision?: PrefilterConfig | null,
    length?: ClipLength,
    /** 商品讲解模式:商品词列表(带货直播按商品选段,命中词并入候选 keywords)。 */
    products?: string[],
    /** 对标爆款视频路径:实测其节奏画像,选段向对标节奏靠拢(偏好不是硬约束)。 */
    referencePath?: string | null,
    /** 直播品类判据:内置预设 id + 用户改写的自定义文本(自定义优先)。 */
    genre?: { id?: string; custom?: string } | null,
    /** 用户点题:重点找什么/明确排除什么(自然语言,注入选段判据)。 */
    brief?: DetectBrief | null,
    /** 全场画面扫描:视觉端点已配置时按 ~30s 一帧扫完整场,画面时刻线进选段证据(费时/云端计费,默认关)。 */
    scan?: boolean,
    maxClips?: number,
    /** 可选创作者风格档案 ID:注入频道人物/热梗/钩子偏好并给予有界加权。 */
    creatorProfileId?: string | null
  ) => Promise<DetectHighlightsResult>;
  /** Cut the selected highlights into mp4 files; resolves with the file list. */
  exportClips: (filePath: string, clips: HighlightCandidate[], options?: ExportOptions) => Promise<ExportedClip[]>;
  /** Subscribe to per-clip export progress; returns an unsubscribe function. */
  onExportProgress: (cb: (p: ExportProgressEvent) => void) => () => void;
  /** 取消进行中的导出(会中断正在跑的 ffmpeg;已完成的切片保留)。 */
  cancelExport: () => void;
  /** Reveal an exported file in Finder / Explorer. */
  revealClip: (path: string) => void;
  /**
   * 本地媒体的可播放 URL(审阅台 <video> 用);空串 = 当前环境不支持预览。
   * `view` 用于区分同一文件的不同消费方(工作台主画面/竖屏裁切/审阅台弹窗):
   * 它会被编进 URL 的 pathname —— Chromium 判定"是否同一媒体资源"时不看 query,
   * 多个 <video> 共享同一资源会撞坏媒体缓冲,所以必须走 path。
   */
  mediaUrl: (filePath: string, view?: string) => string;
  /** 选择一张图片(水印 logo 用);取消返回 null。 */
  selectImage: () => Promise<string | null>;
  saveBrandStyle?: (style: import("./portable-brand").PortableBrand) => Promise<boolean>;
  /** 选择一个音频文件(BGM 用);取消返回 null。 */
  selectAudio: () => Promise<string | null>;
  /** AI 生成一段版权安全 BGM(按品类风格,需 Atlas 档 Key);返回保存路径。 */
  generateBgm: (config: LlmConfig, genreId?: string) => Promise<string>;
  /** 取 [startSec, endSec] 的音频峰值轨——审阅台时间轴的波形。 */
  getAudioPeaks: (filePath: string, startSec: number, endSec: number) => Promise<AudioPeaks>;
  /** 工作台时间轴数据:全场响度/弹幕热度曲线 + 缩略图胶片带(各路 fail-open)。 */
  timelineData: (filePath: string, durationSec: number) => Promise<TimelineData>;
  /** 候选片段的 3×3 接触表(画面速览):返回 data URL;失败/不支持返回空串。 */
  contactSheet: (filePath: string, startSec: number, endSec: number) => Promise<string>;
  /** 问 LLM 端点要它当前真正提供的模型清单(GET /models);失败返回原因不抛。 */
  listLlmModels: (baseUrl: string, apiKey: string) => Promise<ModelListResult>;
  /** 审阅反馈回流:导出时记录本场采用/否决的候选(本地偏好档,下次检测注入)。 */
  recordReview: (video: string, kept: ReviewedCandidate[], rejected: ReviewedCandidate[]) => Promise<void>;
  /** 真实发布表现摘要(本地 performance-memory.json)。 */
  performanceGet: () => Promise<PerformanceSummary>;
  /** 选择并导入平台 CSV/JSON;用户取消返回 null。 */
  performanceImport: () => Promise<PerformanceImportResult | null>;
  /** 导出带稳定内容 ID 的表现数据回填模板;用户取消返回 null。 */
  performanceTemplate: () => Promise<{ count: number; path: string } | null>;
  /** 清空真实发布表现记忆;不影响主观审阅偏好。 */
  performanceClear: () => Promise<void>;
  /** 运行只读环境健康检查。 */
  diagnosticsRun: (llm: LlmConfig | null, locale?: "zh" | "en") => Promise<DiagnosticsReport>;
  /** Clear only generated base renders, then return a refreshed health report. */
  diagnosticsClearRenderCache: (llm: LlmConfig | null, locale?: "zh" | "en") => Promise<DiagnosticsReport>;
  /** Clear only regenerable source-analysis evidence, then return a refreshed health report. */
  diagnosticsClearEvidenceIndex: (llm: LlmConfig | null, locale?: "zh" | "en") => Promise<DiagnosticsReport>;
  /** 显式预下载缺失的默认管线模型;支持断点续传。 */
  diagnosticsPrepareModels: (llm: LlmConfig | null, locale?: "zh" | "en") => Promise<DiagnosticsReport>;
  onDiagnosticsProgress: (cb: (p: DiagnosticsProgressEvent) => void) => () => void;
  diagnosticsCancelRepair: () => void;
  /** 选择一个文件夹(录播监听用);取消返回 null。 */
  selectDir: () => Promise<string | null>;
  /** 出厂导出根目录(~/影片/HotClip),用户没自选时界面显示的就是它。 */
  defaultOutDir: () => Promise<string>;
  /** 模型清点:存放位置、各模型装没装、各占多大(设置页展示)。 */
  modelsInfo: () => Promise<ModelsInfo>;
  /** 把模型目录整体搬到新位置;返回生效后的路径。失败时原目录不受影响。 */
  moveModelsDir: (dir: string) => Promise<string>;
  /** 在系统文件管理器里打开一个目录。 */
  openFolder: (path: string) => void;
  /** 开始监听文件夹:新录播写完落稳后自动全托管切片。 */
  watchStart: (dir: string, llm: LlmConfig, outDir?: string, detection?: DetectionOptions) => Promise<void>;
  watchStop: () => Promise<void>;
  watchStatus: () => Promise<{ running: boolean; dir: string | null }>;
  /** Durable unattended-processing queue and history (newest first). */
  automationTasksGet: () => Promise<AutomationTask[]>;
  /** Retry one failed/interrupted/cancelled task with the current LLM settings. */
  automationTaskRetry: (id: string, llm: LlmConfig, outDir?: string) => Promise<boolean>;
  /** Cancel a queued/running task. */
  automationTaskCancel: (id: string) => Promise<boolean>;
  /** Remove terminal task history; active tasks remain. */
  automationTasksClear: () => Promise<void>;
  /**
   * 起录播 webhook 端点(录播姬/blrec 下播回调即出片)。只绑 127.0.0.1;
   * 回调里的文件路径必须落在 dir 之下。返回实际监听端口。
   */
  webhookStart: (
    dir: string,
    llm: LlmConfig,
    outDir?: string,
    port?: number,
    token?: string,
    detection?: DetectionOptions
  ) => Promise<{ port: number; dir: string }>;
  webhookStop: () => Promise<void>;
  webhookStatus: () => Promise<{ running: boolean; port: number | null; dir: string | null }>;
  /** 订阅监听过程事件;返回退订函数。 */
  onWatchEvent: (cb: (e: WatchEvent) => void) => () => void;
  /** 查一次新版本;断网/失败返回 null(fail-open,绝不打扰)。 */
  checkUpdate: () => Promise<UpdateInfo | null>;
  /** 打开外部链接(仅白名单域,当前只放行本项目 GitHub)。 */
  openUrl: (url: string) => void;
  /** 读热词词表(持久化在本地,转写后自动应用)。 */
  glossaryGet: () => Promise<GlossaryEntry[]>;
  /** 整表写回热词词表(增删改统一走这里)。 */
  glossarySet: (entries: GlossaryEntry[]) => Promise<void>;
  /** 读取持久化发布桥接配置(严格默认草稿模式)。 */
  publishBridgeConfigGet: () => Promise<PublishBridgeConfig>;
  /** 持久化发布桥接配置。 */
  publishBridgeConfigSet: (config: PublishBridgeConfig) => Promise<PublishBridgeConfig>;
  /** 测试发布桥接地址与凭据连通性(只读探测,不创建真实帖子)。 */
  publishBridgeTest: (config?: PublishBridgeConfig) => Promise<PublishBridgeTestResult>;
  /** 将已导出切片推送到外部发布桥接(主进程严格强制 draft: true 草稿模式)。 */
  publishBridgePush: (input: PublishBridgePushInput, config?: PublishBridgeConfig) => Promise<PublishBridgePushResult>;
  /** 列出所有创作者风格档案(按最近更新时间倒序)。 */
  creatorProfilesList: () => Promise<CreatorProfileInfo[]>;
  /** 新建或更新一条创作者风格档案。 */
  creatorProfilesSave: (input: CreatorProfileSaveInput) => Promise<CreatorProfileInfo>;
  /** 删除一条创作者风格档案。 */
  creatorProfilesDelete: (channelId: string) => Promise<boolean>;
}

/** 模型清点结果(设置页「模型存放位置」)。 */
export interface ModelsInfo {
  /** 当前生效的模型根目录。 */
  root: string;
  /** 出厂位置——用户改过后据此提供「恢复默认」。 */
  defaultRoot: string;
  /** 已装模型合计占用字节。 */
  totalBytes: number;
  entries: Array<{
    id: string;
    /** 用途文案的 i18n key。 */
    useKey: string;
    installed: boolean;
    bytes: number;
    approxBytes: number;
  }>;
}

/** 新版本检查结果。 */
export interface UpdateInfo {
  current: string;
  latest: string;
  hasUpdate: boolean;
  url: string;
}
