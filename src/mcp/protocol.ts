/**
 * HotClip MCP 协议层(stdio JSON-RPC 2.0,零依赖手写):
 * 「本地 MCP 切片器」——让 Claude / Codex / Cursor / OpenClaw 等 Agent
 * 组合调用 20 个强类型本地视频管线工具,素材全程不出本机。
 *
 * 实现 MCP 核心面:initialize / tools/list / tools/call / ping。
 * 本文件是纯逻辑(消息进→响应出,工具执行通过注入),可完整单测;
 * stdin/stdout 与真实管线在 server.ts。
 */

import { describeSubtitleImportError } from "../shared/subtitle-import";
import { GENRE_PRESETS } from "../core/genre";
import { CLIP_LENGTH_RANGES } from "../shared/detection-options";
import { ALL_CAPTION_STYLE_CHOICES } from "../shared/caption-templates";
import { SAFE_ZONE_PLATFORMS } from "../shared/safe-zones";
import { LOUDNESS_PRESET_IDS } from "../shared/audio-mastering";
import {
  BEATDECK_ASPECT_RATIOS,
  BEATDECK_RESOLUTIONS,
  BEATDECK_TEMPLATE_CHOICES,
  BEATDECK_THEMES,
} from "../shared/beatdeck-export";

/** MCP 协议版本(2024-11-05 基线,客户端普遍兼容)。 */
export const MCP_PROTOCOL_VERSION = "2024-11-05";

/** HotClip MCP Server 版本号。 */
export const MCP_SERVER_VERSION = "0.44.0";

export interface JsonRpcMessage {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface McpToolAnnotations {
  title: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface McpToolDef {
  name: string;
  description: string;
  annotations: McpToolAnnotations;
  inputSchema: Record<string, unknown>;
}

/** 工具执行注入点:返回给 Agent 的文本(抛错→isError 响应)。 */
export type ToolExecutor = (name: string, args: Record<string, unknown>) => Promise<string>;

const asrProperties = {
  engineId: {
    type: "string",
    enum: ["sensevoice", "paraformer", "fireredasr", "qwen3"],
    description: "Local ASR engine (default: sensevoice). qwen3 requires a running local speech service.",
  },
  localServiceUrl: {
    type: "string",
    description: "Qwen3 local speech service URL (loopback 127.0.0.1 / ::1 only, default http://127.0.0.1:8766).",
  },
  restart: {
    type: "boolean",
    description: "Re-transcribe from scratch instead of resuming cached segment progress (default: false).",
  },
  subtitlePath: {
    type: "string",
    description:
      "Optional absolute path to aligned UTF-8 SRT/WebVTT or timed JSON words (max 5 MB, non-overlapping). Skips ASR and preserves original cue timestamps.",
  },
};

const selectionProperties = {
  genre: {
    type: "string",
    enum: GENRE_PRESETS.map((g) => g.id),
    description: "Content genre preset (default: auto). Guides both highlight evidence and jump-cut pacing.",
  },
  genreCustom: {
    type: "string",
    description: "Custom highlight criteria (up to 1200 chars); overrides built-in genre rubric when non-empty.",
  },
  clipLength: {
    type: "string",
    enum: Object.keys(CLIP_LENGTH_RANGES),
    description: "Target clip duration: short (10-30s) / standard (8-40s) / long (40-90s) / extended (60-120s); default standard.",
  },
};

const timeSegmentSchema = {
  type: "object",
  properties: {
    startSec: { type: "number", minimum: 0, description: "Segment start time in source video (seconds)." },
    endSec: { type: "number", minimum: 0, description: "Segment end time in source video (seconds, must be > startSec)." },
  },
  required: ["startSec", "endSec"],
};

export const MCP_TOOLS: McpToolDef[] = [
  {
    name: "ingest_url",
    description:
      "Download a public video, livestream replay, or podcast URL (YouTube, Bilibili, Twitch, X, direct RSS media, etc.) into the local workspace via verified yt-dlp. Returns the downloaded local file path and probed media metadata. Rejects private/local network URLs and credentials.",
    annotations: {
      title: "Ingest Remote Media URL",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Public HTTP(S) URL of the video, livestream VOD, or podcast episode to download.",
        },
        destDir: {
          type: "string",
          description: "Optional local directory to save the downloaded media (defaults to HotClip userData imports folder).",
        },
      },
      required: ["url"],
    },
  },
  {
    name: "transcribe_video",
    description:
      "Local on-device ASR transcription (SenseVoice / Paraformer / FireRedASR / Qwen3) or SRT/WebVTT subtitle import. Results are cached by file fingerprint so repeat calls return instantly. No LLM configuration required.",
    annotations: {
      title: "Transcribe Video Locally",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        videoPath: { type: "string", description: "Absolute path to the local video or audio file." },
        ...asrProperties,
        format: {
          type: "string",
          enum: ["text", "json"],
          description: "Output format: 'text' (default timestamped lines) or 'json' (structured transcript with segments and words).",
        },
      },
      required: ["videoPath"],
    },
  },
  {
    name: "search_evidence",
    description:
      "Search a video's cached transcript and cached visual/OCR notes for a keyword or phrase. Returns exact (and optionally 1-edit fuzzy) timestamped transcript hits plus matching screen-text/visual evidence hits.",
    annotations: {
      title: "Search Transcript & Visual Evidence",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        videoPath: { type: "string", description: "Absolute path to the local video or audio file." },
        query: { type: "string", description: "Keyword or phrase to search for in spoken dialogue and cached visual/OCR evidence." },
        fuzzy: {
          type: "boolean",
          description: "Include 1-character approximate transcript matches (for 4-32 char queries, default: false).",
        },
        limit: {
          type: "number",
          minimum: 1,
          maximum: 200,
          description: "Maximum number of hits returned per channel (1-200, default: 50).",
        },
        engineId: asrProperties.engineId,
        localServiceUrl: asrProperties.localServiceUrl,
        subtitlePath: asrProperties.subtitlePath,
      },
      required: ["videoPath", "query"],
    },
  },
  {
    name: "detect_highlights",
    description:
      "Find highlight candidates without rendering: transcribes (from cache) and scores viral moments using multi-signal evidence + LLM. Returns candidate JSON with timestamps, title, hook, score, reason, recommendation, and review note. Requires HOTCLIP_LLM_* env vars.",
    annotations: {
      title: "Detect Highlight Candidates",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: {
      type: "object",
      properties: {
        videoPath: { type: "string", description: "Absolute path to the local video or audio file." },
        ...asrProperties,
        maxClips: { type: "number", minimum: 1, maximum: 12, description: "Maximum number of highlight candidates (1-12, default: 6)." },
        ...selectionProperties,
        referencePath: {
          type: "string",
          description:
            "Optional local path to a viral reference clip whose measured pacing (duration, speech rate, cut frequency, hook shape) guides candidate selection.",
        },
      },
      required: ["videoPath"],
    },
  },
  {
    name: "clip_video",
    description:
      "End-to-end local clipping pipeline: transcribes a long video/podcast/VOD, detects AI highlights, reframes to 9:16 vertical with burned-in captions, runs render-QA and self-repair, and exports MP4s + covers + clips.json. AI selection requires HOTCLIP_LLM_* env vars. Recipe previews and fixed cuts need no LLM.",
    annotations: {
      title: "Clip Video to Vertical Shorts",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: {
      type: "object",
      properties: {
        videoPath: { type: "string", description: "Absolute path to the local video or audio file." },
        ...asrProperties,
        recipe: { type: "string", description: "Local .hotclip.json path or weekly-recap, podcast-dual-speaker, gaming-facecam-pip, course-chapter-reel." },
        subtitleTime: { type: "string", enum: ["source", "clip"], description: "For captionsOnly, select original source timestamps or a single exported clip’s own timeline." },
        captionsOnly: { type: "boolean", description: "Lock every cut from clipsPath, reburn corrected source SRT/VTT or timed JSON words via subtitlePath and create a fresh review. No ASR or AI selection. Recipe optional." },
        recipePath: { type: "string", description: "Alias for recipe." },
        clipsPath: { type: "string", description: "Use a local JSON array of reviewed {startSec, endSec, title} ranges with recipe + subtitlePath. Skips AI selection." },
        previewRecipe: { type: "boolean", description: "Preview effective fields and missing bindings without processing the source or calling a model." },
        musicPath: { type: "string", description: "Local audio bound explicitly for this recipe." },
        logoPath: { type: "string", description: "Local PNG, JPEG or WebP logo for this recipe." },
        titleCard: { type: "boolean", description: "Override the recipe title card." },
        jumpCut: { type: "boolean", description: "Override the recipe's silence cutting preference." },
        maxClips: { type: "number", minimum: 1, maximum: 12, description: "Maximum number of clips to export (1-12, default: 6)." },
        ...selectionProperties,
        vertical: { type: "boolean", description: "Reframe output to 9:16 vertical 1080x1920 (default: true)." },
        captions: { type: "boolean", description: "Burn in dynamic karaoke captions (default: true)." },
        captionStyle: {
          type: "string",
          enum: [...ALL_CAPTION_STYLE_CHOICES],
          description:
            "Optional caption style or HyperFrames web motion template (e.g. 'keyword', 'hormozi-kinetic', 'news-lower-third', 'podcast-split-seam', 'minimal-glass', 'bilingual-cinema').",
        },
        autoEnhance: {
          type: "boolean",
          description: "Locally measure retained frames and apply conservative exposure/saturation correction when needed (default: false).",
        },
        denoiseMode: {
          type: "string",
          enum: ["basic", "smart"],
          description: "Optional dialogue cleanup: 'basic' fixed filter or 'smart' 48kHz local vocal model (falls back to basic).",
        },
        outDir: { type: "string", description: "Optional output directory (defaults to <source>-hotclip/ next to videoPath)." },
        referencePath: {
          type: "string",
          description:
            "Optional local path to a viral reference clip whose pacing profile guides candidate selection.",
        },
      },
      required: [],
    },
  },
  {
    name: "stitch_segments",
    description:
      "Cut and concatenate explicit non-contiguous [startSec, endSec] segments from a local video into a single output MP4 with 30ms anti-pop edge fades, optional 9:16 reframe, denoise, and -14 LUFS loudness normalization. No LLM required.",
    annotations: {
      title: "Stitch Video Segments Locally",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        videoPath: { type: "string", description: "Absolute path to the source video file." },
        segments: {
          type: "array",
          minItems: 1,
          items: timeSegmentSchema,
          description: "Ordered list of non-contiguous source ranges [{ startSec, endSec }] to cut and concatenate.",
        },
        outputPath: {
          type: "string",
          description: "Optional absolute path for the stitched output MP4 (defaults next to source video).",
        },
        vertical: { type: "boolean", description: "Center-crop and scale output to 9:16 1080x1920 vertical (default: false)." },
        normalizeLoudness: { type: "boolean", description: "Normalize stitched audio to -14 LUFS EBU R128 target (default: true)." },
        denoise: { type: "boolean", description: "Apply basic dialogue denoise before loudness normalization (default: false)." },
      },
      required: ["videoPath", "segments"],
    },
  },
  {
    name: "export_jianying",
    description:
      "Export one or more multi-segment clips (with optional editable captions/title cues) directly into editable Jianying / CapCut desktop draft folders (draft_content.json + draft_meta_info.json) linked to the source video.",
    annotations: {
      title: "Export Jianying / CapCut Draft",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        videoPath: { type: "string", description: "Absolute path to the source video file." },
        clips: {
          type: "array",
          minItems: 1,
          description: "Clips to export as individual Jianying/CapCut draft folders.",
          items: {
            type: "object",
            properties: {
              title: { type: "string", description: "Draft title (used for folder naming and clip label)." },
              segments: {
                type: "array",
                minItems: 1,
                items: timeSegmentSchema,
                description: "Retained source time segments for this draft timeline.",
              },
              captions: {
                type: "array",
                description: "Optional timeline-relative editable text cues.",
                items: {
                  type: "object",
                  properties: {
                    startSec: { type: "number", minimum: 0 },
                    endSec: { type: "number", minimum: 0 },
                    text: { type: "string" },
                    role: { type: "string", enum: ["Title", "Caption", "Hook", "Trans", "Aigc"] },
                  },
                  required: ["startSec", "endSec", "text"],
                },
              },
            },
            required: ["title", "segments"],
          },
        },
        outDir: {
          type: "string",
          description: "Optional root directory for exported draft folders (defaults to <source>-jianying-drafts/).",
        },
        vertical: { type: "boolean", description: "Configure draft canvas for 1080x1920 vertical (default: true)." },
      },
      required: ["videoPath", "clips"],
    },
  },
  {
    name: "export_shot_manifest",
    description:
      "Serialize a list of clips/segments (with optional title, hook, score, reason, and subtitles) into the unified cross-repo shot-manifest.json (schema_version '1.0', source_tool 'hotclip') for seamless handoff to ClipForge, DraMake, or other video agents.",
    annotations: {
      title: "Export Cross-Repo Shot Manifest",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        manifest: { type: "object", description: "Read-only alternative to videoPath + clips. Supply an existing v1.0 manifest to inspect primary visuals, retaining dialogue IDs, extensions and frame rate." },
        videoPath: { type: "string", description: "Absolute path to the source media file." },
        clips: {
          type: "array",
          minItems: 1,
          description: "Clips to include in the shot manifest; each clip specifies either startSec/endSec or a segments array.",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              hook: { type: "string" },
              score: { type: "number" },
              reason: { type: "string" },
              startSec: { type: "number", minimum: 0 },
              endSec: { type: "number", minimum: 0 },
              segments: { type: "array", minItems: 1, items: timeSegmentSchema },
              aspectRatio: { type: "string" },
              subtitles: {
                description: "Absolute source-media seconds. Cues are clipped to each kept segment and remapped to the output timeline.",
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    startSec: { type: "number", minimum: 0 },
                    endSec: { type: "number", minimum: 0 },
                    text: { type: "string" },
                    dialogue_id: { type: "string", description: "Stable logical cue ID retained across cut boundaries." },
                    speaker: { type: "string" },
                  },
                  required: ["startSec", "endSec", "text"],
                },
              },
            },
          },
        },
        outputPath: {
          type: "string",
          description: "Optional file path to write shot-manifest.json on disk. Always returns the serialized manifest JSON.",
        },
        projectTitle: { type: "string", description: "Optional human-readable project title." },
        aspectRatio: {
          type: "string",
          enum: ["9:16", "16:9", "1:1", "4:5"],
          description: "Default aspect ratio for shots in the manifest (default: '9:16').",
        },
        extensions: { type: "object", description: "Producer-specific fields preserved on the top-level manifest." },
        fps: { type: "number", minimum: 1, description: "Optional source/target frame rate." },
      },
      required: [],
    },
  },
  {
    name: "score_deformation",
    description:
      "Compute HotClip's anti-repost transformation / deformation score (0-100) for a set of clip edits (vertical reframe, captions, jump-cuts, cold open, title overlay, auto-zoom, BGM, multi-segment stitch, SFX, translation, watermark) and return top actionable upgrades if below threshold.",
    annotations: {
      title: "Score Anti-Repost Transformation",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        vertical: { type: "boolean", description: "9:16 vertical reframe (+26)." },
        captions: { type: "boolean", description: "Burned-in dynamic captions (+20)." },
        recut: { type: "boolean", description: "Timeline recut: jump-cut, filler removal, or retake trim (+15)." },
        reopened: { type: "boolean", description: "Narrative reorder: cold open or hook-first flash (+10)." },
        titleOverlay: { type: "boolean", description: "Title card or opening hook headline (+8)." },
        autoZoom: { type: "boolean", description: "Dynamic camera motion / auto-zoom (+7)." },
        bgm: { type: "boolean", description: "Background music mix (+6)." },
        stitched: { type: "boolean", description: "Multi-segment narrative stitch (>=2 segments) (+6)." },
        sfx: { type: "boolean", description: "Sound effect accents (+3)." },
        translated: { type: "boolean", description: "Bilingual or translated captions (+3)." },
        watermark: { type: "boolean", description: "Brand watermark overlay (+2)." },
      },
      required: [],
    },
  },
  {
    name: "ingest_feedback",
    description:
      "Import real platform post-performance metrics from a CSV/JSON file or an inline metrics array into HotClip's local performance memory so future highlight detection learns from what actually performed well.",
    annotations: {
      title: "Ingest Post Performance Feedback",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        filePath: {
          type: "string",
          description: "Absolute path to a platform-exported CSV or JSON performance metrics file.",
        },
        metrics: {
          type: "array",
          minItems: 1,
          description: "Inline array of post metric objects (each requiring at least 'title' and 'views').",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              views: { type: "number", minimum: 0 },
              likes: { type: "number", minimum: 0 },
              comments: { type: "number", minimum: 0 },
              shares: { type: "number", minimum: 0 },
              saves: { type: "number", minimum: 0 },
              platform: { type: "string" },
              hook: { type: "string" },
              durationSec: { type: "number", minimum: 0 },
              id: { type: "string" },
              contentId: { type: "string" },
              publishedAt: { type: "string" },
            },
            required: ["title", "views"],
          },
        },
        platform: {
          type: "string",
          description: "Optional default platform label (e.g. 'tiktok', 'youtube', 'douyin', 'bilibili') for inline rows without a platform field.",
        },
      },
      required: [],
    },
  },
  {
    name: "export_fcpxml",
    description:
      "Export single-span or multi-segment stitched/jump-cut clips (with optional markers for hook/virality score/reason, CropPlan reframe transforms, and connected editable caption titles) into a Final Cut Pro XML v1.10 (.fcpxml) timeline for Final Cut Pro and DaVinci Resolve. For Premiere Pro, convert with CutBridge to FCP7 XML (xmeml) or use OTIO with a compatible importer. Check fallback and rework markers.",
    annotations: {
      title: "Export FCPXML v1.10 Timeline",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        videoPath: { type: "string", description: "Absolute path to the source media file." },
        clips: {
          type: "array",
          minItems: 1,
          description: "Clips to place on the FCPXML primary spine (each specifying startSec/endSec or segments).",
          items: {
            type: "object",
            properties: {
              title: { type: "string", description: "Clip display name in the NLE timeline." },
              startSec: { type: "number", minimum: 0 },
              endSec: { type: "number", minimum: 0 },
              segments: { type: "array", minItems: 1, items: timeSegmentSchema },
              hook: { type: "string", description: "Opening hook line annotated as a timeline marker." },
              score: { type: "number", description: "Virality score (0-100) recorded in marker note." },
              reason: { type: "string", description: "Reason / rationale recorded in marker note." },
              captionTimebase: { type: "string", enum: ["clip", "source"] },
              captions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    startSec: { type: "number", minimum: 0 },
                    endSec: { type: "number", minimum: 0 },
                    text: { type: "string" },
                  },
                  required: ["startSec", "endSec", "text"],
                },
              },
              markers: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    atSec: { type: "number", minimum: 0 },
                    durationSec: { type: "number", minimum: 0 },
                    value: { type: "string" },
                    note: { type: "string" },
                  },
                  required: ["atSec", "value"],
                },
              },
            },
            required: ["title"],
          },
        },
        outputPath: {
          type: "string",
          description: "Optional absolute path for the output .fcpxml file (defaults to <source>-hotclip.fcpxml).",
        },
        projectName: { type: "string", description: "Optional sequence/project name." },
        vertical: { type: "boolean", description: "Use 9:16 1080x1920 timeline format (default: true)." },
        width: { type: "number", minimum: 2, description: "Optional custom timeline width in pixels." },
        height: { type: "number", minimum: 2, description: "Optional custom timeline height in pixels." },
        fps: { type: "number", minimum: 1, description: "Optional timeline frame rate (e.g. 29.97, 30, 60)." },
      },
      required: ["videoPath", "clips"],
    },
  },
  {
    name: "export_review_page",
    description:
      "Generate a self-contained offline phone-frame review.html page displaying exported clips inside an interactive 9:16 phone bezel with toggleable TikTok/Douyin/Reels/Shorts safe-zone overlays, Transform Score badges, live caption preview, and click-to-annotate feedback that synthesizes a structured revision prompt for coding agents.",
    annotations: {
      title: "Export Offline Review Page",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        portable: { type: "boolean", description: "From clipsDir, create a new share-only directory with verified relative media. outputPath is a new directory in this mode." },
        feedbackPath: { type: "string", description: "Verify a returned JSON against the existing delivery in clipsDir and its actual media. Read only." },
        clipsDir: {
          type: "string",
          description: "Absolute path to a HotClip export directory containing clips.json (or direct path to clips.json).",
        },
        clips: {
          type: "array",
          minItems: 1,
          description: "Optional explicit list of clip objects when not loading from clipsDir.",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              videoSrc: { type: "string" },
              posterSrc: { type: "string" },
              durationSec: { type: "number", minimum: 0 },
              sourceStartSec: { type: "number", minimum: 0 },
              sourceEndSec: { type: "number", minimum: 0 },
              hook: { type: "string" },
              score: { type: "number" },
              reason: { type: "string" },
              transcriptText: { type: "string" },
            },
            required: ["title", "videoSrc"],
          },
        },
        outputPath: {
          type: "string",
          description: "Optional absolute path to write review.html (defaults to <clipsDir>/review.html when clipsDir is supplied).",
        },
        projectTitle: { type: "string", description: "Optional title shown in the review page header." },
        defaultPlatform: {
          type: "string",
          enum: ["off", ...SAFE_ZONE_PLATFORMS.map((p) => p.id)],
          description: "Default safe-zone overlay preset (default: 'tiktok').",
        },
      },
      required: [],
    },
  },
  {
    name: "inspect_recipe",
    description: "Inspect local HotClip recipe fields before sharing. Lists retained, removed and replaced fields without revealing private values.",
    annotations: {
      title: "Inspect HotClip Recipe Privacy",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        recipePath: { type: "string", description: "Local private recipe path or official recipe ID." },
        recipe: { type: "string", description: "Alias for recipePath." },
      },
      required: [],
    },
  },
  {
    name: "sanitize_recipe",
    description: "Rebuild a shareable HotClip recipe from public layout fields and anonymous asset slots. Returns JSON without private values.",
    annotations: {
      title: "Sanitize Shareable Recipe",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        recipePath: { type: "string", description: "Local private recipe path or official recipe ID." },
        recipe: { type: "string", description: "Alias for recipePath." },
        outputPath: { type: "string", description: "Optional new local .json file. Existing files cannot be overwritten." },
      },
      required: [],
    },
  },
  {
    name: "format_bilingual_subtitles",
    description:
      "Align primary and secondary subtitle tracks (JSON/SRT/WebVTT), apply CJK/Latin optical line wrapping (kinsoku line-start/line-end rules, anti-orphan, two-line balance), compute script-aware CPS heat alerts, and export dual-style ASS, bilingual SRT, or bilingual WebVTT locally with zero external APIs.",
    annotations: {
      title: "Format Bilingual Optical Subtitles",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        primaryPath: { type: "string", description: "Absolute path to primary subtitle file (SRT/VTT/JSON)." },
        primaryText: { type: "string", description: "Inline primary subtitle text (SRT/VTT/JSON)." },
        primaryFormat: { type: "string", enum: ["srt", "vtt", "json"], description: "Optional explicit format for primaryText." },
        primaryCues: {
          type: "array",
          minItems: 1,
          description: "Inline array of primary cues [{ startSec, endSec, text, secondary? }].",
          items: {
            type: "object",
            properties: {
              startSec: { type: "number", minimum: 0 },
              endSec: { type: "number", minimum: 0 },
              text: { type: "string" },
              secondary: { type: "string" },
            },
            required: ["startSec", "endSec", "text"],
          },
        },
        secondaryPath: { type: "string", description: "Optional absolute path to translated/secondary subtitle file (SRT/VTT/JSON)." },
        secondaryText: { type: "string", description: "Optional inline secondary subtitle text (SRT/VTT/JSON)." },
        secondaryFormat: { type: "string", enum: ["srt", "vtt", "json"], description: "Optional explicit format for secondaryText." },
        secondaryCues: {
          type: "array",
          minItems: 1,
          description: "Optional inline array of secondary cues [{ startSec, endSec, text }].",
          items: {
            type: "object",
            properties: {
              startSec: { type: "number", minimum: 0 },
              endSec: { type: "number", minimum: 0 },
              text: { type: "string" },
            },
            required: ["startSec", "endSec", "text"],
          },
        },
        format: { type: "string", enum: ["ass", "srt", "vtt", "all"], description: "Export format (default: 'ass')." },
        vertical: { type: "boolean", description: "Use 9:16 1080x1920 layout preset instead of 16:9 1920x1080 (default: false)." },
        maxPrimaryUnits: { type: "number", minimum: 6, maximum: 120, description: "Max visual width units per primary line (CJK=2, Latin=1)." },
        maxSecondaryUnits: { type: "number", minimum: 6, maximum: 160, description: "Max visual width units per secondary line (CJK=2, Latin=1)." },
        maxLines: { type: "number", minimum: 1, maximum: 4, description: "Max wrapped lines per track (default: 2)." },
        alignmentStrategy: { type: "string", enum: ["overlap", "index"], description: "Track alignment mode (default: 'overlap')." },
        cjkCpsWarn: { type: "number", minimum: 3, maximum: 30, description: "CJK reading speed warning threshold in chars/sec (default: 9)." },
        latinCpsWarn: { type: "number", minimum: 5, maximum: 40, description: "Latin reading speed warning threshold in chars/sec (default: 20)." },
        primaryStyle: {
          type: "object",
          description: "Optional dual-style ASS overrides for the Primary style.",
          properties: {
            fontName: { type: "string" },
            fontSize: { type: "number", minimum: 12, maximum: 200 },
            primaryColor: { type: "string" },
            outlineColor: { type: "string" },
            marginV: { type: "number", minimum: 0, maximum: 1200 },
            marginL: { type: "number", minimum: 0, maximum: 400 },
            marginR: { type: "number", minimum: 0, maximum: 400 },
            bold: { type: "boolean" },
          },
        },
        secondaryStyle: {
          type: "object",
          description: "Optional dual-style ASS overrides for the Secondary style.",
          properties: {
            fontName: { type: "string" },
            fontSize: { type: "number", minimum: 10, maximum: 180 },
            primaryColor: { type: "string" },
            outlineColor: { type: "string" },
            marginV: { type: "number", minimum: 0, maximum: 1200 },
            marginL: { type: "number", minimum: 0, maximum: 400 },
            marginR: { type: "number", minimum: 0, maximum: 400 },
            bold: { type: "boolean" },
          },
        },
        outputPath: { type: "string", description: "Optional file path to write the formatted subtitle (single format)." },
        outputDir: { type: "string", description: "Optional directory to write formatted output file(s)." },
      },
      required: [],
    },
  },
  {
    name: "master_audio_track",
    description:
      "Run broadcast-grade two-pass FFmpeg EBU R128 loudness mastering (youtube -14 LUFS / bilibili & podcast -16 LUFS / broadcast -23 LUFS) with optional vocal-envelope BGM auto-ducking via sidechaincompress. Copies video streams untouched and returns before/after measured LUFS and True Peak QC telemetry.",
    annotations: {
      title: "Master Audio Track (EBU R128)",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        inputPath: { type: "string", description: "Absolute path to the source audio or video file." },
        outputPath: { type: "string", description: "Optional output file path (defaults to <stem>-mastered<ext> next to inputPath)." },
        preset: {
          type: "string",
          enum: [...LOUDNESS_PRESET_IDS],
          description: "Target loudness preset: youtube (-14 LUFS, -1 dBTP), bilibili/podcast (-16 LUFS, -1.5 dBTP), broadcast (-23 LUFS, -2 dBTP). Default: youtube.",
        },
        targetI: { type: "number", minimum: -36, maximum: -5, description: "Optional integrated loudness override (LUFS)." },
        targetTp: { type: "number", minimum: -9, maximum: 0, description: "Optional true peak ceiling override (dBTP)." },
        targetLra: { type: "number", minimum: 1, maximum: 20, description: "Optional loudness range target override (LU)." },
        bgmPath: { type: "string", description: "Optional local BGM audio file to loop and duck under vocals via sidechaincompress." },
        bgmGainDb: { type: "number", minimum: -40, maximum: 0, description: "Relative BGM level before ducking in dB (default: -16)." },
        duckDb: { type: "number", minimum: 3, maximum: 30, description: "Target BGM attenuation depth during speech in dB (default: 12)." },
        attackMs: { type: "number", minimum: 5, maximum: 500, description: "Sidechain compressor attack time in ms (default: 40)." },
        releaseMs: { type: "number", minimum: 50, maximum: 2000, description: "Sidechain compressor release time in ms (default: 350)." },
        verifyOutput: { type: "boolean", description: "Re-measure written output file for exact post-encode LUFS/TP report (default: true)." },
      },
      required: ["inputPath"],
    },
  },
  {
    name: "export_beatdeck_recipe",
    description:
      "Deterministically convert HotClip word-timed transcripts (transcript.json / edit.json, SRT, or WebVTT) and optional highlight ranges (clips.json) into a portable BeatDeck motion recipe (beatdeck.recipe.v1 JSON) with beat-snapped transitions, word highlight cards, and aligned bilingual subtitles. Read-only and zero local absolute paths leaked.",
    annotations: {
      title: "Export BeatDeck Motion Recipe",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        transcriptPath: {
          type: "string",
          description: "Optional local path to HotClip transcript.json, edit.json, or aligned SRT/WebVTT subtitle file.",
        },
        transcriptText: {
          type: "string",
          description: "Optional inline transcript JSON, SRT, or WebVTT content when passing subtitles directly.",
        },
        transcript: {
          type: "object",
          description: "Optional inline HotClip Transcript/edit JSON object containing timed segments and words.",
        },
        clipsPath: {
          type: "string",
          description: "Optional local path to HotClip clips.json or highlight ranges JSON.",
        },
        highlights: {
          type: "array",
          description: "Optional inline array of highlight intervals ({ id, title, hook, score, startSec, endSec, segments }).",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              hook: { type: "string" },
              score: { type: "number" },
              startSec: { type: "number", minimum: 0 },
              endSec: { type: "number", minimum: 0 },
              segments: { type: "array", items: timeSegmentSchema },
            },
          },
        },
        secondarySubtitlePath: {
          type: "string",
          description: "Optional local path to secondary translation SRT/WebVTT/JSON track for aligned bilingual subtitles.",
        },
        secondarySubtitleText: {
          type: "string",
          description: "Optional inline secondary translation SRT/WebVTT/JSON text.",
        },
        secondaryCues: {
          type: "array",
          description: "Optional inline array of secondary translation cues ({ startSec, endSec, text }).",
          items: {
            type: "object",
            properties: {
              startSec: { type: "number", minimum: 0 },
              endSec: { type: "number", minimum: 0 },
              text: { type: "string" },
            },
            required: ["startSec", "endSec", "text"],
          },
        },
        template: {
          type: "string",
          enum: [...BEATDECK_TEMPLATE_CHOICES],
          description:
            "BeatDeck motion template or HotClip audiogram preset (default: kinetic-captions; supports podcast-audiogram, beat-flash, apple-keynote, alpha-overlay, etc.).",
        },
        aspectRatio: {
          type: "string",
          enum: [...BEATDECK_ASPECT_RATIOS],
          description: "Output canvas aspect ratio: 16:9, 9:16, or 1:1 (defaults to template preset).",
        },
        theme: {
          type: "string",
          enum: [...BEATDECK_THEMES],
          description: "Optional BeatDeck visual theme: slate-pro, ivory-studio, obsidian-mono, or vermilion-press.",
        },
        resolution: {
          type: "string",
          enum: [...BEATDECK_RESOLUTIONS],
          description: "Output resolution tier: 720p, 1080p (default), or 4k.",
        },
        fps: {
          type: "number",
          minimum: 10,
          maximum: 60,
          description: "Target render frame rate between 10 and 60 (default: 30).",
        },
        bpm: {
          type: "number",
          minimum: 60,
          maximum: 200,
          description: "Optional BPM override (60-200). Automatically derived deterministically from speech pace when omitted.",
        },
        title: {
          type: "string",
          description: "Optional recipe title override.",
        },
        maxScenes: {
          type: "number",
          minimum: 1,
          maximum: 32,
          description: "Maximum BeatDeck scenes to generate (1-32, default: 12).",
        },
        maxWordsPerScene: {
          type: "number",
          minimum: 2,
          maximum: 8,
          description: "Maximum word-card pills per scene (2-8, default: 8).",
        },
        speakerNames: {
          type: "array",
          items: { type: "string" },
          description: "Optional speaker display labels indexed by speaker id.",
        },
      },
      required: [],
    },
  },
  {
    name: "sync_multicam_angles",
    description:
      "Synchronize 2–6 multi-cam video or audio tracks locally using Radix-2 FFT + GCC-PHAT (Generalized Cross-Correlation with Phase Transform) on mono 8kHz float32 PCM. Returns signed millisecond offsets, lagSamples, confidence (0..1), peakToMeanRatio, and per-angle audio RMS curves without modifying any files.",
    annotations: {
      title: "Sync Multi-Cam Angles (GCC-PHAT)",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        angles: {
          type: "array",
          minItems: 2,
          description:
            "2–6 camera/audio angle entries. Each entry accepts either a local filePath (extracted via FFmpeg) or inline pcmSamples/pcmBase64 (float32le) for pure-memory testing.",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "Unique camera ID (e.g. CAM_A, CAM_B, WIDE)." },
              label: { type: "string", description: "Optional display label." },
              role: { type: "string", enum: ["speaker", "wide", "reaction", "screen"] },
              speakerId: { type: "string", description: "Optional bound speaker ID (e.g. SPK_01, SPK_02)." },
              filePath: { type: "string", description: "Local path to video/audio file." },
              mediaFile: { type: "string", description: "Optional portable filename override." },
              pcmSamples: {
                type: "array",
                items: { type: "number" },
                description: "Optional inline mono float32 PCM samples (for zero-disk sync).",
              },
              pcmBase64: {
                type: "string",
                description: "Optional base64-encoded little-endian float32 PCM buffer.",
              },
              durationMs: { type: "number", minimum: 0 },
            },
            required: ["id"],
          },
        },
        referenceAngleId: {
          type: "string",
          description: "Optional reference angle ID (defaults to the first angle).",
        },
        sampleRate: {
          type: "number",
          minimum: 1000,
          maximum: 48000,
          description: "Analysis PCM sample rate in Hz (default 8000).",
        },
        maxLagSec: {
          type: "number",
          minimum: 0.1,
          maximum: 120,
          description: "Maximum search lag radius in seconds (default 15).",
        },
        maxAnalysisSec: {
          type: "number",
          minimum: 1,
          maximum: 300,
          description: "Maximum audio window analyzed per track in seconds (default 45).",
        },
        minConfidence: {
          type: "number",
          minimum: 0,
          maximum: 1,
          description: "Minimum confidence threshold to report locked: true (default 0.45).",
        },
      },
      required: ["angles"],
    },
  },
  {
    name: "plan_multicam_director_cut",
    description:
      "Run the deterministic Active-Speaker Auto-Director over synchronized multi-cam angles and speaker-labeled transcript segments (or per-angle audio RMS curves). Applies J-cut pre-roll, crosstalk-to-WIDE switching, anti-whiplash minShotMs lock, and maxContinuousShotMs pacing cutaways; optionally compiles Descript-style text deletion ripple edits and audio crossfade splices.",
    annotations: {
      title: "Plan Multi-Cam Auto-Director Cut",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        angles: {
          type: "array",
          minItems: 2,
          description: "Synchronized camera angle definitions (e.g. CAM_A -> SPK_01, CAM_B -> SPK_02, WIDE).",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              label: { type: "string" },
              role: { type: "string", enum: ["speaker", "wide", "reaction", "screen"] },
              speakerId: { type: "string" },
              mediaFile: { type: "string" },
              filePath: { type: "string" },
              offsetMs: { type: "number" },
              confidence: { type: "number", minimum: 0, maximum: 1 },
              durationMs: { type: "number", minimum: 0 },
              rmsEnergy: { type: "array", items: { type: "number" } },
              rmsHopMs: { type: "number", minimum: 10, maximum: 1000 },
            },
            required: ["id", "role"],
          },
        },
        transcriptSegments: {
          type: "array",
          description: "Speaker-labeled transcript turns ({ startMs, endMs, speakerId, text }).",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              startMs: { type: "number", minimum: 0 },
              endMs: { type: "number", minimum: 0 },
              speakerId: { type: "string" },
              text: { type: "string" },
              secondaryText: { type: "string" },
            },
            required: ["startMs", "endMs", "speakerId"],
          },
        },
        transcript: {
          type: "object",
          description: "Optional HotClip Transcript JSON object (alternative to transcriptSegments).",
        },
        transcriptPath: {
          type: "string",
          description: "Optional local path to a HotClip transcript.json file.",
        },
        transcriptWords: {
          type: "array",
          description: "Optional word-timed tokens for immediate text-driven ripple compilation.",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              text: { type: "string" },
              startMs: { type: "number", minimum: 0 },
              endMs: { type: "number", minimum: 0 },
              speakerId: { type: "string" },
              isFiller: { type: "boolean" },
              excluded: { type: "boolean" },
              secondaryText: { type: "string" },
            },
            required: ["id", "text", "startMs", "endMs"],
          },
        },
        deletedWordIds: {
          type: "array",
          items: { type: "string" },
          description: "Word IDs struck through in the transcript to ripple-delete across all camera tracks.",
        },
        autoCutFillers: {
          type: "boolean",
          description: "Automatically cut EN/ZH filler words (um, uh, like, 嗯, 啊, 那个) when compiling ripple edit.",
        },
        preRollMs: { type: "number", minimum: 0, maximum: 1000, description: "J-cut lead-in in ms (default 120)." },
        minShotMs: { type: "number", minimum: 250, maximum: 15000, description: "Anti-whiplash lock in ms (default 2200)." },
        maxContinuousShotMs: { type: "number", minimum: 2000, maximum: 60000, description: "Max close-up hold before cutaway in ms (default 14000)." },
        cutawayDurationMs: { type: "number", minimum: 500, maximum: 15000, description: "Pacing cutaway duration in ms (default 2800)." },
        crosstalkWindowMs: { type: "number", minimum: 100, maximum: 5000, description: "Minimum overlap duration for crosstalk_wide in ms (default 350)." },
        crosstalkToWide: { type: "boolean", description: "Switch to WIDE on overlapping speech (default true)." },
        openingWideMs: { type: "number", minimum: 0, maximum: 15000, description: "Establishing WIDE opening duration in ms (default 2400; 0 disables)." },
        crossfadeMs: { type: "number", minimum: 0, maximum: 250, description: "Audio splice micro-crossfade in ms (default 25)." },
        totalDurationMs: { type: "number", minimum: 500 },
      },
      required: ["angles"],
    },
  },
  {
    name: "export_multicam_timeline",
    description:
      "Compile and export a portable, non-destructive multi-cam timeline bundle (cutbridge.timeline-patch.v1 JSON, cutstudio.project.v1 JSON, and FFmpeg switched filter_complex spec) preserving all synchronized camera tracks (V1/V2/V3 + master audio A1), audio crossfade splices, and re-timed bilingual captions with zero host absolute paths leaked.",
    annotations: {
      title: "Export Multi-Cam Timeline Bundle",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        compiledEdit: {
          type: "object",
          description: "Pre-compiled hotclip.multicam-edit.v1 object (from plan_multicam_director_cut).",
        },
        directorPlan: {
          type: "object",
          description: "Optional hotclip.multicam-director.v1 plan (compiled on the fly if compiledEdit is omitted).",
        },
        transcriptWords: {
          type: "array",
          description: "Optional timed words used when compiling from directorPlan.",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              text: { type: "string" },
              startMs: { type: "number", minimum: 0 },
              endMs: { type: "number", minimum: 0 },
              speakerId: { type: "string" },
              isFiller: { type: "boolean" },
              excluded: { type: "boolean" },
              secondaryText: { type: "string" },
            },
            required: ["id", "text", "startMs", "endMs"],
          },
        },
        deletedWordIds: { type: "array", items: { type: "string" } },
        autoCutFillers: { type: "boolean" },
        secondaryCues: {
          type: "array",
          items: {
            type: "object",
            properties: {
              startMs: { type: "number", minimum: 0 },
              endMs: { type: "number", minimum: 0 },
              text: { type: "string" },
            },
            required: ["startMs", "endMs", "text"],
          },
        },
        formats: {
          type: "array",
          items: { type: "string", enum: ["cutbridge", "cutstudio", "ffmpeg"] },
          description: "Subset of export payloads to include (default: all three).",
        },
        title: { type: "string" },
        titleZh: { type: "string" },
        fps: { type: "number", minimum: 10, maximum: 120 },
        width: { type: "number", minimum: 320, maximum: 7680 },
        height: { type: "number", minimum: 240, maximum: 4320 },
        crossfadeMs: { type: "number", minimum: 0, maximum: 250 },
      },
      required: [],
    },
  },
];

interface SchemaNode {
  type?: string;
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  minItems?: number;
  items?: SchemaNode;
  properties?: Record<string, SchemaNode>;
  required?: string[];
}

function validateValue(name: string, value: unknown, spec: SchemaNode): string | null {
  if (value === undefined) return null;
  if (spec.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return `参数 ${name} 应为 number`;
    if (spec.minimum !== undefined && value < spec.minimum) return `参数 ${name} 不能小于 ${spec.minimum}`;
    if (spec.maximum !== undefined && value > spec.maximum) return `参数 ${name} 不能大于 ${spec.maximum}`;
  } else if (spec.type === "string") {
    if (typeof value !== "string") return `参数 ${name} 应为 string`;
  } else if (spec.type === "boolean") {
    if (typeof value !== "boolean") return `参数 ${name} 应为 boolean`;
  } else if (spec.type === "array") {
    if (!Array.isArray(value)) return `参数 ${name} 应为 array`;
    if (spec.minItems !== undefined && value.length < spec.minItems) {
      return `参数 ${name} 至少需要 ${spec.minItems} 项`;
    }
    if (spec.items) {
      for (let i = 0; i < value.length; i++) {
        const err = validateValue(`${name}[${i}]`, value[i], spec.items);
        if (err) return err;
      }
    }
  } else if (spec.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return `参数 ${name} 应为 object`;
    }
    const obj = value as Record<string, unknown>;
    for (const req of spec.required ?? []) {
      const v = obj[req];
      if (v === undefined || v === null || v === "") return `缺少必填参数 ${name}.${req}`;
    }
    if (spec.properties) {
      for (const [k, v] of Object.entries(obj)) {
        const childSpec = spec.properties[k];
        if (!childSpec) continue;
        const err = validateValue(`${name}.${k}`, v, childSpec);
        if (err) return err;
      }
    }
  }
  if (spec.enum && !spec.enum.includes(value)) return `参数 ${name} 应为 ${spec.enum.join("|")}`;
  return null;
}

/** 参数校验:必填、类型、枚举与嵌套数组/对象项校验。 */
export function validateToolArgs(tool: McpToolDef, args: Record<string, unknown>): string | null {
  const schema = tool.inputSchema as SchemaNode;
  for (const key of schema.required ?? []) {
    const val = args[key];
    if (val === undefined || val === null || val === "") return `缺少必填参数 ${key}`;
  }
  for (const [key, value] of Object.entries(args)) {
    const spec = schema.properties?.[key];
    if (!spec || value === undefined) continue;
    const err = validateValue(key, value, spec);
    if (err) return err;
  }
  if (tool.name === "inspect_recipe" || tool.name === "sanitize_recipe") {
    if (args.recipe !== undefined && args.recipePath !== undefined) return "请只指定一个配方路径";
    const path = args.recipe ?? args.recipePath;
    if (typeof path !== "string" || !path.trim()) return "请指定 recipePath 配方文件";
    if (tool.name === "inspect_recipe" && args.outputPath !== undefined) return "另存配方请用 sanitize_recipe";
  }
  if (tool.name === "clip_video") {
    if (args.subtitleTime !== undefined && !args.captionsOnly) return "subtitleTime 仅用于 captionsOnly";
    if (args.captionsOnly && (!args.clipsPath || !args.subtitlePath || args.referencePath || args.previewRecipe ||
        args.captions === false || args.captionStyle === "none" || args.jumpCut || args.restart || args.engineId ||
        args.localServiceUrl || args.maxClips !== undefined || args.genre || args.genreCustom || args.clipLength)) {
      return "仅校字幕需提供 clipsPath 和 subtitlePath，请移除转写、选段、跳剪或关闭字幕的选项";
    }
    if (!args.previewRecipe && (typeof args.videoPath !== "string" || !args.videoPath.trim())) return "缺少必填参数 videoPath";
    if (args.recipe !== undefined && args.recipePath !== undefined) return "请只指定一个配方路径";
    if (args.previewRecipe && !args.recipe && !args.recipePath) return "请选择 recipe 配方文件";
  }
  if (tool.name === "export_shot_manifest") {
    if (args.manifest === undefined) {
      if (typeof args.videoPath !== "string" || !args.videoPath.trim()) return "缺少必填参数 videoPath";
      if (!Array.isArray(args.clips) || !args.clips.length) return "缺少必填参数 clips";
    } else if (args.outputPath !== undefined || args.clips !== undefined || args.videoPath !== undefined) {
      return "回读清单时只需提供 manifest";
    }
  }
  if (tool.name === "ingest_feedback") {
    const hasFile = typeof args.filePath === "string" && args.filePath.trim().length > 0;
    const hasMetrics = Array.isArray(args.metrics) && args.metrics.length > 0;
    if (!hasFile && !hasMetrics) {
      return "缺少必填参数 filePath 或 metrics（至少提供一个）";
    }
  }
  if (tool.name === "export_review_page") {
    const hasDir = typeof args.clipsDir === "string" && args.clipsDir.trim().length > 0;
    const hasClips = Array.isArray(args.clips) && args.clips.length > 0;
    if (!hasDir && !hasClips) {
      return "缺少必填参数 clipsDir 或 clips（至少提供一个）";
    }
  }
  if (tool.name === "format_bilingual_subtitles") {
    const hasPath = typeof args.primaryPath === "string" && args.primaryPath.trim().length > 0;
    const hasText = typeof args.primaryText === "string" && args.primaryText.trim().length > 0;
    const hasCues = Array.isArray(args.primaryCues) && args.primaryCues.length > 0;
    if (!hasPath && !hasText && !hasCues) {
      return "缺少必填参数 primaryPath、primaryText 或 primaryCues（至少提供一个）";
    }
  }
  if (tool.name === "export_beatdeck_recipe") {
    const hasPath = typeof args.transcriptPath === "string" && args.transcriptPath.trim().length > 0;
    const hasText = typeof args.transcriptText === "string" && args.transcriptText.trim().length > 0;
    const hasObj = typeof args.transcript === "object" && args.transcript !== null && !Array.isArray(args.transcript);
    if (!hasPath && !hasText && !hasObj) {
      return "缺少必填参数 transcriptPath、transcriptText 或 transcript（至少提供一个）";
    }
  }
  if (tool.name === "sync_multicam_angles") {
    if (!Array.isArray(args.angles) || args.angles.length < 2 || args.angles.length > 6) {
      return "参数 angles 需要 2–6 个机位对象";
    }
    for (let i = 0; i < args.angles.length; i++) {
      const a = args.angles[i] as Record<string, unknown>;
      const hasFile = typeof a?.filePath === "string" && a.filePath.trim().length > 0;
      const hasSamples = Array.isArray(a?.pcmSamples) && a.pcmSamples.length > 0;
      const hasB64 = typeof a?.pcmBase64 === "string" && a.pcmBase64.trim().length > 0;
      if (!hasFile && !hasSamples && !hasB64) {
        return `angles[${i}] 需要提供 filePath、pcmSamples 或 pcmBase64`;
      }
    }
  }
  if (tool.name === "plan_multicam_director_cut") {
    if (!Array.isArray(args.angles) || args.angles.length < 2) {
      return "参数 angles 至少需要 2 个机位定义";
    }
  }
  if (tool.name === "export_multicam_timeline") {
    const hasCompiled = typeof args.compiledEdit === "object" && args.compiledEdit !== null && !Array.isArray(args.compiledEdit);
    const hasDirector = typeof args.directorPlan === "object" && args.directorPlan !== null && !Array.isArray(args.directorPlan);
    if (!hasCompiled && !hasDirector) {
      return "缺少必填参数 compiledEdit 或 directorPlan（至少提供一个）";
    }
  }
  return null;
}

function result(id: JsonRpcMessage["id"], payload: unknown): Record<string, unknown> {
  return { jsonrpc: "2.0", id: id ?? null, result: payload };
}

function rpcError(id: JsonRpcMessage["id"], code: number, message: string): Record<string, unknown> {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function toolText(text: string, isError = false): Record<string, unknown> {
  return { content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) };
}

/**
 * 处理一条 JSON-RPC 消息;返回响应对象,通知(无 id 的 notification)返回 null。
 */
export async function handleMcpMessage(
  msg: JsonRpcMessage,
  execute: ToolExecutor,
  serverVersion: string = MCP_SERVER_VERSION
): Promise<Record<string, unknown> | null> {
  const method = msg.method ?? "";
  // 通知不需要响应(initialized / cancelled 等)
  if (msg.id === undefined && method.startsWith("notifications/")) return null;

  switch (method) {
    case "initialize":
      return result(msg.id, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: "hotclip", version: serverVersion },
      });
    case "ping":
      return result(msg.id, {});
    case "tools/list":
      return result(msg.id, { tools: MCP_TOOLS });
    case "tools/call": {
      if (!msg.params || typeof msg.params !== "object" || Array.isArray(msg.params)) {
        return rpcError(msg.id, -32602, "invalid params: expected object with tool name and arguments");
      }
      const rawArgs = msg.params.arguments;
      if (rawArgs !== undefined && (typeof rawArgs !== "object" || rawArgs === null || Array.isArray(rawArgs))) {
        return rpcError(msg.id, -32602, "invalid params: arguments must be an object");
      }
      const name = String(msg.params.name ?? "");
      const args = (rawArgs ?? {}) as Record<string, unknown>;
      const tool = MCP_TOOLS.find((t) => t.name === name);
      if (!tool) return result(msg.id, toolText(`未知工具: ${name}`, true));
      const invalid = validateToolArgs(tool, args);
      if (invalid) return result(msg.id, toolText(invalid, true));
      try {
        return result(msg.id, toolText(await execute(name, args)));
      } catch (e) {
        return result(msg.id, toolText(describeSubtitleImportError(e), true));
      }
    }
    default:
      return rpcError(msg.id, -32601, `method not found: ${method}`);
  }
}
