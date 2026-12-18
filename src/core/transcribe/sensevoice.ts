/**
 * Local ASR, speed tier: SenseVoice-Small via sherpa-onnx (Apache-2.0).
 * zh/yue/en/ja/ko in one ~158 MiB int8 model, per-token timestamps, ~15x realtime
 * on CPU — the zero-config offline CJK/multi default. Emits its own punctuation (ITN).
 */
import { senseVoiceSpec, SherpaOfflineEngine } from "./sherpa-offline";

// Re-exported for tests and legacy imports; implementation moved to sherpa-offline.
export { tokensToWords } from "./sherpa-offline";

export class SenseVoiceEngine extends SherpaOfflineEngine {
  constructor(modelsRoot: string) {
    super(senseVoiceSpec(), modelsRoot);
  }
}
