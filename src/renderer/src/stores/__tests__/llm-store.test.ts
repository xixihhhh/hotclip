import { describe, expect, it, vi } from "vitest";
import {
  isLlmReady,
  LEGACY_SILICONFLOW_MODEL,
  LLM_PRESET_LIST,
  LLM_PRESETS,
  loadLlmConfig,
  migratePersistedLlmConfig,
  PREFILTER_DEFAULTS,
  presetForBaseUrl,
  SILICONFLOW_BASE_URL,
  SILICONFLOW_DEFAULT_MODEL,
  VISION_DEFAULTS,
} from "../llm-store";

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: vi.fn((key: string) => map.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      map.set(key, value);
    }),
    snapshot: () => Object.fromEntries(map.entries()),
  };
}

describe("LLM preset list & defaults", () => {
  it("exposes all 10 provider presets with unique IDs/baseUrls and current default models", () => {
    expect(LLM_PRESET_LIST.map((p) => p.id)).toEqual([
      "atlas",
      "deepseek",
      "dashscope",
      "zhipu",
      "moonshot",
      "siliconflow",
      "openrouter",
      "openai",
      "ollama",
      "aiapi-network",
    ]);

    const baseUrls = new Set(LLM_PRESET_LIST.map((p) => p.baseUrl));
    expect(baseUrls.size).toBe(LLM_PRESET_LIST.length);

    for (const preset of LLM_PRESET_LIST) {
      expect(() => new URL(preset.baseUrl)).not.toThrow();
      expect(preset.model.trim().length).toBeGreaterThan(0);
      expect(preset.model).not.toMatch(/DeepSeek-V3|deepseek-chat|gpt-4o|gpt-4\.1-mini/i);
      if (preset.id === "ollama") {
        expect(preset.keyUrl).toBe("");
      } else {
        expect(preset.keyUrl).toMatch(/^https:\/\//);
      }
      expect(presetForBaseUrl(preset.baseUrl)).toEqual(preset);
    }

    const siliconflow = LLM_PRESET_LIST.find((p) => p.id === "siliconflow");
    expect(siliconflow).toEqual({
      id: "siliconflow",
      label: "硅基流动",
      baseUrl: SILICONFLOW_BASE_URL,
      model: SILICONFLOW_DEFAULT_MODEL,
      keyUrl: "https://cloud.siliconflow.cn/account/ak",
    });
    expect(SILICONFLOW_DEFAULT_MODEL).toBe("deepseek-ai/DeepSeek-V4-Flash");
    expect(LLM_PRESETS.atlas).toBe(LLM_PRESET_LIST[0]);
    expect(LLM_PRESETS.atlas.model).toBe("qwen/qwen3.5-flash");
    expect(presetForBaseUrl("https://custom.example.com/v1")).toBeUndefined();

    expect(presetForBaseUrl("https://api.aiapi.network/v1")).toMatchObject({
      id: "aiapi-network",
      model: "glm-5.3-flash",
      keyUrl: "https://aiapi.network/keys",
    });
  });

  it("keeps local prefilter/vision defaults and readiness checks intact", () => {
    expect(PREFILTER_DEFAULTS).toEqual({
      enabled: false,
      baseUrl: "http://localhost:11434/v1",
      model: "qwen3:4b",
    });
    expect(VISION_DEFAULTS).toEqual({
      enabled: false,
      baseUrl: "http://localhost:11434/v1",
      model: "qwen3.5:4b",
    });
    expect(isLlmReady({ baseUrl: "http://localhost:11434/v1", apiKey: "", model: "qwen3:8b" })).toBe(true);
    expect(isLlmReady({ baseUrl: SILICONFLOW_BASE_URL, apiKey: "", model: SILICONFLOW_DEFAULT_MODEL })).toBe(false);
    expect(isLlmReady({ baseUrl: SILICONFLOW_BASE_URL, apiKey: "sk-sf", model: SILICONFLOW_DEFAULT_MODEL })).toBe(true);
  });
});

describe("SiliconFlow persisted default migration", () => {
  it("migrates exact legacy SiliconFlow DeepSeek-V3 default while preserving apiKey", () => {
    const storage = createMemoryStorage({
      "hotclip-llm": JSON.stringify({
        baseUrl: SILICONFLOW_BASE_URL,
        apiKey: "sk-sf-secret",
        model: LEGACY_SILICONFLOW_MODEL,
      }),
    });

    const loaded = loadLlmConfig(storage);
    expect(loaded).toEqual({
      baseUrl: SILICONFLOW_BASE_URL,
      apiKey: "sk-sf-secret",
      model: SILICONFLOW_DEFAULT_MODEL,
    });
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.snapshot()["hotclip-llm"])).toEqual(loaded);
  });

  it("tolerates trailing slash or uppercase host in SiliconFlow baseUrl for exact legacy model", () => {
    const res = migratePersistedLlmConfig({
      baseUrl: "https://API.SILICONFLOW.CN/v1/",
      apiKey: "sk-sf-1",
      model: LEGACY_SILICONFLOW_MODEL,
    });
    expect(res.migrated).toBe(true);
    expect(res.config).toEqual({
      baseUrl: "https://API.SILICONFLOW.CN/v1/",
      apiKey: "sk-sf-1",
      model: SILICONFLOW_DEFAULT_MODEL,
    });
  });

  it("does not overwrite user-customized models on SiliconFlow", () => {
    for (const customModel of [
      "deepseek-ai/DeepSeek-V3-0324",
      "deepseek-ai/DeepSeek-V3.2",
      "deepseek-ai/DeepSeek-V4-Pro",
      "deepseek-ai/DeepSeek-V4-Flash",
      "Qwen/Qwen3-32B",
      "",
    ]) {
      const storage = createMemoryStorage({
        "hotclip-llm": JSON.stringify({
          baseUrl: SILICONFLOW_BASE_URL,
          apiKey: "sk-user",
          model: customModel,
        }),
      });
      const loaded = loadLlmConfig(storage);
      expect(loaded.model, customModel).toBe(customModel);
      expect(storage.setItem).not.toHaveBeenCalled();
    }
  });

  it("does not touch DeepSeek-V3 when configured against a non-SiliconFlow baseUrl", () => {
    const storage = createMemoryStorage({
      "hotclip-llm": JSON.stringify({
        baseUrl: "https://gateway.example.com/v1",
        apiKey: "sk-proxy",
        model: LEGACY_SILICONFLOW_MODEL,
      }),
    });

    const loaded = loadLlmConfig(storage);
    expect(loaded).toEqual({
      baseUrl: "https://gateway.example.com/v1",
      apiKey: "sk-proxy",
      model: LEGACY_SILICONFLOW_MODEL,
    });
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("falls back to Atlas default on empty or corrupt storage and tolerates read-only storage", () => {
    expect(loadLlmConfig(createMemoryStorage())).toEqual({
      baseUrl: LLM_PRESETS.atlas.baseUrl,
      apiKey: "",
      model: LLM_PRESETS.atlas.model,
    });

    expect(loadLlmConfig(createMemoryStorage({ "hotclip-llm": "{bad-json" }))).toEqual({
      baseUrl: LLM_PRESETS.atlas.baseUrl,
      apiKey: "",
      model: LLM_PRESETS.atlas.model,
    });

    const readOnlyStorage = {
      getItem: () =>
        JSON.stringify({
          baseUrl: SILICONFLOW_BASE_URL,
          apiKey: "sk-ro",
          model: LEGACY_SILICONFLOW_MODEL,
        }),
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(loadLlmConfig(readOnlyStorage)).toEqual({
      baseUrl: SILICONFLOW_BASE_URL,
      apiKey: "sk-ro",
      model: SILICONFLOW_DEFAULT_MODEL,
    });
  });
});
