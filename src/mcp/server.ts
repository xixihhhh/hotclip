/**
 * HotClip MCP Server 入口(stdio):
 *   pnpm mcp（仓库内开发），或按 install.md 从 GitHub Release 安装。
 * 在 Claude Code / Claude Desktop / Cursor / Codex / OpenClaw 注册后,
 * Agent 可直接组合调用 20 个本地视频管线工具(素材全程不出电脑)。
 * 协议逻辑见 protocol.ts,管线实现与桌面端/录播监听共用 core/pipeline.ts。
 *
 * LLM 配置走环境变量:HOTCLIP_LLM_BASE_URL / HOTCLIP_LLM_MODEL /
 * HOTCLIP_LLM_API_KEY(本地 Ollama 端点可省 key)。
 * 模型与转写缓存目录与桌面 App 共享(下载一次两边都能用)。
 */
import { createInterface } from "readline";
import { existsSync } from "fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { basename, dirname, extname, join, resolve } from "path";
import { transcribeCached, detectForPipeline, autoClip, analyzeReferenceVideo, renderRecipeSelection } from "../core/pipeline";
import { checkRecipeFile, resolveClipRecipe } from "../core/episode-recipe-file";
import type { ReferenceProfile } from "../core/reference";
import { loadGlossary } from "../core/glossary-store";
import { userDataDir, modelsRoot, cacheDir, renderCacheDir, evidenceCacheDir, llmFromEnv } from "../core/appenv";
import { loadReviewMemory } from "../core/review-memory";
import {
  importPerformanceFile,
  loadPerformanceMemory,
  normalizePerformanceRows,
  performanceReport,
  savePerformanceMemory,
} from "../core/performance-memory";
import { correlatePerformanceEntries } from "../core/publish-ledger";
import { importMediaUrl } from "../core/url-import";
import { fingerprintEvidenceSource } from "../core/evidence-index";
import { probeMedia } from "../core/probe";
import { planColorRender } from "../core/color";
import { cutClip, cutJumpClip, concatClips, type CutOptions } from "../core/cut";
import { buildDraftContent, buildDraftMetaInfo } from "../core/jianying";
import { writeFcpxml, type FcpxmlClipInput, type FcpxmlCaptionCue, type FcpxmlMarkerInput } from "../core/fcpxml";
import {
  buildReviewPageHtml,
  loadReviewPageInputFromDir,
  verifyReviewFeedback,
  writePortableReview,
  writeReviewPage,
  type ReviewPageClip,
  type ReviewPageInput,
} from "../core/review-page";
import { isCaptionStyleChoice } from "../shared/caption-templates";
import type { DraftCue, DraftRole } from "../core/draft-cues";
import { sanitizeFilename } from "../core/export";
import { parseGenre } from "../core/genre";
import { isClipLength } from "../shared/detection-options";
import { indexTranscript, searchSimilarTranscript, searchTranscript } from "../shared/transcript-search";
import { searchVisualEvidence, type VisualEvidenceNote } from "../shared/evidence-search";
import {
  transformScore,
  TRANSFORM_WARN_BELOW,
  TRANSFORM_WEIGHTS,
  type TransformInputs,
} from "../shared/transform-score";
import {
  buildHotClipShotManifest,
  writeHotClipShotManifest,
  normalizeMcpShotClips,
  parseUnifiedShotManifest,
  type McpShotClipInput,
} from "./shot-manifest-tool";
import { handleMcpMessage, MCP_SERVER_VERSION, MCP_TOOLS, type JsonRpcMessage } from "./protocol";
import { masterAudioTrack } from "../core/audio-mastering";
import { isLoudnessPresetId } from "../shared/audio-mastering";
import {
  buildBilingualSubtitles,
  exportBilingualAss,
  exportBilingualSrt,
  exportBilingualVtt,
  parseSubtitleCues,
  type BilingualExportFormat,
  type BilingualStyleSpec,
  type SubtitleCue,
  type SubtitleTrackFormat,
} from "../shared/bilingual-subtitles";
import {
  buildBeatDeckRecipeFromHotClip,
  isBeatDeckAspectRatio,
  isBeatDeckResolution,
  isBeatDeckTemplateChoice,
  isBeatDeckThemeId,
  parseHotClipHighlightsInput,
  type BeatDeckHighlightInput,
} from "../shared/beatdeck-export";
import { syncMultiCamFiles } from "../core/multicam-sync";
import {
  analyzeMultiCamOffsetsFromPcm,
  parseF32lePcm,
  type MultiCamAngleRole,
  type MultiCamPcmTrackInput,
} from "../shared/multicam-sync";
import {
  planMultiCamDirectorCut,
  transcriptToSpeakerSegments,
  type MultiCamAngleDefinition,
  type MultiCamDirectorPlan,
  type MultiCamSpeakerSegment,
} from "../shared/multicam-director";
import {
  compileMultiCamRippleEdit,
  exportMultiCamCutBridgePatch,
  exportMultiCamCutStudioBundle,
  transcriptToMultiCamWords,
  type CompiledMultiCamEdit,
  type MultiCamTranscriptWord,
} from "../shared/multicam-edit";
import { buildMultiCamFfmpegFilterGraph } from "../shared/multicam-render";
import type { Transcript } from "../shared/api-types";

function fmtClock(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

function clampClips(n: unknown): number | undefined {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(1, Math.min(12, Math.round(v))) : undefined;
}

function clampLimit(n: unknown, fallback = 50): number {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(1, Math.min(200, Math.round(v))) : fallback;
}

function parseTimeSegments(raw: unknown, label: string): Array<{ startSec: number; endSec: number }> {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`${label} must be a non-empty array of { startSec, endSec }`);
  }
  return raw.map((item, i) => {
    const obj = item as { startSec?: unknown; endSec?: unknown } | null;
    const startSec = Number(obj?.startSec);
    const endSec = Number(obj?.endSec);
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec) {
      throw new Error(`${label}[${i}] has invalid time range (startSec=${String(obj?.startSec)}, endSec=${String(obj?.endSec)})`);
    }
    return { startSec, endSec };
  });
}

function isAscendingWithBoundedSpan(segments: Array<{ startSec: number; endSec: number }>, maxSpanSec = 180): boolean {
  if (segments.length <= 1) return true;
  for (let i = 1; i < segments.length; i++) {
    if (segments[i].startSec < segments[i - 1].endSec) return false;
  }
  return segments[segments.length - 1].endSec - segments[0].startSec <= maxSpanSec;
}

async function loadCachedVisualNotes(videoPath: string): Promise<VisualEvidenceNote[]> {
  const dir = evidenceCacheDir();
  const source = await fingerprintEvidenceSource(videoPath).catch(() => null);
  if (!source) return [];
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const notes: VisualEvidenceNote[] = [];
  const canonicalPath = resolve(source.path);
  const roundedMtime = Math.round(source.mtimeMs);
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    try {
      const parsed = JSON.parse(await readFile(join(dir, entry.name), "utf8")) as {
        capability?: string;
        source?: { path?: string; size?: number; mtimeMs?: number };
        value?: { visualNotes?: VisualEvidenceNote[] };
      };
      if (!parsed.capability?.startsWith("vision:")) continue;
      if (
        !parsed.source ||
        resolve(String(parsed.source.path ?? "")) !== canonicalPath ||
        parsed.source.size !== source.size ||
        Math.round(Number(parsed.source.mtimeMs ?? -1)) !== roundedMtime
      ) {
        continue;
      }
      if (Array.isArray(parsed.value?.visualNotes)) {
        notes.push(...parsed.value.visualNotes);
      }
    } catch {
      // Ignore unreadable/corrupt cache entries.
    }
  }
  return notes;
}

/**
 * 参考画像(与 CLI --reference 同一语义):用户显式给的输入,分析失败要在
 * 回执里说清并按无参考继续,不静默丢。note 直接拼进工具回执开头。
 */
async function loadReference(refPath: unknown): Promise<{ profile?: ReferenceProfile; note: string }> {
  if (typeof refPath !== "string" || !refPath.trim()) return { note: "" };
  try {
    const p = await analyzeReferenceVideo(refPath, {
      modelsRoot: modelsRoot(),
      cacheDir: cacheDir(),
      evidenceCacheDir: evidenceCacheDir(),
      glossary: await loadGlossary(userDataDir()),
    });
    const cuts = p.cutsPerMin !== null ? `·镜头 ${p.cutsPerMin} 切/分` : "";
    const unit = p.zh ? "字" : "词";
    return {
      profile: p,
      note: `参考画像:时长 ${Math.round(p.durationSec)}s·语速 ${p.speechRate}${unit}/秒·句长 ${p.avgSentenceLen}${unit}${cuts}·钩子「${p.hookLine.slice(0, 20)}」\n`,
    };
  } catch (e) {
    return { note: `⚠ 对标视频分析失败,按无参考继续:${e instanceof Error ? e.message : String(e)}\n` };
  }
}

const DEFORMATION_HINTS: Record<keyof TransformInputs, string> = {
  vertical: "Enable 9:16 vertical reframe (+26) to change composition and visual fingerprint.",
  captions: "Burn in dynamic karaoke captions (+20) to add a continuous information layer.",
  recut: "Apply jump-cuts, filler removal, or retake trimming (+15) to restructure timeline pacing.",
  reopened: "Add a cold-open or hook-first flash (+10) to reorder narrative entry.",
  titleOverlay: "Add an opening title card or hook headline overlay (+8).",
  autoZoom: "Enable subtle auto-zoom motion (+7) to vary camera framing.",
  bgm: "Mix subtle background music (+6) to transform the audio bed.",
  stitched: "Stitch 2+ narrative segments (+6) instead of posting a single raw cut.",
  sfx: "Add subtle sound effect accents on emphasis moments (+3).",
  translated: "Add bilingual or translated captions (+3).",
  watermark: "Overlay a clean brand watermark (+2).",
};

/** 工具实现:返回给 Agent 的文本。 */
export async function executeTool(name: string, args: Record<string, unknown>): Promise<string> {
  if (name === "sync_multicam_angles") {
    const rawAngles = Array.isArray(args.angles) ? (args.angles as Array<Record<string, unknown>>) : [];
    const sampleRate = typeof args.sampleRate === "number" ? args.sampleRate : undefined;
    const maxLagSec = typeof args.maxLagSec === "number" ? args.maxLagSec : undefined;
    const maxAnalysisSec = typeof args.maxAnalysisSec === "number" ? args.maxAnalysisSec : undefined;
    const minConfidence = typeof args.minConfidence === "number" ? args.minConfidence : undefined;
    const referenceAngleId = typeof args.referenceAngleId === "string" ? args.referenceAngleId : undefined;

    const allHaveFilePath = rawAngles.every((a) => typeof a.filePath === "string" && a.filePath.trim().length > 0);
    if (allHaveFilePath) {
      const report = await syncMultiCamFiles(
        rawAngles.map((a) => ({
          id: String(a.id),
          filePath: String(a.filePath),
          label: typeof a.label === "string" ? a.label : undefined,
          role: a.role as MultiCamAngleRole | undefined,
          speakerId: typeof a.speakerId === "string" ? a.speakerId : undefined,
        })),
        { referenceAngleId, sampleRate, maxLagSec, maxAnalysisSec, minConfidence }
      );
      return JSON.stringify(report, null, 2);
    }

    const pcmTracks: MultiCamPcmTrackInput[] = rawAngles.map((a) => {
      let pcm: Float32Array;
      if (Array.isArray(a.pcmSamples)) {
        pcm = Float32Array.from(a.pcmSamples.map((v) => Number(v) || 0));
      } else if (typeof a.pcmBase64 === "string" && a.pcmBase64.trim()) {
        pcm = parseF32lePcm(Buffer.from(a.pcmBase64.trim(), "base64"));
      } else {
        throw new Error(`angles["${String(a.id)}"] requires filePath, pcmSamples, or pcmBase64`);
      }
      return {
        id: String(a.id),
        label: typeof a.label === "string" ? a.label : undefined,
        role: a.role as MultiCamAngleRole | undefined,
        speakerId: typeof a.speakerId === "string" ? a.speakerId : undefined,
        mediaFile: typeof a.mediaFile === "string" ? a.mediaFile : undefined,
        pcm,
        durationMs: typeof a.durationMs === "number" ? a.durationMs : undefined,
      };
    });

    const report = analyzeMultiCamOffsetsFromPcm(pcmTracks, {
      referenceAngleId,
      sampleRate,
      maxLagSec,
      maxAnalysisSec,
      minConfidence,
    });
    return JSON.stringify(report, null, 2);
  }

  if (name === "plan_multicam_director_cut") {
    const rawAngles = Array.isArray(args.angles) ? (args.angles as MultiCamAngleDefinition[]) : [];
    let speakerSegments: MultiCamSpeakerSegment[] = Array.isArray(args.transcriptSegments)
      ? (args.transcriptSegments as MultiCamSpeakerSegment[])
      : [];
    let transcriptWords: MultiCamTranscriptWord[] = Array.isArray(args.transcriptWords)
      ? (args.transcriptWords as MultiCamTranscriptWord[])
      : [];

    if (speakerSegments.length === 0 && (args.transcript || typeof args.transcriptPath === "string")) {
      const rawTranscript =
        typeof args.transcriptPath === "string" && args.transcriptPath.trim()
          ? (JSON.parse(await readFile(resolve(args.transcriptPath.trim()), "utf8")) as Transcript)
          : (args.transcript as Transcript);
      if (rawTranscript && Array.isArray(rawTranscript.segments)) {
        speakerSegments = transcriptToSpeakerSegments(rawTranscript);
        if (transcriptWords.length === 0) {
          transcriptWords = transcriptToMultiCamWords(rawTranscript);
        }
      }
    }

    const directorPlan = planMultiCamDirectorCut(rawAngles, speakerSegments, {
      preRollMs: typeof args.preRollMs === "number" ? args.preRollMs : undefined,
      minShotMs: typeof args.minShotMs === "number" ? args.minShotMs : undefined,
      maxContinuousShotMs: typeof args.maxContinuousShotMs === "number" ? args.maxContinuousShotMs : undefined,
      cutawayDurationMs: typeof args.cutawayDurationMs === "number" ? args.cutawayDurationMs : undefined,
      crosstalkWindowMs: typeof args.crosstalkWindowMs === "number" ? args.crosstalkWindowMs : undefined,
      crosstalkToWide: typeof args.crosstalkToWide === "boolean" ? args.crosstalkToWide : undefined,
      openingWideMs: typeof args.openingWideMs === "number" ? args.openingWideMs : undefined,
      totalDurationMs: typeof args.totalDurationMs === "number" ? args.totalDurationMs : undefined,
    });

    const sanitizedPlan: MultiCamDirectorPlan = {
      ...directorPlan,
      angles: directorPlan.angles.map(({ filePath: _fp, ...rest }) => rest),
    };

    const deletedWordIds = Array.isArray(args.deletedWordIds)
      ? args.deletedWordIds.filter((s): s is string => typeof s === "string")
      : [];
    const shouldCompile =
      transcriptWords.length > 0 || deletedWordIds.length > 0 || args.autoCutFillers === true;

    const compiledEdit = shouldCompile
      ? compileMultiCamRippleEdit(sanitizedPlan, transcriptWords, deletedWordIds, {
          autoCutFillers: args.autoCutFillers === true,
          crossfadeMs: typeof args.crossfadeMs === "number" ? args.crossfadeMs : undefined,
        })
      : null;

    return JSON.stringify(
      {
        directorPlan: sanitizedPlan,
        ...(compiledEdit ? { compiledEdit } : {}),
      },
      null,
      2
    );
  }

  if (name === "export_multicam_timeline") {
    let compiled: CompiledMultiCamEdit;
    if (args.compiledEdit && typeof args.compiledEdit === "object" && !Array.isArray(args.compiledEdit)) {
      compiled = args.compiledEdit as CompiledMultiCamEdit;
    } else if (args.directorPlan && typeof args.directorPlan === "object" && !Array.isArray(args.directorPlan)) {
      const plan = args.directorPlan as MultiCamDirectorPlan;
      const words = Array.isArray(args.transcriptWords) ? (args.transcriptWords as MultiCamTranscriptWord[]) : [];
      const deletedIds = Array.isArray(args.deletedWordIds)
        ? args.deletedWordIds.filter((s): s is string => typeof s === "string")
        : [];
      const secondaryCues = Array.isArray(args.secondaryCues)
        ? (args.secondaryCues as Array<{ startMs: number; endMs: number; text: string }>)
        : undefined;
      compiled = compileMultiCamRippleEdit(plan, words, deletedIds, {
        autoCutFillers: args.autoCutFillers === true,
        crossfadeMs: typeof args.crossfadeMs === "number" ? args.crossfadeMs : undefined,
        secondaryCues,
      });
    } else {
      throw new Error("缺少必填参数 compiledEdit 或 directorPlan（至少提供一个）");
    }

    const formats = new Set<string>(
      Array.isArray(args.formats) && args.formats.length > 0
        ? args.formats.map((f) => String(f))
        : ["cutbridge", "cutstudio", "ffmpeg"]
    );
    const fps = typeof args.fps === "number" ? args.fps : 30;
    const width = typeof args.width === "number" ? args.width : 1920;
    const height = typeof args.height === "number" ? args.height : 1080;
    const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : undefined;
    const titleZh = typeof args.titleZh === "string" && args.titleZh.trim() ? args.titleZh.trim() : undefined;

    const payload: Record<string, unknown> = {
      schema: "hotclip.multicam-export.v1",
      summary: {
        angleCount: compiled.angles.length,
        segmentCount: compiled.segments.length,
        keepRangeCount: compiled.keepRanges.length,
        spliceCount: compiled.audioSplices.length,
        originalDurationMs: compiled.originalDurationMs,
        rippledDurationMs: compiled.rippledDurationMs,
        savedMs: compiled.savedMs,
        fps,
        width,
        height,
      },
    };
    if (formats.has("cutbridge")) {
      payload.cutbridgePatch = exportMultiCamCutBridgePatch(compiled, {
        title,
        titleZh,
        fps,
        hotclipVersion: MCP_SERVER_VERSION,
      });
    }
    if (formats.has("cutstudio")) {
      payload.cutstudioProject = exportMultiCamCutStudioBundle(compiled, {
        title,
        titleZh,
        fps,
        width,
        height,
        hotclipVersion: MCP_SERVER_VERSION,
      });
    }
    if (formats.has("ffmpeg")) {
      payload.ffmpegFilterGraph = buildMultiCamFfmpegFilterGraph(compiled, {
        width,
        height,
        fps,
        crossfadeMs: typeof args.crossfadeMs === "number" ? args.crossfadeMs : undefined,
        portablePathsOnly: true,
      });
    }
    return JSON.stringify(payload, null, 2);
  }

  if (name === "export_beatdeck_recipe") {
    const inferExt = (p: string): SubtitleTrackFormat | undefined => {
      const ext = extname(p).toLowerCase();
      if (ext === ".srt") return "srt";
      if (ext === ".vtt") return "vtt";
      if (ext === ".json") return "json";
      return undefined;
    };

    let transcriptInput: string | Record<string, unknown>;
    if (typeof args.transcriptPath === "string" && args.transcriptPath.trim()) {
      transcriptInput = await readFile(resolve(args.transcriptPath.trim()), "utf8");
    } else if (typeof args.transcriptText === "string" && args.transcriptText.trim()) {
      transcriptInput = args.transcriptText;
    } else if (args.transcript && typeof args.transcript === "object" && !Array.isArray(args.transcript)) {
      transcriptInput = args.transcript as Record<string, unknown>;
    } else {
      throw new Error("缺少必填参数 transcriptPath、transcriptText 或 transcript（至少提供一个）");
    }

    let highlights: BeatDeckHighlightInput[] | undefined;
    if (typeof args.clipsPath === "string" && args.clipsPath.trim()) {
      highlights = parseHotClipHighlightsInput(await readFile(resolve(args.clipsPath.trim()), "utf8"));
    } else if (Array.isArray(args.highlights) && args.highlights.length > 0) {
      highlights = parseHotClipHighlightsInput(args.highlights);
    }

    let secondaryCues: SubtitleCue[] | undefined;
    if (typeof args.secondarySubtitlePath === "string" && args.secondarySubtitlePath.trim()) {
      const abs = resolve(args.secondarySubtitlePath.trim());
      secondaryCues = parseSubtitleCues(await readFile(abs, "utf8"), inferExt(abs));
    } else if (typeof args.secondarySubtitleText === "string" && args.secondarySubtitleText.trim()) {
      secondaryCues = parseSubtitleCues(args.secondarySubtitleText);
    } else if (Array.isArray(args.secondaryCues) && args.secondaryCues.length > 0) {
      secondaryCues = args.secondaryCues as SubtitleCue[];
    }

    const result = buildBeatDeckRecipeFromHotClip(transcriptInput, {
      title: typeof args.title === "string" && args.title.trim() ? args.title.trim() : undefined,
      template: isBeatDeckTemplateChoice(args.template) ? args.template : undefined,
      aspectRatio: isBeatDeckAspectRatio(args.aspectRatio) ? args.aspectRatio : undefined,
      theme: isBeatDeckThemeId(args.theme) ? args.theme : undefined,
      resolution: isBeatDeckResolution(args.resolution) ? args.resolution : undefined,
      fps: typeof args.fps === "number" ? args.fps : undefined,
      bpm: typeof args.bpm === "number" ? args.bpm : undefined,
      highlights,
      secondaryCues,
      maxScenes: typeof args.maxScenes === "number" ? args.maxScenes : undefined,
      maxWordsPerScene: typeof args.maxWordsPerScene === "number" ? args.maxWordsPerScene : undefined,
      speakerNames: Array.isArray(args.speakerNames)
        ? args.speakerNames.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        : undefined,
    });

    return JSON.stringify(result, null, 2);
  }

  if (name === "format_bilingual_subtitles") {
    const inferExt = (p: string): SubtitleTrackFormat | undefined => {
      const ext = extname(p).toLowerCase();
      if (ext === ".srt") return "srt";
      if (ext === ".vtt") return "vtt";
      if (ext === ".json") return "json";
      return undefined;
    };
    const toFormat = (v: unknown): SubtitleTrackFormat | undefined =>
      v === "srt" || v === "vtt" || v === "json" ? v : undefined;

    let primaryCues: SubtitleCue[];
    let baseStem = "bilingual";
    if (typeof args.primaryPath === "string" && args.primaryPath.trim()) {
      const abs = resolve(args.primaryPath.trim());
      baseStem = basename(abs, extname(abs)) || "bilingual";
      primaryCues = parseSubtitleCues(await readFile(abs, "utf8"), toFormat(args.primaryFormat) ?? inferExt(abs));
    } else if (typeof args.primaryText === "string" && args.primaryText.trim()) {
      primaryCues = parseSubtitleCues(args.primaryText, toFormat(args.primaryFormat));
    } else {
      primaryCues = (Array.isArray(args.primaryCues) ? args.primaryCues : []) as SubtitleCue[];
    }

    let secondaryCues: SubtitleCue[] | undefined;
    if (typeof args.secondaryPath === "string" && args.secondaryPath.trim()) {
      const abs = resolve(args.secondaryPath.trim());
      secondaryCues = parseSubtitleCues(await readFile(abs, "utf8"), toFormat(args.secondaryFormat) ?? inferExt(abs));
    } else if (typeof args.secondaryText === "string" && args.secondaryText.trim()) {
      secondaryCues = parseSubtitleCues(args.secondaryText, toFormat(args.secondaryFormat));
    } else if (Array.isArray(args.secondaryCues) && args.secondaryCues.length > 0) {
      secondaryCues = args.secondaryCues as SubtitleCue[];
    }

    const doc = buildBilingualSubtitles(primaryCues, secondaryCues, {
      vertical: args.vertical === true,
      maxPrimaryUnits: typeof args.maxPrimaryUnits === "number" ? args.maxPrimaryUnits : undefined,
      maxSecondaryUnits: typeof args.maxSecondaryUnits === "number" ? args.maxSecondaryUnits : undefined,
      maxLines: typeof args.maxLines === "number" ? args.maxLines : undefined,
      alignmentStrategy: args.alignmentStrategy === "index" ? "index" : "overlap",
      cjkCpsWarn: typeof args.cjkCpsWarn === "number" ? args.cjkCpsWarn : undefined,
      latinCpsWarn: typeof args.latinCpsWarn === "number" ? args.latinCpsWarn : undefined,
      primaryStyle:
        args.primaryStyle && typeof args.primaryStyle === "object"
          ? (args.primaryStyle as Partial<BilingualStyleSpec>)
          : undefined,
      secondaryStyle:
        args.secondaryStyle && typeof args.secondaryStyle === "object"
          ? (args.secondaryStyle as Partial<BilingualStyleSpec>)
          : undefined,
    });

    const format =
      args.format === "ass" || args.format === "srt" || args.format === "vtt" || args.format === "all"
        ? args.format
        : "ass";
    const rendered: Partial<Record<BilingualExportFormat, string>> = {};
    if (format === "ass" || format === "all") rendered.ass = exportBilingualAss(doc);
    if (format === "srt" || format === "all") rendered.srt = exportBilingualSrt(doc);
    if (format === "vtt" || format === "all") rendered.vtt = exportBilingualVtt(doc);

    const writtenPaths: Partial<Record<BilingualExportFormat, string>> = {};
    if (typeof args.outputPath === "string" && args.outputPath.trim() && format !== "all") {
      const target = resolve(args.outputPath.trim());
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, rendered[format] ?? "", "utf8");
      writtenPaths[format] = target;
    } else if (typeof args.outputDir === "string" && args.outputDir.trim()) {
      const dir = resolve(args.outputDir.trim());
      await mkdir(dir, { recursive: true });
      for (const [fmt, body] of Object.entries(rendered) as Array<[BilingualExportFormat, string]>) {
        const target = join(dir, `${baseStem}.bilingual.${fmt}`);
        await writeFile(target, body, "utf8");
        writtenPaths[fmt] = target;
      }
    }

    return JSON.stringify(
      {
        format,
        report: doc.report,
        style: doc.style,
        writtenPaths,
        cues: doc.cues,
        outputs: rendered,
      },
      null,
      2
    );
  }

  if (name === "master_audio_track") {
    const inputPath = resolve(String(args.inputPath));
    const ext = extname(inputPath) || ".mp4";
    const stem = basename(inputPath, ext);
    const outputPath =
      typeof args.outputPath === "string" && args.outputPath.trim()
        ? resolve(args.outputPath.trim())
        : join(dirname(inputPath), `${stem}-mastered${ext}`);
    const report = await masterAudioTrack({
      inputPath,
      outputPath,
      preset: isLoudnessPresetId(args.preset) ? args.preset : "youtube",
      targetI: typeof args.targetI === "number" ? args.targetI : undefined,
      targetTp: typeof args.targetTp === "number" ? args.targetTp : undefined,
      targetLra: typeof args.targetLra === "number" ? args.targetLra : undefined,
      bgm:
        typeof args.bgmPath === "string" && args.bgmPath.trim()
          ? {
              bgmPath: resolve(args.bgmPath.trim()),
              bgmGainDb: typeof args.bgmGainDb === "number" ? args.bgmGainDb : undefined,
              duckDb: typeof args.duckDb === "number" ? args.duckDb : undefined,
              attackMs: typeof args.attackMs === "number" ? args.attackMs : undefined,
              releaseMs: typeof args.releaseMs === "number" ? args.releaseMs : undefined,
            }
          : undefined,
      verifyOutput: args.verifyOutput !== false,
    });
    return JSON.stringify(report, null, 2);
  }

  if (name === "inspect_recipe" || name === "sanitize_recipe") {
    const input = args.recipePath ?? args.recipe;
    if (typeof input !== "string" || !input.trim()) throw new Error("请指定 recipePath 配方文件");
    const report = await checkRecipeFile(input, name === "sanitize_recipe" && typeof args.outputPath === "string" ? args.outputPath : undefined);
    return JSON.stringify(name === "inspect_recipe" ? report : report.recipe, null, 2);
  }
  if (name === "ingest_url") {
    const url = String(args.url);
    const destDir =
      typeof args.destDir === "string" && args.destDir.trim()
        ? resolve(args.destDir.trim())
        : join(userDataDir(), "imports");
    const toolsDir = join(userDataDir(), "tools", "yt-dlp");
    const imported = await importMediaUrl(url, { toolsDir, destDir, includeLiveChat: true });
    const media = await probeMedia(imported.filePath).catch(() => null);
    return JSON.stringify(
      {
        filePath: imported.filePath,
        sourceUrl: url,
        destDir,
        ...(imported.platform ? { platform: imported.platform } : {}),
        ...(imported.title ? { title: imported.title } : {}),
        ...(imported.liveChatPath ? { liveChatPath: imported.liveChatPath } : {}),
        ...(imported.danmakuEvents ? { danmakuEventCount: imported.danmakuEvents.length } : {}),
        media: media
          ? {
              durationSec: Math.round(media.durationSec * 100) / 100,
              hasVideo: media.hasVideo,
              hasAudio: media.hasAudio,
              width: media.width,
              height: media.height,
              fps: media.fps,
              videoCodec: media.videoCodec,
              audioCodec: media.audioCodec,
            }
          : null,
      },
      null,
      2
    );
  }

  if (name === "score_deformation") {
    const inputs: TransformInputs = {
      vertical: args.vertical === true,
      captions: args.captions === true,
      recut: args.recut === true,
      reopened: args.reopened === true,
      titleOverlay: args.titleOverlay === true,
      autoZoom: args.autoZoom === true,
      bgm: args.bgm === true,
      sfx: args.sfx === true,
      stitched: args.stitched === true,
      translated: args.translated === true,
      watermark: args.watermark === true,
    };
    const result = transformScore(inputs);
    const applied = TRANSFORM_WEIGHTS.filter(({ key }) => inputs[key]).map(({ key, weight }) => ({ key, weight }));
    return JSON.stringify(
      {
        score: result.score,
        level: result.level,
        warnBelow: TRANSFORM_WARN_BELOW,
        applied,
        missingTop: result.missingTop,
        recommendations: result.missingTop.map((key) => ({ key, suggestion: DEFORMATION_HINTS[key] })),
      },
      null,
      2
    );
  }

  if (name === "ingest_feedback") {
    const dataDir = userDataDir();
    if (typeof args.filePath === "string" && args.filePath.trim()) {
      const outcome = await importPerformanceFile(dataDir, resolve(args.filePath.trim()));
      return JSON.stringify(
        {
          source: "file",
          filePath: resolve(args.filePath.trim()),
          imported: outcome.imported,
          skipped: outcome.skipped,
          total: outcome.total,
          correlation: outcome.correlation,
          summary: performanceReport(outcome.entries, false),
        },
        null,
        2
      );
    }
    const rows = (Array.isArray(args.metrics) ? args.metrics : []) as Array<Record<string, unknown>>;
    const defaultPlatform =
      typeof args.platform === "string" && args.platform.trim() ? args.platform.trim() : "unknown";
    const normalized = normalizePerformanceRows(rows, defaultPlatform);
    const correlated = await correlatePerformanceEntries(dataDir, normalized.entries);
    const entries = await savePerformanceMemory(dataDir, correlated.entries);
    return JSON.stringify(
      {
        source: "inline",
        imported: normalized.entries.length,
        skipped: normalized.skipped,
        total: entries.length,
        correlation: correlated.summary,
        summary: performanceReport(entries, false),
      },
      null,
      2
    );
  }

  if (name === "export_review_page") {
    const defaultPlatform =
      typeof args.defaultPlatform === "string" && args.defaultPlatform.trim()
        ? args.defaultPlatform.trim()
        : undefined;
    const projectTitle =
      typeof args.projectTitle === "string" && args.projectTitle.trim() ? args.projectTitle.trim() : undefined;

    let reviewInput: ReviewPageInput;
    let defaultOutPath: string | null = null;
    if (typeof args.clipsDir === "string" && args.clipsDir.trim()) {
      const target = resolve(args.clipsDir.trim());
      if (typeof args.feedbackPath === "string" && args.feedbackPath.trim()) {
        return JSON.stringify(await verifyReviewFeedback(target, resolve(args.feedbackPath)), null, 2);
      }
      reviewInput = await loadReviewPageInputFromDir(target, { defaultPlatform, projectTitle });
      if (args.portable === true) {
        return JSON.stringify(await writePortableReview(reviewInput,
          typeof args.outputPath === "string" && args.outputPath.trim() ? args.outputPath : undefined), null, 2);
      }
      const baseDir = target.toLowerCase().endsWith(".json") ? dirname(target) : target;
      defaultOutPath = join(baseDir, "review.html");
    } else {
      if (args.portable || args.feedbackPath) throw new Error("请指定审片目录 clipsDir");
      const rawClips = Array.isArray(args.clips) ? args.clips : [];
      const clips: ReviewPageClip[] = rawClips.map((raw, idx) => {
        const obj = raw as Record<string, unknown>;
        return {
          id: typeof obj.id === "string" || typeof obj.id === "number" ? obj.id : idx + 1,
          title: String(obj.title ?? `Clip ${idx + 1}`),
          videoSrc: String(obj.videoSrc ?? ""),
          posterSrc: typeof obj.posterSrc === "string" ? obj.posterSrc : undefined,
          durationSec: typeof obj.durationSec === "number" ? obj.durationSec : undefined,
          sourceStartSec: typeof obj.sourceStartSec === "number" ? obj.sourceStartSec : null,
          sourceEndSec: typeof obj.sourceEndSec === "number" ? obj.sourceEndSec : null,
          hook: typeof obj.hook === "string" ? obj.hook : undefined,
          score: typeof obj.score === "number" ? obj.score : undefined,
          reason: typeof obj.reason === "string" ? obj.reason : undefined,
          transform: (obj.transform as ReviewPageClip["transform"]) ?? null,
          qa: (obj.qa as ReviewPageClip["qa"]) ?? null,
          transcriptText: typeof obj.transcriptText === "string" ? obj.transcriptText : undefined,
          captions: Array.isArray(obj.captions) ? (obj.captions as ReviewPageClip["captions"]) : undefined,
        };
      });
      reviewInput = {
        projectTitle: projectTitle ?? "HotClip Review",
        defaultPlatform,
        clips,
      };
    }

    const outPath =
      typeof args.outputPath === "string" && args.outputPath.trim()
        ? resolve(args.outputPath.trim())
        : defaultOutPath;

    if (outPath) {
      const receipt = await writeReviewPage(outPath, reviewInput);
      return JSON.stringify(receipt, null, 2);
    }
    const html = buildReviewPageHtml(reviewInput);
    return JSON.stringify(
      {
        outputPath: null,
        clipCount: reviewInput.clips.length,
        htmlBytes: Buffer.byteLength(html, "utf8"),
        html,
      },
      null,
      2
    );
  }

  const videoPath = String(args.videoPath);

  if (name === "transcribe_video") {
    const t = await transcribeCached(
      videoPath,
      modelsRoot(),
      cacheDir(),
      await loadGlossary(userDataDir()),
      undefined,
      typeof args.subtitlePath === "string" ? args.subtitlePath : undefined,
      {
        engineId: typeof args.engineId === "string" ? args.engineId : undefined,
        localServiceUrl: typeof args.localServiceUrl === "string" ? args.localServiceUrl : undefined,
        restart: args.restart === true,
      }
    );
    if (args.format === "json") {
      return JSON.stringify(
        {
          engine: t.engine,
          language: t.language,
          durationSec: t.durationSec,
          segmentCount: t.segments.length,
          estimatedWordTiming: Boolean(args.subtitlePath),
          segments: t.segments,
        },
        null,
        2
      );
    }
    const lines = t.segments.map((s) => `[${fmtClock(s.startSec)}] ${s.text}`).join("\n");
    const capped = lines.length > 60_000 ? `${lines.slice(0, 60_000)}\n…(截断)` : lines;
    return `来源:${t.engine} 语言:${t.language} 时长:${fmtClock(t.durationSec)} 共 ${t.segments.length} 句\n${args.subtitlePath ? "已导入字幕;句内字词时间为估算,需复核。\n" : ""}${capped}`;
  }

  if (name === "search_evidence") {
    const query = String(args.query).trim();
    if (!query) throw new Error("query must be a non-empty string");
    const limit = clampLimit(args.limit, 50);
    const transcript = await transcribeCached(
      videoPath,
      modelsRoot(),
      cacheDir(),
      await loadGlossary(userDataDir()),
      undefined,
      typeof args.subtitlePath === "string" ? args.subtitlePath : undefined,
      {
        engineId: typeof args.engineId === "string" ? args.engineId : undefined,
        localServiceUrl: typeof args.localServiceUrl === "string" ? args.localServiceUrl : undefined,
      }
    );
    const index = indexTranscript(transcript.segments);
    const exactHits = searchTranscript(index, query, limit);
    const fuzzyHits =
      args.fuzzy === true && exactHits.length < limit
        ? searchSimilarTranscript(index, query, limit - exactHits.length)
        : [];
    const segById = new Map(transcript.segments.map((s) => [s.id, s]));
    const transcriptHits = [...exactHits, ...fuzzyHits].slice(0, limit).map((hit) => ({
      match: hit.match,
      start: fmtClock(hit.startSec),
      end: fmtClock(hit.endSec),
      startSec: hit.startSec,
      endSec: hit.endSec,
      timing: hit.timing,
      segmentIds: hit.segmentIds,
      text: hit.segmentIds
        .map((id) => segById.get(id)?.text ?? "")
        .filter(Boolean)
        .join(" "),
    }));
    const visualNotes = await loadCachedVisualNotes(videoPath);
    const visualHits = searchVisualEvidence(visualNotes, query, limit).map((hit) => ({
      t: hit.t,
      time: fmtClock(hit.t),
      energy: hit.energy,
      match: hit.match,
      note: hit.note,
      visibleText: hit.visibleText,
    }));
    return JSON.stringify(
      {
        videoPath,
        query,
        transcriptHitCount: transcriptHits.length,
        visualHitCount: visualHits.length,
        totalHits: transcriptHits.length + visualHits.length,
        transcriptHits,
        visualHits,
      },
      null,
      2
    );
  }

  if (name === "detect_highlights") {
    const llm = llmFromEnv();
    const ref = await loadReference(args.referencePath);
    const transcript = await transcribeCached(
      videoPath,
      modelsRoot(),
      cacheDir(),
      await loadGlossary(userDataDir()),
      undefined,
      typeof args.subtitlePath === "string" ? args.subtitlePath : undefined,
      {
        engineId: typeof args.engineId === "string" ? args.engineId : undefined,
        localServiceUrl: typeof args.localServiceUrl === "string" ? args.localServiceUrl : undefined,
        restart: args.restart === true,
      }
    );
    const candidates = await detectForPipeline(videoPath, transcript, {
      modelsRoot: modelsRoot(),
      evidenceCacheDir: evidenceCacheDir(),
      llm,
      maxClips: clampClips(args.maxClips),
      genre: parseGenre(
        typeof args.genre === "string" ? args.genre : undefined,
        typeof args.genreCustom === "string" ? args.genreCustom : undefined
      ),
      clipLength: isClipLength(args.clipLength) ? args.clipLength : undefined,
      reference: ref.profile,
      // 桌面审阅台积累的本机偏好,MCP 检测同享(只读)
      reviewMemory: await loadReviewMemory(userDataDir()),
      performanceMemory: await loadPerformanceMemory(userDataDir()),
    });
    if (candidates.length === 0) return `${ref.note}没有找到值得切的爆点候选。`;
    return (
      ref.note +
      JSON.stringify(
        candidates.map((c) => ({
          id: c.id,
          start: fmtClock(c.startSec),
          end: fmtClock(c.endSec),
          startSec: c.startSec,
          endSec: c.endSec,
          title: c.title,
          hook: c.hook,
          score: c.score,
          reason: c.reason,
          recommended: c.recommended,
          reviewNote: c.reviewNote || undefined,
          visualEvidence: c.visualEvidence,
        })),
        null,
        2
      )
    );
  }

  if (name === "clip_video") {
    const { options, preview } = await resolveClipRecipe({
      recipePath: typeof args.recipe === "string" ? args.recipe : typeof args.recipePath === "string" ? args.recipePath : undefined,
      musicPath: typeof args.musicPath === "string" ? args.musicPath : undefined,
      logoPath: typeof args.logoPath === "string" ? args.logoPath : undefined,
      previewRecipe: args.previewRecipe === true,
    }, {
      vertical: typeof args.vertical === "boolean" ? args.vertical : undefined,
      maxClips: clampClips(args.maxClips),
      clipLength: isClipLength(args.clipLength) ? args.clipLength : undefined,
      captionStyle: args.captions === false ? "none"
        : typeof args.captionStyle === "string" && isCaptionStyleChoice(args.captionStyle) ? args.captionStyle : undefined,
      titleCard: typeof args.titleCard === "boolean" ? args.titleCard : undefined,
      jumpCut: typeof args.jumpCut === "boolean" ? args.jumpCut : undefined,
    });
    if (args.previewRecipe === true) return JSON.stringify(preview, null, 2);
    const defaultFontsDir = join(process.cwd(), "resources", "fonts");
    if (args.captionsOnly && (typeof args.clipsPath !== "string" || !args.clipsPath)) throw new Error("仅校字幕需要 clipsPath");
    if (typeof args.clipsPath === "string") {
      if ((!preview && !args.captionsOnly) || typeof args.subtitlePath !== "string" || !args.subtitlePath || args.referencePath) {
        throw new Error("固定选段需同时提供 recipe 与 subtitlePath，无需 referencePath");
      }
      const result = await renderRecipeSelection(videoPath, args.clipsPath, args.subtitlePath, {
        ...options, captionsOnly: args.captionsOnly === true, autoEnhance: args.autoEnhance === true,
        subtitleTime: args.subtitleTime === "source" || args.subtitleTime === "clip" ? args.subtitleTime : undefined,
        denoiseMode: args.denoiseMode === "smart" ? "smart" : args.denoiseMode === "basic" ? "basic" : undefined,
        outDir: typeof args.outDir === "string" && args.outDir.trim() ? args.outDir : undefined,
        fontsDir: existsSync(defaultFontsDir) ? defaultFontsDir : undefined,
      });
      return JSON.stringify({ ...result, warnings: preview?.warnings ?? [] }, null, 2);
    }
    const llm = llmFromEnv();
    const ref = await loadReference(args.referencePath);
    const outcome = await autoClip(videoPath, {
      modelsRoot: modelsRoot(),
      cacheDir: cacheDir(),
      renderCacheDir: renderCacheDir(),
      evidenceCacheDir: evidenceCacheDir(),
      llm,
      ...options,
      genre: parseGenre(
        typeof args.genre === "string" ? args.genre : undefined,
        typeof args.genreCustom === "string" ? args.genreCustom : undefined
      ),
      captions: args.captions !== false,
      autoEnhance: args.autoEnhance === true,
      denoiseMode: args.denoiseMode === "smart" ? "smart" : args.denoiseMode === "basic" ? "basic" : undefined,
      subtitlePath: typeof args.subtitlePath === "string" ? args.subtitlePath : undefined,
      asr: {
        engineId: typeof args.engineId === "string" ? args.engineId : undefined,
        localServiceUrl: typeof args.localServiceUrl === "string" ? args.localServiceUrl : undefined,
        restart: args.restart === true,
      },
      outDir: typeof args.outDir === "string" && args.outDir.trim() ? args.outDir : undefined,
      fontsDir: existsSync(defaultFontsDir) ? defaultFontsDir : undefined,
      glossary: await loadGlossary(userDataDir()),
      reference: ref.profile,
      reviewMemory: await loadReviewMemory(userDataDir()),
      performanceMemory: await loadPerformanceMemory(userDataDir()),
    });
    const warnings = (preview?.warnings ?? []).map((line) => line + "\n").join("");
    if (outcome.exported.length === 0) {
      return `${warnings}${ref.note}AI 复评后没有建议发布的切片(候选都被判定为弱钩子)。可用 detect_highlights 查看全部候选与复评意见。`;
    }
    const list = outcome.exported
      .map((r) => {
        const c = outcome.candidates.find((x) => x.id === r.id);
        // 出片质检告警直接随条目回给 Agent——Agent 只需复核告警条,不用逐条回放
        const qaNote = r.qa && r.qa.status === "warn" ? `\n  ⚠ 质检:${r.qa.issues.join(";")}` : "";
        // 修复循环干过活也要说(裁边/响度重归一,机器改了什么必须可见)
        const fixNote = r.qa?.repair?.applied ? `\n  🔧 已自动修复:${r.qa.repair.actions.join("、")}` : "";
        const colorNote = r.colorConverted
          ? " · HDR→SDR"
          : r.colorConversionSkipped
            ? " · HDR 色彩路径不支持,未转换"
            : r.colorInspectionFailed
              ? " · 色彩信息检查失败"
              : "";
        const audioNote = r.audioEnhancement ? ` · 音频:${r.audioEnhancement}` : "";
        return `- ${basename(r.path)} (${Math.round(r.durationSec)}s, 评分 ${c?.score ?? "?"}${colorNote}${audioNote}) ${c?.title ?? ""}${qaNote}${fixNote}`;
      })
      .join("\n");
    const warned = outcome.exported.filter((r) => r.qa?.status === "warn").length;
    const qaLine =
      warned > 0
        ? `出片质检:${warned} 条有告警(详见条目与 clips.json 的 qa 字段)`
        : "出片质检:全部通过(黑屏/长静音/响度/时长/切点/违禁词复核)";
    return `${warnings}${ref.note}已导出 ${outcome.exported.length} 条切片到 ${outcome.outDir}\n${list}\n${qaLine}\n附带 clips.json(标题/评分/时间码/回执/质检)与每条封面 JPG。`;
  }

  if (name === "stitch_segments") {
    const segments = parseTimeSegments(args.segments, "segments");
    const media = await probeMedia(videoPath);
    if (!media.hasVideo) throw new Error("stitch_segments requires a video file with a video stream");
    const stem = basename(videoPath, extname(videoPath));
    const outputPath =
      typeof args.outputPath === "string" && args.outputPath.trim()
        ? resolve(args.outputPath.trim())
        : join(dirname(resolve(videoPath)), `${stem}-stitched-${Date.now()}.mp4`);
    await mkdir(dirname(outputPath), { recursive: true });
    const cutOptions: CutOptions = {
      mode: "accurate",
      videoStreamIndex: media.videoStreamIndex,
      audioStreamIndex: media.audioStreamIndex,
      color: planColorRender(media),
      vertical: args.vertical === true,
      normalizeLoudness: args.normalizeLoudness !== false,
      denoise: args.denoise === true,
    };

    if (segments.length === 1) {
      await cutClip(videoPath, outputPath, segments[0].startSec, segments[0].endSec, cutOptions);
    } else if (isAscendingWithBoundedSpan(segments)) {
      await cutJumpClip(videoPath, outputPath, segments[0].startSec, segments, cutOptions);
    } else {
      const workDir = await mkdtemp(join(tmpdir(), "hotclip-stitch-"));
      try {
        const parts: string[] = [];
        for (let i = 0; i < segments.length; i++) {
          const partPath = join(workDir, `seg-${String(i + 1).padStart(3, "0")}.mp4`);
          await cutClip(videoPath, partPath, segments[i].startSec, segments[i].endSec, cutOptions);
          parts.push(partPath);
        }
        await concatClips(parts, outputPath);
      } finally {
        await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }

    const totalDurationSec = Math.round(segments.reduce((sum, s) => sum + (s.endSec - s.startSec), 0) * 1000) / 1000;
    return JSON.stringify(
      {
        outputPath,
        segmentCount: segments.length,
        totalDurationSec,
        vertical: cutOptions.vertical,
        segments,
      },
      null,
      2
    );
  }

  if (name === "export_jianying") {
    const rawClips = args.clips;
    if (!Array.isArray(rawClips) || rawClips.length === 0) {
      throw new Error("clips must be a non-empty array");
    }
    const media = await probeMedia(videoPath);
    if (!media.hasVideo) throw new Error("export_jianying requires a video file with a video stream");
    const stem = basename(videoPath, extname(videoPath));
    const outDir =
      typeof args.outDir === "string" && args.outDir.trim()
        ? resolve(args.outDir.trim())
        : join(dirname(resolve(videoPath)), `${stem}-jianying-drafts`);
    await mkdir(outDir, { recursive: true });
    const fps = media.fps > 0 ? Math.round(media.fps) : 30;
    const vertical = args.vertical !== false;
    const drafts: Array<{
      title: string;
      draftDir: string;
      segmentCount: number;
      captionCount: number;
      durationSec: number;
    }> = [];

    for (let i = 0; i < rawClips.length; i++) {
      const raw = rawClips[i] as {
        title?: unknown;
        segments?: unknown;
        captions?: Array<{ startSec?: unknown; endSec?: unknown; text?: unknown; role?: unknown }>;
      };
      const title = String(raw?.title ?? `clip-${i + 1}`).trim() || `clip-${i + 1}`;
      const segments = parseTimeSegments(raw?.segments, `clips[${i}].segments`);
      const cues: DraftCue[] = (Array.isArray(raw?.captions) ? raw.captions : [])
        .map((c) => {
          const startSec = Number(c?.startSec);
          const endSec = Number(c?.endSec);
          const text = String(c?.text ?? "").trim();
          const role: DraftRole =
            c?.role === "Title" || c?.role === "Caption" || c?.role === "Hook" || c?.role === "Trans" || c?.role === "Aigc"
              ? c.role
              : "Caption";
          if (!text || !Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) return null;
          return { role, startSec, endSec, text };
        })
        .filter((c): c is DraftCue => c !== null);

      const draftDir = join(outDir, `${String(i + 1).padStart(2, "0")}-${sanitizeFilename(title)}`);
      await mkdir(draftDir, { recursive: true });
      const content = buildDraftContent({
        sourcePath: resolve(videoPath),
        sourceName: basename(videoPath),
        sourceDurationSec: media.durationSec,
        width: media.width,
        height: media.height,
        fps,
        clip: { title, segments },
        cues: cues.length > 0 ? cues : undefined,
        canvas: vertical ? { width: 1080, height: 1920 } : undefined,
      });
      await writeFile(join(draftDir, "draft_content.json"), JSON.stringify(content, null, 4), "utf8");
      await writeFile(join(draftDir, "draft_meta_info.json"), JSON.stringify(buildDraftMetaInfo(), null, 4), "utf8");
      const durationSec = Math.round(segments.reduce((sum, s) => sum + (s.endSec - s.startSec), 0) * 1000) / 1000;
      drafts.push({
        title,
        draftDir,
        segmentCount: segments.length,
        captionCount: cues.length,
        durationSec,
      });
    }

    return JSON.stringify({ outDir, count: drafts.length, vertical, drafts }, null, 2);
  }

  if (name === "export_shot_manifest") {
    if (args.manifest !== undefined) {
      // Read-only normalization. Never overwrite a producer's richer source
      // document with a projection of just its primary visuals.
      if (args.outputPath !== undefined || args.clips !== undefined || args.videoPath !== undefined) {
        throw new Error("回读清单时只需提供 manifest，无需指定输出路径或重新选段");
      }
      const raw = args.manifest as Record<string, unknown>;
      if (!raw || raw.schema_version !== "1.0" || typeof raw.source_tool !== "string" ||
          !raw.source_tool.trim() || !Array.isArray(raw.shots)) throw new Error("请提供包含来源和镜头列表的 1.0 清单");
      const manifest = parseUnifiedShotManifest(raw);
      return JSON.stringify({ outputPath: null, shotCount: manifest.shots.length,
        ignoredShotCount: raw.shots.length - manifest.shots.length, manifest }, null, 2);
    }
    const rawClips = (Array.isArray(args.clips) ? args.clips : []) as McpShotClipInput[];
    const clips = normalizeMcpShotClips(videoPath, rawClips);
    const opts = {
      extensions: args.extensions as Record<string, unknown> | undefined,
      aspectRatio: typeof args.aspectRatio === "string" ? args.aspectRatio : undefined,
      fps: typeof args.fps === "number" ? args.fps : undefined,
    };
    let writtenPath: string | null = null;
    let manifest;
    if (typeof args.outputPath === "string" && args.outputPath.trim()) {
      writtenPath = resolve(args.outputPath.trim());
      manifest = await writeHotClipShotManifest(writtenPath, clips, opts);
    } else {
      manifest = buildHotClipShotManifest(clips, opts);
    }
    return JSON.stringify(
      {
        outputPath: writtenPath,
        shotCount: manifest.shots.length,
        manifest,
      },
      null,
      2
    );
  }

  if (name === "export_fcpxml") {
    const rawClips = args.clips;
    if (!Array.isArray(rawClips) || rawClips.length === 0) {
      throw new Error("clips must be a non-empty array");
    }
    const media = await probeMedia(videoPath).catch(() => null);
    const vertical = args.vertical !== false;
    const width =
      typeof args.width === "number" && Number.isFinite(args.width) && args.width > 0
        ? Math.round(args.width)
        : vertical
          ? 1080
          : (media?.width || 1920);
    const height =
      typeof args.height === "number" && Number.isFinite(args.height) && args.height > 0
        ? Math.round(args.height)
        : vertical
          ? 1920
          : (media?.height || 1080);
    const fps =
      typeof args.fps === "number" && Number.isFinite(args.fps) && args.fps > 0
        ? args.fps
        : (media?.timelineFps || media?.fps || 30);

    const clips: FcpxmlClipInput[] = rawClips.map((item, i) => {
      const raw = item as Record<string, unknown>;
      const title = String(raw?.title ?? `Clip ${i + 1}`).trim() || `Clip ${i + 1}`;
      let segments: Array<{ startSec: number; endSec: number }>;
      if (Array.isArray(raw?.segments) && raw.segments.length > 0) {
        segments = parseTimeSegments(raw.segments, `clips[${i}].segments`);
      } else {
        const startSec = Number(raw?.startSec);
        const endSec = Number(raw?.endSec);
        if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec) {
          throw new Error(`clips[${i}] must specify valid startSec/endSec or a non-empty segments array`);
        }
        segments = [{ startSec, endSec }];
      }
      const captions: FcpxmlCaptionCue[] = (Array.isArray(raw?.captions) ? raw.captions : [])
        .map((c) => {
          const obj = c as Record<string, unknown>;
          const startSec = Number(obj?.startSec);
          const endSec = Number(obj?.endSec);
          const text = String(obj?.text ?? "").trim();
          if (!text || !Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) return null;
          return { startSec, endSec, text };
        })
        .filter((c): c is FcpxmlCaptionCue => c !== null);
      const markers: FcpxmlMarkerInput[] = (Array.isArray(raw?.markers) ? raw.markers : [])
        .map((m) => {
          const obj = m as Record<string, unknown>;
          const atSec = Number(obj?.atSec);
          const value = String(obj?.value ?? "").trim();
          if (!value || !Number.isFinite(atSec) || atSec < 0) return null;
          const durationSec = Number(obj?.durationSec);
          const note = typeof obj?.note === "string" ? obj.note : undefined;
          return {
            atSec,
            value,
            ...(Number.isFinite(durationSec) && durationSec > 0 ? { durationSec } : {}),
            ...(note ? { note } : {}),
          };
        })
        .filter((m): m is FcpxmlMarkerInput => m !== null);

      return {
        title,
        segments,
        ...(typeof raw?.hook === "string" && raw.hook.trim() ? { hook: raw.hook.trim() } : {}),
        ...(typeof raw?.score === "number" && Number.isFinite(raw.score) ? { score: raw.score } : {}),
        ...(typeof raw?.reason === "string" && raw.reason.trim() ? { reason: raw.reason.trim() } : {}),
        ...(raw?.captionTimebase === "source" || raw?.captionTimebase === "clip"
          ? { captionTimebase: raw.captionTimebase }
          : {}),
        ...(captions.length > 0 ? { captions } : {}),
        ...(markers.length > 0 ? { markers } : {}),
      };
    });

    const stem = basename(videoPath, extname(videoPath));
    const outputPath =
      typeof args.outputPath === "string" && args.outputPath.trim()
        ? resolve(args.outputPath.trim())
        : join(dirname(resolve(videoPath)), `${stem}-hotclip.fcpxml`);

    const { xml } = await writeFcpxml(outputPath, {
      projectName: typeof args.projectName === "string" && args.projectName.trim() ? args.projectName.trim() : undefined,
      sourcePath: resolve(videoPath),
      sourceName: basename(videoPath),
      sourceDurationSec: media?.durationSec ?? 0,
      fps,
      width,
      height,
      sourceWidth: media?.width || undefined,
      sourceHeight: media?.height || undefined,
      hasVideo: media?.hasVideo ?? true,
      hasAudio: media?.hasAudio ?? true,
      clips,
    });

    const segmentCount = clips.reduce((sum, c) => sum + (c.segments?.length ?? 0), 0);
    return JSON.stringify(
      {
        outputPath,
        clipCount: clips.length,
        segmentCount,
        fps,
        width,
        height,
        xmlBytes: Buffer.byteLength(xml, "utf8"),
      },
      null,
      2
    );
  }

  throw new Error(`未实现的工具: ${name}`);
}

// ---- stdio 主循环:一行一条 JSON-RPC ----
export function startServer(): void {
  const version = MCP_SERVER_VERSION;
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    const text = line.trim();
    if (!text) return;
    let msg: JsonRpcMessage;
    try {
      msg = JSON.parse(text) as JsonRpcMessage;
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } })}\n`);
      return;
    }
    void handleMcpMessage(msg, executeTool, version).then((res) => {
      if (res) process.stdout.write(`${JSON.stringify(res)}\n`);
    });
  });
  process.stderr.write(`hotclip mcp server v${version} ready (stdio, ${MCP_TOOLS.length} tools)\n`);
}

const entry = process.argv[1] ? basename(process.argv[1]) : "";
const isDirectEntry = entry === "server.ts" || entry === "server.cjs" || entry === "server.js" || entry === "hotclip-mcp.mjs";
if (process.env.HOTCLIP_MCP_NO_AUTOSTART !== "1" && (isDirectEntry || !process.env.VITEST)) {
  startServer();
}
