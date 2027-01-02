/**
 * Active-Speaker Auto-Director Engine (`src/shared/multicam-director.ts`).
 *
 * Deterministically converts synchronized multi-cam angle definitions + speaker-labeled
 * transcript segments (or per-angle audio RMS energy curves) into broadcast-paced
 * multi-cam switching decisions:
 *   - J-cut pre-roll lead-in (`preRollMs`, default 120ms) on speaker turns
 *   - Automatic `WIDE` two-shot cut on crosstalk / overlapping speech (`both_speaking`)
 *   - Anti-whiplash lock (`minShotMs`, default 2200ms) suppressing frantic ping-pong cuts
 *   - Pacing cutaway insertion (`maxContinuousShotMs`, default 14000ms) to break long monologues
 *   - Explicit `reason` tag on every emitted cut segment
 */
import type { Transcript } from "./api-types";
import { sanitizePortableMediaFilename, type MultiCamAngleRole } from "./multicam-sync";

export type MultiCamCutReason =
  | "speaker_turn"
  | "crosstalk_wide"
  | "pacing_cutaway"
  | "anti_whiplash_hold"
  | "opening_wide";

export interface MultiCamAngleDefinition {
  id: string;
  label?: string;
  role: MultiCamAngleRole;
  /** Bound speaker ID (e.g. "SPK_01", "SPK_02", or "0"/"1"). */
  speakerId?: string;
  /** Optional local path (only used by local FFmpeg renderer; never leaked in portable bundles). */
  filePath?: string;
  /** Sanitized portable filename (e.g. "cam-a.mp4"). */
  mediaFile?: string;
  /** Sync offset relative to reference angle in ms (`t_angle = t_master + offsetMs`). */
  offsetMs?: number;
  /** Sync confidence from GCC-PHAT in [0, 1]. */
  confidence?: number;
  /** Track duration in ms. */
  durationMs?: number;
  /** Optional per-frame RMS energy curve in dBFS for audio-driven switching. */
  rmsEnergy?: number[];
  /** Hop size of `rmsEnergy` in ms (default 100). */
  rmsHopMs?: number;
}

export interface MultiCamSpeakerSegment {
  id?: string | number;
  startMs: number;
  endMs: number;
  speakerId: string;
  text?: string;
  secondaryText?: string;
}

export interface MultiCamDirectorOptions {
  /** J-cut lead-in before incoming speaker's speech onset (default 120ms). */
  preRollMs?: number;
  /** Minimum shot hold duration to prevent whiplash switching (default 2200ms). */
  minShotMs?: number;
  /** Maximum continuous close-up duration before inserting a cutaway (default 14000ms). */
  maxContinuousShotMs?: number;
  /** Duration of inserted pacing cutaway shots (default 2800ms). */
  cutawayDurationMs?: number;
  /** Minimum overlapping speech duration to trigger `crosstalk_wide` (default 350ms). */
  crosstalkWindowMs?: number;
  /** Cut to WIDE angle when crosstalk (`both_speaking`) is detected (default true). */
  crosstalkToWide?: boolean;
  /** Establishing opening WIDE shot duration in ms when a WIDE angle exists (default 2400ms; 0 disables). */
  openingWideMs?: number;
  /** Audio RMS threshold in dBFS for energy-driven switching fallback (default -34). */
  energyThresholdDb?: number;
  /** Margin in dB required for a single speaker to dominate over another in RMS mode (default 4). */
  energyDominanceDb?: number;
  /** Optional explicit total master timeline duration in ms. */
  totalDurationMs?: number;
}

export interface MultiCamCutSegment {
  id: string;
  index: number;
  angleId: string;
  angleLabel: string;
  speakerId: string | null;
  timelineInMs: number;
  timelineOutMs: number;
  durationMs: number;
  sourceInMs: number;
  sourceOutMs: number;
  reason: MultiCamCutReason;
  /** Number of rapid interjections suppressed while this shot held via anti-whiplash. */
  suppressedSwitches?: number;
  /** Whether overlapping speakers were active during this shot. */
  bothSpeaking?: boolean;
}

export interface MultiCamDirectorStats {
  shotCount: number;
  avgShotMs: number;
  crosstalkCuts: number;
  pacingCutaways: number;
  antiWhiplashHolds: number;
  openingWideIncluded: boolean;
  angleScreenTimeMs: Record<string, number>;
}

export interface MultiCamDirectorPlan {
  schema: "hotclip.multicam-director.v1";
  totalDurationMs: number;
  options: {
    preRollMs: number;
    minShotMs: number;
    maxContinuousShotMs: number;
    cutawayDurationMs: number;
    crosstalkWindowMs: number;
    crosstalkToWide: boolean;
    openingWideMs: number;
  };
  angles: Array<{
    id: string;
    label: string;
    role: MultiCamAngleRole;
    speakerId?: string;
    mediaFile: string;
    filePath?: string;
    offsetMs: number;
    confidence: number;
    durationMs: number;
  }>;
  segments: MultiCamCutSegment[];
  stats: MultiCamDirectorStats;
}

interface ActivityInterval {
  startMs: number;
  endMs: number;
  mode: "single" | "both_speaking" | "silence";
  speakerId: string | null;
  speakers: string[];
}

export const DEFAULT_PRE_ROLL_MS = 120;
export const DEFAULT_MIN_SHOT_MS = 2200;
export const DEFAULT_MAX_CONTINUOUS_SHOT_MS = 14000;
export const DEFAULT_CUTAWAY_DURATION_MS = 2800;
export const DEFAULT_CROSSTALK_WINDOW_MS = 350;
export const DEFAULT_OPENING_WIDE_MS = 2400;

/** Normalize speaker IDs so numeric 0/1 and "SPK_01"/"SPK_02" match reliably. */
export function normalizeSpeakerId(raw: string | number | undefined | null): string {
  if (raw === undefined || raw === null) return "SPK_01";
  const text = String(raw).trim();
  if (!text) return "SPK_01";
  if (/^\d+$/.test(text)) {
    const n = Number(text) + 1;
    return `SPK_${String(n).padStart(2, "0")}`;
  }
  return text.toUpperCase();
}

/** Convert a HotClip `Transcript` into `MultiCamSpeakerSegment[]` with normalized speaker IDs. */
export function transcriptToSpeakerSegments(
  transcript: Transcript,
  speakerMap?: Record<string, string>
): MultiCamSpeakerSegment[] {
  return transcript.segments
    .filter((seg) => !seg.excluded && Number.isFinite(seg.startSec) && Number.isFinite(seg.endSec) && seg.endSec > seg.startSec)
    .map((seg) => {
      const rawKey = seg.speaker !== undefined ? String(seg.speaker) : "0";
      const mapped = speakerMap?.[rawKey] ?? normalizeSpeakerId(seg.speaker ?? 0);
      return {
        id: seg.id,
        startMs: Math.round(seg.startSec * 1000),
        endMs: Math.round(seg.endSec * 1000),
        speakerId: mapped,
        text: seg.text,
      };
    });
}

function buildActivityFromTranscript(
  segments: MultiCamSpeakerSegment[],
  totalDurationMs: number,
  crosstalkWindowMs: number
): ActivityInterval[] {
  const valid = segments
    .map((s) => ({
      startMs: Math.max(0, Math.round(s.startMs)),
      endMs: Math.min(totalDurationMs, Math.round(s.endMs)),
      speakerId: normalizeSpeakerId(s.speakerId),
    }))
    .filter((s) => s.endMs > s.startMs);

  if (valid.length === 0) return [];

  // Sweep line over all segment boundaries to detect exact single-speaker vs both_speaking overlap
  const points = new Set<number>([0, totalDurationMs]);
  for (const seg of valid) {
    points.add(seg.startMs);
    points.add(seg.endMs);
  }
  const sorted = [...points].sort((a, b) => a - b);

  const raw: ActivityInterval[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const startMs = sorted[i];
    const endMs = sorted[i + 1];
    if (endMs <= startMs) continue;
    const mid = (startMs + endMs) / 2;
    const activeSpeakers = [...new Set(valid.filter((s) => s.startMs <= mid && s.endMs >= mid).map((s) => s.speakerId))];
    if (activeSpeakers.length === 0) {
      raw.push({ startMs, endMs, mode: "silence", speakerId: null, speakers: [] });
    } else if (activeSpeakers.length >= 2) {
      raw.push({ startMs, endMs, mode: "both_speaking", speakerId: null, speakers: activeSpeakers });
    } else {
      raw.push({ startMs, endMs, mode: "single", speakerId: activeSpeakers[0], speakers: activeSpeakers });
    }
  }

  // Merge adjacent identical intervals
  const merged: ActivityInterval[] = [];
  for (const iv of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.mode === iv.mode && prev.speakerId === iv.speakerId) {
      prev.endMs = iv.endMs;
    } else {
      merged.push({ ...iv });
    }
  }

  // Demote micro-overlaps shorter than crosstalkWindowMs to the preceding/dominating speaker
  for (let i = 0; i < merged.length; i++) {
    const iv = merged[i];
    if (iv.mode === "both_speaking" && iv.endMs - iv.startMs < crosstalkWindowMs) {
      const prev = merged[i - 1];
      const next = merged[i + 1];
      const fallbackSpeaker = prev?.speakerId ?? next?.speakerId ?? iv.speakers[0] ?? null;
      if (fallbackSpeaker) {
        iv.mode = "single";
        iv.speakerId = fallbackSpeaker;
        iv.speakers = [fallbackSpeaker];
      }
    }
  }

  // Re-merge after demotion
  const coalesced: ActivityInterval[] = [];
  for (const iv of merged) {
    const prev = coalesced[coalesced.length - 1];
    if (prev && prev.mode === iv.mode && prev.speakerId === iv.speakerId) {
      prev.endMs = iv.endMs;
    } else {
      coalesced.push(iv);
    }
  }
  return coalesced;
}

function buildActivityFromRmsCurves(
  angles: Array<{
    id: string;
    role: MultiCamAngleRole;
    speakerId?: string;
    offsetMs: number;
    rmsEnergy: number[];
    rmsHopMs: number;
  }>,
  totalDurationMs: number,
  energyThresholdDb: number,
  energyDominanceDb: number,
  crosstalkWindowMs: number
): ActivityInterval[] {
  const speakerAngles = angles.filter((a) => a.role === "speaker" && a.rmsEnergy.length > 0);
  if (speakerAngles.length === 0 || totalDurationMs <= 0) return [];

  const hopMs = Math.max(20, Math.min(...speakerAngles.map((a) => a.rmsHopMs || 100)));
  const frameCount = Math.ceil(totalDurationMs / hopMs);
  const raw: ActivityInterval[] = [];

  for (let f = 0; f < frameCount; f++) {
    const startMs = f * hopMs;
    const endMs = Math.min(totalDurationMs, startMs + hopMs);
    const active: Array<{ speakerId: string; db: number }> = [];

    for (const angle of speakerAngles) {
      const angleTimeMs = startMs + angle.offsetMs;
      const idx = Math.floor(angleTimeMs / (angle.rmsHopMs || hopMs));
      if (idx < 0 || idx >= angle.rmsEnergy.length) continue;
      const db = angle.rmsEnergy[idx];
      if (db >= energyThresholdDb) {
        active.push({ speakerId: normalizeSpeakerId(angle.speakerId ?? angle.id), db });
      }
    }

    active.sort((a, b) => b.db - a.db);
    let mode: ActivityInterval["mode"] = "silence";
    let speakerId: string | null = null;
    let speakers: string[] = [];

    if (active.length === 1) {
      mode = "single";
      speakerId = active[0].speakerId;
      speakers = [active[0].speakerId];
    } else if (active.length >= 2) {
      const diff = active[0].db - active[1].db;
      if (diff < energyDominanceDb) {
        mode = "both_speaking";
        speakers = active.map((a) => a.speakerId);
      } else {
        mode = "single";
        speakerId = active[0].speakerId;
        speakers = [active[0].speakerId];
      }
    }

    const prev = raw[raw.length - 1];
    if (prev && prev.mode === mode && prev.speakerId === speakerId) {
      prev.endMs = endMs;
    } else {
      raw.push({ startMs, endMs, mode, speakerId, speakers });
    }
  }

  // Filter out micro-crosstalk bursts below crosstalkWindowMs
  for (let i = 0; i < raw.length; i++) {
    const iv = raw[i];
    if (iv.mode === "both_speaking" && iv.endMs - iv.startMs < crosstalkWindowMs) {
      const fallback = raw[i - 1]?.speakerId ?? raw[i + 1]?.speakerId ?? iv.speakers[0] ?? null;
      if (fallback) {
        iv.mode = "single";
        iv.speakerId = fallback;
      }
    }
  }

  const coalesced: ActivityInterval[] = [];
  for (const iv of raw) {
    const prev = coalesced[coalesced.length - 1];
    if (prev && prev.mode === iv.mode && prev.speakerId === iv.speakerId) {
      prev.endMs = iv.endMs;
    } else {
      coalesced.push(iv);
    }
  }
  return coalesced;
}

/**
 * Plan deterministic broadcast-paced multi-cam switching decisions.
 */
export function planMultiCamDirectorCut(
  rawAngles: MultiCamAngleDefinition[],
  transcriptSegments: MultiCamSpeakerSegment[] = [],
  options: MultiCamDirectorOptions = {}
): MultiCamDirectorPlan {
  if (!Array.isArray(rawAngles) || rawAngles.length < 2) {
    throw new Error("Multi-cam Auto-Director requires at least 2 camera angles");
  }

  const preRollMs = Math.max(0, Math.round(options.preRollMs ?? DEFAULT_PRE_ROLL_MS));
  const minShotMs = Math.max(250, Math.round(options.minShotMs ?? DEFAULT_MIN_SHOT_MS));
  const maxContinuousShotMs = Math.max(minShotMs * 2, Math.round(options.maxContinuousShotMs ?? DEFAULT_MAX_CONTINUOUS_SHOT_MS));
  const cutawayDurationMs = Math.max(minShotMs, Math.min(Math.round(options.cutawayDurationMs ?? DEFAULT_CUTAWAY_DURATION_MS), Math.floor(maxContinuousShotMs / 2)));
  const crosstalkWindowMs = Math.max(100, Math.round(options.crosstalkWindowMs ?? DEFAULT_CROSSTALK_WINDOW_MS));
  const crosstalkToWide = options.crosstalkToWide !== false;
  const requestedOpeningWideMs = Math.max(0, Math.round(options.openingWideMs ?? DEFAULT_OPENING_WIDE_MS));

  // Normalize angle definitions
  const angles = rawAngles.map((a, idx) => {
    const speakerId = a.role === "speaker" ? normalizeSpeakerId(a.speakerId ?? idx) : a.speakerId ? normalizeSpeakerId(a.speakerId) : undefined;
    const mediaFile = sanitizePortableMediaFilename(a.mediaFile ?? a.filePath, `${a.id.toLowerCase()}.mp4`);
    return {
      id: a.id,
      label: a.label?.trim() || a.id,
      role: a.role,
      speakerId,
      mediaFile,
      filePath: a.filePath,
      offsetMs: Number((a.offsetMs ?? 0).toFixed(2)),
      confidence: Number((a.confidence ?? 1).toFixed(4)),
      durationMs: Math.max(0, Math.round(a.durationMs ?? 0)),
      rmsEnergy: a.rmsEnergy ?? [],
      rmsHopMs: a.rmsHopMs ?? 100,
    };
  });

  const angleById = new Map(angles.map((a) => [a.id, a]));
  const wideAngle = angles.find((a) => a.role === "wide") ?? null;
  const reactionAngles = angles.filter((a) => a.role === "reaction");
  const speakerAngles = angles.filter((a) => a.role === "speaker");

  const resolveSpeakerAngle = (speakerId: string | null): (typeof angles)[number] => {
    if (speakerId) {
      const normalized = normalizeSpeakerId(speakerId);
      const exact = speakerAngles.find((a) => a.speakerId === normalized);
      if (exact) return exact;
    }
    return speakerAngles[0] ?? angles[0];
  };

  // Determine total master timeline duration
  const maxTranscriptEnd = transcriptSegments.reduce((m, s) => Math.max(m, Math.round(s.endMs)), 0);
  const maxAngleEnd = angles.reduce((m, a) => {
    const end = a.durationMs > 0 ? Math.max(0, Math.round(a.durationMs - a.offsetMs)) : 0;
    return Math.max(m, end);
  }, 0);
  const maxRmsEnd = angles.reduce((m, a) => Math.max(m, a.rmsEnergy.length * a.rmsHopMs), 0);
  const totalDurationMs = Math.max(
    1000,
    Math.round(options.totalDurationMs ?? (maxTranscriptEnd || maxAngleEnd || maxRmsEnd || 10000))
  );

  // Resolve chronological speaker activity (transcript first, RMS fallback)
  const activity =
    transcriptSegments.length > 0
      ? buildActivityFromTranscript(transcriptSegments, totalDurationMs, crosstalkWindowMs)
      : buildActivityFromRmsCurves(
          angles,
          totalDurationMs,
          options.energyThresholdDb ?? -34,
          options.energyDominanceDb ?? 4,
          crosstalkWindowMs
        );

  // Build desired target timeline proposals before anti-whiplash & pacing cutaways
  interface Proposal {
    startMs: number;
    endMs: number;
    angleId: string;
    speakerId: string | null;
    reason: MultiCamCutReason;
    bothSpeaking?: boolean;
  }

  const proposals: Proposal[] = [];
  let lastSpeakerAngle = resolveSpeakerAngle(activity.find((iv) => iv.speakerId)?.speakerId ?? null);

  for (const iv of activity) {
    if (iv.endMs <= iv.startMs) continue;
    if (iv.mode === "both_speaking") {
      const targetAngle = crosstalkToWide && wideAngle ? wideAngle : lastSpeakerAngle;
      proposals.push({
        startMs: iv.startMs,
        endMs: iv.endMs,
        angleId: targetAngle.id,
        speakerId: null,
        reason: crosstalkToWide && wideAngle ? "crosstalk_wide" : "speaker_turn",
        bothSpeaking: true,
      });
    } else if (iv.mode === "single") {
      const targetAngle = resolveSpeakerAngle(iv.speakerId);
      lastSpeakerAngle = targetAngle;
      proposals.push({
        startMs: iv.startMs,
        endMs: iv.endMs,
        angleId: targetAngle.id,
        speakerId: iv.speakerId,
        reason: "speaker_turn",
      });
    } else {
      // Silence inherits the active speaker angle (avoid jarring cuts on natural breath pauses)
      const prev = proposals[proposals.length - 1];
      if (prev) {
        prev.endMs = iv.endMs;
      } else {
        proposals.push({
          startMs: iv.startMs,
          endMs: iv.endMs,
          angleId: (wideAngle ?? lastSpeakerAngle).id,
          speakerId: wideAngle ? null : lastSpeakerAngle.speakerId ?? null,
          reason: wideAngle ? "opening_wide" : "speaker_turn",
        });
      }
    }
  }

  if (proposals.length === 0) {
    const fallbackAngle = wideAngle ?? angles[0];
    proposals.push({
      startMs: 0,
      endMs: totalDurationMs,
      angleId: fallbackAngle.id,
      speakerId: fallbackAngle.speakerId ?? null,
      reason: wideAngle ? "opening_wide" : "speaker_turn",
    });
  }

  // Merge contiguous proposals with same angle & reason
  const mergedProposals: Proposal[] = [];
  for (const p of proposals) {
    const prev = mergedProposals[mergedProposals.length - 1];
    if (prev && prev.angleId === p.angleId && prev.bothSpeaking === p.bothSpeaking) {
      prev.endMs = p.endMs;
    } else {
      mergedProposals.push({ ...p });
    }
  }

  // Apply natural J-cut pre-roll on speaker turns (cut video slightly before incoming speech)
  if (preRollMs > 0) {
    for (let i = 1; i < mergedProposals.length; i++) {
      const prev = mergedProposals[i - 1];
      const curr = mergedProposals[i];
      if (curr.reason === "speaker_turn" && curr.angleId !== prev.angleId) {
        const shift = Math.min(preRollMs, Math.max(0, prev.endMs - prev.startMs - 200));
        if (shift > 0) {
          prev.endMs -= shift;
          curr.startMs -= shift;
        }
      }
    }
  }

  // Optional establishing opening_wide shot when WIDE angle is present
  const openingWideMs =
    wideAngle && requestedOpeningWideMs > 0 && totalDurationMs >= requestedOpeningWideMs + minShotMs
      ? Math.max(minShotMs, requestedOpeningWideMs)
      : 0;

  let working: Proposal[] = [];
  if (openingWideMs > 0 && wideAngle) {
    working.push({
      startMs: 0,
      endMs: openingWideMs,
      angleId: wideAngle.id,
      speakerId: null,
      reason: "opening_wide",
    });
    for (const p of mergedProposals) {
      if (p.endMs <= openingWideMs) continue;
      working.push({
        ...p,
        startMs: Math.max(openingWideMs, p.startMs),
      });
    }
  } else {
    working = mergedProposals;
  }

  // Guardrail 1: Anti-whiplash lock (`minShotMs`)
  // Enforce minimum visual shot hold; when a new turn arrives before `minShotMs`,
  // hold the current angle until `minShotMs` elapses and mark `anti_whiplash_hold`.
  interface WorkingShot {
    startMs: number;
    endMs: number;
    angleId: string;
    speakerId: string | null;
    reason: MultiCamCutReason;
    suppressedSwitches: number;
    bothSpeaking?: boolean;
  }

  const guarded: WorkingShot[] = [];
  for (const prop of working) {
    if (prop.endMs <= prop.startMs) continue;
    const prev = guarded[guarded.length - 1];
    if (!prev) {
      guarded.push({ ...prop, suppressedSwitches: 0 });
      continue;
    }

    if (prev.angleId === prop.angleId) {
      prev.endMs = prop.endMs;
      if (prop.bothSpeaking) prev.bothSpeaking = true;
      continue;
    }

    const elapsed = prop.startMs - prev.startMs;
    if (elapsed < minShotMs) {
      const holdUntilMs = Math.min(prop.endMs, prev.startMs + minShotMs);
      // Extend previous angle to honor the anti-whiplash lock
      prev.endMs = holdUntilMs;
      prev.suppressedSwitches += 1;
      if (prev.reason !== "opening_wide" && prev.reason !== "crosstalk_wide") {
        prev.reason = "anti_whiplash_hold";
      }
      // If the incoming turn still has remaining time after holdUntilMs, cut cleanly at holdUntilMs
      if (prop.endMs > holdUntilMs) {
        const remaining = prop.endMs - holdUntilMs;
        // Avoid leaving a tiny tail sliver shorter than half minShotMs if another turn immediately follows
        if (remaining >= Math.min(400, minShotMs)) {
          guarded.push({
            ...prop,
            startMs: holdUntilMs,
            suppressedSwitches: 0,
          });
        } else {
          prev.endMs = prop.endMs;
          prev.suppressedSwitches += 1;
          if (prev.reason !== "opening_wide" && prev.reason !== "crosstalk_wide") {
            prev.reason = "anti_whiplash_hold";
          }
        }
      }
    } else {
      guarded.push({ ...prop, suppressedSwitches: 0 });
    }
  }

  // Merge any adjacent shots that ended up on the same camera after suppression
  const coalescedGuarded: WorkingShot[] = [];
  for (const shot of guarded) {
    const prev = coalescedGuarded[coalescedGuarded.length - 1];
    if (prev && prev.angleId === shot.angleId) {
      prev.endMs = shot.endMs;
      prev.suppressedSwitches += shot.suppressedSwitches;
      if (shot.reason === "anti_whiplash_hold" && prev.reason === "speaker_turn") {
        prev.reason = "anti_whiplash_hold";
      }
    } else {
      coalescedGuarded.push({ ...shot });
    }
  }

  // Ensure full coverage from 0 to totalDurationMs
  if (coalescedGuarded.length > 0) {
    coalescedGuarded[0].startMs = 0;
    coalescedGuarded[coalescedGuarded.length - 1].endMs = totalDurationMs;
  }

  // Guardrail 2: Max continuous shot (`maxContinuousShotMs`) -> insert `pacing_cutaway`
  const pickCutawayAngle = (currentAngleId: string): (typeof angles)[number] | null => {
    if (wideAngle && wideAngle.id !== currentAngleId) return wideAngle;
    const reaction = reactionAngles.find((a) => a.id !== currentAngleId);
    if (reaction) return reaction;
    const otherSpeaker = speakerAngles.find((a) => a.id !== currentAngleId);
    if (otherSpeaker) return otherSpeaker;
    return angles.find((a) => a.id !== currentAngleId) ?? null;
  };

  const paced: WorkingShot[] = [];
  for (const shot of coalescedGuarded) {
    const dur = shot.endMs - shot.startMs;
    const cutawayAngle = pickCutawayAngle(shot.angleId);
    if (dur <= maxContinuousShotMs || !cutawayAngle) {
      paced.push(shot);
      continue;
    }

    // Split long monologue cleanly so no close-up exceeds maxContinuousShotMs
    let cursor = shot.startMs;
    let chunkIndex = 0;
    while (cursor < shot.endMs) {
      const remaining = shot.endMs - cursor;
      if (remaining <= maxContinuousShotMs) {
        paced.push({
          ...shot,
          startMs: cursor,
          endMs: shot.endMs,
          reason: chunkIndex === 0 ? shot.reason : "speaker_turn",
          suppressedSwitches: chunkIndex === 0 ? shot.suppressedSwitches : 0,
        });
        break;
      }

      // Place cutaway after ~65%..85% of maxContinuousShotMs (never exceeding maxContinuousShotMs)
      const holdSpan = Math.min(maxContinuousShotMs, Math.max(minShotMs, Math.round(maxContinuousShotMs * 0.72)));
      const cutStart = cursor + holdSpan;
      const cutEnd = Math.min(shot.endMs - minShotMs, cutStart + cutawayDurationMs);

      if (cutEnd - cutStart < minShotMs) {
        // Not enough room left for a valid cutaway + return shot
        paced.push({
          ...shot,
          startMs: cursor,
          endMs: shot.endMs,
          reason: chunkIndex === 0 ? shot.reason : "speaker_turn",
          suppressedSwitches: chunkIndex === 0 ? shot.suppressedSwitches : 0,
        });
        break;
      }

      paced.push({
        ...shot,
        startMs: cursor,
        endMs: cutStart,
        reason: chunkIndex === 0 ? shot.reason : "speaker_turn",
        suppressedSwitches: chunkIndex === 0 ? shot.suppressedSwitches : 0,
      });
      paced.push({
        startMs: cutStart,
        endMs: cutEnd,
        angleId: cutawayAngle.id,
        speakerId: cutawayAngle.speakerId ?? null,
        reason: "pacing_cutaway",
        suppressedSwitches: 0,
      });
      cursor = cutEnd;
      chunkIndex++;
    }
  }

  // Project onto synced source timestamps & compute stats
  const angleScreenTimeMs: Record<string, number> = {};
  for (const a of angles) angleScreenTimeMs[a.id] = 0;

  const finalSegments: MultiCamCutSegment[] = paced.map((shot, idx) => {
    const angle = angleById.get(shot.angleId) ?? angles[0];
    const durationMs = Math.max(0, Math.round(shot.endMs - shot.startMs));
    const rawSourceIn = shot.startMs + angle.offsetMs;
    const rawSourceOut = shot.endMs + angle.offsetMs;
    const sourceInMs = Number(Math.max(0, rawSourceIn).toFixed(2));
    const sourceOutMs =
      rawSourceIn >= 0
        ? Number(Math.max(sourceInMs, rawSourceOut).toFixed(2))
        : Number(
            (angle.durationMs > 0 ? Math.min(angle.durationMs, durationMs) : durationMs).toFixed(2)
          );

    angleScreenTimeMs[angle.id] = (angleScreenTimeMs[angle.id] ?? 0) + durationMs;

    return {
      id: `cut-${String(idx + 1).padStart(3, "0")}`,
      index: idx,
      angleId: angle.id,
      angleLabel: angle.label,
      speakerId: shot.speakerId,
      timelineInMs: Math.round(shot.startMs),
      timelineOutMs: Math.round(shot.endMs),
      durationMs,
      sourceInMs,
      sourceOutMs,
      reason: shot.reason,
      ...(shot.suppressedSwitches > 0 ? { suppressedSwitches: shot.suppressedSwitches } : {}),
      ...(shot.bothSpeaking ? { bothSpeaking: true } : {}),
    };
  });

  const shotCount = finalSegments.length;
  const avgShotMs = shotCount > 0 ? Math.round(totalDurationMs / shotCount) : 0;

  return {
    schema: "hotclip.multicam-director.v1",
    totalDurationMs,
    options: {
      preRollMs,
      minShotMs,
      maxContinuousShotMs,
      cutawayDurationMs,
      crosstalkWindowMs,
      crosstalkToWide,
      openingWideMs,
    },
    angles: angles.map(({ rmsEnergy: _rms, rmsHopMs: _hop, ...rest }) => rest),
    segments: finalSegments,
    stats: {
      shotCount,
      avgShotMs,
      crosstalkCuts: finalSegments.filter((s) => s.reason === "crosstalk_wide").length,
      pacingCutaways: finalSegments.filter((s) => s.reason === "pacing_cutaway").length,
      antiWhiplashHolds: finalSegments.filter((s) => s.reason === "anti_whiplash_hold").length,
      openingWideIncluded: finalSegments.some((s) => s.reason === "opening_wide"),
      angleScreenTimeMs,
    },
  };
}
