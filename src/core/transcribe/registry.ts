/**
 * Single source of truth for local offline ASR engine factories and model assets.
 * Shared by Electron main (`list-asr-engines` / `transcribe`), `speech-worker`,
 * and the headless `pipeline` so adding an engine to `ASR_CATALOG` can never
 * silently fall back to SenseVoice.
 */
import { ASR_CATALOG } from "../../shared/asr-catalog";
import type { AsrEngineInfo } from "../../shared/api-types";
import {
  FIRERED_MODEL,
  isModelInstalled,
  PARAFORMER_MODEL,
  PARAKEET_TDT_V3_MODEL,
  SENSEVOICE_MODEL,
  WHISPER_TURBO_MODEL,
  type ModelAsset,
} from "../models";
import { SenseVoiceEngine } from "./sensevoice";
import { ParaformerEngine } from "./paraformer";
import { FireRedEngine } from "./firered";
import { ParakeetTdtV3Engine, WhisperTurboEngine } from "./sherpa-offline";
import type { TranscribeEngine } from "./types";

export interface LocalAsrEngineEntry {
  asset: ModelAsset;
  make: (modelsRoot: string) => TranscribeEngine;
}

/**
 * Every bundled/downloadable local ASR engine (`kind === "local" && !experimental`)
 * in `ASR_CATALOG` MUST be registered here. Enforced by unit test.
 */
export const LOCAL_ASR_ENGINES = {
  sensevoice: {
    asset: SENSEVOICE_MODEL,
    make: (modelsRoot: string) => new SenseVoiceEngine(modelsRoot),
  },
  "parakeet-tdt-v3": {
    asset: PARAKEET_TDT_V3_MODEL,
    make: (modelsRoot: string) => new ParakeetTdtV3Engine(modelsRoot),
  },
  "whisper-turbo": {
    asset: WHISPER_TURBO_MODEL,
    make: (modelsRoot: string) => new WhisperTurboEngine(modelsRoot),
  },
  paraformer: {
    asset: PARAFORMER_MODEL,
    make: (modelsRoot: string) => new ParaformerEngine(modelsRoot),
  },
  fireredasr: {
    asset: FIRERED_MODEL,
    make: (modelsRoot: string) => new FireRedEngine(modelsRoot),
  },
} as const satisfies Record<string, LocalAsrEngineEntry>;

export type LocalAsrEngineId = keyof typeof LOCAL_ASR_ENGINES;
export type ResolvedAsrEngineId = LocalAsrEngineId | "elevenlabs" | "qwen3";

export function isLocalAsrEngineId(engineId: unknown): engineId is LocalAsrEngineId {
  return typeof engineId === "string" && Object.prototype.hasOwnProperty.call(LOCAL_ASR_ENGINES, engineId);
}

/**
 * Normalize an incoming ASR engine id against the authoritative registry.
 * Only unknown/missing values fall back to `"sensevoice"`.
 */
export function resolveAsrEngineId(engineId: unknown): ResolvedAsrEngineId {
  if (engineId === "elevenlabs" || engineId === "qwen3") return engineId;
  if (isLocalAsrEngineId(engineId)) return engineId;
  return "sensevoice";
}

export function createLocalAsrEngine(engineId: LocalAsrEngineId, modelsRoot: string): TranscribeEngine {
  return LOCAL_ASR_ENGINES[engineId].make(modelsRoot);
}

/** Merge static catalog facts with live on-disk installation state. */
export async function listAsrEnginesWithInstallState(modelsRoot: string): Promise<AsrEngineInfo[]> {
  return Promise.all(
    ASR_CATALOG.map(async (facts) => {
      const entry = isLocalAsrEngineId(facts.id) ? LOCAL_ASR_ENGINES[facts.id] : undefined;
      const installed = entry ? await isModelInstalled(modelsRoot, entry.asset) : false;
      return { ...facts, installed };
    }),
  );
}
