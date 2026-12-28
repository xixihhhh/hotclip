import { ASR_CATALOG } from "../../../shared/asr-catalog";
/**
 * API provider: resolves the active HotClipApi implementation.
 *
 * - Inside Electron the preload script exposes `window.hotclip` (IPC-backed).
 * - In a plain browser (design preview today, web platform later) we fall back
 *   to a mock so the full UI stays renderable and testable without Electron.
 */
import type {
  HotClipApi,
  MediaInfo,
  Transcript,
  TranscribeProgressEvent,
  HighlightCandidate,
  DetectHighlightsResult,
  ExportProgressEvent,
  WatchEvent,
  GlossaryEntry,
  PerformanceEntry,
  PerformanceSummary,
  UrlImportProgressEvent,
  SessionCheckpoint,
  AutomationTask,
  ProjectOpenResult,
  ProjectSummary,
  PublishBridgeConfig,
  CreatorProfileInfo,
} from "../../../shared/api-types";
import { applyGlossaryToTranscript, sanitizeGlossary } from "../../../shared/glossary";
import { parseSubtitleTranscript } from "../../../shared/subtitle-import";
import { clipDurationSec } from "../../../shared/pieces";

const MOCK_MEDIA: MediaInfo = {
  durationSec: 5427.4, // 1:30:27 — a typical podcast episode
  hasVideo: true,
  hasAudio: true,
  width: 1920,
  height: 1080,
  fps: 29.97,
  bitRate: 4_500_000,
  videoCodec: "h264",
  audioCodec: "aac",
};

const MOCK_SENTENCES = [
  "大家好，欢迎来到我的直播间。",
  "今天给大家带来一款超级好用的纸巾，三层加厚，湿水不破。",
  "很多朋友问我，这个和超市里十几块的有什么区别。",
  "区别就在这里——你看这个吸水速度，直接倒半杯水都不带渗的。",
  "而且它是整箱装，算下来一包才两块多，真的闭眼入。",
  "喜欢的朋友点击下方小黄车，今天下单还送同款便携装。",
];

function mockTranscript(): Transcript {
  let t = 4.2;
  const segments = MOCK_SENTENCES.map((text, i) => {
    const dur = 2.2 + text.length * 0.14;
    const words = Array.from(text).map((ch, j) => ({
      text: ch,
      startSec: t + (dur * j) / text.length,
      endSec: t + (dur * (j + 1)) / text.length,
      // Keep one deterministic estimated-timing sentence so browser QA can
      // exercise the focused-review UI; all other mock words emulate native ASR.
      timingSource: i === 1 ? "edited" as const : "native" as const,
    }));
    const seg = { id: i + 1, startSec: t, endSec: t + dur, text, words };
    t += dur + 0.6;
    return seg;
  });
  return { language: "zh", segments, engine: "mock", durationSec: MOCK_MEDIA.durationSec };
}

type ProgressCb = (p: TranscribeProgressEvent) => void;
const progressListeners = new Set<ProgressCb>();
let mockSpeechCancelled = false;
let mockSpeechCompleted = 0;
let mockAlignmentCancelled = false;
const emit = (p: TranscribeProgressEvent): void => progressListeners.forEach((cb) => cb(p));
type ExportCb = (p: ExportProgressEvent) => void;
const exportListeners = new Set<ExportCb>();
const emitExport = (p: ExportProgressEvent): void => exportListeners.forEach((cb) => cb(p));
const urlImportListeners = new Set<(p: UrlImportProgressEvent) => void>();
const emitUrlImport = (p: UrlImportProgressEvent): void => urlImportListeners.forEach((cb) => cb(p));
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
// 录播监听演示:启动后按剧本吐一轮事件
type WatchCb = (e: WatchEvent) => void;
const watchListeners = new Set<WatchCb>();
let watchRunning = false;
let watchDirDemo: string | null = null;
let webhookPortDemo: number | null = null;
const emitWatch = (e: Omit<WatchEvent, "at">): void => {
  if (watchRunning) watchListeners.forEach((cb) => cb({ ...e, at: Date.now() }));
};
let mockExportCancelled = false;
let mockUrlImportCancelled = false;
let mockSessionCheckpoint: SessionCheckpoint | null = null;
let mockActiveProjectId: string | null = null;
let mockProjectSerial = 0;
let mockProjects: Array<{ summary: ProjectSummary; checkpoint: SessionCheckpoint }> = [];
let mockAutomationTasks: AutomationTask[] = [
  { id: "demo-done", sourcePath: "/demo/访谈回放.mp4", sourceName: "访谈回放.mp4", sourceSize: 1_200_000_000, sourceMtimeMs: 1, trigger: "folder", status: "completed", stage: "exporting", attempts: 1, clips: 5, outDir: "/demo/访谈回放-hotclip", createdAt: "2026-08-23T02:10:00Z", updatedAt: "2026-08-23T02:18:00Z" },
  { id: "demo-failed", sourcePath: "/demo/断流回放.flv", sourceName: "断流回放.flv", sourceSize: 420_000_000, sourceMtimeMs: 2, trigger: "webhook", status: "failed", stage: "transcribing", attempts: 1, error: "媒体文件尾部不完整", createdAt: "2026-08-22T12:00:00Z", updatedAt: "2026-08-22T12:01:00Z" },
];
let mockPerformanceEntries: PerformanceEntry[] = [
  { title: "三分钟讲清直播间投流误区", hook: "投流越多,为什么人反而越少?", platform: "bilibili", views: 128_000, likes: 8_240, comments: 611, shares: 1_420, saves: 3_180, durationSec: 43, keywords: ["投流", "直播运营"], importedAt: "2026-08-20T00:00:00Z" },
  { contentId: "hc_exp_control", title: "纸巾吸水实测", hook: "半杯水倒下去会发生什么", platform: "douyin", views: 86_000, likes: 5_600, comments: 288, shares: 932, saves: 1_410, durationSec: 24, keywords: ["实测", "生活用品"], publishedAt: "2026-08-21T08:00:00Z", importedAt: "2026-08-22T00:00:00Z" },
  { contentId: "hc_exp_challenger", title: "两块钱的纸巾能有多离谱", hook: "别看价格,先看这半杯水", platform: "douyin", views: 100_000, likes: 12_000, comments: 500, shares: 1_600, saves: 2_500, durationSec: 24, keywords: ["实测", "生活用品"], publishedAt: "2026-08-21T09:00:00Z", importedAt: "2026-08-22T00:00:00Z" },
  { title: "主播闲聊片段", platform: "bilibili", views: 2_100, likes: 33, comments: 4, shares: 1, saves: 2, durationSec: 58, importedAt: "2026-08-22T00:00:00Z" },
  { title: "今天给大家介绍一下", platform: "douyin", views: 1_280, likes: 12, comments: 1, shares: 0, saves: 1, durationSec: 37, importedAt: "2026-08-22T00:00:00Z" },
];

function mockPerformanceSummary(): PerformanceSummary {
  const sorted = [...mockPerformanceEntries].sort((a, b) => {
    const score = (e: PerformanceEntry): number =>
      (e.likes + e.comments * 2 + e.shares * 3 + e.saves * 3) / (e.views + 200);
    return score(b) - score(a);
  });
  const half = Math.max(1, Math.floor(sorted.length / 2));
  const control = mockPerformanceEntries.find((entry) => entry.contentId === "hc_exp_control");
  const challenger = mockPerformanceEntries.find((entry) => entry.contentId === "hc_exp_challenger");
  const experimentMeasured = Boolean(control && challenger);
  return {
    total: sorted.length,
    platforms: [...new Set(sorted.map((e) => e.platform))].sort(),
    winners: sorted.slice(0, half),
    laggards: sorted.length >= 4 ? sorted.slice(half).reverse() : [],
    publishing: {
      total: 4,
      awaitingMetrics: experimentMeasured ? 1 : 3,
      measured: experimentMeasured ? 3 : 1,
      recent: [
        { contentId: "hc_exp_challenger", filePath: "/demo/纸巾-v2.mp4", title: "两块钱的纸巾能有多离谱", platform: "douyin", durationSec: 24, exportedAt: "2026-08-21T07:00:00Z", metricsImportedAt: experimentMeasured ? "2026-08-22T00:00:00Z" : undefined, experimentId: "hcx_demo", variantIndex: 2, variantTotal: 2, variantRole: "challenger", experimentDimensions: ["packaging"] },
        { contentId: "hc_exp_control", filePath: "/demo/纸巾-v1.mp4", title: "纸巾吸水实测", platform: "douyin", durationSec: 24, exportedAt: "2026-08-21T07:00:00Z", metricsImportedAt: experimentMeasured ? "2026-08-22T00:00:00Z" : undefined, experimentId: "hcx_demo", variantIndex: 1, variantTotal: 2, variantRole: "control", experimentDimensions: ["packaging"] },
        { contentId: "hc_demo1", filePath: "/demo/省钱教程.mp4", title: "三步省下订阅费", platform: "douyin", durationSec: 32, exportedAt: "2026-08-24T08:00:00Z" },
        { contentId: "hc_demo2", filePath: "/demo/设置技巧.mp4", title: "九成人开错的设置", platform: "xiaohongshu", durationSec: 28, exportedAt: "2026-08-24T07:00:00Z", metricsImportedAt: "2026-08-24T09:00:00Z" },
      ],
    },
    experiments: {
      total: 1,
      ready: experimentMeasured ? 1 : 0,
      awaiting: experimentMeasured ? 0 : 1,
      insufficient: 0,
      recent: [{
        experimentId: "hcx_demo",
        platform: "douyin",
        dimensions: ["packaging"],
        variantTotal: 2,
        measuredVariants: experimentMeasured ? 2 : 0,
        status: experimentMeasured ? "directional" : "awaiting-metrics",
        createdAt: "2026-08-21T07:00:00Z",
        ...(experimentMeasured ? { leaderContentId: "hc_exp_challenger", relativeLiftPct: 64.8, absoluteLiftPoints: 9.95 } : {}),
        variants: [
          { contentId: "hc_exp_control", title: "纸巾吸水实测", index: 1, role: "control", ...(control ? { views: control.views, weightedEngagementRate: 15.35, publishedAt: control.publishedAt } : {}) },
          { contentId: "hc_exp_challenger", title: "两块钱的纸巾能有多离谱", index: 2, role: "challenger", ...(challenger ? { views: challenger.views, weightedEngagementRate: 25.3, publishedAt: challenger.publishedAt } : {}) },
        ],
      }],
    },
  };
}
// 浏览器预览的词表/桥接/创作者档案持久化:localStorage 模拟主进程存储
const GLOSSARY_LS_KEY = "hotclip-glossary";
const BRIDGE_LS_KEY = "hotclip-publish-bridge";
const CREATOR_LS_KEY = "hotclip-creator-profiles";

const MOCK_DEFAULT_BRIDGE: PublishBridgeConfig = {
  enabled: false,
  kind: "webhook",
  url: "",
  apiKey: "",
  integrationId: "",
  platform: "bilibili",
};

function mockBridgeLoad(): PublishBridgeConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(BRIDGE_LS_KEY) ?? "null") as Partial<PublishBridgeConfig> | null;
    if (!raw || typeof raw !== "object") return { ...MOCK_DEFAULT_BRIDGE };
    return {
      enabled: raw.enabled === true,
      kind: raw.kind === "postiz" || raw.kind === "social-auto-upload" ? raw.kind : "webhook",
      url: typeof raw.url === "string" ? raw.url.trim() : "",
      apiKey: typeof raw.apiKey === "string" ? raw.apiKey.trim() : "",
      ...(typeof raw.integrationId === "string" && raw.integrationId.trim() ? { integrationId: raw.integrationId.trim() } : {}),
      platform: raw.platform ?? "bilibili",
    };
  } catch {
    return { ...MOCK_DEFAULT_BRIDGE };
  }
}

function mockCreatorsLoad(): CreatorProfileInfo[] {
  try {
    const raw = JSON.parse(localStorage.getItem(CREATOR_LS_KEY) ?? "[]");
    return Array.isArray(raw) ? (raw as CreatorProfileInfo[]) : [];
  } catch {
    return [];
  }
}

function mockGlossaryLoad(): GlossaryEntry[] {
  try {
    return sanitizeGlossary(JSON.parse(localStorage.getItem(GLOSSARY_LS_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

/** Browser-mode mock: deterministic fake data with realistic staged latency. */
const browserMock: HotClipApi = {
  async selectMedia() {
    await sleep(300);
    return "/demo/我的直播回放-2026-07-04.mp4";
  },
  async openSampleProject(locale = "zh") {
    const tr = mockTranscript();
    const res = await this.detectHighlights(tr, { baseUrl: "", apiKey: "", model: "" }, "sample://hotclip-demo-60s.mp4", true);
    const transcript = res.transcript ?? tr;
    const timeline = await this.timelineData("sample://hotclip-demo-60s.mp4", 60);
    return {
      id: "sample-demo-60s",
      name: locale === "en" ? "60s workbench demo · No video" : "60 秒工作台示例 · 无视频",
      checkpoint: {
        file: {
          path: "sample://hotclip-demo-60s.mp4", durationSec: 60, hasVideo: false, hasAudio: false,
          width: 0, height: 0, fps: 0, bitRate: 0, videoCodec: "", audioCodec: "", videoStreamIndex: -1, audioStreamIndex: -1,
        },
        transcript: { ...transcript, durationSec: 60 },
        candidates: res.candidates,
        selected: res.candidates.filter((c) => c.recommended).map((c) => c.id),
        focusedId: res.candidates[0]?.id ?? null,
        stats: {
          funnel: null,
          vision: null,
          emotion: res.emotion ?? null,
          danmaku: res.danmaku ?? null,
          voice: res.voice ?? null,
          reference: null,
          referenceError: null,
        },
        diarize: true,
        referencePath: null,
        paramsDirty: false,
        savedAt: new Date().toISOString(),
      },
      timeline,
    };
  },
  async importDanmaku(_filePath, _durationSec, offsetSec = 0) {
    await sleep(180);
    return { path: "/demo/直播弹幕.xml", offsetSec, stats: { count: 4213, peakCount: 5 } };
  },
  async setDanmakuOffset(_filePath, _durationSec, offsetSec) {
    await sleep(80);
    return { path: "/demo/直播弹幕.xml", offsetSec, stats: { count: 4213, peakCount: 5 } };
  },
  async importMediaUrl() {
    mockUrlImportCancelled = false;
    emitUrlImport({ stage: "resolving" });
    await sleep(350);
    for (let i = 1; i <= 5; i++) {
      if (mockUrlImportCancelled) throw new DOMException("Aborted", "AbortError");
      emitUrlImport({ stage: "downloading-media", fraction: i / 5, downloadedBytes: i * 20_000_000, totalBytes: 100_000_000, speedBytesPerSec: 8_000_000, etaSec: 5 - i });
      await sleep(220);
    }
    emitUrlImport({ stage: "merging" });
    await sleep(300);
    emitUrlImport({ stage: "done", fraction: 1 });
    return { filePath: "/demo/网络导入-创作者访谈.mp4" };
  },
  onUrlImportProgress(cb) {
    urlImportListeners.add(cb);
    return () => urlImportListeners.delete(cb);
  },
  cancelUrlImport() {
    mockUrlImportCancelled = true;
  },
  async projectWorkspaceGet() {
    const activeRecord = mockProjects.find((item) => item.summary.id === mockActiveProjectId);
    const active: ProjectOpenResult | null = activeRecord
      ? { project: structuredClone(activeRecord.summary), checkpoint: activeRecord.summary.status === "ready" ? structuredClone(activeRecord.checkpoint) : null }
      : null;
    return { projects: structuredClone(mockProjects.map((item) => item.summary)), activeProjectId: mockActiveProjectId, active };
  },
  async projectCreate(checkpoint, name) {
    const now = new Date().toISOString();
    const id = `demo-project-${++mockProjectSerial}`;
    const sourceName = checkpoint.file.path.split(/[\\/]/).pop() ?? checkpoint.file.path;
    const summary: ProjectSummary = {
      id,
      name: name?.trim() || sourceName.replace(/\.[^.]+$/, ""),
      sourcePath: checkpoint.file.path,
      sourceName,
      status: "ready",
      hasTranscript: checkpoint.transcript !== null,
      candidateCount: checkpoint.candidates?.length ?? 0,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
    };
    const saved = structuredClone(checkpoint);
    mockProjects.push({ summary, checkpoint: saved });
    mockActiveProjectId = id;
    return { project: structuredClone(summary), checkpoint: structuredClone(saved) };
  },
  async projectOpen(id) {
    const record = mockProjects.find((item) => item.summary.id === id);
    if (!record) return null;
    record.summary.lastOpenedAt = new Date().toISOString();
    mockActiveProjectId = id;
    return {
      project: structuredClone(record.summary),
      checkpoint: record.summary.status === "ready" ? structuredClone(record.checkpoint) : null,
    };
  },
  async projectSave(id, checkpoint) {
    const record = mockProjects.find((item) => item.summary.id === id);
    if (!record || record.summary.status !== "ready" || record.summary.sourcePath !== checkpoint.file.path) return false;
    record.checkpoint = structuredClone(checkpoint);
    record.summary.updatedAt = new Date().toISOString();
    record.summary.hasTranscript = checkpoint.transcript !== null;
    record.summary.candidateCount = checkpoint.candidates?.length ?? 0;
    return true;
  },
  async projectRename(id, name) {
    const record = mockProjects.find((item) => item.summary.id === id);
    if (!record) return null;
    record.summary.name = name.trim().replace(/\s+/g, " ").slice(0, 80) || record.summary.name;
    record.summary.updatedAt = new Date().toISOString();
    return structuredClone(record.summary);
  },
  async projectDelete(id) {
    const before = mockProjects.length;
    mockProjects = mockProjects.filter((item) => item.summary.id !== id);
    if (mockActiveProjectId === id) mockActiveProjectId = null;
    return mockProjects.length !== before;
  },
  async projectRelink(id, filePath) {
    const record = mockProjects.find((item) => item.summary.id === id);
    if (!record) return null;
    record.checkpoint = { ...record.checkpoint, file: { ...record.checkpoint.file, path: filePath }, savedAt: new Date().toISOString() };
    record.summary = {
      ...record.summary,
      sourcePath: filePath,
      sourceName: filePath.split(/[\\/]/).pop() ?? filePath,
      status: "ready",
      updatedAt: new Date().toISOString(),
      lastOpenedAt: new Date().toISOString(),
    };
    mockActiveProjectId = id;
    return { project: structuredClone(record.summary), checkpoint: structuredClone(record.checkpoint) };
  },
  async projectClose() {
    mockActiveProjectId = null;
  },
  async sessionCheckpointGet() {
    return mockSessionCheckpoint ? structuredClone(mockSessionCheckpoint) : null;
  },
  async sessionCheckpointSave(checkpoint) {
    mockSessionCheckpoint = structuredClone(checkpoint);
    return true;
  },
  async sessionCheckpointClear() {
    mockSessionCheckpoint = null;
  },
  async automationTasksGet() {
    return structuredClone(mockAutomationTasks);
  },
  async automationTaskRetry(id) {
    const task = mockAutomationTasks.find((item) => item.id === id);
    if (!task || ["queued", "running", "completed"].includes(task.status)) return false;
    Object.assign(task, { status: "queued", stage: "queued", attempts: task.attempts + 1, error: undefined, updatedAt: new Date().toISOString() });
    return true;
  },
  async automationTaskCancel(id) {
    const task = mockAutomationTasks.find((item) => item.id === id);
    if (!task || !["queued", "running"].includes(task.status)) return false;
    task.status = "cancelled";
    task.updatedAt = new Date().toISOString();
    return true;
  },
  async automationTasksClear() {
    mockAutomationTasks = mockAutomationTasks.filter((task) => task.status === "queued" || task.status === "running");
  },
  async listAsrEngines() {
    await sleep(200);
    return ASR_CATALOG.map((facts) => ({ ...facts, installed: facts.id === "sensevoice" }));
  },
  async probeMedia() {
    await sleep(600);
    return { ...MOCK_MEDIA };
  },
  cancelTranscribe() { mockSpeechCancelled = true; },
  async checkLocalSpeech() { throw new Error("qwen:browser-preview-no-service"); },
  cancelAlignment() { mockAlignmentCancelled = true; },
  async previewAlignment(_file, transcript, request) {
    mockAlignmentCancelled = false;
    await sleep(900);
    if (mockAlignmentCancelled) throw new Error("speech:cancelled");
    const segments = transcript.segments.filter((s) => request.segmentIds.includes(s.id)).map((s) => ({ ...s, words: s.words.map((w) => ({ ...w, timingSource: "aligned" as const })) }));
    return { segments, skipped: [], alignedWords: segments.reduce((n, s) => n + s.words.length, 0), uncertainWords: 0 };
  },
  async transcribeMedia(_file, _engine, _key, options) {
    mockSpeechCancelled = false;
    if (options?.restart) mockSpeechCompleted = 0;
    const resumed = mockSpeechCompleted;
    const total = 170 * 1024 * 1024;
    for (let i = 1; i <= 4; i++) {
      emit({ fraction: 0, stage: "downloading-model", downloadedBytes: (total * i) / 4, totalBytes: total });
      await sleep(280);
      if (mockSpeechCancelled) throw new Error("speech:cancelled");
    }
    emit({ fraction: 0, stage: "decoding" });
    await sleep(500);
    for (let i = resumed + 1; i <= 8; i++) {
      if (mockSpeechCancelled) throw new Error("speech:cancelled");
      emit({ fraction: i / 8, stage: "transcribing", completedWindows: i, totalWindows: 8, resumedWindows: resumed });
      mockSpeechCompleted = i;
      await sleep(320);
    }
    emit({ fraction: 1, stage: "finalizing" });
    await sleep(250);
    if (mockSpeechCancelled) throw new Error("speech:cancelled");
    mockSpeechCompleted = 0;
    // 与主进程同款:转写结果返回前自动应用热词词表
    return applyGlossaryToTranscript(mockTranscript(), mockGlossaryLoad()).transcript;
  },
  async importSubtitle(_filePath, text, format) {
    return parseSubtitleTranscript(text, format, MOCK_MEDIA.durationSec);
  },
  async saveTranscriptSrt(sourcePath, srt) {
    const stem = sourcePath.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") || "HotClip";
    const url = URL.createObjectURL(new Blob([srt], { type: "application/x-subrip;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${stem} - full transcript.srt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  },
  onTranscribeProgress(cb) {
    progressListeners.add(cb);
    return () => progressListeners.delete(cb);
  },
  async exportClips(_filePath, clips, options) {
    mockExportCancelled = false;
    emitExport({ current: 0, total: clips.length, clipId: clips[0]?.id ?? 0, stage: "preparing", preparation: "media" });
    await sleep(700);
    if (mockExportCancelled) throw new Error("export cancelled");
    const results = [];
    for (let i = 0; i < clips.length; i++) {
      if (mockExportCancelled) throw new Error("export cancelled");
      // 演示切片内实时编码进度
      for (let f = 0; f <= 1; f += 0.25) {
        emitExport({ current: i + 1, total: clips.length, clipId: clips[i].id, stage: "cutting", fraction: f });
        await sleep(220);
        if (mockExportCancelled) throw new Error("export cancelled");
      }
      if (mockExportCancelled) throw new Error("export cancelled");
      emitExport({ current: i + 1, total: clips.length, clipId: clips[i].id, stage: "done" });
      results.push({
        id: clips[i].id,
        title: clips[i].title,
        path: `/Movies/HotClip/我的直播回放-2026-07-04/0${i + 1}-${clips[i].title}.mp4`,
        sizeBytes: 8_400_000 + i * 1_700_000,
        durationSec: clipDurationSec(clips[i]),
      });
    }
    emitExport({ current: clips.length, total: clips.length, clipId: clips.at(-1)?.id ?? 0, stage: "finalizing" });
    await sleep(600);
    if (mockExportCancelled) throw new Error("export cancelled");
    // 与主进程同款:精华合集按时间序流复制拼接,附章节时间戳
    if (options?.compilation && results.length > 1) {
      results.push({
        id: 0,
        title: "精华合集",
        path: "/Movies/HotClip/我的直播回放-2026-07-04/00-精华合集.mp4",
        sizeBytes: results.reduce((a, r) => a + r.sizeBytes, 0),
        durationSec: results.reduce((a, r) => a + r.durationSec, 0),
      });
    }
    // 多画幅:横屏原画幅版落「横屏/」子目录(演示条目)
    if (options?.alsoLandscape && options?.vertical) {
      for (const r of results.filter((x) => x.id > 0)) {
        results.push({
          ...r,
          id: -r.id - 1,
          title: `${r.title}(横屏)`,
          path: r.path.replace("/我的直播回放-2026-07-04/", "/我的直播回放-2026-07-04/横屏/"),
        });
      }
    }
    return results;
  },
  onExportProgress(cb) {
    exportListeners.add(cb);
    return () => exportListeners.delete(cb);
  },
  cancelExport() {
    mockExportCancelled = true;
  },
  revealClip() {
    /* browser mock: nothing to reveal */
  },
  // 浏览器预览拿不到本地文件——审阅台的视频区退化为提示,时间轴仍可用
  mediaUrl: () => "",
  async selectImage() {
    await sleep(300);
    return "/demo/brand-logo.png"; // 浏览器预览:返回假路径让 UI 流程可走通
  },
  async selectAudio() {
    await sleep(300);
    return "/demo/bgm.mp3"; // 浏览器预览:返回假路径让 UI 流程可走通
  },
  // AI 配乐:浏览器预览模拟生成延迟后返回假路径(真实生成走 Atlas 云端)
  async generateBgm() {
    await sleep(1800);
    return "/demo/ai-bgm-auto-mock.mp3";
  },
  // 浏览器预览拿不到本地帧——画面速览退化为不展示
  async contactSheet() {
    return "";
  },
  // 浏览器预览没有主进程可以代发请求——给一份演示清单,让选模型的 UI 走得通
  async listLlmModels() {
    await sleep(400);
    return { ids: ["deepseek-v4-flash", "deepseek-v4-pro", "qwen-plus", "glm-4.7"], error: null };
  },
  // 浏览器预览没有本地偏好档——记录静默丢弃
  async recordReview() {},
  async performanceGet() {
    await sleep(180);
    return mockPerformanceSummary();
  },
  async performanceImport() {
    await sleep(700);
    const at = new Date().toISOString();
    mockPerformanceEntries = [
      ...mockPerformanceEntries,
      { title: "新导入的高收藏教程", hook: "这个设置九成人都开错了", platform: "xiaohongshu", views: 45_000, likes: 3_600, comments: 190, shares: 740, saves: 2_900, durationSec: 31, keywords: ["教程", "设置"], importedAt: at },
    ];
    return { imported: 1, skipped: 0, total: mockPerformanceEntries.length, correlation: { matched: 1, unmatched: 0, ambiguous: 0, unmatchedTitles: [], ambiguousTitles: [] } };
  },
  async performanceTemplate() {
    await sleep(350);
    return { count: 2, path: "/demo/HotClip-表现数据回填.csv" };
  },
  async performanceClear() {
    await sleep(250);
    mockPerformanceEntries = [];
  },
  async diagnosticsRun(llm, locale) {
    await sleep(450);
    return {
      generatedAt: new Date().toISOString(),
      missingCoreModels: 1,
      checks: [
        { id: "binary:ffmpeg", name: "ffmpeg", status: "ok" as const, detail: "ffmpeg 7.1 bundled" },
        { id: "binary:ffprobe", name: "ffprobe", status: "ok" as const, detail: "ffprobe 7.1 bundled" },
        { id: "model:sensevoice-2024-07-17", name: "SenseVoice", status: "warn" as const, detail: "未安装(约 1.1GB)", fix: "可预先下载,也可首次转写时自动下载" },
        { id: "disk", name: "磁盘空间", status: "ok" as const, detail: "可用 86.4GB" },
        { id: "llm", name: "LLM 端点", status: llm ? "ok" as const : "warn" as const, detail: llm ? `${llm.model} endpoint reachable` : "未配置" },
        { id: "cache", name: "转写缓存", status: "ok" as const, detail: "248MB" },
        { id: "render-cache", name: "基础渲染缓存", status: "ok" as const, detail: "386MB(重复导出直接复用,自动限制为 1GB)" },
        { id: "evidence-index", name: locale === "en" ? "Multimodal evidence index" : "多模态证据索引", status: "ok" as const, detail: locale === "en" ? "18MB (motion/shot/vision evidence reused across jobs; automatically limited to 64MB)" : "18MB(运动/镜头/视觉证据跨任务复用,自动限制为 64MB)" },
      ],
    };
  },
  async diagnosticsClearRenderCache(llm, locale) {
    await sleep(350);
    return {
      generatedAt: new Date().toISOString(),
      missingCoreModels: 1,
      checks: [
        { id: "binary:ffmpeg", name: "ffmpeg", status: "ok" as const, detail: "ffmpeg 7.1 bundled" },
        { id: "binary:ffprobe", name: "ffprobe", status: "ok" as const, detail: "ffprobe 7.1 bundled" },
        { id: "model:sensevoice-2024-07-17", name: "SenseVoice", status: "warn" as const, detail: "未安装(约 1.1GB)", fix: "可预先下载,也可首次转写时自动下载" },
        { id: "disk", name: "磁盘空间", status: "ok" as const, detail: "可用 86.8GB" },
        { id: "llm", name: "LLM 端点", status: llm ? "ok" as const : "warn" as const, detail: llm ? `${llm.model} endpoint reachable` : "未配置" },
        { id: "cache", name: "转写缓存", status: "ok" as const, detail: "248MB" },
        { id: "render-cache", name: "基础渲染缓存", status: "ok" as const, detail: "空(导出后按需积累)" },
        { id: "evidence-index", name: locale === "en" ? "Multimodal evidence index" : "多模态证据索引", status: "ok" as const, detail: locale === "en" ? "18MB (motion/shot/vision evidence reused across jobs; automatically limited to 64MB)" : "18MB(运动/镜头/视觉证据跨任务复用,自动限制为 64MB)" },
      ],
    };
  },
  async diagnosticsClearEvidenceIndex(llm, locale) {
    await sleep(350);
    return {
      generatedAt: new Date().toISOString(),
      missingCoreModels: 1,
      checks: [
        { id: "binary:ffmpeg", name: "ffmpeg", status: "ok" as const, detail: "ffmpeg 7.1 bundled" },
        { id: "binary:ffprobe", name: "ffprobe", status: "ok" as const, detail: "ffprobe 7.1 bundled" },
        { id: "model:sensevoice-2024-07-17", name: "SenseVoice", status: "warn" as const, detail: "未安装(约 1.1GB)", fix: "可预先下载,也可首次转写时自动下载" },
        { id: "disk", name: "磁盘空间", status: "ok" as const, detail: "可用 86.8GB" },
        { id: "llm", name: "LLM 端点", status: llm ? "ok" as const : "warn" as const, detail: llm ? `${llm.model} endpoint reachable` : "未配置" },
        { id: "cache", name: "转写缓存", status: "ok" as const, detail: "248MB" },
        { id: "render-cache", name: "基础渲染缓存", status: "ok" as const, detail: "386MB(重复导出直接复用,自动限制为 1GB)" },
        { id: "evidence-index", name: locale === "en" ? "Multimodal evidence index" : "多模态证据索引", status: "ok" as const, detail: locale === "en" ? "Empty (builds as sources are analyzed)" : "空(分析素材后按需积累)" },
      ],
    };
  },
  async diagnosticsPrepareModels(llm, locale) {
    await sleep(1200);
    return {
      generatedAt: new Date().toISOString(),
      missingCoreModels: 0,
      checks: [
        { id: "binary:ffmpeg", name: "ffmpeg", status: "ok" as const, detail: "ffmpeg 7.1 bundled" },
        { id: "binary:ffprobe", name: "ffprobe", status: "ok" as const, detail: "ffprobe 7.1 bundled" },
        { id: "model:sensevoice-2024-07-17", name: "SenseVoice", status: "ok" as const, detail: "已安装" },
        { id: "disk", name: "磁盘空间", status: "ok" as const, detail: "可用 85.3GB" },
        { id: "llm", name: "LLM 端点", status: llm ? "ok" as const : "warn" as const, detail: llm ? `${llm.model} endpoint reachable` : "未配置" },
        { id: "cache", name: "转写缓存", status: "ok" as const, detail: "248MB" },
        { id: "render-cache", name: "基础渲染缓存", status: "ok" as const, detail: "386MB(重复导出直接复用,自动限制为 1GB)" },
        { id: "evidence-index", name: locale === "en" ? "Multimodal evidence index" : "多模态证据索引", status: "ok" as const, detail: locale === "en" ? "18MB (motion/shot/vision evidence reused across jobs; automatically limited to 64MB)" : "18MB(运动/镜头/视觉证据跨任务复用,自动限制为 64MB)" },
      ],
    };
  },
  onDiagnosticsProgress(cb) {
    const timer = window.setTimeout(() => cb({ modelId: "sensevoice-2024-07-17", current: 1, total: 1, phase: "download", fraction: 0.72 }), 300);
    return () => window.clearTimeout(timer);
  },
  diagnosticsCancelRepair() {},
  async getAudioPeaks(_filePath, startSec, endSec) {
    await sleep(250);
    const hopSec = 1 / 30;
    const n = Math.max(0, Math.floor((endSec - startSec) / hopSec));
    // 确定性伪波形:说话/停顿交替的包络,让浏览器预览看得出时间轴长什么样
    const values = Array.from({ length: n }, (_, i) => {
      const t = startSec + i * hopSec;
      const talking = (Math.sin(t * 0.9) + 1) / 2 > 0.25 ? 1 : 0.1;
      const syllable = 0.3 + 0.7 * Math.abs(Math.sin(t * 7.3) * Math.sin(t * 2.1));
      return Math.min(1, talking * syllable);
    });
    return { values, startSec, hopSec };
  },
  // 浏览器预览:确定性伪曲线——几处高斯峰叠底噪,时间轴的样子完整可看
  async timelineData(_filePath, durationSec) {
    await sleep(400);
    const bins = Math.min(720, Math.max(120, Math.round(durationSec / 5)));
    const peakAt = [0.14, 0.3, 0.42, 0.55, 0.68, 0.86];
    const curve = (amp: number[], noise: number, width: number): number[] =>
      Array.from({ length: bins }, (_, i) => {
        const x = i / bins;
        let v = 0;
        for (let p = 0; p < peakAt.length; p++) v += amp[p % amp.length] * Math.exp(-((x - peakAt[p]) ** 2) / (2 * width * width));
        v += noise * Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1);
        return Math.min(1, v);
      });
    return {
      loudness: curve([0.7, 0.5, 0.6, 0.4, 0.65, 0.55], 0.18, 0.03),
      motion: curve([0.35, 0.88, 0.52, 0.76, 0.45, 0.82], 0.12, 0.02),
      danmaku: curve([0.95, 0.7, 0.4, 0.55, 0.6, 0.8], 0.06, 0.018),
      thumbs: [],
      binSec: durationSec / bins,
    };
  },
  async selectDir() {
    await sleep(300);
    return "/demo/录播文件夹";
  },
  async defaultOutDir() {
    return "/Movies/HotClip";
  },
  // 浏览器预览没有真模型目录:给一份形态真实的清点结果,设置页照样能看
  async modelsInfo() {
    await sleep(200);
    const root = "/Library/Application Support/hotclip/models";
    const demo = [
      ["sensevoice-int8-2025-09-09", "useAsrFast", true, 165_783_878, 165_783_878],
      ["parakeet-tdt-0.6b-v3-int8", "useAsrParakeet", false, 0, 488_251_891],
      ["whisper-turbo-int8", "useAsrWhisperTurbo", false, 0, 563_790_207],
      ["paraformer-zh-2023-09-14", "useAsrAccurate", false, 0, 251_658_240],
      ["fireredasr-aed-l", "useAsrDialect", false, 0, 545_259_520],
      ["punct-zh-en", "usePunct", true, 41_900_000, 44_040_192],
      ["segmentation-pyannote", "useDiarize", false, 0, 6_291_456],
      ["speaker-embedding-3dspeaker", "useDiarize", false, 0, 41_943_040],
      ["yunet-face", "useFace", true, 227_000, 236_544],
      ["emotion-ferplus", "useEmotion", false, 0, 35_651_584],
      ["transnetv2-onnx", "useShots", true, 31_250_929, 31_250_929],
      ["silero-vad-v6", "useSpeechSafety", true, 643_854, 643_854],
      ["dpdfnet2-48khz-hr", "useSpeechEnhance", false, 0, 10_596_848],
    ] as const;
    const entries = demo.map(([id, useKey, installed, bytes, approxBytes]) => ({ id, useKey, installed, bytes, approxBytes }));
    return { root, defaultRoot: root, totalBytes: entries.reduce((a, e) => a + e.bytes, 0), entries };
  },
  async moveModelsDir(dir) {
    await sleep(500);
    return dir;
  },
  openFolder() {
    /* browser mock: no file manager to open */
  },
  async watchStart(dir) {
    watchRunning = true;
    watchDirDemo = dir;
    // 演示剧本:一条新录播被发现 → 转写 → 找爆点 → 出片完成
    const file = "直播回放-2026-07-10.flv";
    const path = `${dir}/${file}`;
    const script: Array<[Omit<WatchEvent, "at">, number]> = [
      [{ type: "found", file, path }, 1200],
      [{ type: "transcribing", file, path }, 2600],
      [{ type: "detecting", file, path }, 5200],
      [{ type: "exporting", file, path }, 7400],
      [{ type: "done", file, path, clips: 4, outDir: `${dir}/直播回放-2026-07-10-hotclip` }, 9600],
    ];
    for (const [e, delay] of script) setTimeout(() => emitWatch(e), delay);
  },
  async watchStop() {
    watchRunning = false;
    watchDirDemo = null;
  },
  async watchStatus() {
    return { running: watchRunning, dir: watchDirDemo };
  },
  // 浏览器预览起不了真的 HTTP 端点,复用同一套演示剧本(UI 流程能完整走通)
  async webhookStart(dir, llm, outDir, port) {
    await this.watchStart(dir, llm, outDir);
    webhookPortDemo = port ?? 17650;
    return { port: webhookPortDemo, dir };
  },
  async webhookStop() {
    watchRunning = false;
    watchDirDemo = null;
    webhookPortDemo = null;
  },
  async webhookStatus() {
    return { running: watchRunning && webhookPortDemo !== null, port: webhookPortDemo, dir: watchDirDemo };
  },
  onWatchEvent(cb) {
    watchListeners.add(cb);
    return () => watchListeners.delete(cb);
  },
  async checkUpdate() {
    return null; // 浏览器预览不做更新提示
  },
  async glossaryGet() {
    await sleep(80);
    return mockGlossaryLoad();
  },
  async glossarySet(entries) {
    localStorage.setItem(GLOSSARY_LS_KEY, JSON.stringify(sanitizeGlossary(entries)));
  },
  async publishBridgeConfigGet() {
    await sleep(60);
    return mockBridgeLoad();
  },
  async publishBridgeConfigSet(config) {
    const next: PublishBridgeConfig = {
      enabled: config.enabled === true,
      kind: config.kind === "postiz" || config.kind === "social-auto-upload" ? config.kind : "webhook",
      url: (config.url ?? "").trim(),
      apiKey: (config.apiKey ?? "").trim(),
      ...(config.integrationId?.trim() ? { integrationId: config.integrationId.trim() } : {}),
      platform: config.platform ?? "bilibili",
    };
    localStorage.setItem(BRIDGE_LS_KEY, JSON.stringify(next));
    return next;
  },
  async publishBridgeTest(config) {
    await sleep(260);
    const active = config ?? mockBridgeLoad();
    if (!active.url.trim() || !/^https?:\/\//i.test(active.url.trim())) {
      return { ok: false, message: "请输入有效的 http:// 或 https:// 地址" };
    }
    if (active.kind === "postiz" && !active.apiKey.trim()) {
      return { ok: false, message: "Postiz 模式需要填写 API Key" };
    }
    return { ok: true, status: 200, message: "连接正常（草稿模式已就绪）" };
  },
  async publishBridgePush(input, config) {
    await sleep(320);
    const active = config ?? mockBridgeLoad();
    if (!active.url.trim()) throw new Error("请先在设置页配置发布桥接地址");
    return {
      ok: true,
      adapter: active.kind,
      platform: input.platform ?? active.platform,
      draft: true,
      status: "draft",
      remoteId: `draft_${Date.now().toString(36)}`,
      ...(input.contentId ? { contentId: input.contentId } : {}),
    };
  },
  async creatorProfilesList() {
    await sleep(60);
    return mockCreatorsLoad().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async creatorProfilesSave(input) {
    const channelId = input.channelId.trim();
    if (!channelId) throw new Error("creator profile requires a non-empty channelId");
    const list = mockCreatorsLoad().filter((item) => item.channelId !== channelId);
    const saved: CreatorProfileInfo = {
      version: 1,
      channelId,
      channelName: (input.channelName ?? channelId).trim() || channelId,
      entities: (input.entities ?? []).map((item) => (typeof item === "string" ? { name: item.trim() } : item)).filter((e) => e.name),
      catchphrases: (input.catchphrases ?? []).map((s) => s.trim()).filter(Boolean),
      seriesThemes: (input.seriesThemes ?? []).map((s) => s.trim()).filter(Boolean),
      preferredHookStyles: (input.preferredHookStyles ?? []).map((s) => s.trim()).filter(Boolean),
      ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(CREATOR_LS_KEY, JSON.stringify([saved, ...list]));
    return saved;
  },
  async creatorProfilesDelete(channelId) {
    const list = mockCreatorsLoad();
    const next = list.filter((item) => item.channelId !== channelId);
    localStorage.setItem(CREATOR_LS_KEY, JSON.stringify(next));
    return next.length !== list.length;
  },
  openUrl(url) {
    window.open(url, "_blank", "noreferrer");
  },
  async detectHighlights(transcript, _llm, _filePath, diarize, prefilter, vision, _length, products, referencePath, _genre, _brief, scan): Promise<DetectHighlightsResult> {
    await sleep(1500);
    // 浏览器预览:给了参考视频就演示一份画像
    const reference = referencePath
      ? { durationSec: 42, speechRate: 5.2, avgSentenceLen: 14, cutsPerMin: 18, hookLine: "你敢信这是同一个人剪的?", zh: true }
      : undefined;
    // 浏览器预览:开了本地初筛就演示一份漏斗统计
    const funnel = prefilter
      ? { totalSegments: 220, keptSegments: 41, totalChars: 12800, keptChars: 2400 }
      : undefined;
    // 开了视觉信号就演示一份抽帧统计;开了全场扫描给扫描档的量级
    const visionStats = vision
      ? scan
        ? {
            framesTotal: 240,
            framesScored: 233,
            peakCount: 9,
            fullScan: true,
            notedMoments: 14,
            notes: [
              { t: 48, energy: 8, note: "纸巾吸水实验特写", visibleText: ["三层加厚", "¥2.9"] },
              { t: 126, energy: 7, note: "价格对比画面", visibleText: ["十几块 vs 两块多"] },
            ],
          }
        : { framesTotal: 20, framesScored: 18, peakCount: 3 }
      : undefined;
    // 表情峰值信号零配置自动跑,浏览器预览恒给演示统计
    const emotionStats = { framesTotal: 96, facesScored: 74, peakCount: 2 };
    // 弹幕信号:演示"录播旁发现了同名弹幕 XML"的情况
    const danmakuStats = { count: 4213, peakCount: 5 };
    // 语气信号:复用本地转写权重,零配置自动跑,浏览器预览恒给演示统计
    const voiceStats = { windowsPlanned: 100, windowsScored: 96, emotionPeakCount: 3, eventPeakCount: 2 };
    const segs = transcript.segments;
    const pick = (from: number, to: number, id: number, title: string, hook: string, score: number, reason: string): HighlightCandidate => ({
      id,
      startSec: segs[from].startSec,
      endSec: segs[to].endSec,
      text: segs.slice(from, to + 1).map((s) => s.text).join(" "),
      title,
      hook,
      score,
      reason,
      boundary: id === 2 ? "anchored" : "exact",
      keywords: id === 2 ? ["十几块", "区别"] : ["吸水速度", "半杯水"],
      scoreDims:
        id === 1
          ? { hook: 91, flow: 84, value: 88, trend: 72 }
          : id === 2
            ? { hook: 78, flow: 80, value: 74, trend: 66 }
            : { hook: 22, flow: 60, value: 30, trend: 40 },
      dimNotes:
        id === 1
          ? { hook: "实测演示开场,3秒内有画面冲击", flow: "起于提问收于结论,完整", value: "省钱结论直接可用", trend: "比价内容平台长青" }
          : undefined,
      teaser: id === 1 ? "倒半杯水会怎样?" : id === 2 ? "差价10倍的真相" : "",
      // 实用密度演示:比价内容(数字密)标「可收藏」
      utility: id === 2 ? { score: 5, hits: ["十几块", "两块多"] } : undefined,
      recommended: id === 1,
      reviewNote: id === 3 ? "开场是问候语,前3秒没有钩子,独立可看性弱" : id === 2 ? "结尾截在逗号上,建议人工顺一下切点" : "",
      visualEvidence: id === 1
        ? { score: 9, scene: "主播近景展示纸巾吸水实验", match: true, visibleText: ["三层加厚", "¥2.9"] }
        : undefined,
      // 质量门三档演示:1=建议发 2=需人审(规则层抓到硬伤) 3=弃
      gate: id === 1 ? "publish" : id === 2 ? "review" : "drop",
      gateNotes:
        id === 2
          ? ["结尾没收住(截在逗号上)"]
          : id === 3
            ? ["开场是问候语,单独看没有信息量,不值得发布"]
            : undefined,
    });
    // 多片段拼接演示:承诺句和后面的打脸句相隔很远,摆在一起才成立——
    // 浏览器预览要能走通拼接的整条 UI(候选卡的拼接标记 + 审阅台的段清单预览)
    const stitched: HighlightCandidate = {
      id: 4,
      startSec: segs[1].startSec,
      endSec: segs[5].endSec,
      pieces: [
        { startSec: segs[1].startSec, endSec: segs[1].endSec },
        { startSec: segs[5].startSec, endSec: segs[5].endSec },
      ],
      text: `${segs[1].text} …… ${segs[5].text}`,
      title: "刚说闭眼入,转头就要你下单",
      hook: "今天给大家带来一款超级好用的纸巾,三层加厚,湿水不破",
      score: 88,
      reason: "前后对照,冲突型钩子停留力最强",
      boundary: "anchored",
      keywords: ["湿水不破", "小黄车"],
      scoreDims: { hook: 86, flow: 70, value: 80, trend: 84 },
      dimNotes: {
        hook: "承诺句开场,立刻立起对照",
        flow: "拼接片,已核对两段各自完整、没有断章取义",
        value: "对照本身就是信息",
        trend: "打脸型内容平台长期吃香",
      },
      teaser: "他自己打了自己的脸",
      recommended: true,
      reviewNote: "",
      gate: "publish",
    };
    const candidates = [
      pick(3, 4, 1, "半杯水都不渗?实测给你看", "你看这个吸水速度,直接倒半杯水都不带渗的", 92, "强演示钩子+价格反差,完播率高"),
      pick(1, 2, 2, "十几块和两块多的纸巾差在哪", "很多朋友问我,这个和超市里十几块的有什么区别", 81, "悬念提问开场,击中比价心理"),
      stitched,
      pick(0, 1, 3, "欢迎来到直播间", "大家好,欢迎来到我的直播间", 38, "开场白"),
    ];
    // 商品讲解模式:与主进程同款——命中的商品词确定性并入候选 keywords
    if (products && products.length > 0) {
      for (const c of candidates) {
        const hits = products.filter((p) => p.trim() && c.text.toLowerCase().includes(p.trim().toLowerCase()));
        const seen = new Set(c.keywords.map((k) => k.toLowerCase()));
        c.keywords = [...c.keywords, ...hits.filter((h) => !seen.has(h.toLowerCase()))];
      }
    }
    // Multi-speaker demo: label the transcript by alternating segments so the
    // browser preview can show per-speaker caption coloring end-to-end.
    if (diarize) {
      const labeled: Transcript = {
        ...transcript,
        segments: segs.map((s, i) => ({
          ...s,
          speaker: i % 2,
          words: (s.words ?? []).map((w) => ({ ...w, speaker: i % 2 })),
        })),
      };
      return { candidates, transcript: labeled, funnel, vision: visionStats, emotion: emotionStats, danmaku: danmakuStats, voice: voiceStats, reference };
    }
    return { candidates, funnel, vision: visionStats, emotion: emotionStats, danmaku: danmakuStats, voice: voiceStats, reference };
  },
};

/** True when running inside Electron with the preload bridge available. */
export function isElectron(): boolean {
  return typeof window !== "undefined" && "hotclip" in window && window.hotclip !== undefined;
}

export function getApi(): HotClipApi {
  if (isElectron()) {
    return window.hotclip as HotClipApi;
  }
  return browserMock;
}
