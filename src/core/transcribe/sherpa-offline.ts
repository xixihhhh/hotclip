/**
 * Generic sherpa-onnx offline engine runner. Every local model tier
 * (SenseVoice / Parakeet TDT v3 / Whisper Turbo / Paraformer / FireRedASR…)
 * shares the same pipeline:
 * ensure models → extract 16k f32le samples → windowed decode with token timestamps →
 * optional punctuation restoration → sentence segmentation.
 * A tier is described by a spec; adding a model = adding a spec.
 */
import { join } from "path";
import { cpus } from "os";
import {
  ensureModel,
  isModelInstalled,
  PARAKEET_TDT_V3_MODEL,
  PUNCT_MODEL,
  SENSEVOICE_MODEL,
  WHISPER_TURBO_MODEL,
  type ModelAsset,
} from "../models";
import { toAnsiSafeDir } from "../win-ansi-path";
import { joinWords } from "./segment";
import { applyPunctuation } from "./punctuate";
import type { Transcript, TranscribeEngine, TranscribeOptions, TranscriptWord } from "./types";

import { transcribeWindows } from "./windowed";

/**
 * Always disable external ArrayBuffers when calling sherpa-onnx-node:
 * Electron's V8 sandbox memory cage rejects external buffers (issue #1).
 */
export const SHERPA_ENABLE_EXTERNAL_BUFFER = false as const;

export interface SherpaResult {
  text: string;
  tokens?: string[];
  timestamps?: number[];
  lang?: string;
}

export interface SherpaOfflineRecognizerConfig {
  featConfig: { sampleRate: number; featureDim: number };
  modelConfig: Record<string, unknown>;
  enableExternalBuffer: false;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
let sherpa: any = null;
/** sherpa-onnx-node is a native addon — require lazily so importing core stays cheap. */
export function loadSherpa(): any {
  if (!sherpa) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    sherpa = require("sherpa-onnx-node");
  }
  return sherpa;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Convert one window's sherpa result into timed words offset to absolute time.
 * Engines emit per-token start times; each token's end is the next token's
 * start (last token gets +0.3s tail).
 */
export function tokensToWords(result: SherpaResult, offsetSec: number, windowEndSec: number): TranscriptWord[] {
  const tokens = result.tokens ?? [];
  const stamps = result.timestamps ?? [];
  const words: TranscriptWord[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const text = tokens[i];
    if (!text || !text.trim()) continue;
    const start = Math.min(windowEndSec, Math.max(offsetSec, offsetSec + (stamps[i] ?? 0)));
    const nextStamp = stamps[i + 1];
    const end = nextStamp !== undefined ? offsetSec + nextStamp : Math.min(start + 0.3, windowEndSec);
    words.push({
      text: text.trim(),
      startSec: start,
      endSec: Math.min(windowEndSec, Math.max(end, start)),
      timingSource: stamps[i] !== undefined ? "native" : "estimated",
    });
  }
  return words;
}

const CJK_CHAR_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

/**
 * Convert SentencePiece (`▁`) or BPE (leading space) subword tokens into whole
 * words with preserved token start/end timestamps (Parakeet TDT v3 & Whisper).
 */
export function mergeSubwordTokensToWords(
  result: SherpaResult,
  offsetSec: number,
  windowEndSec: number
): TranscriptWord[] {
  const tokens = result.tokens ?? [];
  const stamps = result.timestamps ?? [];
  if (tokens.length === 0) return [];
  const hasBoundaryMarkers = tokens.some((tok) => tok.startsWith("▁") || tok.startsWith(" "));
  if (!hasBoundaryMarkers) return tokensToWords(result, offsetSec, windowEndSec);

  const words: TranscriptWord[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i];
    if (!raw) continue;
    const startsNew = raw.startsWith("▁") || raw.startsWith(" ");
    const piece = raw.replace(/^[▁\s]+/, "").replace(/\s+$/, "");
    if (!piece) continue;
    const start = Number(Math.min(windowEndSec, Math.max(offsetSec, offsetSec + (stamps[i] ?? 0))).toFixed(3));
    const nextStamp = stamps[i + 1];
    const end = Number(
      Math.min(
        windowEndSec,
        Math.max(start, nextStamp !== undefined ? offsetSec + nextStamp : Math.min(start + 0.3, windowEndSec))
      ).toFixed(3)
    );
    const timingSource = stamps[i] !== undefined ? "native" : "estimated";

    if (words.length === 0 || startsNew || CJK_CHAR_RE.test(piece)) {
      words.push({ text: piece, startSec: start, endSec: end, timingSource });
    } else {
      const prev = words[words.length - 1];
      prev.text += piece;
      prev.endSec = Math.max(prev.endSec, end);
      if (timingSource === "estimated") prev.timingSource = "estimated";
    }
  }
  return words;
}

/**
 * Fallback word timing synthesis for models (like Whisper) that occasionally
 * emit window text without per-token timestamps. Distributes estimated timings
 * proportionally by token length inside [offsetSec, windowEndSec].
 */
export function textFallbackToWords(text: string, offsetSec: number, windowEndSec: number): TranscriptWord[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const pieces = cleaned
    .split(/\s+/)
    .flatMap((chunk) => (CJK_CHAR_RE.test(chunk) && chunk.length > 1 ? Array.from(chunk) : [chunk]))
    .filter(Boolean);
  if (pieces.length === 0) return [];
  const span = Math.max(0.05, windowEndSec - offsetSec);
  const weights = pieces.map((p) => Math.max(1, p.length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let cursor = offsetSec;
  return pieces.map((piece, idx) => {
    const share = (span * weights[idx]) / totalWeight;
    const startSec = Number(cursor.toFixed(3));
    const rawEnd = idx === pieces.length - 1 ? windowEndSec : Math.min(windowEndSec, cursor + share);
    const endSec = Number(Math.max(startSec, rawEnd).toFixed(3));
    cursor = rawEnd;
    return { text: piece, startSec, endSec, timingSource: "estimated" };
  });
}

export interface SherpaEngineSpec {
  id: string;
  label: string;
  asset: ModelAsset;
  /** sherpa OfflineRecognizer modelConfig for this tier (paths inside `dir`). */
  buildModelConfig(dir: string, options?: TranscribeOptions): Record<string, unknown>;
  /** Override default `tokens.txt` inside the extracted model dir (e.g. `turbo-tokens.txt`). */
  tokensFile?: string;
  /** Fixed language, or a reader that pulls it from the first decode result. */
  language: string | ((result: SherpaResult, options?: TranscribeOptions) => string | undefined);
  /** Restore punctuation via CT-Transformer (models that emit none). */
  punctuate?: boolean;
  /** Merge SentencePiece/BPE subword tokens (`▁` / leading space) into whole words. */
  mergeSubwords?: boolean;
  /** Synthesize estimated word timings from `result.text` when tokens are absent (Whisper). */
  fallbackTextWords?: boolean;
  numThreads?: number;
}

/**
 * Pure, testable builder for sherpa-onnx `OfflineRecognizer` configuration.
 * Places default `tokens` before `spec.buildModelConfig(dir, options)` so
 * specs can override `tokens` if needed, and always enforces `enableExternalBuffer: false`.
 */
export function buildOfflineRecognizerConfig(
  spec: SherpaEngineSpec,
  dir: string,
  options?: TranscribeOptions
): SherpaOfflineRecognizerConfig {
  return {
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      tokens: join(dir, spec.tokensFile ?? "tokens.txt"),
      ...spec.buildModelConfig(dir, options),
      numThreads: spec.numThreads ?? 2,
      provider: "cpu",
      debug: 0,
    },
    enableExternalBuffer: SHERPA_ENABLE_EXTERNAL_BUFFER,
  };
}

/** Normalize an optional user language hint (returns empty string for auto/unset). */
function normalizeLanguageHint(language?: string): string {
  const trimmed = (language ?? "").trim().toLowerCase();
  if (!trimmed || trimmed === "auto") return "";
  return trimmed.split(/[-_]/)[0] ?? "";
}

/** Spec for the default SenseVoice-Small int8 offline recognizer. */
export function senseVoiceSpec(): SherpaEngineSpec {
  return {
    id: "sensevoice-local",
    label: "SenseVoice (本地免费 · zh/en/ja/ko/yue)",
    asset: SENSEVOICE_MODEL,
    buildModelConfig: (dir, options) => {
      const lang = normalizeLanguageHint(options?.language);
      return {
        senseVoice: {
          model: join(dir, "model.int8.onnx"),
          ...(lang ? { language: lang } : {}),
          useInverseTextNormalization: 1,
        },
      };
    },
    language: (result) => result.lang?.replace(/[<|>]/g, ""),
  };
}

/**
 * Spec for NVIDIA NeMo Parakeet-TDT-0.6B-v3 int8 (English SOTA + 25 EU languages).
 * Uses sherpa-onnx offline transducer with `modelType: "nemo_transducer"`.
 */
export function parakeetTdtV3Spec(): SherpaEngineSpec {
  return {
    id: "parakeet-tdt-v3-local",
    label: "Parakeet TDT v3 (Local · EN SOTA + 25 EU)",
    asset: PARAKEET_TDT_V3_MODEL,
    tokensFile: "tokens.txt",
    buildModelConfig: (dir) => ({
      transducer: {
        encoder: join(dir, "encoder.int8.onnx"),
        decoder: join(dir, "decoder.int8.onnx"),
        joiner: join(dir, "joiner.int8.onnx"),
      },
      modelType: "nemo_transducer",
    }),
    language: (_result, options) => normalizeLanguageHint(options?.language) || "en",
    mergeSubwords: true,
    numThreads: Math.min(6, Math.max(2, cpus().length - 2)),
  };
}

/**
 * Spec for OpenAI Whisper Large-v3-Turbo int8 (99 languages).
 * Archive uses `turbo-encoder.int8.onnx`, `turbo-decoder.int8.onnx`, `turbo-tokens.txt`.
 */
export function whisperTurboSpec(): SherpaEngineSpec {
  return {
    id: "whisper-turbo-local",
    label: "Whisper Large-v3-Turbo (Local · 99 languages)",
    asset: WHISPER_TURBO_MODEL,
    tokensFile: "turbo-tokens.txt",
    buildModelConfig: (dir, options) => ({
      whisper: {
        encoder: join(dir, "turbo-encoder.int8.onnx"),
        decoder: join(dir, "turbo-decoder.int8.onnx"),
        language: normalizeLanguageHint(options?.language),
        task: "transcribe",
      },
    }),
    language: (result, options) => {
      const detected = result.lang?.replace(/[<|>]/g, "").trim();
      if (detected) return detected;
      return normalizeLanguageHint(options?.language) || undefined;
    },
    mergeSubwords: true,
    fallbackTextWords: true,
    numThreads: Math.min(6, Math.max(2, cpus().length - 2)),
  };
}

export class SherpaOfflineEngine implements TranscribeEngine {
  id: string;
  label: string;

  constructor(
    private spec: SherpaEngineSpec,
    private modelsRoot: string
  ) {
    this.id = spec.id;
    this.label = spec.label;
  }

  /** Expose spec-built OfflineRecognizer config for deterministic inspection & tests. */
  buildRecognizerConfig(dir: string, options?: TranscribeOptions): SherpaOfflineRecognizerConfig {
    return buildOfflineRecognizerConfig(this.spec, dir, options);
  }

  async isReady(): Promise<boolean> {
    return isModelInstalled(this.modelsRoot, this.spec.asset);
  }

  async transcribe(filePath: string, options: TranscribeOptions = {}): Promise<Transcript> {
    const { onProgress, signal } = options;
    const spec = this.spec;

    onProgress?.({ fraction: 0, stage: "downloading-model" });
    const download = (p: { downloadedBytes: number; totalBytes: number; phase?: "download" | "extract" }): void =>
      onProgress?.({
        fraction: 0,
        stage: p.phase === "extract" ? "extracting-model" : "downloading-model",
        downloadedBytes: p.downloadedBytes,
        totalBytes: p.totalBytes,
      });
    const resolvedModelDir = await ensureModel(this.modelsRoot, spec.asset, download, signal);
    const resolvedPunctDir = spec.punctuate
      ? await ensureModel(this.modelsRoot, PUNCT_MODEL, download, signal)
      : null;

    const sh = loadSherpa();
    // 模型文件由原生层自己打开(ANSI):Windows 中文路径先转 8.3 短路径(issue #4)
    const dir = await toAnsiSafeDir(resolvedModelDir);
    const recognizerConfig = buildOfflineRecognizerConfig(spec, dir, options);
    const recognizer = new sh.OfflineRecognizer(recognizerConfig);
    const punct = resolvedPunctDir
      ? new sh.OfflinePunctuation({
          model: {
            ctTransformer: join(await toAnsiSafeDir(resolvedPunctDir), "model.int8.onnx"),
            numThreads: 1,
            provider: "cpu",
            debug: 0,
          },
          enableExternalBuffer: SHERPA_ENABLE_EXTERNAL_BUFFER,
        })
      : null;

    return transcribeWindows(filePath, this.id,
      JSON.stringify([this.id, spec.asset, buildOfflineRecognizerConfig(spec, "MODEL", options), spec.punctuate, "sherpa-2.0-v3"]), options,
      async (samples, startSec, endSec) => {
        signal?.throwIfAborted();
        const stream = recognizer.createStream();
        try {
          stream.acceptWaveform({ sampleRate: 16000, samples });
          recognizer.decode(stream);
          const result = recognizer.getResult(stream) as SherpaResult;
          let words = spec.mergeSubwords
            ? mergeSubwordTokensToWords(result, startSec, endSec)
            : tokensToWords(result, startSec, endSec);
          if (words.length === 0 && spec.fallbackTextWords && result.text?.trim()) {
            words = textFallbackToWords(result.text, startSec, endSec);
          }
          if (punct && words.length > 0) words = applyPunctuation(words, punct.addPunct(joinWords(words)) as string);
          return {
            words,
            language: typeof spec.language === "string" ? spec.language : spec.language(result, options),
          };
        } finally {
          stream.free?.();
        }
      });
  }
}

export class ParakeetTdtV3Engine extends SherpaOfflineEngine {
  constructor(modelsRoot: string) {
    super(parakeetTdtV3Spec(), modelsRoot);
  }
}

export class WhisperTurboEngine extends SherpaOfflineEngine {
  constructor(modelsRoot: string) {
    super(whisperTurboSpec(), modelsRoot);
  }
}
