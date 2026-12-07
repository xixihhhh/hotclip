/**
 * Cross-Repo Unified `shot-manifest.json` Exporter: converts HotClip highlights
 * (continuous or multi-piece jump-cut clips with optional subtitles) into the
 * portable v1.0 unified shot manifest consumed by downstream video/editing tools.
 */
import { mkdir, writeFile } from "fs/promises";
import { dirname } from "path";
import { withAtomicOutput } from "./atomic-output";

export interface ShotManifestClipInput {
  id: string;
  title?: string;
  sourceUri: string;
  sourceInSec: number;
  sourceOutSec: number;
  segments?: Array<{ startSec: number; endSec: number }>;
  score?: number;
  hook?: string;
  reason?: string;
  subtitles?: Array<{ startSec: number; endSec: number; text: string }>;
}

export interface UnifiedShotManifest {
  schema_version: "1.0";
  source_tool: "hotclip";
  generated_at: string;
  fps: number;
  aspect_ratio: string;
  tracks: Array<{ id: string; type: "video" | "audio" | "subtitle" }>;
  shots: Array<{
    id: string;
    title?: string;
    source_uri: string;
    source_in_s: number;
    source_out_s: number;
    timeline_in_s: number;
    timeline_out_s: number;
    speed: number;
    transition_in: string;
    transition_out: string;
    prompt?: string;
    score?: number;
    hook?: string;
    subtitles?: Array<{ start_s: number; end_s: number; text: string }>;
  }>;
}

function roundSec(value: number): number {
  return Number(Math.max(0, value).toFixed(3));
}

function formatSubtitlesForRange(
  subtitles: ShotManifestClipInput["subtitles"],
  rangeStart: number,
  rangeEnd: number,
  filterByOverlap: boolean
): Array<{ start_s: number; end_s: number; text: string }> | undefined {
  if (!subtitles || subtitles.length === 0) return undefined;
  const valid = subtitles.filter(
    (s) =>
      Number.isFinite(s.startSec) &&
      Number.isFinite(s.endSec) &&
      s.endSec > s.startSec &&
      typeof s.text === "string" &&
      s.text.trim().length > 0
  );
  if (valid.length === 0) return undefined;

  if (!filterByOverlap) {
    return valid.map((s) => ({
      start_s: roundSec(s.startSec),
      end_s: roundSec(s.endSec),
      text: s.text.trim(),
    }));
  }

  const sliced = valid
    .map((s) => {
      const start = Math.max(rangeStart, s.startSec);
      const end = Math.min(rangeEnd, s.endSec);
      return end > start
        ? { start_s: roundSec(start), end_s: roundSec(end), text: s.text.trim() }
        : null;
    })
    .filter((s): s is { start_s: number; end_s: number; text: string } => s !== null);

  return sliced.length > 0 ? sliced : undefined;
}

/**
 * Build a cross-repo v1.0 `UnifiedShotManifest` from HotClip clip definitions.
 * Multi-segment clips expand into contiguous sequential shots on the output timeline.
 */
export function buildHotClipShotManifest(
  clips: ShotManifestClipInput[],
  opts?: { fps?: number; aspectRatio?: string }
): UnifiedShotManifest {
  const fps =
    opts?.fps !== undefined && Number.isFinite(opts.fps) && opts.fps > 0
      ? Number(opts.fps.toFixed(3))
      : 30;
  const aspectRatio = opts?.aspectRatio?.trim() || "9:16";

  const shots: UnifiedShotManifest["shots"] = [];
  let timelineCursor = 0;

  for (const clip of clips) {
    const validSegments = (clip.segments ?? []).filter(
      (seg) => Number.isFinite(seg.startSec) && Number.isFinite(seg.endSec) && seg.endSec > seg.startSec
    );

    const ranges: Array<{ id: string; startSec: number; endSec: number; multi: boolean }> =
      validSegments.length > 0
        ? validSegments.map((seg, idx) => ({
            id: validSegments.length === 1 ? clip.id : `${clip.id}_seg_${idx + 1}`,
            startSec: Math.max(0, seg.startSec),
            endSec: Math.max(0, seg.endSec),
            multi: validSegments.length > 1,
          }))
        : Number.isFinite(clip.sourceInSec) &&
            Number.isFinite(clip.sourceOutSec) &&
            clip.sourceOutSec > clip.sourceInSec
          ? [
              {
                id: clip.id,
                startSec: Math.max(0, clip.sourceInSec),
                endSec: Math.max(0, clip.sourceOutSec),
                multi: false,
              },
            ]
          : [];

    for (const range of ranges) {
      const duration = range.endSec - range.startSec;
      const timelineIn = roundSec(timelineCursor);
      timelineCursor += duration;
      const timelineOut = roundSec(timelineCursor);

      const subtitles = formatSubtitlesForRange(
        clip.subtitles,
        range.startSec,
        range.endSec,
        range.multi
      );

      shots.push({
        id: range.id,
        ...(clip.title !== undefined ? { title: clip.title } : {}),
        source_uri: clip.sourceUri,
        source_in_s: roundSec(range.startSec),
        source_out_s: roundSec(range.endSec),
        timeline_in_s: timelineIn,
        timeline_out_s: timelineOut,
        speed: 1,
        transition_in: "cut",
        transition_out: "cut",
        ...(clip.reason !== undefined ? { prompt: clip.reason } : {}),
        ...(clip.score !== undefined && Number.isFinite(clip.score) ? { score: clip.score } : {}),
        ...(clip.hook !== undefined ? { hook: clip.hook } : {}),
        ...(subtitles ? { subtitles } : {}),
      });
    }
  }

  return {
    schema_version: "1.0",
    source_tool: "hotclip",
    generated_at: new Date().toISOString(),
    fps,
    aspect_ratio: aspectRatio,
    tracks: [
      { id: "v1", type: "video" },
      { id: "a1", type: "audio" },
      { id: "s1", type: "subtitle" },
    ],
    shots,
  };
}

/** Atomically serialize and write a `shot-manifest.json` file to disk. */
export async function writeHotClipShotManifest(
  outPath: string,
  clips: ShotManifestClipInput[],
  opts?: { fps?: number; aspectRatio?: string }
): Promise<UnifiedShotManifest> {
  const manifest = buildHotClipShotManifest(clips, opts);
  await mkdir(dirname(outPath), { recursive: true });
  return withAtomicOutput(outPath, async (temporaryPath) => {
    await writeFile(temporaryPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    return manifest;
  });
}
