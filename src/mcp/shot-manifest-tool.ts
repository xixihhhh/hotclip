/**
 * MCP adapter for HotClip's unified cross-repo `shot-manifest.json` (v1.0) exporter.
 * Delegates serialization and atomic writing directly to `../core/shot-manifest`.
 */
import { resolve } from "path";
import {
  buildHotClipShotManifest,
  normalizeShotManifestTrack,
  parseUnifiedShotManifest,
  writeHotClipShotManifest,
  type ShotManifestClipInput,
  type ShotManifestTrackKind,
  type UnifiedShotManifest,
  type UnifiedShotManifestTrack,
} from "../core/shot-manifest";

export {
  buildHotClipShotManifest,
  normalizeShotManifestTrack,
  parseUnifiedShotManifest,
  writeHotClipShotManifest,
};
export type {
  ShotManifestClipInput,
  ShotManifestTrackKind,
  UnifiedShotManifest,
  UnifiedShotManifestTrack,
};

export const SHOT_MANIFEST_SCHEMA_VERSION = "1.0" as const;

export interface McpShotSubtitleInput {
  dialogue_id?: string;
  startSec: number;
  endSec: number;
  text: string;
}

export interface McpShotSegmentInput {
  startSec: number;
  endSec: number;
}

export interface McpShotClipInput {
  id?: string;
  title?: string;
  hook?: string;
  score?: number;
  reason?: string;
  startSec?: number;
  endSec?: number;
  segments?: McpShotSegmentInput[];
  subtitles?: McpShotSubtitleInput[];
}

/** Validate and normalize MCP tool clip arguments into core `ShotManifestClipInput[]`. */
export function normalizeMcpShotClips(sourceMedia: string, clips: McpShotClipInput[]): ShotManifestClipInput[] {
  const sourceUri = resolve(sourceMedia.trim());
  if (!sourceMedia.trim()) throw new Error("videoPath is required");
  if (!Array.isArray(clips) || clips.length === 0) {
    throw new Error("clips must be a non-empty array");
  }

  return clips.map((clip, i) => {
    const id =
      typeof clip.id === "string" && clip.id.trim()
        ? clip.id.trim()
        : `clip-${String(i + 1).padStart(2, "0")}`;

    const hasSegments = Array.isArray(clip.segments) && clip.segments.length > 0;
    if (hasSegments) {
      const segments = clip.segments!.map((seg, segIdx) => {
        if (
          typeof seg?.startSec !== "number" ||
          typeof seg?.endSec !== "number" ||
          !Number.isFinite(seg.startSec) ||
          !Number.isFinite(seg.endSec) ||
          seg.startSec < 0 ||
          seg.endSec <= seg.startSec
        ) {
          throw new Error(
            `clips[${i}].segments[${segIdx}] has invalid time range (startSec=${String(seg?.startSec)}, endSec=${String(seg?.endSec)})`
          );
        }
        return { startSec: seg.startSec, endSec: seg.endSec };
      });
      return {
        id,
        sourceUri,
        sourceInSec: segments[0].startSec,
        sourceOutSec: segments[segments.length - 1].endSec,
        segments,
        ...(typeof clip.title === "string" && clip.title.trim() ? { title: clip.title.trim() } : {}),
        ...(typeof clip.hook === "string" && clip.hook.trim() ? { hook: clip.hook.trim() } : {}),
        ...(typeof clip.score === "number" && Number.isFinite(clip.score) ? { score: clip.score } : {}),
        ...(typeof clip.reason === "string" && clip.reason.trim() ? { reason: clip.reason.trim() } : {}),
        ...(Array.isArray(clip.subtitles) && clip.subtitles.length > 0 ? { subtitles: clip.subtitles } : {}),
      };
    }

    if (
      typeof clip.startSec !== "number" ||
      typeof clip.endSec !== "number" ||
      !Number.isFinite(clip.startSec) ||
      !Number.isFinite(clip.endSec) ||
      clip.startSec < 0 ||
      clip.endSec <= clip.startSec
    ) {
      throw new Error(
        `clips[${i}] must specify valid startSec/endSec or a non-empty segments array`
      );
    }

    return {
      id,
      sourceUri,
      sourceInSec: clip.startSec,
      sourceOutSec: clip.endSec,
      ...(typeof clip.title === "string" && clip.title.trim() ? { title: clip.title.trim() } : {}),
      ...(typeof clip.hook === "string" && clip.hook.trim() ? { hook: clip.hook.trim() } : {}),
      ...(typeof clip.score === "number" && Number.isFinite(clip.score) ? { score: clip.score } : {}),
      ...(typeof clip.reason === "string" && clip.reason.trim() ? { reason: clip.reason.trim() } : {}),
      ...(Array.isArray(clip.subtitles) && clip.subtitles.length > 0 ? { subtitles: clip.subtitles } : {}),
    };
  });
}
