import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import {
  ASR_CATALOG,
  recommendLocalAsrEngine,
} from "../../shared/asr-catalog";
import {
  candidateUrls,
  ensureModel,
  isModelInstalled,
  PARAKEET_TDT_V3_MODEL,
  resolveInstalledModelDir,
  SENSEVOICE_LEGACY_DIRS,
  SENSEVOICE_MODEL,
  WHISPER_TURBO_MODEL,
} from "../models";
import {
  buildOfflineRecognizerConfig,
  mergeSubwordTokensToWords,
  ParakeetTdtV3Engine,
  parakeetTdtV3Spec,
  senseVoiceSpec,
  SHERPA_ENABLE_EXTERNAL_BUFFER,
  textFallbackToWords,
  WhisperTurboEngine,
  whisperTurboSpec,
} from "../transcribe/sherpa-offline";
import { SenseVoiceEngine } from "../transcribe/sensevoice";
import {
  createLocalAsrEngine,
  isLocalAsrEngineId,
  listAsrEnginesWithInstallState,
  LOCAL_ASR_ENGINES,
  resolveAsrEngineId,
} from "../transcribe/registry";

let tempRoot: string | undefined;

afterEach(async () => {
  vi.unstubAllGlobals();
  if (tempRoot) {
    await rm(tempRoot, { recursive: true, force: true });
    tempRoot = undefined;
  }
});

async function makeTempDir(): Promise<string> {
  tempRoot = await mkdtemp(join(tmpdir(), "hotclip-global-asr-"));
  return tempRoot;
}

describe("Global local ASR model registry (verified upstream sherpa-onnx assets)", () => {
  it("points SenseVoice default to the 84% smaller int8 2025-09-09 release asset", () => {
    expect(SENSEVOICE_MODEL.id).toBe("sensevoice-int8-2025-09-09");
    expect(SENSEVOICE_MODEL.url).toBe(
      "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09.tar.bz2"
    );
    expect(SENSEVOICE_MODEL.extractedDir).toBe(
      "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09"
    );
    expect(SENSEVOICE_MODEL.approxBytes).toBe(165_783_878);
    // Old fp32+int8 tarball was 1,047,870,769 B; new int8 tarball is >84% smaller.
    const reductionRatio = 1 - SENSEVOICE_MODEL.approxBytes / 1_047_870_769;
    expect(reductionRatio).toBeGreaterThan(0.84);
    expect(SENSEVOICE_MODEL.legacyExtractedDirs).toEqual([...SENSEVOICE_LEGACY_DIRS]);
  });

  it("registers verified upstream URLs and sizes for Parakeet TDT v3 and Whisper Turbo", () => {
    expect(PARAKEET_TDT_V3_MODEL.url).toBe(
      "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2"
    );
    expect(PARAKEET_TDT_V3_MODEL.extractedDir).toBe("sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8");
    expect(PARAKEET_TDT_V3_MODEL.approxBytes).toBe(488_251_891);
    expect(candidateUrls(PARAKEET_TDT_V3_MODEL).at(-1)).toBe(PARAKEET_TDT_V3_MODEL.url);

    expect(WHISPER_TURBO_MODEL.url).toBe(
      "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-turbo.tar.bz2"
    );
    expect(WHISPER_TURBO_MODEL.extractedDir).toBe("sherpa-onnx-whisper-turbo");
    expect(WHISPER_TURBO_MODEL.approxBytes).toBe(563_790_207);
    expect(candidateUrls(WHISPER_TURBO_MODEL).at(-1)).toBe(WHISPER_TURBO_MODEL.url);
  });

  it("exposes sensevoice, parakeet-tdt-v3, and whisper-turbo in ASR_CATALOG as local offline engines", () => {
    const byId = new Map(ASR_CATALOG.map((item) => [item.id, item]));
    expect(byId.get("sensevoice")).toMatchObject({ kind: "local", uploads: false, sizeMB: 158 });
    expect(byId.get("parakeet-tdt-v3")).toMatchObject({ kind: "local", uploads: false, sizeMB: 466, accuracy: 3, speed: 3 });
    expect(byId.get("whisper-turbo")).toMatchObject({ kind: "local", uploads: false, sizeMB: 538, accuracy: 3 });
  });
});

describe("Legacy model directory backward compatibility", () => {
  it("detects legacy 2024-07-17 SenseVoice directory without triggering a re-download", async () => {
    const root = await makeTempDir();
    const legacyDir = join(root, "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17");
    await mkdir(legacyDir, { recursive: true });
    await writeFile(join(legacyDir, "model.int8.onnx"), "stub");
    await writeFile(join(legacyDir, "tokens.txt"), "stub");

    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    expect(await isModelInstalled(root, SENSEVOICE_MODEL)).toBe(true);
    expect(await resolveInstalledModelDir(root, SENSEVOICE_MODEL)).toBe(legacyDir);
    expect(await ensureModel(root, SENSEVOICE_MODEL)).toBe(legacyDir);
    expect(fetchSpy).not.toHaveBeenCalled();

    const engine = new SenseVoiceEngine(root);
    expect(await engine.isReady()).toBe(true);
  });

  it("prefers the newer int8-2025-09-09 directory when both legacy and new directories exist", async () => {
    const root = await makeTempDir();
    const legacyDir = join(root, "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17");
    const newDir = join(root, SENSEVOICE_MODEL.extractedDir);
    await mkdir(legacyDir, { recursive: true });
    await mkdir(newDir, { recursive: true });

    expect(await resolveInstalledModelDir(root, SENSEVOICE_MODEL)).toBe(newDir);
  });
});

describe("OfflineRecognizer config construction (sherpa-onnx-node@2.0.4)", () => {
  it("builds SenseVoice config with int8 model, tokens.txt, ITN, and enableExternalBuffer: false", () => {
    const dir = "/models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09";
    const cfg = buildOfflineRecognizerConfig(senseVoiceSpec(), dir, { language: "zh-CN" });

    expect(SHERPA_ENABLE_EXTERNAL_BUFFER).toBe(false);
    expect(cfg.enableExternalBuffer).toBe(false);
    expect(cfg.featConfig).toEqual({ sampleRate: 16000, featureDim: 80 });
    expect(cfg.modelConfig).toMatchObject({
      senseVoice: {
        model: join(dir, "model.int8.onnx"),
        language: "zh",
        useInverseTextNormalization: 1,
      },
      tokens: join(dir, "tokens.txt"),
      provider: "cpu",
      debug: 0,
    });
  });

  it("builds Parakeet TDT v3 config with transducer encoder/decoder/joiner, nemo_transducer, and enableExternalBuffer: false", () => {
    const dir = "/models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8";
    const engine = new ParakeetTdtV3Engine("/models");
    const cfg = engine.buildRecognizerConfig(dir);

    expect(engine.id).toBe("parakeet-tdt-v3-local");
    expect(cfg.enableExternalBuffer).toBe(false);
    expect(cfg.modelConfig).toMatchObject({
      transducer: {
        encoder: join(dir, "encoder.int8.onnx"),
        decoder: join(dir, "decoder.int8.onnx"),
        joiner: join(dir, "joiner.int8.onnx"),
      },
      tokens: join(dir, "tokens.txt"),
      modelType: "nemo_transducer",
      provider: "cpu",
      debug: 0,
    });
    expect(parakeetTdtV3Spec().mergeSubwords).toBe(true);
  });

  it("builds Whisper Large-v3-Turbo config with turbo-encoder/decoder, turbo-tokens.txt, task, language, and enableExternalBuffer: false", () => {
    const dir = "/models/sherpa-onnx-whisper-turbo";
    const engine = new WhisperTurboEngine("/models");
    const autoCfg = engine.buildRecognizerConfig(dir, { language: "auto" });
    const frCfg = engine.buildRecognizerConfig(dir, { language: "fr-FR" });

    expect(engine.id).toBe("whisper-turbo-local");
    expect(autoCfg.enableExternalBuffer).toBe(false);
    expect(autoCfg.modelConfig).toMatchObject({
      whisper: {
        encoder: join(dir, "turbo-encoder.int8.onnx"),
        decoder: join(dir, "turbo-decoder.int8.onnx"),
        language: "",
        task: "transcribe",
      },
      tokens: join(dir, "turbo-tokens.txt"),
      provider: "cpu",
      debug: 0,
    });
    expect(frCfg.modelConfig).toMatchObject({
      whisper: {
        encoder: join(dir, "turbo-encoder.int8.onnx"),
        decoder: join(dir, "turbo-decoder.int8.onnx"),
        language: "fr",
        task: "transcribe",
      },
      tokens: join(dir, "turbo-tokens.txt"),
    });
    expect(whisperTurboSpec().fallbackTextWords).toBe(true);
  });
});

describe("Subword merging and Whisper text fallback word timing", () => {
  it("merges SentencePiece (▁) subword tokens into whole words while preserving native timestamps", () => {
    const words = mergeSubwordTokensToWords(
      {
        text: "Hello world!",
        tokens: ["▁Hel", "lo", "▁wor", "ld", "!"],
        timestamps: [0.1, 0.25, 0.5, 0.7, 0.9],
      },
      10,
      12
    );
    expect(words).toEqual([
      { text: "Hello", startSec: 10.1, endSec: 10.5, timingSource: "native" },
      { text: "world!", startSec: 10.5, endSec: 11.2, timingSource: "native" },
    ]);
  });

  it("merges BPE leading-space subword tokens into whole words", () => {
    const words = mergeSubwordTokensToWords(
      {
        text: "Streaming audio",
        tokens: [" Stream", "ing", " audio"],
        timestamps: [0.0, 0.3, 0.6],
      },
      5,
      8
    );
    expect(words).toEqual([
      { text: "Streaming", startSec: 5.0, endSec: 5.6, timingSource: "native" },
      { text: "audio", startSec: 5.6, endSec: 5.9, timingSource: "native" },
    ]);
  });

  it("synthesizes bounded estimated word timings when Whisper emits text without tokens", () => {
    const words = textFallbackToWords("Never pay for ads", 10, 14);
    expect(words.map((w) => w.text)).toEqual(["Never", "pay", "for", "ads"]);
    expect(words[0].startSec).toBe(10);
    expect(words.at(-1)?.endSec).toBe(14);
    expect(words.every((w) => w.timingSource === "estimated" && w.endSec >= w.startSec)).toBe(true);
  });
});

describe("recommendLocalAsrEngine(locale)", () => {
  it("recommends parakeet-tdt-v3 for English and European locales", () => {
    for (const locale of ["en", "en-US", "en-GB", "fr-FR", "de", "es-MX", "it-IT", "pt-BR", "pl", "nl", "uk", "ru", "sv-SE"]) {
      expect(recommendLocalAsrEngine(locale), locale).toBe("parakeet-tdt-v3");
    }
  });

  it("recommends sensevoice for CJK locales and empty/auto defaults", () => {
    for (const locale of ["zh", "zh-CN", "zh-TW", "zh-HK", "yue", "ja", "ja-JP", "ko", "ko-KR", "", "auto", undefined]) {
      expect(recommendLocalAsrEngine(locale), String(locale)).toBe("sensevoice");
    }
  });

  it("recommends whisper-turbo for global locales outside SenseVoice CJK and Parakeet 25 EU", () => {
    for (const locale of ["ar-SA", "hi-IN", "tr-TR", "vi-VN", "th-TH", "id-ID"]) {
      expect(recommendLocalAsrEngine(locale), locale).toBe("whisper-turbo");
    }
  });
});

describe("Desktop ASR_CATALOG ↔ LOCAL_ASR_ENGINES registry sync (prevents silent SenseVoice fallback)", () => {
  it("registers every downloadable local ASR_CATALOG engine in LOCAL_ASR_ENGINES", () => {
    const downloadableLocalIds = ASR_CATALOG
      .filter((entry) => entry.kind === "local" && !entry.experimental)
      .map((entry) => entry.id)
      .sort();
    const registeredIds = Object.keys(LOCAL_ASR_ENGINES).sort();
    expect(registeredIds).toEqual(downloadableLocalIds);
  });

  it("never silently falls back parakeet-tdt-v3 or whisper-turbo to sensevoice", () => {
    for (const entry of ASR_CATALOG) {
      expect(resolveAsrEngineId(entry.id), entry.id).toBe(entry.id);
    }
    expect(resolveAsrEngineId("parakeet-tdt-v3")).toBe("parakeet-tdt-v3");
    expect(resolveAsrEngineId("whisper-turbo")).toBe("whisper-turbo");
    expect(resolveAsrEngineId("unknown-engine")).toBe("sensevoice");
    expect(resolveAsrEngineId(undefined)).toBe("sensevoice");
  });

  it("instantiates and checks installation state accurately for parakeet-tdt-v3 and whisper-turbo", async () => {
    const root = await makeTempDir();
    await mkdir(join(root, PARAKEET_TDT_V3_MODEL.extractedDir), { recursive: true });
    await mkdir(join(root, WHISPER_TURBO_MODEL.extractedDir), { recursive: true });

    const list = await listAsrEnginesWithInstallState(root);
    const byId = new Map(list.map((e) => [e.id, e]));
    expect(byId.get("parakeet-tdt-v3")?.installed).toBe(true);
    expect(byId.get("whisper-turbo")?.installed).toBe(true);
    expect(byId.get("sensevoice")?.installed).toBe(false);

    expect(isLocalAsrEngineId("parakeet-tdt-v3")).toBe(true);
    expect(createLocalAsrEngine("parakeet-tdt-v3", root).id).toBe("parakeet-tdt-v3-local");
    expect(createLocalAsrEngine("whisper-turbo", root).id).toBe("whisper-turbo-local");
  });
});
