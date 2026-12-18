/**
 * ASR engine catalog — the platform-neutral facts about every transcription
 * engine the app can offer. Display strings live in renderer i18n keyed by
 * `id`; runtime state (installed) is added by the backend when listing.
 */

export interface AsrEngineFacts {
  id: string;
  kind: "local" | "cloud";
  /** Languages the engine handles well. */
  langs: string[];
  /** Approximate one-time model download, MB (local engines only). */
  sizeMB?: number;
  /** Relative speed tier: 1 = slow … 3 = fast. */
  speed: 1 | 2 | 3;
  /** Relative accuracy tier: 1 = okay … 3 = best. */
  accuracy: 1 | 2 | 3;
  /** True when the user's media must leave the machine. */
  uploads: boolean;
  /** User-managed local service; quality tiers are not benchmark claims. */
  experimental?: boolean;
}

/**
 * Order = display order. The first entry is the zero-config CJK/multi default:
 * smallest int8 download (~158 MiB), fully offline, five languages.
 * Parakeet TDT v3 is the English + 25 European languages SOTA tier;
 * Whisper Large-v3-Turbo covers 99 languages fully locally.
 */
export const ASR_CATALOG: AsrEngineFacts[] = [
  {
    id: "sensevoice",
    kind: "local",
    langs: ["zh", "yue", "en", "ja", "ko"],
    sizeMB: 158,
    speed: 3,
    accuracy: 1,
    uploads: false,
  },
  {
    id: "parakeet-tdt-v3",
    kind: "local",
    langs: ["en", "es", "fr", "de", "it", "pt", "nl", "pl", "ru", "uk", "25 EU"],
    sizeMB: 466,
    speed: 3,
    accuracy: 3,
    uploads: false,
  },
  {
    id: "whisper-turbo",
    kind: "local",
    langs: ["99 languages", "en", "zh", "es", "fr", "de", "ja", "ko"],
    sizeMB: 538,
    speed: 2,
    accuracy: 3,
    uploads: false,
  },
  {
    id: "paraformer",
    kind: "local",
    langs: ["zh", "en"],
    sizeMB: 230,
    speed: 2,
    accuracy: 2,
    uploads: false,
  },
  {
    id: "fireredasr",
    kind: "local",
    langs: ["zh", "方言", "en"],
    sizeMB: 520,
    speed: 2,
    accuracy: 3,
    uploads: false,
  },
  {
    id: "qwen3", kind: "local", langs: ["30 languages"], speed: 1, accuracy: 3,
    uploads: false, experimental: true,
  },
  {
    id: "elevenlabs",
    kind: "cloud",
    langs: ["90+", "zh", "en"],
    speed: 3,
    accuracy: 3,
    uploads: true,
  },
];

export type RecommendedLocalAsrEngine = "sensevoice" | "parakeet-tdt-v3" | "whisper-turbo";

/** CJK language subtags best served by the compact SenseVoice-Small int8 model. */
const CJK_LANGS = new Set(["zh", "yue", "ja", "ko", "cmn", "wuu"]);

/** Exact 25 languages supported by NVIDIA NeMo Parakeet-TDT-0.6B-v3. */
const PARAKEET_V3_LANGS = new Set([
  "bg", "hr", "cs", "da", "nl", "en", "et", "fi", "fr", "de", "el", "hu",
  "it", "lv", "lt", "mt", "pl", "pt", "ro", "sk", "sl", "es", "sv", "ru", "uk",
]);

/**
 * Recommend the best zero-config local ASR engine for a BCP-47 locale or language code:
 * - English + 25 European languages → `parakeet-tdt-v3` (SOTA accuracy & speed)
 * - CJK (`zh`, `yue`, `ja`, `ko`) or omitted/empty → `sensevoice` (158 MiB int8 default)
 * - Other explicit global locales (Arabic, Hindi, Thai, Turkish, Vietnamese, …) → `whisper-turbo` (99 langs)
 */
export function recommendLocalAsrEngine(locale?: string | null): RecommendedLocalAsrEngine {
  const raw = (locale ?? "").trim().toLowerCase();
  if (!raw || raw === "auto") return "sensevoice";
  const primary = raw.split(/[-_]/)[0];
  if (!primary) return "sensevoice";
  if (CJK_LANGS.has(primary)) return "sensevoice";
  if (PARAKEET_V3_LANGS.has(primary)) return "parakeet-tdt-v3";
  return "whisper-turbo";
}
