/**
 * Broadcast-grade EBU R128 loudness mastering & vocal-envelope BGM auto-ducking
 * pure definitions, presets, FFmpeg filter graph builders, and measurement parsers.
 *
 * Zero Node.js I/O — shared across renderer UI, main process, CLI, and MCP server.
 */

export const LOUDNESS_PRESET_IDS = ["youtube", "bilibili", "podcast", "broadcast"] as const;
export type LoudnessPresetId = (typeof LOUDNESS_PRESET_IDS)[number];

export interface LoudnessPresetSpec {
  id: LoudnessPresetId;
  targetI: number;
  targetTp: number;
  targetLra: number;
  labelZh: string;
  labelEn: string;
}

export const LOUDNESS_PRESETS: Record<LoudnessPresetId, LoudnessPresetSpec> = {
  youtube: {
    id: "youtube",
    targetI: -14,
    targetTp: -1,
    targetLra: 11,
    labelZh: "YouTube / 社交平台 (-14 LUFS)",
    labelEn: "YouTube / Social (-14 LUFS)",
  },
  bilibili: {
    id: "bilibili",
    targetI: -16,
    targetTp: -1.5,
    targetLra: 11,
    labelZh: "B站 / 中长视频 (-16 LUFS)",
    labelEn: "Bilibili / Mid-form (-16 LUFS)",
  },
  podcast: {
    id: "podcast",
    targetI: -16,
    targetTp: -1.5,
    targetLra: 11,
    labelZh: "播客 (-16 LUFS)",
    labelEn: "Podcast (-16 LUFS)",
  },
  broadcast: {
    id: "broadcast",
    targetI: -23,
    targetTp: -2,
    targetLra: 7,
    labelZh: "广播级 EBU R128 (-23 LUFS)",
    labelEn: "Broadcast EBU R128 (-23 LUFS)",
  },
};

export function isLoudnessPresetId(value: unknown): value is LoudnessPresetId {
  return typeof value === "string" && (LOUDNESS_PRESET_IDS as readonly string[]).includes(value);
}

export interface LoudnessTarget {
  preset: LoudnessPresetId;
  targetI: number;
  targetTp: number;
  targetLra: number;
}

export interface LoudnessTargetOverrides {
  preset?: LoudnessPresetId;
  targetI?: number;
  targetTp?: number;
  targetLra?: number;
}

export interface BgmDuckingOptions {
  /** BGM audio file path. */
  bgmPath: string;
  /** Relative BGM gain before ducking (dB, default -16, range -40..0). */
  bgmGainDb?: number;
  /** Target BGM attenuation depth when speech is present (dB, default 12, range 3..30). */
  duckDb?: number;
  /** Sidechain attack time (ms, default 40, range 5..500). */
  attackMs?: number;
  /** Sidechain release time (ms, default 350, range 50..2000). */
  releaseMs?: number;
  /** Optional explicit linear sidechaincompress threshold (0.001..0.5). */
  threshold?: number;
  /** Optional explicit sidechaincompress ratio (1..20). */
  ratio?: number;
  /** BGM head fade-in duration (seconds, default 0.3). */
  fadeInSec?: number;
  /** BGM tail fade-out duration (seconds, default 1.2). */
  fadeOutSec?: number;
}

export interface ResolvedBgmDucking {
  enabled: true;
  bgmPath: string;
  bgmGainDb: number;
  duckDb: number;
  attackMs: number;
  releaseMs: number;
  threshold: number;
  ratio: number;
  fadeInSec: number;
  fadeOutSec: number;
}

export interface LoudnormMeasurement {
  inputI: number;
  inputTp: number;
  inputLra: number;
  inputThresh: number;
  targetOffset: number;
  outputI?: number;
  outputTp?: number;
  outputLra?: number;
  outputThresh?: number;
  normalizationType?: string;
}

export interface LoudnessMetrics {
  integratedLufs: number;
  truePeakDb: number;
  loudnessRangeLu: number;
  thresholdLufs: number;
}

export type MasteringMode = "two-pass-linear" | "two-pass-dynamic" | "single-pass-fallback";

export interface AudioMasteringReport {
  outputPath: string;
  preset: LoudnessPresetId;
  target: {
    integratedLufs: number;
    truePeakDb: number;
    loudnessRangeLu: number;
  };
  mode: MasteringMode;
  before: LoudnessMetrics | null;
  after: LoudnessMetrics | null;
  deltaLufs: number | null;
  withinTolerance: boolean;
  ducking: ResolvedBgmDucking | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Resolve preset + optional overrides into bounded EBU R128 loudnorm targets. */
export function resolveLoudnessTarget(overrides: LoudnessTargetOverrides = {}): LoudnessTarget {
  const preset: LoudnessPresetId = isLoudnessPresetId(overrides.preset) ? overrides.preset : "youtube";
  const base = LOUDNESS_PRESETS[preset];
  const targetI =
    typeof overrides.targetI === "number" && Number.isFinite(overrides.targetI)
      ? round(clamp(overrides.targetI, -36, -5), 2)
      : base.targetI;
  const targetTp =
    typeof overrides.targetTp === "number" && Number.isFinite(overrides.targetTp)
      ? round(clamp(overrides.targetTp, -9, 0), 2)
      : base.targetTp;
  const targetLra =
    typeof overrides.targetLra === "number" && Number.isFinite(overrides.targetLra)
      ? round(clamp(overrides.targetLra, 1, 20), 2)
      : base.targetLra;
  return { preset, targetI, targetTp, targetLra };
}

/**
 * Derive physical FFmpeg `sidechaincompress` parameters from user-friendly
 * `duckDb`, `attackMs`, `releaseMs`, and `bgmGainDb`.
 *
 * Assuming typical speech RMS around -18 dBFS, setting threshold at
 * -(18 + duckDb + 6) dBFS yields ~ (duckDb + 6) dB of overshoot; choosing
 * ratio = (duckDb + 6) / 6 achieves ~ duckDb of gain reduction during speech
 * while recovering smoothly during silence.
 */
export function resolveBgmDucking(options: BgmDuckingOptions): ResolvedBgmDucking {
  const bgmGainDb = round(
    clamp(typeof options.bgmGainDb === "number" && Number.isFinite(options.bgmGainDb) ? options.bgmGainDb : -16, -40, 0),
    2
  );
  const duckDb = round(
    clamp(typeof options.duckDb === "number" && Number.isFinite(options.duckDb) ? options.duckDb : 12, 3, 30),
    2
  );
  const attackMs = Math.round(
    clamp(typeof options.attackMs === "number" && Number.isFinite(options.attackMs) ? options.attackMs : 40, 5, 500)
  );
  const releaseMs = Math.round(
    clamp(typeof options.releaseMs === "number" && Number.isFinite(options.releaseMs) ? options.releaseMs : 350, 50, 2000)
  );

  // Compute default linear threshold & ratio from duckDb
  const derivedThresholdDb = clamp(-(18 + duckDb + 6), -58, -24);
  const derivedThreshold = clamp(10 ** (derivedThresholdDb / 20), 0.001, 0.5);
  const derivedRatio = clamp((duckDb + 6) / 6, 1.5, 20);

  const threshold = round(
    typeof options.threshold === "number" && Number.isFinite(options.threshold)
      ? clamp(options.threshold, 0.001, 0.5)
      : derivedThreshold,
    5
  );
  const ratio = round(
    typeof options.ratio === "number" && Number.isFinite(options.ratio)
      ? clamp(options.ratio, 1, 20)
      : derivedRatio,
    2
  );

  const fadeInSec = round(
    clamp(typeof options.fadeInSec === "number" && Number.isFinite(options.fadeInSec) ? options.fadeInSec : 0.3, 0, 5),
    2
  );
  const fadeOutSec = round(
    clamp(typeof options.fadeOutSec === "number" && Number.isFinite(options.fadeOutSec) ? options.fadeOutSec : 1.2, 0, 8),
    2
  );

  return {
    enabled: true,
    bgmPath: options.bgmPath,
    bgmGainDb,
    duckDb,
    attackMs,
    releaseMs,
    threshold,
    ratio,
    fadeInSec,
    fadeOutSec,
  };
}

/** Pass-1 loudnorm filter string (measurement only). */
export function buildLoudnormPass1Filter(target: LoudnessTarget): string {
  return `loudnorm=I=${target.targetI}:TP=${target.targetTp}:LRA=${target.targetLra}:print_format=json`;
}

/** Pass-2 loudnorm filter string (linear two-pass mastering using measured stats). */
export function buildLoudnormPass2Filter(
  target: LoudnessTarget,
  measured: LoudnormMeasurement
): string {
  return [
    `loudnorm=I=${target.targetI}`,
    `TP=${target.targetTp}`,
    `LRA=${target.targetLra}`,
    `measured_I=${measured.inputI}`,
    `measured_TP=${measured.inputTp}`,
    `measured_LRA=${measured.inputLra}`,
    `measured_thresh=${measured.inputThresh}`,
    `offset=${measured.targetOffset}`,
    "linear=true",
    "print_format=json",
  ].join(":");
}

/** Parse FFmpeg `loudnorm=...:print_format=json` stderr output. */
export function parseLoudnormJson(stderr: string): LoudnormMeasurement | null {
  const matches = stderr.match(/\{[^{}]*"input_i"[^{}]*\}/g);
  if (!matches || matches.length === 0) return null;
  const raw = matches[matches.length - 1];
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }

  const num = (key: string): number | undefined => {
    const val = parsed[key];
    if (typeof val === "number") return Number.isFinite(val) ? val : undefined;
    if (typeof val === "string") {
      const n = Number(val);
      return Number.isFinite(n) ? n : undefined;
    }
    return undefined;
  };

  const inputI = num("input_i");
  const inputTp = num("input_tp");
  const inputLra = num("input_lra");
  const inputThresh = num("input_thresh");
  const targetOffset = num("target_offset");

  if (
    inputI === undefined ||
    inputTp === undefined ||
    inputLra === undefined ||
    inputThresh === undefined ||
    targetOffset === undefined
  ) {
    return null;
  }

  return {
    inputI,
    inputTp,
    inputLra,
    inputThresh,
    targetOffset,
    outputI: num("output_i"),
    outputTp: num("output_tp"),
    outputLra: num("output_lra"),
    outputThresh: num("output_thresh"),
    normalizationType: typeof parsed.normalization_type === "string" ? parsed.normalization_type : undefined,
  };
}

/**
 * Build the FFmpeg `filter_complex` graph that mixes voice (input 0) with
 * looped BGM (input 1) ducked by the vocal envelope via `sidechaincompress`,
 * then feeds the composite bus into the supplied loudnorm filter.
 */
export function buildMasterDuckingFilterGraph(
  durationSec: number,
  ducking: ResolvedBgmDucking,
  loudnormFilter: string,
  options: { applyFades?: boolean } = {}
): string {
  const safeDur = Math.max(0.1, durationSec);
  const samples = Math.max(4800, Math.round(safeDur * 48_000));
  const applyFades = options.applyFades !== false;

  const fadeSteps: string[] = [];
  if (applyFades && ducking.fadeInSec > 0 && safeDur > ducking.fadeInSec * 1.5) {
    fadeSteps.push(`afade=t=in:st=0:d=${ducking.fadeInSec.toFixed(3)}`);
  }
  if (applyFades && ducking.fadeOutSec > 0 && safeDur > ducking.fadeOutSec * 1.2) {
    const fadeStart = Math.max(0, safeDur - ducking.fadeOutSec);
    fadeSteps.push(`afade=t=out:st=${fadeStart.toFixed(3)}:d=${ducking.fadeOutSec.toFixed(3)}`);
  }
  const fadeTail = fadeSteps.length > 0 ? `,${fadeSteps.join(",")}` : "";

  return [
    `[0:a]aresample=48000,aformat=channel_layouts=stereo,asplit=2[voice][sc]`,
    `[1:a]aresample=48000,aformat=channel_layouts=stereo,atrim=end_sample=${samples},aloop=loop=-1:size=${samples},atrim=end_sample=${samples},asetpts=N/SR/TB,volume=${ducking.bgmGainDb}dB[bgmv]`,
    `[bgmv][sc]sidechaincompress=threshold=${ducking.threshold}:ratio=${ducking.ratio}:attack=${ducking.attackMs}:release=${ducking.releaseMs}:knee=2.828:detection=rms:makeup=1${fadeTail}[bgmout]`,
    `[voice][bgmout]amix=inputs=2:duration=first:normalize=0,${loudnormFilter}[master]`,
  ].join(";");
}

/** Build FFmpeg args for Pass-1 measurement (with optional BGM ducking). */
export function buildMasterPass1Args(
  inputPath: string,
  target: LoudnessTarget,
  options: { durationSec?: number; ducking?: ResolvedBgmDucking; applyFades?: boolean } = {}
): string[] {
  const pass1 = buildLoudnormPass1Filter(target);
  if (options.ducking) {
    const graph = buildMasterDuckingFilterGraph(
      options.durationSec ?? 60,
      options.ducking,
      pass1,
      { applyFades: options.applyFades }
    );
    return [
      "-hide_banner",
      "-nostats",
      "-i", inputPath,
      "-i", options.ducking.bgmPath,
      "-filter_complex", graph,
      "-map", "[master]",
      "-f", "null",
      "-",
    ];
  }
  return [
    "-hide_banner",
    "-nostats",
    "-i", inputPath,
    "-vn",
    "-af", pass1,
    "-f", "null",
    "-",
  ];
}

/** Select audio codec arguments based on output file extension. */
export function audioCodecArgsForPath(outputPath: string, hasVideo: boolean): string[] {
  const lower = outputPath.toLowerCase();
  if (!hasVideo) {
    if (lower.endsWith(".wav")) return ["-ar", "48000", "-c:a", "pcm_s16le"];
    if (lower.endsWith(".flac")) return ["-ar", "48000", "-c:a", "flac"];
    if (lower.endsWith(".mp3")) return ["-ar", "48000", "-c:a", "libmp3lame", "-b:a", "192k"];
    if (lower.endsWith(".ogg") || lower.endsWith(".opus")) return ["-ar", "48000", "-c:a", "libopus", "-b:a", "160k"];
    return ["-ar", "48000", "-c:a", "aac", "-b:a", "192k"];
  }
  return ["-ar", "48000", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"];
}

/** Build FFmpeg args for Pass-2 mastering (video stream copied untouched when present). */
export function buildMasterPass2Args(
  inputPath: string,
  outputPath: string,
  target: LoudnessTarget,
  measured: LoudnormMeasurement | null,
  options: { hasVideo: boolean; durationSec?: number; ducking?: ResolvedBgmDucking; applyFades?: boolean }
): string[] {
  const loudnormFilter = measured
    ? buildLoudnormPass2Filter(target, measured)
    : buildLoudnormPass1Filter(target);
  const codecArgs = audioCodecArgsForPath(outputPath, options.hasVideo);

  if (options.ducking) {
    const graph = buildMasterDuckingFilterGraph(
      options.durationSec ?? 60,
      options.ducking,
      loudnormFilter,
      { applyFades: options.applyFades }
    );
    return [
      "-hide_banner",
      "-y",
      "-i", inputPath,
      "-i", options.ducking.bgmPath,
      "-filter_complex", graph,
      ...(options.hasVideo ? ["-map", "0:v:0?", "-c:v", "copy"] : ["-vn"]),
      "-map", "[master]",
      ...codecArgs,
      outputPath,
    ];
  }

  return [
    "-hide_banner",
    "-y",
    "-i", inputPath,
    ...(options.hasVideo ? ["-map", "0:v:0?", "-c:v", "copy"] : ["-vn"]),
    "-map", "0:a:0",
    "-af", loudnormFilter,
    ...codecArgs,
    outputPath,
  ];
}

/** Evaluate whether mastered output meets the requested loudness and true-peak tolerance. */
export function isWithinMasteringTolerance(
  after: LoudnessMetrics | null,
  target: LoudnessTarget,
  lufsTolerance = 1.0,
  tpToleranceDb = 0.5
): boolean {
  if (!after) return false;
  return (
    Math.abs(after.integratedLufs - target.targetI) <= lufsTolerance &&
    after.truePeakDb <= target.targetTp + tpToleranceDb
  );
}
