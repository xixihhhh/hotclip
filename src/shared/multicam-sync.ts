/**
 * Frequency-Domain Multi-Cam Audio Auto-Sync (`src/shared/multicam-sync.ts`).
 *
 * Implements pure-TypeScript zero-dependency Radix-2 Cooley-Tukey FFT and
 * GCC-PHAT (Generalized Cross-Correlation with Phase Transform) to recover
 * millisecond-accurate camera/audio sync offsets across 2–6 multi-cam sources.
 *
 * Sign convention (master timeline = reference track):
 *   t_target = t_ref + offsetSec
 *   - Positive `offsetMs` (e.g. +420ms): target started recording 420ms earlier
 *     than the reference camera, so the same acoustic event appears 420ms LATER
 *     in target's file. To align with master time `t`, seek target to `t + 0.420s`.
 *   - Negative `offsetMs` (e.g. -180ms): target started recording 180ms later
 *     than the reference camera, so the same acoustic event appears 180ms EARLIER
 *     in target's file. To align with master time `t`, seek target to `t - 0.180s`.
 */

export type MultiCamAngleRole = "speaker" | "wide" | "reaction" | "screen";

export interface GccPhatEstimate {
  /** Signed offset in milliseconds (t_target - t_ref). */
  offsetMs: number;
  /** Signed integer lag in samples at `sampleRate`. */
  lagSamples: number;
  /** Sub-sample interpolated lag in samples at `sampleRate`. */
  fractionalLagSamples: number;
  /** Normalized sync confidence in [0, 1]. */
  confidence: number;
  /** Peak correlation amplitude divided by sidelobe mean absolute correlation. */
  peakToMeanRatio: number;
  /** Peak-to-sidelobe z-score (standard deviations above sidelobe mean). */
  peakToSidelobeZ: number;
  /** Raw positive correlation peak amplitude. */
  peakValue: number;
  /** Sample rate used for analysis (Hz). */
  sampleRate: number;
  /** Maximum lag radius searched (seconds). */
  maxLagSec: number;
  /** FFT size (power of 2) used for linear GCC-PHAT. */
  fftSize: number;
  /** Whether the estimate meets the recommended lock threshold. */
  locked: boolean;
}

export interface GccPhatOptions {
  /** Minimum correlation confidence to mark `locked: true` (default 0.45). */
  minConfidence?: number;
  /** High-pass speech-band cutoff in Hz to suppress DC/hum (default 60). */
  lowCutHz?: number;
  /** Low-pass speech-band cutoff in Hz (default 3800). */
  highCutHz?: number;
  /** Maximum analysis window in seconds per track to bound memory/time (default 45). */
  maxAnalysisSec?: number;
  /** Regularization floor added to cross-spectrum magnitude denominator (default 1e-9). */
  phatEpsilon?: number;
}

export interface MultiCamPcmTrackInput {
  id: string;
  label?: string;
  role?: MultiCamAngleRole;
  speakerId?: string;
  mediaFile?: string;
  pcm: Float32Array;
  durationMs?: number;
}

export interface MultiCamAngleSyncResult {
  id: string;
  label: string;
  role: MultiCamAngleRole;
  speakerId?: string;
  mediaFile: string;
  isReference: boolean;
  offsetMs: number;
  lagSamples: number;
  fractionalLagSamples: number;
  confidence: number;
  peakToMeanRatio: number;
  peakToSidelobeZ: number;
  locked: boolean;
  durationMs: number;
  rmsEnergy: number[];
  rmsHopMs: number;
}

export interface MultiCamSyncReport {
  schema: "hotclip.multicam-sync.v1";
  referenceAngleId: string;
  sampleRate: number;
  maxLagSec: number;
  sharedOverlapMs: number;
  totalMasterDurationMs: number;
  allLocked: boolean;
  angles: MultiCamAngleSyncResult[];
}

export interface PcmExtractOptions {
  /** Mono PCM sample rate in Hz (default 8000). */
  sampleRate?: number;
  /** Optional cap on extracted duration in seconds (default 45). */
  maxDurationSec?: number;
  /** Optional audio stream index override. */
  audioStreamIndex?: number;
}

export const DEFAULT_SYNC_SAMPLE_RATE = 8000;
export const DEFAULT_MAX_LAG_SEC = 15;
export const DEFAULT_MAX_ANALYSIS_SEC = 45;
export const DEFAULT_RMS_HOP_MS = 100;
export const MIN_MULTICAM_ANGLES = 2;
export const MAX_MULTICAM_ANGLES = 6;

/** Sanitize any local/host path into a portable filename (zero host path leakage). */
export function sanitizePortableMediaFilename(rawPath: string | undefined, fallback: string): string {
  const cleaned = (rawPath ?? "").trim().replaceAll("\\", "/");
  if (!cleaned) return fallback;
  const parts = cleaned.split("/").filter(Boolean);
  const base = (parts[parts.length - 1] ?? fallback).replace(/^[a-zA-Z]:/, "");
  const safe = base.replace(/[^a-zA-Z0-9._-]/g, "_");
  return safe || fallback;
}

/** Build deterministic FFmpeg arguments to extract mono 8kHz float32 little-endian PCM to stdout. */
export function buildPcmExtractArgs(filePath: string, options: PcmExtractOptions = {}): string[] {
  const sampleRate = Math.max(1000, Math.min(48000, Math.round(options.sampleRate ?? DEFAULT_SYNC_SAMPLE_RATE)));
  const args = ["-v", "error", "-i", filePath];
  if (typeof options.maxDurationSec === "number" && Number.isFinite(options.maxDurationSec) && options.maxDurationSec > 0) {
    args.push("-t", String(Number(options.maxDurationSec.toFixed(3))));
  }
  if (typeof options.audioStreamIndex === "number" && Number.isInteger(options.audioStreamIndex) && options.audioStreamIndex >= 0) {
    args.push("-map", `0:${options.audioStreamIndex}`);
  }
  args.push("-vn", "-ac", "1", "-ar", String(sampleRate), "-f", "f32le", "pipe:1");
  return args;
}

/** Parse raw little-endian 32-bit float bytes into a properly aligned Float32Array. */
export function parseF32lePcm(bytes: Uint8Array): Float32Array {
  const sampleCount = Math.floor(bytes.byteLength / 4);
  if (sampleCount === 0) return new Float32Array(0);
  const out = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 4);
  for (let i = 0; i < sampleCount; i++) {
    const v = view.getFloat32(i * 4, true);
    out[i] = Number.isFinite(v) ? v : 0;
  }
  return out;
}

/** Next power of 2 greater than or equal to `n` (minimum 2). */
export function nextPowerOfTwo(n: number): number {
  let size = 2;
  const target = Math.max(2, Math.ceil(n));
  while (size < target) {
    size *= 2;
  }
  return size;
}

/**
 * In-place iterative Radix-2 Cooley-Tukey FFT / IFFT on Float64Array buffers.
 * Forward transform: X[k] = sum_n x[n] * exp(-2*pi*i*k*n / N)
 * Inverse transform: x[n] = (1/N) * sum_k X[k] * exp(+2*pi*i*k*n / N)
 */
export function fftInPlace(real: Float64Array, imag: Float64Array, inverse = false): void {
  const n = real.length;
  if (n !== imag.length || n < 2 || (n & (n - 1)) !== 0) {
    throw new Error(`fftInPlace requires equal power-of-2 buffers, got real=${real.length}, imag=${imag.length}`);
  }

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; (j & bit) !== 0; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = real[i];
      const ti = imag[i];
      real[i] = real[j];
      imag[i] = imag[j];
      real[j] = tr;
      imag[j] = ti;
    }
  }

  // Butterfly stages
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (sign * 2 * Math.PI) / len;
    const wStepRe = Math.cos(angle);
    const wStepIm = Math.sin(angle);

    for (let base = 0; base < n; base += len) {
      let wr = 1;
      let wi = 0;
      for (let k = 0; k < half; k++) {
        const i = base + k;
        const j = i + half;
        const rj = real[j];
        const ij = imag[j];
        const tr = rj * wr - ij * wi;
        const ti = rj * wi + ij * wr;
        real[j] = real[i] - tr;
        imag[j] = imag[i] - ti;
        real[i] += tr;
        imag[i] += ti;

        const nextWr = wr * wStepRe - wi * wStepIm;
        wi = wr * wStepIm + wi * wStepRe;
        wr = nextWr;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      real[i] *= invN;
      imag[i] *= invN;
    }
  }
}

/** Remove DC bias and check signal RMS energy. */
function zeroMeanAndRms(samples: Float32Array, length: number): { centered: Float64Array; rms: number } {
  const centered = new Float64Array(length);
  if (length === 0) return { centered, rms: 0 };
  let sum = 0;
  for (let i = 0; i < length; i++) {
    sum += samples[i];
  }
  const mean = sum / length;
  let sq = 0;
  for (let i = 0; i < length; i++) {
    const v = samples[i] - mean;
    centered[i] = v;
    sq += v * v;
  }
  return { centered, rms: Math.sqrt(sq / length) };
}

/**
 * Compute per-window RMS energy curve in dBFS (bounded to [-96, 0]) for a mono PCM track.
 * Used by Auto-Director when speaker-labeled transcript segments are absent or for crosstalk checks.
 */
export function computeRmsEnergyCurve(
  pcm: Float32Array,
  sampleRate = DEFAULT_SYNC_SAMPLE_RATE,
  hopMs = DEFAULT_RMS_HOP_MS
): number[] {
  if (pcm.length === 0 || sampleRate <= 0 || hopMs <= 0) return [];
  const hopSamples = Math.max(1, Math.round((sampleRate * hopMs) / 1000));
  const frames = Math.ceil(pcm.length / hopSamples);
  const curve: number[] = [];
  for (let f = 0; f < frames; f++) {
    const start = f * hopSamples;
    const end = Math.min(pcm.length, start + hopSamples);
    const count = end - start;
    if (count <= 0) break;
    let sq = 0;
    for (let i = start; i < end; i++) {
      const v = pcm[i];
      sq += v * v;
    }
    const rms = Math.sqrt(sq / count);
    const db = rms > 1e-5 ? Math.max(-96, Math.min(0, 20 * Math.log10(rms))) : -96;
    curve.push(Number(db.toFixed(2)));
  }
  return curve;
}

/**
 * Estimate exact millisecond sync offset between `refPcm` and `targetPcm` using
 * Radix-2 FFT + GCC-PHAT (Generalized Cross-Correlation with Phase Transform).
 *
 * Returns signed `offsetMs = (t_target - t_ref) * 1000`:
 *   - Positive `offsetMs` => event happens later in `targetPcm` than in `refPcm`.
 *   - Negative `offsetMs` => event happens earlier in `targetPcm` than in `refPcm`.
 */
export function estimateOffsetGccPhat(
  refPcm: Float32Array,
  targetPcm: Float32Array,
  sampleRate = DEFAULT_SYNC_SAMPLE_RATE,
  maxLagSec = DEFAULT_MAX_LAG_SEC,
  options: GccPhatOptions = {}
): GccPhatEstimate {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error(`sampleRate must be positive, got ${sampleRate}`);
  }
  const safeMaxLagSec = Math.max(0.05, Number.isFinite(maxLagSec) ? maxLagSec : DEFAULT_MAX_LAG_SEC);
  const minConfidence = options.minConfidence ?? 0.45;
  const maxAnalysisSec = options.maxAnalysisSec ?? DEFAULT_MAX_ANALYSIS_SEC;
  const maxSamples = Math.max(64, Math.floor(sampleRate * maxAnalysisSec));

  const lenRef = Math.min(refPcm.length, maxSamples);
  const lenTarget = Math.min(targetPcm.length, maxSamples);

  const emptyResult = (fftSize = 0): GccPhatEstimate => ({
    offsetMs: 0,
    lagSamples: 0,
    fractionalLagSamples: 0,
    confidence: 0,
    peakToMeanRatio: 0,
    peakToSidelobeZ: 0,
    peakValue: 0,
    sampleRate,
    maxLagSec: safeMaxLagSec,
    fftSize,
    locked: false,
  });

  if (lenRef < 32 || lenTarget < 32) {
    return emptyResult(0);
  }

  const refStats = zeroMeanAndRms(refPcm, lenRef);
  const targetStats = zeroMeanAndRms(targetPcm, lenTarget);
  if (refStats.rms < 1e-6 || targetStats.rms < 1e-6) {
    return emptyResult(0);
  }

  // Linear cross-correlation without circular wrap-around requires N >= lenRef + lenTarget - 1
  const fftSize = nextPowerOfTwo(lenRef + lenTarget - 1);
  const refRe = new Float64Array(fftSize);
  const refIm = new Float64Array(fftSize);
  const tgtRe = new Float64Array(fftSize);
  const tgtIm = new Float64Array(fftSize);

  // Subtle Tukey-like taper at the very ends (2% edges) reduces spectral leakage without hurting onset edges
  const taperRef = Math.min(Math.floor(lenRef * 0.02), Math.floor(sampleRate * 0.02));
  const taperTgt = Math.min(Math.floor(lenTarget * 0.02), Math.floor(sampleRate * 0.02));
  for (let i = 0; i < lenRef; i++) {
    let w = 1;
    if (taperRef > 1 && i < taperRef) {
      w = 0.5 * (1 - Math.cos((Math.PI * i) / taperRef));
    } else if (taperRef > 1 && i >= lenRef - taperRef) {
      w = 0.5 * (1 - Math.cos((Math.PI * (lenRef - 1 - i)) / taperRef));
    }
    refRe[i] = refStats.centered[i] * w;
  }
  for (let i = 0; i < lenTarget; i++) {
    let w = 1;
    if (taperTgt > 1 && i < taperTgt) {
      w = 0.5 * (1 - Math.cos((Math.PI * i) / taperTgt));
    } else if (taperTgt > 1 && i >= lenTarget - taperTgt) {
      w = 0.5 * (1 - Math.cos((Math.PI * (lenTarget - 1 - i)) / taperTgt));
    }
    tgtRe[i] = targetStats.centered[i] * w;
  }

  fftInPlace(refRe, refIm, false);
  fftInPlace(tgtRe, tgtIm, false);

  // Speech-band pass mask in frequency domain (60Hz .. 3800Hz by default)
  const lowCutHz = Math.max(0, options.lowCutHz ?? 60);
  const highCutHz = Math.min(sampleRate * 0.495, options.highCutHz ?? 3800);
  const lowBin = Math.floor((lowCutHz * fftSize) / sampleRate);
  const highBin = Math.ceil((highCutHz * fftSize) / sampleRate);
  const phatEps = options.phatEpsilon ?? 1e-9;

  // Estimate median/mean cross-spectrum magnitude inside passband for adaptive regularization
  // so near-zero noise bins don't inject huge random phases in silent/narrowband tracks.
  let magSum = 0;
  let magCount = 0;
  const halfBins = fftSize >> 1;
  for (let k = lowBin; k <= Math.min(highBin, halfBins); k++) {
    const xr = refRe[k];
    const xi = refIm[k];
    const yr = tgtRe[k];
    const yi = tgtIm[k];
    // conj(X) * Y = (xr - i*xi) * (yr + i*yi)
    const gr = xr * yr + xi * yi;
    const gi = xr * yi - xi * yr;
    magSum += Math.hypot(gr, gi);
    magCount++;
  }
  const adaptiveFloor = Math.max(phatEps, magCount > 0 ? (magSum / magCount) * 1e-4 : phatEps);

  // Compute GCC-PHAT spectrum G_phat[k] = (conj(X[k]) * Y[k]) / (|conj(X[k]) * Y[k]| + floor)
  const gccRe = new Float64Array(fftSize);
  const gccIm = new Float64Array(fftSize);
  for (let k = 0; k < fftSize; k++) {
    const binDist = k <= halfBins ? k : fftSize - k;
    if (binDist < lowBin || binDist > highBin) {
      continue;
    }
    const xr = refRe[k];
    const xi = refIm[k];
    const yr = tgtRe[k];
    const yi = tgtIm[k];
    const gr = xr * yr + xi * yi;
    const gi = xr * yi - xi * yr;
    const mag = Math.hypot(gr, gi);
    if (mag > 0) {
      const denom = mag + adaptiveFloor;
      gccRe[k] = gr / denom;
      gccIm[k] = gi / denom;
    }
  }

  // Inverse FFT yields GCC-PHAT correlation in lag domain
  fftInPlace(gccRe, gccIm, true);

  // Search within [-maxLagSamples, +maxLagSamples]
  const maxPossibleLag = Math.min(Math.floor(safeMaxLagSec * sampleRate), Math.max(lenRef, lenTarget) - 1, halfBins - 1);
  if (maxPossibleLag < 1) {
    return emptyResult(fftSize);
  }

  const corrAtLag = (lag: number): number => {
    const idx = lag >= 0 ? lag : fftSize + lag;
    return gccRe[idx];
  };

  let bestLag = 0;
  let bestVal = -Infinity;
  for (let lag = -maxPossibleLag; lag <= maxPossibleLag; lag++) {
    const val = corrAtLag(lag);
    if (val > bestVal) {
      bestVal = val;
      bestLag = lag;
    }
  }

  if (!Number.isFinite(bestVal) || bestVal <= 0) {
    return emptyResult(fftSize);
  }

  // Sub-sample parabolic interpolation around bestLag
  let delta = 0;
  if (bestLag > -maxPossibleLag && bestLag < maxPossibleLag) {
    const yLeft = corrAtLag(bestLag - 1);
    const yMid = bestVal;
    const yRight = corrAtLag(bestLag + 1);
    const denom = yLeft - 2 * yMid + yRight;
    if (Math.abs(denom) > 1e-12) {
      delta = Math.max(-0.5, Math.min(0.5, (0.5 * (yLeft - yRight)) / denom));
    }
  }

  // Compute sidelobe statistics excluding a +-15ms guard band around the main peak
  const guardSamples = Math.max(4, Math.round(sampleRate * 0.015));
  let sidelobeAbsSum = 0;
  let sidelobeSum = 0;
  let sidelobeSqSum = 0;
  let sidelobeCount = 0;
  for (let lag = -maxPossibleLag; lag <= maxPossibleLag; lag++) {
    if (Math.abs(lag - bestLag) <= guardSamples) continue;
    const v = corrAtLag(lag);
    sidelobeAbsSum += Math.abs(v);
    sidelobeSum += v;
    sidelobeSqSum += v * v;
    sidelobeCount++;
  }

  const meanAbs = sidelobeCount > 0 ? sidelobeAbsSum / sidelobeCount : 0;
  const meanSigned = sidelobeCount > 0 ? sidelobeSum / sidelobeCount : 0;
  const variance = sidelobeCount > 0 ? Math.max(0, sidelobeSqSum / sidelobeCount - meanSigned * meanSigned) : 0;
  const std = Math.sqrt(variance);

  const peakToMeanRatio = meanAbs > 1e-12 ? bestVal / meanAbs : 0;
  const peakToSidelobeZ = std > 1e-12 ? (bestVal - meanSigned) / std : 0;

  // Map peak prominence to normalized confidence in [0, 1].
  // Uncorrelated white noise across ~240k lags typically produces peakToMeanRatio ~ 3.5..5.2 and Z ~ 4..5.
  // Genuine acoustic matches produce peakToMeanRatio >= 8..150 and Z >= 8..100+.
  const ratioScore = Math.max(0, Math.min(1, (peakToMeanRatio - 5.2) / 14));
  const zScore = Math.max(0, Math.min(1, (peakToSidelobeZ - 5.5) / 12));
  const rawConfidence = 0.55 * ratioScore + 0.45 * zScore;
  const confidence = Number(Math.max(0, Math.min(1, rawConfidence)).toFixed(4));

  const fractionalLagSamples = Number((bestLag + delta).toFixed(4));
  const offsetMs = Number(((fractionalLagSamples / sampleRate) * 1000).toFixed(2));
  const locked = confidence >= minConfidence;

  return {
    offsetMs,
    lagSamples: bestLag,
    fractionalLagSamples,
    confidence,
    peakToMeanRatio: Number(peakToMeanRatio.toFixed(3)),
    peakToSidelobeZ: Number(peakToSidelobeZ.toFixed(3)),
    peakValue: Number(bestVal.toFixed(6)),
    sampleRate,
    maxLagSec: safeMaxLagSec,
    fftSize,
    locked,
  };
}

/**
 * Synchronize 2–6 camera/audio PCM tracks against a reference angle using GCC-PHAT.
 */
export function analyzeMultiCamOffsetsFromPcm(
  tracks: MultiCamPcmTrackInput[],
  options: {
    referenceAngleId?: string;
    sampleRate?: number;
    maxLagSec?: number;
    rmsHopMs?: number;
    minConfidence?: number;
    maxAnalysisSec?: number;
  } = {}
): MultiCamSyncReport {
  if (tracks.length < MIN_MULTICAM_ANGLES || tracks.length > MAX_MULTICAM_ANGLES) {
    throw new Error(
      `Multi-cam sync requires between ${MIN_MULTICAM_ANGLES} and ${MAX_MULTICAM_ANGLES} tracks, got ${tracks.length}`
    );
  }
  const sampleRate = options.sampleRate ?? DEFAULT_SYNC_SAMPLE_RATE;
  const maxLagSec = options.maxLagSec ?? DEFAULT_MAX_LAG_SEC;
  const rmsHopMs = options.rmsHopMs ?? DEFAULT_RMS_HOP_MS;

  const refTrack =
    (options.referenceAngleId ? tracks.find((t) => t.id === options.referenceAngleId) : undefined) ?? tracks[0];

  const angles: MultiCamAngleSyncResult[] = tracks.map((track, idx) => {
    const durationMs =
      typeof track.durationMs === "number" && Number.isFinite(track.durationMs) && track.durationMs > 0
        ? Math.round(track.durationMs)
        : Math.round((track.pcm.length / sampleRate) * 1000);
    const rmsEnergy = computeRmsEnergyCurve(track.pcm, sampleRate, rmsHopMs);
    const label = track.label?.trim() || track.id;
    const role: MultiCamAngleRole = track.role ?? (track.id.toUpperCase() === "WIDE" ? "wide" : "speaker");
    const mediaFile = sanitizePortableMediaFilename(track.mediaFile, `${track.id.toLowerCase()}-${idx + 1}.mp4`);

    if (track.id === refTrack.id) {
      return {
        id: track.id,
        label,
        role,
        speakerId: track.speakerId,
        mediaFile,
        isReference: true,
        offsetMs: 0,
        lagSamples: 0,
        fractionalLagSamples: 0,
        confidence: 1,
        peakToMeanRatio: 99,
        peakToSidelobeZ: 99,
        locked: true,
        durationMs,
        rmsEnergy,
        rmsHopMs,
      };
    }

    const est = estimateOffsetGccPhat(refTrack.pcm, track.pcm, sampleRate, maxLagSec, {
      minConfidence: options.minConfidence,
      maxAnalysisSec: options.maxAnalysisSec,
    });

    return {
      id: track.id,
      label,
      role,
      speakerId: track.speakerId,
      mediaFile,
      isReference: false,
      offsetMs: est.offsetMs,
      lagSamples: est.lagSamples,
      fractionalLagSamples: est.fractionalLagSamples,
      confidence: est.confidence,
      peakToMeanRatio: est.peakToMeanRatio,
      peakToSidelobeZ: est.peakToSidelobeZ,
      locked: est.locked,
      durationMs,
      rmsEnergy,
      rmsHopMs,
    };
  });

  // Master timeline coordinates: reference covers [0, refDurationMs].
  // An angle with offsetMs covers master times [-offsetMs, durationMs - offsetMs].
  const refDurationMs = angles.find((a) => a.isReference)?.durationMs ?? 0;
  let overlapStartMs = 0;
  let overlapEndMs = refDurationMs;
  for (const angle of angles) {
    const startInMaster = -angle.offsetMs;
    const endInMaster = angle.durationMs - angle.offsetMs;
    overlapStartMs = Math.max(overlapStartMs, startInMaster);
    overlapEndMs = Math.min(overlapEndMs, endInMaster);
  }
  const sharedOverlapMs = Math.max(0, Math.round(overlapEndMs - overlapStartMs));

  return {
    schema: "hotclip.multicam-sync.v1",
    referenceAngleId: refTrack.id,
    sampleRate,
    maxLagSec,
    sharedOverlapMs,
    totalMasterDurationMs: refDurationMs,
    allLocked: angles.every((a) => a.locked),
    angles,
  };
}
