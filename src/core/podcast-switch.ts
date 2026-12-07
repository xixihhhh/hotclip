/**
 * Multi-Cam Podcast Auto-Switching: converts diarized speaker turns (`S1`/`S2` or
 * numeric speaker ids from `diarize.ts`) into anti-flicker vertical camera segments
 * (`speaker-left` / `speaker-right` / `split-2up` / `wide`) and compiles a valid
 * FFmpeg filtergraph for vertical 9:16 podcast framing.
 */
import type { SpeakerTurn as DiarizeSpeakerTurn } from "./diarize";

export type PodcastSpeakerTurn = Omit<DiarizeSpeakerTurn, "speaker"> & {
  /** Speaker identifier: numeric cluster id (0 -> "S1", 1 -> "S2") or string label ("S1", "S2", ...). */
  speaker: number | string;
};

export type PodcastCameraLayout = "speaker-left" | "speaker-right" | "split-2up" | "wide";

export interface CameraSwitchSegment {
  startSec: number;
  endSec: number;
  layout: PodcastCameraLayout;
  activeSpeaker?: string;
}

export interface PodcastSwitchOptions {
  /** Total timeline duration in seconds (defaults to the final turn endSec). */
  durationSec?: number;
  /** Minimum camera hold duration to avoid jarring rapid cuts (default 1.8s). */
  minHoldSec?: number;
  /** Rapid speaker alternation window triggering `split-2up` (default 3.0s). */
  rapidExchangeWindowSec?: number;
  /** Silence gap threshold above which framing falls back to `wide` (default 2.5s). */
  silenceWideGapSec?: number;
  /** Optional explicit mapping from speaker label to camera side. */
  speakerSideMap?: Record<string, "left" | "right">;
}

const DEFAULT_MIN_HOLD_SEC = 1.8;
const DEFAULT_RAPID_EXCHANGE_WINDOW_SEC = 3.0;
const DEFAULT_SILENCE_WIDE_GAP_SEC = 2.5;
const EPS = 1e-4;

function roundSec(n: number): number {
  return Number(n.toFixed(3));
}

function normalizeSpeakerId(speaker: number | string): string {
  if (typeof speaker === "number") {
    return Number.isFinite(speaker) ? `S${Math.max(0, Math.floor(speaker)) + 1}` : "S1";
  }
  const trimmed = speaker.trim();
  return trimmed || "S1";
}

interface NormalizedTurn {
  startSec: number;
  endSec: number;
  speaker: string;
}

interface RawSegment {
  startSec: number;
  endSec: number;
  layout: PodcastCameraLayout | "gap";
  activeSpeaker?: string;
  overlap?: boolean;
}

function mergeAdjacent(segments: CameraSwitchSegment[]): CameraSwitchSegment[] {
  const out: CameraSwitchSegment[] = [];
  for (const seg of segments) {
    if (!(seg.endSec > seg.startSec + EPS)) continue;
    const prev = out[out.length - 1];
    if (prev && prev.layout === seg.layout && prev.activeSpeaker === seg.activeSpeaker) {
      prev.endSec = seg.endSec;
    } else {
      out.push({ ...seg });
    }
  }
  return out;
}

/**
 * Plan smooth, anti-flicker multi-cam podcast cuts from diarized speaker turns.
 * - Enforces `minHoldSec` (default 1.8s) to eliminate rapid flicker cuts.
 * - Automatically switches to `"split-2up"` when two speakers overlap or alternate
 *   faster than `rapidExchangeWindowSec` (default 3.0s).
 */
export function planPodcastCameraSwitches(
  turns: PodcastSpeakerTurn[],
  opts: PodcastSwitchOptions = {}
): CameraSwitchSegment[] {
  const minHoldSec = Math.max(0.1, opts.minHoldSec ?? DEFAULT_MIN_HOLD_SEC);
  const rapidExchangeWindowSec = Math.max(minHoldSec, opts.rapidExchangeWindowSec ?? DEFAULT_RAPID_EXCHANGE_WINDOW_SEC);
  const silenceWideGapSec = Math.max(0.5, opts.silenceWideGapSec ?? DEFAULT_SILENCE_WIDE_GAP_SEC);

  const normalized: NormalizedTurn[] = turns
    .filter((t) => Number.isFinite(t.startSec) && Number.isFinite(t.endSec) && t.endSec > t.startSec)
    .map((t) => ({
      startSec: Math.max(0, t.startSec),
      endSec: Math.max(0, t.endSec),
      speaker: normalizeSpeakerId(t.speaker),
    }))
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  const lastTurnEnd = normalized.reduce((max, t) => Math.max(max, t.endSec), 0);
  const totalDuration =
    opts.durationSec !== undefined && Number.isFinite(opts.durationSec) && opts.durationSec > 0
      ? Math.max(opts.durationSec, lastTurnEnd)
      : lastTurnEnd;

  if (normalized.length === 0) {
    return totalDuration > 0
      ? [{ startSec: 0, endSec: roundSec(totalDuration), layout: "wide" }]
      : [];
  }

  // Assign primary speakers to left/right deterministically (first appearance order
  // among the top 2 speakers, honoring explicit speakerSideMap overrides).
  const firstSeen = new Map<string, number>();
  const totals = new Map<string, number>();
  for (const t of normalized) {
    if (!firstSeen.has(t.speaker)) firstSeen.set(t.speaker, t.startSec);
    totals.set(t.speaker, (totals.get(t.speaker) ?? 0) + (t.endSec - t.startSec));
  }
  const rankedSpeakers = [...totals.keys()].sort(
    (a, b) => (totals.get(b)! - totals.get(a)!) || (firstSeen.get(a)! - firstSeen.get(b)!)
  );
  const primaryTwo = rankedSpeakers
    .slice(0, 2)
    .sort((a, b) => (firstSeen.get(a)! - firstSeen.get(b)!));

  const sideOf = (speaker: string): PodcastCameraLayout => {
    const explicit = opts.speakerSideMap?.[speaker];
    if (explicit === "left") return "speaker-left";
    if (explicit === "right") return "speaker-right";
    if (primaryTwo[0] === speaker) return "speaker-left";
    if (primaryTwo[1] === speaker) return "speaker-right";
    return "wide";
  };

  // Step 1: Partition timeline by all turn boundaries to detect exact solo vs overlap intervals.
  const pointSet: number[] = [0, totalDuration];
  for (const t of normalized) {
    pointSet.push(t.startSec, t.endSec);
  }
  pointSet.sort((a, b) => a - b);
  const points: number[] = [];
  for (const p of pointSet) {
    if (points.length === 0 || p - points[points.length - 1] > EPS) points.push(p);
  }

  const raw: RawSegment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const mid = (a + b) / 2;
    const active = new Set<string>();
    for (const t of normalized) {
      if (t.startSec <= mid && mid <= t.endSec) active.add(t.speaker);
    }
    if (active.size >= 2) {
      raw.push({ startSec: a, endSec: b, layout: "split-2up", overlap: true });
    } else if (active.size === 1) {
      const [speaker] = [...active];
      raw.push({ startSec: a, endSec: b, layout: sideOf(speaker), activeSpeaker: speaker });
    } else {
      raw.push({ startSec: a, endSec: b, layout: "gap" });
    }
  }

  // Step 2: Resolve silence gaps (long gaps -> wide, brief pauses -> hold adjacent speaker).
  const resolved: CameraSwitchSegment[] = [];
  for (let i = 0; i < raw.length; i++) {
    const seg = raw[i];
    const dur = seg.endSec - seg.startSec;
    if (seg.layout !== "gap") {
      resolved.push({
        startSec: seg.startSec,
        endSec: seg.endSec,
        layout: seg.layout,
        ...(seg.activeSpeaker ? { activeSpeaker: seg.activeSpeaker } : {}),
      });
      continue;
    }
    if (dur >= silenceWideGapSec) {
      resolved.push({ startSec: seg.startSec, endSec: seg.endSec, layout: "wide" });
      continue;
    }
    const prev = resolved[resolved.length - 1];
    if (prev) {
      resolved.push({
        startSec: seg.startSec,
        endSec: seg.endSec,
        layout: prev.layout,
        ...(prev.activeSpeaker ? { activeSpeaker: prev.activeSpeaker } : {}),
      });
    } else {
      const nextSpeech = raw.slice(i + 1).find((s) => s.layout !== "gap");
      resolved.push({
        startSec: seg.startSec,
        endSec: seg.endSec,
        layout: nextSpeech && nextSpeech.layout !== "gap" ? nextSpeech.layout : "wide",
        ...(nextSpeech?.activeSpeaker ? { activeSpeaker: nextSpeech.activeSpeaker } : {}),
      });
    }
  }

  let segments = mergeAdjacent(resolved);

  // Step 3: Promote rapid speaker alternations (2+ consecutive short alternating turns,
  // each < rapidExchangeWindowSec) into vertical `split-2up`.
  const isSingleSpeaker = (s: CameraSwitchSegment): boolean =>
    (s.layout === "speaker-left" || s.layout === "speaker-right") && Boolean(s.activeSpeaker);

  const promoted: CameraSwitchSegment[] = [];
  let idx = 0;
  while (idx < segments.length) {
    if (
      isSingleSpeaker(segments[idx]) &&
      segments[idx].endSec - segments[idx].startSec < rapidExchangeWindowSec
    ) {
      let endIdx = idx;
      const speakersInRun = new Set<string>([segments[idx].activeSpeaker!]);
      while (
        endIdx + 1 < segments.length &&
        isSingleSpeaker(segments[endIdx + 1]) &&
        segments[endIdx + 1].endSec - segments[endIdx + 1].startSec < rapidExchangeWindowSec
      ) {
        endIdx++;
        speakersInRun.add(segments[endIdx].activeSpeaker!);
      }
      // At least two short turns from two different speakers -> rapid back-and-forth exchange.
      if (endIdx > idx && speakersInRun.size >= 2) {
        promoted.push({
          startSec: segments[idx].startSec,
          endSec: segments[endIdx].endSec,
          layout: "split-2up",
        });
        idx = endIdx + 1;
        continue;
      }
    }
    promoted.push(segments[idx]);
    idx++;
  }
  segments = mergeAdjacent(promoted);

  // Step 4: Anti-flicker pass — enforce `minHoldSec` on every segment when total duration permits.
  // Short interjections/blips are absorbed into the surrounding or longer neighbor.
  while (segments.length > 1) {
    let shortestIdx = -1;
    let shortestDur = Infinity;
    for (let i = 0; i < segments.length; i++) {
      const dur = segments[i].endSec - segments[i].startSec;
      if (dur + EPS < minHoldSec && dur < shortestDur) {
        shortestDur = dur;
        shortestIdx = i;
      }
    }
    if (shortestIdx === -1) break;

    const prev = shortestIdx > 0 ? segments[shortestIdx - 1] : null;
    const next = shortestIdx + 1 < segments.length ? segments[shortestIdx + 1] : null;
    const target = segments[shortestIdx];

    if (prev && next) {
      const prevDur = prev.endSec - prev.startSec;
      const nextDur = next.endSec - next.startSec;
      // If flanked by the same layout/speaker (e.g. brief backchannel), absorb cleanly into prev.
      if (prev.layout === next.layout && prev.activeSpeaker === next.activeSpeaker) {
        prev.endSec = target.endSec;
      } else if (prevDur >= nextDur) {
        prev.endSec = target.endSec;
      } else {
        next.startSec = target.startSec;
      }
      segments.splice(shortestIdx, 1);
    } else if (prev) {
      prev.endSec = target.endSec;
      segments.splice(shortestIdx, 1);
    } else if (next) {
      next.startSec = target.startSec;
      segments.splice(shortestIdx, 1);
    } else {
      break;
    }
    segments = mergeAdjacent(segments);
  }

  return segments.map((s) => ({
    startSec: roundSec(s.startSec),
    endSec: roundSec(s.endSec),
    layout: s.layout,
    ...(s.activeSpeaker ? { activeSpeaker: s.activeSpeaker } : {}),
  }));
}

function evenDim(value: number): number {
  return Math.max(2, Math.floor(value / 2) * 2);
}

/**
 * Compile planned podcast camera segments into an FFmpeg `-filter_complex` string
 * targeting vertical podcast framing (default 1080×1920), outputting `[vout]`.
 */
export function buildPodcastSwitchFiltergraph(
  segments: CameraSwitchSegment[],
  sourceWidth: number,
  sourceHeight: number,
  targetWidth = 1080,
  targetHeight = 1920
): string {
  if (!(sourceWidth > 0) || !(sourceHeight > 0)) {
    throw new Error(`Invalid source dimensions: ${sourceWidth}x${sourceHeight}`);
  }
  const outW = evenDim(targetWidth);
  const outH = evenDim(targetHeight);
  const srcW = evenDim(sourceWidth);
  const srcH = evenDim(sourceHeight);

  // Single-speaker portrait crop dimensions preserving target aspect ratio within source frame.
  const cropH = evenDim(Math.min(srcH, (srcW * outH) / outW));
  const cropW = evenDim(Math.min(srcW, (cropH * outW) / outH));
  const cropY = evenDim(Math.max(0, (srcH - cropH) / 2));
  const maxCropX = Math.max(0, srcW - cropW);
  const leftCropX = evenDim(Math.min(maxCropX, Math.max(0, srcW * 0.25 - cropW / 2)));
  const rightCropX = evenDim(Math.min(maxCropX, Math.max(0, srcW * 0.75 - cropW / 2)));

  // Split-2up geometry: top half = left speaker, bottom half = right speaker.
  const halfSrcW = evenDim(srcW / 2);
  const topH = evenDim(outH / 2);
  const botH = evenDim(outH - topH);

  const singleChain = (layout: Exclude<PodcastCameraLayout, "split-2up">): string => {
    if (layout === "speaker-left") {
      return `crop=w=${cropW}:h=${cropH}:x=${leftCropX}:y=${cropY},scale=${outW}:${outH}:flags=lanczos,setsar=1`;
    }
    if (layout === "speaker-right") {
      return `crop=w=${cropW}:h=${cropH}:x=${rightCropX}:y=${cropY},scale=${outW}:${outH}:flags=lanczos,setsar=1`;
    }
    return `scale=${outW}:${outH}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:black,setsar=1`;
  };

  const validSegments = segments.filter(
    (s) => Number.isFinite(s.startSec) && Number.isFinite(s.endSec) && s.endSec > s.startSec
  );

  if (validSegments.length === 0) {
    return `[0:v]${singleChain("wide")}[vout]`;
  }

  const parts: string[] = [];
  const concatInputs: string[] = [];

  if (validSegments.length > 1) {
    const splitOutputs = validSegments.map((_, i) => `[in${i}]`).join("");
    parts.push(`[0:v]split=${validSegments.length}${splitOutputs}`);
  }

  validSegments.forEach((seg, i) => {
    const inLabel = validSegments.length === 1 ? "[0:v]" : `[in${i}]`;
    const outLabel = validSegments.length === 1 ? "[vout]" : `[seg${i}]`;
    const trimPrefix = `trim=start=${seg.startSec.toFixed(3)}:end=${seg.endSec.toFixed(3)},setpts=PTS-STARTPTS`;

    if (seg.layout === "split-2up") {
      const topIn = `[s${i}ti]`;
      const botIn = `[s${i}bi]`;
      const topOut = `[s${i}top]`;
      const botOut = `[s${i}bot]`;
      parts.push(`${inLabel}${trimPrefix},split=2${topIn}${botIn}`);
      parts.push(
        `${topIn}crop=w=${halfSrcW}:h=${srcH}:x=0:y=0,scale=${outW}:${topH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outW}:${topH},setsar=1${topOut}`
      );
      parts.push(
        `${botIn}crop=w=${halfSrcW}:h=${srcH}:x=${Math.max(0, srcW - halfSrcW)}:y=0,scale=${outW}:${botH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outW}:${botH},setsar=1${botOut}`
      );
      parts.push(`${topOut}${botOut}vstack=inputs=2${outLabel}`);
    } else {
      parts.push(`${inLabel}${trimPrefix},${singleChain(seg.layout)}${outLabel}`);
    }
    concatInputs.push(outLabel);
  });

  if (validSegments.length > 1) {
    parts.push(`${concatInputs.join("")}concat=n=${validSegments.length}:v=1:a=0[vout]`);
  }

  return parts.join(";");
}
