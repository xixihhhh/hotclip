/**
 * Cross-Repo Unified `shot-manifest.json` Exporter & Parser (v1.0):
 * converts HotClip highlights (continuous or multi-piece jump-cut clips with
 * optional subtitles) into the portable v1.0 unified shot manifest consumed by
 * downstream video/editing tools (Dramake, ClipForge, etc.).
 *
 * Contract invariants:
 * - `tracks[]` emits canonical `{ id, kind: "video" | "audio" | "subtitle" | "overlay", ... }`
 *   (no legacy `type` / `track_type` / `track_id` fields on output).
 * - Parser stays backward-compatible with `kind ?? type ?? track_type` and `id ?? track_id`.
 * - `shots[]` holds primary visual shots only.
 */
import { mkdir, writeFile } from "fs/promises";
import { dirname } from "path";
import { withAtomicOutput } from "./atomic-output";

export type ShotManifestTrackKind = "video" | "audio" | "subtitle" | "overlay";

const VALID_TRACK_KINDS = new Set<ShotManifestTrackKind>(["video", "audio", "subtitle", "overlay"]);

export interface UnifiedShotManifestTrack {
  id: string;
  kind: ShotManifestTrackKind;
  label?: string;
}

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
  /** Absolute source-media times. The exported cues use the final timeline clock. */
  subtitles?: Array<{ startSec: number; endSec: number; text: string; dialogue_id?: string }>;
}

export interface UnifiedShotManifestShot {
  id: string;
  title?: string;
  media_kind?: "image" | "video";
  track_id?: string;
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
  subtitles?: Array<{ start_s: number; end_s: number; text: string; dialogue_id?: string }>;
}

export interface UnifiedShotManifest {
  schema_version: "1.0";
  source_tool: "hotclip" | string;
  generated_at: string;
  fps: number;
  aspect_ratio: string;
  tracks: UnifiedShotManifestTrack[];
  extensions?: Record<string, unknown>;
  /** Primary visual shots only (never audio-only, subtitle-only, or overlay items). */
  shots: UnifiedShotManifestShot[];
}

export interface ShotManifestOptions {
  fps?: number;
  aspectRatio?: string;
  tracks?: UnifiedShotManifestTrack[];
  extensions?: Record<string, unknown>;
}

function frameRate(raw: unknown): number {
  const rational = typeof raw === "string" && raw.match(/^(\d+)\/(\d+)$/);
  const fps = rational ? Number(rational[1]) / Number(rational[2]) : Number(raw);
  return Number.isFinite(fps) && fps > 0 ? fps : 30;
}

function dialogueId(value: unknown) {
  return typeof value === "string" && value.trim() ? { dialogue_id: value } : {};
}

function extensions(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? { extensions: value as Record<string, unknown> } : {};
}

function roundSec(value: number): number {
  return Number(Math.max(0, value).toFixed(9));
}

const STILL_KINDS = new Set(["image", "still", "photo"]);

function trackKind(raw: unknown): ShotManifestTrackKind | undefined {
  if (typeof raw !== "string") return undefined;
  const kind = raw.trim().toLowerCase();
  if (VALID_TRACK_KINDS.has(kind as ShotManifestTrackKind)) return kind as ShotManifestTrackKind;
  if (kind === "visual" || STILL_KINDS.has(kind)) return "video";
  if (["voiceover", "music", "bgm", "dialogue", "narration", "sfx", "foley"].includes(kind)) return "audio";
  if (["subtitles", "caption", "captions", "text"].includes(kind)) return "subtitle";
  if (["overlays", "sticker", "graphics"].includes(kind)) return "overlay";
  return undefined;
}

/**
 * Normalize one track entry from canonical v1.0 (`{ id, kind }`) or legacy
 * cross-repo schemas (`type` / `track_type`, `track_id`). Pure function.
 */
export function normalizeShotManifestTrack(raw: unknown): UnifiedShotManifestTrack | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawId = obj.id ?? obj.track_id ?? obj.trackId;
  const kind = trackKind(obj.kind ?? obj.type ?? obj.track_type ?? obj.track_kind);
  const id = typeof rawId === "string" ? rawId.trim() : "";
  if (!id || !kind) return null;
  const label = typeof obj.label === "string" && obj.label.trim() ? obj.label.trim() : undefined;
  return {
    id,
    kind,
    ...(label ? { label } : {}),
  };
}

/**
 * Parse and normalize a v1.0 `shot-manifest.json` payload (JSON string or object).
 * - Accepts canonical `tracks[].id` / `tracks[].kind` as well as legacy `track_id` / `type` / `track_type`.
 * - Retains only primary visual shots in `shots[]` (filters out non-visual audio/subtitle/overlay items).
 */
export function parseUnifiedShotManifest(input: unknown): UnifiedShotManifest {
  const data = typeof input === "string" ? (JSON.parse(input) as unknown) : input;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("shot-manifest must be a JSON object");
  }
  const obj = data as Record<string, unknown>;
  const version = String(obj.schema_version ?? "1.0");
  if (version !== "1.0") {
    throw new Error(`Unsupported shot-manifest schema_version: ${version}`);
  }
  const sourceTool = typeof obj.source_tool === "string" && obj.source_tool.trim()
    ? obj.source_tool.trim()
    : "hotclip";
  const generatedAt = typeof obj.generated_at === "string" && obj.generated_at.trim()
    ? obj.generated_at.trim()
    : new Date().toISOString();
  const fps = frameRate(obj.fps);
  const aspectRatio = typeof obj.aspect_ratio === "string" && obj.aspect_ratio.trim()
    ? obj.aspect_ratio.trim()
    : "9:16";

  const rawTracks = Array.isArray(obj.tracks) ? obj.tracks : [];
  const tracks = rawTracks
    .map(normalizeShotManifestTrack)
    .filter((t): t is UnifiedShotManifestTrack => t !== null);

  if (tracks.length === 0) {
    tracks.push({ id: "v1", kind: "video" }, { id: "a1", kind: "audio" }, { id: "s1", kind: "subtitle" });
  }
  const nonVisualTrackIds = new Set(tracks.filter((track) => track.kind !== "video").map((track) => track.id));

  const rawShots = Array.isArray(obj.shots) ? obj.shots : [];
  const shots: UnifiedShotManifestShot[] = [];
  for (const item of rawShots) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const s = item as Record<string, unknown>;
    // Both the referenced track and the item's own declarations must be visual.
    // An image on an overlay track, for example, must not become a primary cut.
    const refs = [s.track_id, s.trackId, s.track].filter((v): v is string => typeof v === "string" && !!v.trim());
    if (refs.some((ref) => nonVisualTrackIds.has(ref.trim()))) continue;
    const declarations = [s.kind, s.track_kind, s.track_type, s.type, s.media_kind, s.mediaKind, s.media_type]
      .filter((v) => v !== null && v !== undefined && v !== "");
    if (declarations.some((value) => trackKind(value) !== "video")) continue;
    const still = declarations.some((value) => typeof value === "string" && STILL_KINDS.has(value.trim().toLowerCase()));

    const id = typeof s.id === "string" ? s.id.trim() : "";
    const sourceUri = typeof s.source_uri === "string" ? s.source_uri.trim() : "";
    const sourceIn = Number(s.source_in_s);
    const sourceOut = Number(s.source_out_s);
    const timelineIn = Number(s.timeline_in_s);
    const timelineOut = Number(s.timeline_out_s);
    if (
      !id ||
      !sourceUri ||
      !Number.isFinite(sourceIn) ||
      !Number.isFinite(sourceOut) ||
      (still ? sourceOut < sourceIn : sourceOut <= sourceIn) ||
      !Number.isFinite(timelineIn) ||
      !Number.isFinite(timelineOut) ||
      timelineOut <= timelineIn
    ) {
      continue;
    }
    const speedRaw = Number(s.speed);
    const speed = Number.isFinite(speedRaw) && speedRaw > 0 ? speedRaw : 1;
    const subtitles = Array.isArray(s.subtitles)
      ? s.subtitles
          .filter((sub): sub is Record<string, unknown> => Boolean(sub && typeof sub === "object"))
          .map((sub) => {
            const start = Number(sub.start_s);
            const end = Number(sub.end_s);
            const text = typeof sub.text === "string" ? sub.text.trim() : "";
            return Number.isFinite(start) && Number.isFinite(end) && end > start && text
              ? { start_s: Math.max(0, start), end_s: Math.max(0, end), text, ...dialogueId(sub.dialogue_id) }
              : null;
          })
          .filter((sub): sub is { start_s: number; end_s: number; text: string } => sub !== null)
      : undefined;

    shots.push({
      id,
      ...(refs[0] ? { track_id: refs[0].trim() } : {}),
      ...(still ? { media_kind: "image" as const } : s.media_kind === "video" ? { media_kind: "video" as const } : {}),
      ...(typeof s.title === "string" ? { title: s.title } : {}),
      source_uri: sourceUri,
      source_in_s: Math.max(0, sourceIn),
      source_out_s: Math.max(0, sourceOut),
      timeline_in_s: Math.max(0, timelineIn),
      timeline_out_s: Math.max(0, timelineOut),
      speed,
      transition_in: typeof s.transition_in === "string" && s.transition_in.trim() ? s.transition_in.trim() : "cut",
      transition_out: typeof s.transition_out === "string" && s.transition_out.trim() ? s.transition_out.trim() : "cut",
      ...(typeof s.prompt === "string" ? { prompt: s.prompt } : {}),
      ...(typeof s.score === "number" && Number.isFinite(s.score) ? { score: s.score } : {}),
      ...(typeof s.hook === "string" ? { hook: s.hook } : {}),
      ...(subtitles && subtitles.length > 0 ? { subtitles } : {}),
    });
  }

  return {
    schema_version: "1.0",
    source_tool: sourceTool,
    ...extensions(obj.extensions),
    generated_at: generatedAt,
    fps,
    aspect_ratio: aspectRatio,
    tracks,
    shots,
  };
}

function formatSubtitlesForRange(
  subtitles: ShotManifestClipInput["subtitles"],
  rangeStart: number,
  rangeEnd: number,
  timelineStart: number
): UnifiedShotManifestShot["subtitles"] {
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

  // Clip in source time, then translate each kept span exactly once. Adjacent
  // segments share a half-open boundary so a cue never leaks into a cut.
  const sliced = valid.flatMap((s) => {
    const start = Math.max(rangeStart, s.startSec);
    const end = Math.min(rangeEnd, s.endSec);
    if (end <= start) return [];
    const start_s = roundSec(timelineStart + (start - rangeStart));
    const end_s = roundSec(timelineStart + (end - rangeStart));
    // Retain high precision on real cues while skipping sub-millisecond slivers.
    return Math.round(end_s * 1000) > Math.round(start_s * 1000)
      ? [{ start_s, end_s, text: s.text.trim(), ...dialogueId(s.dialogue_id) }] : [];
  });

  return sliced.length > 0 ? sliced : undefined;
}

/**
 * Build a cross-repo v1.0 `UnifiedShotManifest` from HotClip clip definitions.
 * Multi-segment clips expand into contiguous sequential primary visual shots on the output timeline.
 */
export function buildHotClipShotManifest(
  clips: ShotManifestClipInput[],
  opts?: ShotManifestOptions
): UnifiedShotManifest {
  const fps = frameRate(opts?.fps);
  const aspectRatio = opts?.aspectRatio?.trim() || "9:16";

  const shots: UnifiedShotManifest["shots"] = [];
  let timelineCursor = 0;

  for (const clip of clips) {
    const validSegments = (clip.segments ?? []).filter(
      (seg) => Number.isFinite(seg.startSec) && Number.isFinite(seg.endSec) && seg.endSec > seg.startSec
    );

    const ranges: Array<{ id: string; startSec: number; endSec: number }> =
      validSegments.length > 0
        ? validSegments.map((seg, idx) => ({
            id: validSegments.length === 1 ? clip.id : `${clip.id}_seg_${idx + 1}`,
            startSec: Math.max(0, seg.startSec),
            endSec: Math.max(0, seg.endSec),
          }))
        : Number.isFinite(clip.sourceInSec) &&
            Number.isFinite(clip.sourceOutSec) &&
            clip.sourceOutSec > clip.sourceInSec
          ? [
              {
                id: clip.id,
                startSec: Math.max(0, clip.sourceInSec),
                endSec: Math.max(0, clip.sourceOutSec),
              },
            ]
          : [];

    for (const range of ranges) {
      const duration = range.endSec - range.startSec;
      if (duration <= 0) continue;
      const timelineStart = timelineCursor;
      const timelineIn = roundSec(timelineStart);
      timelineCursor += duration;
      const timelineOut = roundSec(timelineCursor);

      const subtitles = formatSubtitlesForRange(
        clip.subtitles,
        range.startSec,
        range.endSec,
        timelineStart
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

  const normalizedCustomTracks = (opts?.tracks ?? [])
    .map(normalizeShotManifestTrack)
    .filter((t): t is UnifiedShotManifestTrack => t !== null);

  return {
    schema_version: "1.0",
    source_tool: "hotclip",
    ...extensions(opts?.extensions),
    generated_at: new Date().toISOString(),
    fps,
    aspect_ratio: aspectRatio,
    tracks:
      normalizedCustomTracks.length > 0
        ? normalizedCustomTracks
        : [
            { id: "v1", kind: "video" },
            { id: "a1", kind: "audio" },
            { id: "s1", kind: "subtitle" },
          ],
    shots,
  };
}

/** Atomically serialize and write a `shot-manifest.json` file to disk. */
export async function writeHotClipShotManifest(
  outPath: string,
  clips: ShotManifestClipInput[],
  opts?: ShotManifestOptions
): Promise<UnifiedShotManifest> {
  const manifest = buildHotClipShotManifest(clips, opts);
  await mkdir(dirname(outPath), { recursive: true });
  return withAtomicOutput(outPath, async (temporaryPath) => {
    await writeFile(temporaryPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    return manifest;
  });
}
