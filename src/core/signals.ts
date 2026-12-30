/**
 * Tier-0 audiovisual signals: cheap, fully-local evidence that feeds highlight
 * detection alongside the transcript — loudness peaks (emotional bursts,
 * laughter, shouting) and scene-cut density (visual action). Parsers are pure
 * (unit-testable); ffmpeg execution is isolated in collectSignals.
 */
import { execFile } from "child_process";
import { promisify } from "util";
import { resolveFfmpegPath } from "./binaries";
import { analysisVideoFilter, type AnalysisVideoOptions } from "./analysis-video";
import { ffmpegVideoStreamSpecifier } from "./probe";
import {
  compactVisualSignalSamples,
  parseVisualSignalSamples,
  type VisualSignalSample,
} from "./visual-enhance";

const execFileAsync = promisify(execFile);

export interface TimeRange {
  startSec: number;
  endSec: number;
}

export interface MotionSample {
  t: number;
  /** Low-resolution frame-difference score, 0..1. */
  score: number;
}

/** One YouTube "Most Replayed" heatmap bucket (normalized intensity 0..1). */
export interface HeatmapPoint {
  startSec: number;
  endSec: number;
  /** Normalized replay intensity in [0, 1]. */
  value: number;
}

/** One video chapter interval (from yt-dlp `.info.json` or chapter metadata). */
export interface MediaChapter {
  startSec: number;
  endSec: number;
  title: string;
}

export interface MediaSignals {
  /** Sustained loudness bursts well above the programme's median. */
  loudPeaks: TimeRange[];
  /** Windows with dense scene cuts (fast visual pace). */
  cutDense: TimeRange[];
  /** Sustained low-resolution frame-difference activity (movement/action, not semantic understanding). */
  motionPeaks?: TimeRange[];
  /** One max frame-difference value per source second, retained for reuse/evaluation. */
  motionSamples?: MotionSample[];
  /** Strong, well-spaced source timestamps that can guide later visual sampling. */
  activityKeyframes?: MotionSample[];
  /** Compact per-second luma/saturation evidence for opt-in adaptive finishing. */
  visualSamples?: VisualSignalSample[];
  /**
   * ebur128 原始采样(t + momentary dB)。采集时顺手保留——工作台时间轴要画
   * 全场响度曲线,不留的话同一条 2 小时音轨得再解码一遍。仅主进程内使用,
   * 不进提示词也不进渲染层(时间轴 IPC 会把它压成每格一个值再发)。
   */
  loudnessSamples?: Array<{ t: number; m: number }>;
  /** 端侧视觉模型抽帧圈出的画面高能时段(可选,见 highlight/vision.ts)。 */
  visualPeaks?: TimeRange[];
  /** 表情峰值时段(YuNet+FER+,零配置;可选,见 emotion.ts)。 */
  emotionPeaks?: TimeRange[];
  /** 语音情绪激动时段(SenseVoice 情绪标签短窗重扫;可选,见 voice-emotion.ts)。 */
  voiceEmotionPeaks?: TimeRange[];
  /** 笑声/掌声/哭腔时段(SenseVoice 音频事件标签;可选,见 voice-emotion.ts)。 */
  audioEventPeaks?: TimeRange[];
  /** 弹幕热度峰值时段(同名 .xml 自动发现;可选,见 danmaku.ts)。 */
  danmakuPeaks?: TimeRange[];
  /** YouTube "Most Replayed" raw/sanitized heatmap buckets (Signal #10). */
  heatmapSamples?: HeatmapPoint[];
  /** YouTube "Most Replayed" audience replay peak windows, capped to MAX_RANGES (Signal #10). */
  heatmapPeaks?: TimeRange[];
  /** Video chapter intervals for candidate segmentation & boundary snapping hints. */
  chapters?: MediaChapter[];
  /** 主播剪辑口令时刻(「这段剪下来/clip that」——主播自证的爆点,内容在口令之前;见 highlight/commands.ts)。 */
  clipCommandMarks?: number[];
  /** 全场扫描的画面时刻线;visibleText 只收画面中可逐字确认的短文字,不收推断。 */
  visualNotes?: Array<{ t: number; energy: number; note: string; visibleText?: string[] }>;
}

/** Parse `ebur128` stderr lines: "t: 12.5 ... M: -18.2 ..." → [t, M] samples. */
export function parseEbur128(stderr: string): Array<{ t: number; m: number }> {
  const out: Array<{ t: number; m: number }> = [];
  const re = /t:\s*([\d.]+)\s+.*?M:\s*(-?[\d.]+)/g;
  for (const match of stderr.matchAll(re)) {
    const t = Number(match[1]);
    const m = Number(match[2]);
    if (Number.isFinite(t) && Number.isFinite(m) && m > -70) out.push({ t, m });
  }
  return out;
}

/** Parse `showinfo` stderr: pts_time of frames that survived the scene filter. */
export function parseShowinfoTimes(stderr: string): number[] {
  const out: number[] = [];
  for (const match of stderr.matchAll(/pts_time:([\d.]+)/g)) {
    const t = Number(match[1]);
    if (Number.isFinite(t)) out.push(t);
  }
  return out;
}

/** Parse FFmpeg metadata=print pairs containing pts_time and lavfi.scene_score. */
export function parseSceneScoreSamples(stderr: string): MotionSample[] {
  const out: MotionSample[] = [];
  let pendingTime: number | null = null;
  for (const line of stderr.split(/\r?\n/)) {
    const time = line.match(/\bpts_time:([\d.]+)/);
    if (time) {
      const value = Number(time[1]);
      pendingTime = Number.isFinite(value) ? value : null;
    }
    const score = line.match(/lavfi\.scene_score=([\d.eE+-]+)/);
    if (score && pendingTime !== null) {
      const value = Number(score[1]);
      if (Number.isFinite(value)) out.push({ t: pendingTime, score: Math.max(0, Math.min(1, value)) });
      pendingTime = null;
    }
  }
  return out;
}

/** Keep a compact, deterministic max activity sample for each source second. */
export function compactMotionSamples(samples: MotionSample[]): MotionSample[] {
  const bins = new Map<number, MotionSample>();
  for (const sample of samples) {
    if (!Number.isFinite(sample.t) || !Number.isFinite(sample.score) || sample.t < 0) continue;
    const second = Math.floor(sample.t);
    const current = bins.get(second);
    if (!current || sample.score > current.score) bins.set(second, sample);
  }
  return [...bins.values()]
    .sort((a, b) => a.t - b.t)
    .map((sample) => ({ t: Number(sample.t.toFixed(3)), score: Number(sample.score.toFixed(5)) }));
}

/** High frame-difference samples become short activity ranges, ranked then capped. */
export function motionPeakRanges(samples: MotionSample[], durationSec: number, maxRanges = 12): TimeRange[] {
  const usable = samples.filter((sample) => Number.isFinite(sample.score) && sample.score > 0);
  if (usable.length < 8 || !(durationSec > 0)) return [];
  const scores = usable.map((sample) => sample.score).sort((a, b) => a - b);
  const threshold = Math.max(0.012, scores[Math.floor(scores.length * 0.85)] ?? 0);
  const hits = usable
    .filter((sample) => sample.score >= threshold)
    .map((sample) => ({ startSec: Math.max(0, sample.t - 1), endSec: Math.min(durationSec, sample.t + 1), score: sample.score }))
    .sort((a, b) => a.startSec - b.startSec);
  const merged: Array<TimeRange & { score: number }> = [];
  for (const hit of hits) {
    const last = merged[merged.length - 1];
    if (last && hit.startSec <= last.endSec + 1.5) {
      last.endSec = Math.max(last.endSec, hit.endSec);
      last.score = Math.max(last.score, hit.score);
    } else merged.push({ ...hit });
  }
  return merged
    .sort((a, b) => b.score - a.score || a.startSec - b.startSec)
    .slice(0, Math.max(0, maxRanges))
    .sort((a, b) => a.startSec - b.startSec)
    .map(({ startSec, endSec }) => ({ startSec: Number(startSec.toFixed(3)), endSec: Number(endSec.toFixed(3)) }));
}

/** Strong, separated timestamps for contact-sheet/VLM sampling; no image bytes are persisted. */
export function activityKeyframes(samples: MotionSample[], maxFrames = 48, minSpacingSec = 8): MotionSample[] {
  const scores = samples.map((sample) => sample.score).filter((score) => Number.isFinite(score) && score > 0).sort((a, b) => a - b);
  if (scores.length < 8) return [];
  const threshold = Math.max(0.012, scores[Math.floor(scores.length * 0.85)] ?? 0);
  const picked: MotionSample[] = [];
  for (const sample of [...samples].sort((a, b) => b.score - a.score || a.t - b.t)) {
    if (sample.score < threshold || picked.some((item) => Math.abs(item.t - sample.t) < minSpacingSec)) continue;
    picked.push({ t: Number(sample.t.toFixed(3)), score: Number(sample.score.toFixed(5)) });
    if (picked.length >= maxFrames) break;
  }
  return picked.sort((a, b) => a.t - b.t);
}

/** Samples ≥ median+`riseDb` merged into ranges (≥ minDurSec, gap-tolerant). */
export function loudnessPeaks(
  samples: Array<{ t: number; m: number }>,
  riseDb = 6,
  minDurSec = 1.5,
  mergeGapSec = 2
): TimeRange[] {
  if (samples.length < 10) return [];
  const sorted = [...samples].map((s) => s.m).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const threshold = median + riseDb;
  const ranges: TimeRange[] = [];
  let cur: TimeRange | null = null;
  for (const s of samples) {
    if (s.m >= threshold) {
      if (cur && s.t - cur.endSec <= mergeGapSec) cur.endSec = s.t;
      else {
        if (cur) ranges.push(cur);
        cur = { startSec: s.t, endSec: s.t };
      }
    }
  }
  if (cur) ranges.push(cur);
  return ranges.filter((r) => r.endSec - r.startSec >= minDurSec);
}

/** Sliding-window cut density: windows with ≥ minCuts cuts, merged. */
export function cutDensity(cutTimes: number[], windowSec = 15, minCuts = 4): TimeRange[] {
  if (cutTimes.length < minCuts) return [];
  const ranges: TimeRange[] = [];
  let i = 0;
  for (let j = 0; j < cutTimes.length; j++) {
    while (cutTimes[j] - cutTimes[i] > windowSec) i++;
    if (j - i + 1 >= minCuts) {
      const r = { startSec: cutTimes[i], endSec: cutTimes[j] };
      const last = ranges[ranges.length - 1];
      if (last && r.startSec <= last.endSec + windowSec / 2) last.endSec = r.endSec;
      else ranges.push(r);
    }
  }
  return ranges;
}

/** Cap for LLM prompt injection — signals are hints, not the whole story. */
const MAX_RANGES = 12;

/**
 * 信号引导的采样规划:在已知的高能窗口(响度峰值/镜头密集段/弹幕峰值)内
 * 按步长密集采样,再用均匀网格铺满剩余额度防信号盲区漏段,全程保持最小
 * 间隔。二级信号采集(抽帧表情、短窗语音情绪)共用——把有限的推理预算
 * 花在最可能有爆点的地方;弹幕峰值是观众逐秒投的票,笑声/表情最该去
 * 那里找,所以弹幕要先于贵信号采集(它只是读个文件)。纯函数。
 */
export function planSignalGuidedTimes(
  durationSec: number,
  signals: MediaSignals | undefined,
  maxCount: number,
  minSpacingSec: number,
  windowStepSec: number,
  edgePadSec = 0.5
): number[] {
  if (!(durationSec > 1) || maxCount < 1) return [];
  const lo = Math.min(edgePadSec, durationSec / 2);
  const hi = Math.max(lo, durationSec - edgePadSec);
  const clamp = (t: number): number => Math.min(hi, Math.max(lo, t));
  const picked: number[] = [];
  const fits = (t: number): boolean => picked.every((p) => Math.abs(p - t) >= minSpacingSec);
  const tryPick = (t: number): void => {
    const c = clamp(t);
    if (picked.length < maxCount && fits(c)) picked.push(c);
  };
  // 信号窗口内步进采样(爆点就藏在响度峰值/镜头密集段/弹幕峰值/YouTube回放热区里)
  const windows = [
    ...(signals?.loudPeaks ?? []),
    ...(signals?.cutDense ?? []),
    ...(signals?.danmakuPeaks ?? []),
    ...(signals?.heatmapPeaks ?? []),
  ].sort((a, b) => a.startSec - b.startSec);
  for (const w of windows) {
    for (let t = w.startSec; t <= w.endSec; t += windowStepSec) tryPick(t);
  }
  // 均匀网格兜底,防信号盲区整段漏掉
  for (let i = 1; i <= maxCount; i++) tryPick((durationSec * i) / (maxCount + 1));
  return picked.sort((a, b) => a - b);
}

/**
 * Run both probes (audio-only + downscaled low-fps video) concurrently.
 * Fail-open: any probe error yields empty signals — detection must not die
 * because a source has no audio/video stream or ffmpeg hiccupped.
 */
export async function collectSignals(
  inputPath: string,
  signal?: AbortSignal,
  analysis: AnalysisVideoOptions = {}
): Promise<MediaSignals> {
  const ffmpeg = resolveFfmpegPath();
  const run = (args: string[]): Promise<string> =>
    execFileAsync(ffmpeg, args, { maxBuffer: 128 * 1024 * 1024, signal }).then(
      (r) => r.stderr,
      (error) => {
        if (signal?.aborted) throw error;
        return "";
      }
    );

  const [loudErr, sceneErr] = await Promise.all([
    run(["-hide_banner", "-i", inputPath, "-vn", "-filter_complex", "ebur128", "-f", "null", "-"]),
    run([
      "-hide_banner", "-i", inputPath, "-an",
      "-vf", analysisVideoFilter([
        "fps=4",
        "scale=160:-2",
        "select='gte(scene,0)'",
        "signalstats",
        "metadata=print:key=lavfi.scene_score",
        "metadata=print:key=lavfi.signalstats.YLOW",
        "metadata=print:key=lavfi.signalstats.YAVG",
        "metadata=print:key=lavfi.signalstats.YHIGH",
        "metadata=print:key=lavfi.signalstats.SATAVG",
      ], analysis.color),
      "-map", ffmpegVideoStreamSpecifier(analysis.videoStreamIndex),
      "-f", "null", "-",
    ]),
  ]);

  const loudSamples = parseEbur128(loudErr);
  const frameSamples = parseSceneScoreSamples(sceneErr);
  const compactMotion = compactMotionSamples(frameSamples);
  const visualSamples = compactVisualSignalSamples(parseVisualSignalSamples(sceneErr));
  return {
    loudPeaks: loudnessPeaks(loudSamples).slice(0, MAX_RANGES),
    cutDense: cutDensity(frameSamples.filter((sample) => sample.score > 0.3).map((sample) => sample.t)).slice(0, MAX_RANGES),
    motionPeaks: motionPeakRanges(frameSamples, frameSamples.at(-1)?.t ?? 0),
    motionSamples: compactMotion,
    activityKeyframes: activityKeyframes(frameSamples),
    visualSamples,
    loudnessSamples: loudSamples,
  };
}

/**
 * 把 ebur128 采样压成时间轴曲线:每格取窗内最大响度,再按全场 5%~99% 分位
 * 归一到 0..1(用分位不用 min/max——一声爆响不该把整条曲线压扁)。纯函数。
 */
export function loudnessCurve(
  samples: Array<{ t: number; m: number }>,
  durationSec: number,
  bins: number
): number[] {
  if (!(durationSec > 0) || bins < 1) return [];
  const out = new Float64Array(bins).fill(Number.NEGATIVE_INFINITY);
  for (const s of samples) {
    const i = Math.min(bins - 1, Math.max(0, Math.floor((s.t / durationSec) * bins)));
    if (s.m > out[i]) out[i] = s.m;
  }
  const present = [...out].filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (present.length < 4) return Array.from<number>({ length: bins }).fill(0);
  const lo = present[Math.floor(present.length * 0.05)];
  const hi = present[Math.min(present.length - 1, Math.floor(present.length * 0.99))];
  const span = Math.max(1, hi - lo);
  return [...out].map((v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, (v - lo) / span)) : 0));
}

/** Compact motion samples → 0..1 timeline curve using robust upper-percentile scaling. */
export function motionCurve(samples: MotionSample[], durationSec: number, bins: number): number[] {
  if (!(durationSec > 0) || bins < 1) return [];
  const out = new Float64Array(bins);
  for (const sample of samples) {
    const index = Math.min(bins - 1, Math.max(0, Math.floor((sample.t / durationSec) * bins)));
    out[index] = Math.max(out[index], sample.score);
  }
  const present = [...out].filter((value) => value > 0).sort((a, b) => a - b);
  if (present.length < 4) return Array.from<number>({ length: bins }).fill(0);
  const lo = present[Math.floor(present.length * 0.25)];
  const hi = present[Math.min(present.length - 1, Math.floor(present.length * 0.98))];
  const span = Math.max(0.001, hi - lo);
  return [...out].map((value) => Math.min(1, Math.max(0, (value - lo) / span)));
}

// ---------- Signal #10: YouTube "Most Replayed" heatmap & chapter hints ----------

/** Maximum Most-Replayed peaks surfaced into prompts/fusion (matches MAX_RANGES). */
export const HEATMAP_MAX_PEAKS = MAX_RANGES;
/** Default ceiling for audience heatmap engagement values (prevents curve saturation). */
export const HEATMAP_DEFAULT_CAP = 0.85;
/** Minimum normalized replay value to qualify as an audience peak. */
export const HEATMAP_MIN_PEAK_VALUE = 0.45;
/** Minimum spread (max - median) so flat heatmaps never yield false peaks. */
export const HEATMAP_MIN_CONTRAST = 0.12;
const MAX_HEATMAP_BUCKETS = 2000;
const MAX_CHAPTERS = 200;
const MAX_CHAPTER_TITLE_CHARS = 160;

function toFiniteNumber(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse yt-dlp's YouTube `heatmap` array (`[{ start_time, end_time, value }]`)
 * or camelCase equivalents into sanitized, sorted, capped `HeatmapPoint[]`.
 */
export function parseYoutubeHeatmap(raw: unknown, maxBuckets = MAX_HEATMAP_BUCKETS): HeatmapPoint[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const cap = Math.max(1, Math.min(MAX_HEATMAP_BUCKETS, maxBuckets));
  const out: HeatmapPoint[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const startSec = toFiniteNumber(obj.start_time ?? obj.startSec);
    const endSec = toFiniteNumber(obj.end_time ?? obj.endSec);
    const value = toFiniteNumber(obj.value);
    if (startSec === null || endSec === null || value === null) continue;
    if (startSec < 0 || endSec <= startSec) continue;
    out.push({
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
      value: Number(Math.min(1, Math.max(0, value)).toFixed(4)),
    });
    if (out.length >= cap) break;
  }
  return out.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
}

/**
 * Parse yt-dlp's `chapters` array (`[{ start_time, end_time, title }]`) or
 * camelCase equivalents into clean, chronologically ordered `MediaChapter[]`.
 */
export function parseMediaChapters(raw: unknown, maxChapters = MAX_CHAPTERS): MediaChapter[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const cap = Math.max(1, Math.min(MAX_CHAPTERS, maxChapters));
  const out: MediaChapter[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const startSec = toFiniteNumber(obj.start_time ?? obj.startSec);
    const endSec = toFiniteNumber(obj.end_time ?? obj.endSec);
    const title = typeof obj.title === "string" ? obj.title.replace(/\s+/g, " ").trim().slice(0, MAX_CHAPTER_TITLE_CHARS) : "";
    if (startSec === null || endSec === null || !title) continue;
    if (startSec < 0 || endSec <= startSec) continue;
    out.push({
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
      title,
    });
    if (out.length >= cap) break;
  }
  return out.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
}

/**
 * Project YouTube Most-Replayed heatmap intervals into a capped `0..cap`
 * timeline bucket curve compatible with HotClip's `danmakuHeatCurve`.
 */
export function youtubeHeatmapCurve(
  heatmap: HeatmapPoint[],
  durationSec: number,
  bins: number,
  cap = HEATMAP_DEFAULT_CAP
): number[] {
  if (!(durationSec > 0) || bins < 1 || heatmap.length === 0) return [];
  const ceiling = Math.min(1, Math.max(0, cap));
  const out = new Float64Array(bins);
  const binWidth = durationSec / bins;
  for (const point of heatmap) {
    if (!Number.isFinite(point.startSec) || !Number.isFinite(point.endSec) || !Number.isFinite(point.value)) continue;
    const clampedStart = Math.max(0, Math.min(durationSec, point.startSec));
    const clampedEnd = Math.max(clampedStart, Math.min(durationSec, point.endSec));
    if (clampedEnd <= clampedStart) continue;
    const intensity = Math.min(ceiling, Math.max(0, point.value) * ceiling);
    const from = Math.min(bins - 1, Math.max(0, Math.floor(clampedStart / binWidth)));
    const to = Math.min(bins - 1, Math.max(from, Math.ceil(clampedEnd / binWidth) - 1));
    for (let i = from; i <= to; i++) {
      if (intensity > out[i]) out[i] = intensity;
    }
  }
  return [...out].map((v) => Number(Math.min(ceiling, Math.max(0, v)).toFixed(4)));
}

/**
 * Blend live-chat/danmaku heat with YouTube Most-Replayed heatmap into one
 * bounded `[0, 1]` audience engagement curve:
 * - When live chat is absent or flat zero → YouTube heatmap acts as the primary audience heat curve (capped).
 * - When heatmap is absent or flat zero → live chat curve is returned unchanged (clamped to `[0, 1]`).
 * - When both exist → resamples heatmap onto the danmaku bin grid and blends with bounded weight.
 */
export function blendAudienceHeatCurves(
  danmakuCurve: number[],
  heatmapCurve: number[],
  opts: { heatmapWeight?: number; heatmapCap?: number } = {}
): number[] {
  const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
  const cap = Math.min(1, Math.max(0, opts.heatmapCap ?? HEATMAP_DEFAULT_CAP));
  const weight = Math.min(1, Math.max(0, opts.heatmapWeight ?? 0.4));
  const hasDanmaku = danmakuCurve.some((v) => Number.isFinite(v) && v > 0);
  const hasHeatmap = heatmapCurve.some((v) => Number.isFinite(v) && v > 0);

  if (!hasDanmaku && !hasHeatmap) {
    const len = Math.max(danmakuCurve.length, heatmapCurve.length);
    return len > 0 ? Array.from<number>({ length: len }).fill(0) : [];
  }
  if (!hasDanmaku) {
    return heatmapCurve.map((v) => Number(Math.min(cap, clamp01(v)).toFixed(4)));
  }
  if (!hasHeatmap) {
    return danmakuCurve.map((v) => Number(clamp01(v).toFixed(4)));
  }

  const bins = danmakuCurve.length;
  const out: number[] = Array.from<number>({ length: bins });
  for (let i = 0; i < bins; i++) {
    const d = clamp01(danmakuCurve[i]);
    const mappedIdx = Math.min(
      heatmapCurve.length - 1,
      Math.floor(((i + 0.5) / bins) * heatmapCurve.length)
    );
    const h = Math.min(cap, clamp01(heatmapCurve[mappedIdx]));
    out[i] = Number(Math.min(1, d * (1 - weight) + h * weight).toFixed(4));
  }
  return out;
}

/**
 * Extract capped audience-replay peak windows from a YouTube Most-Replayed heatmap.
 * Adaptive baseline guards against flat heatmaps; peaks are merged, ranked by
 * peak intensity, capped to `maxPeaks` (≤ HEATMAP_MAX_PEAKS), and returned in time order.
 */
export function youtubeHeatmapPeaks(
  heatmap: HeatmapPoint[],
  durationSec: number,
  opts: { maxPeaks?: number; minValue?: number; mergeGapSec?: number } = {}
): TimeRange[] {
  if (!(durationSec > 0) || heatmap.length === 0) return [];
  const maxPeaks = Math.min(HEATMAP_MAX_PEAKS, Math.max(0, opts.maxPeaks ?? HEATMAP_MAX_PEAKS));
  if (maxPeaks === 0) return [];
  const minValue = Math.min(1, Math.max(0, opts.minValue ?? HEATMAP_MIN_PEAK_VALUE));
  const mergeGapSec = Math.max(0, opts.mergeGapSec ?? 8);

  const usable = heatmap
    .filter((p) => Number.isFinite(p.startSec) && Number.isFinite(p.endSec) && Number.isFinite(p.value))
    .map((p) => ({
      startSec: Math.max(0, Math.min(durationSec, p.startSec)),
      endSec: Math.max(0, Math.min(durationSec, p.endSec)),
      value: Math.min(1, Math.max(0, p.value)),
    }))
    .filter((p) => p.endSec > p.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  if (usable.length === 0) return [];
  const values = usable.map((p) => p.value).sort((a, b) => a - b);
  const median = values[Math.floor(values.length / 2)] ?? 0;
  const peakMax = values[values.length - 1] ?? 0;
  if (peakMax < minValue || peakMax - median < HEATMAP_MIN_CONTRAST) return [];

  const threshold = Math.min(peakMax, Math.max(minValue, median * 1.5));
  const hot = usable.filter((p) => p.value >= threshold);
  if (hot.length === 0) return [];

  const merged: Array<TimeRange & { peakValue: number }> = [];
  for (const h of hot) {
    const last = merged[merged.length - 1];
    if (last && h.startSec <= last.endSec + mergeGapSec) {
      last.endSec = Math.max(last.endSec, h.endSec);
      last.peakValue = Math.max(last.peakValue, h.value);
    } else {
      merged.push({ startSec: h.startSec, endSec: h.endSec, peakValue: h.value });
    }
  }

  return merged
    .sort((a, b) => b.peakValue - a.peakValue || a.startSec - b.startSec)
    .slice(0, maxPeaks)
    .sort((a, b) => a.startSec - b.startSec)
    .map(({ startSec, endSec }) => ({
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
    }));
}

/**
 * Extract sorted, deduplicated interior chapter boundary timestamps (seconds)
 * usable as candidate segmentation hints.
 */
export function extractChapterBoundaries(chapters: MediaChapter[], durationSec?: number): number[] {
  if (!chapters || chapters.length === 0) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const ch of chapters) {
    if (!Number.isFinite(ch.startSec) || ch.startSec <= 0) continue;
    if (durationSec !== undefined && durationSec > 0 && ch.startSec >= durationSec) continue;
    const rounded = Number(ch.startSec.toFixed(3));
    if (seen.has(rounded)) continue;
    seen.add(rounded);
    out.push(rounded);
  }
  return out.sort((a, b) => a - b);
}

/**
 * Snap a candidate clip's edges to nearby chapter boundaries when within
 * `maxSnapSec`, keeping the resulting clip at least `minDurationSec` long.
 */
export function snapRangeToChapterHints(
  range: TimeRange,
  chapters: MediaChapter[],
  maxSnapSec = 3,
  minDurationSec = 4
): TimeRange {
  if (!chapters || chapters.length === 0 || !(maxSnapSec > 0)) return range;
  const edges = new Set<number>();
  for (const ch of chapters) {
    if (Number.isFinite(ch.startSec) && ch.startSec >= 0) edges.add(ch.startSec);
    if (Number.isFinite(ch.endSec) && ch.endSec > ch.startSec) edges.add(ch.endSec);
  }
  const nearest = (t: number): number => {
    let best = t;
    let bestDist = maxSnapSec + 1e-9;
    for (const e of edges) {
      const d = Math.abs(e - t);
      if (d <= bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  };
  const snappedStart = nearest(range.startSec);
  const snappedEnd = nearest(range.endSec);
  if (snappedEnd - snappedStart < minDurationSec) return range;
  return {
    startSec: Number(snappedStart.toFixed(3)),
    endSec: Number(snappedEnd.toFixed(3)),
  };
}
