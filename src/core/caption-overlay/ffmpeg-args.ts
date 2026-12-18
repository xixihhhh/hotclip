/**
 * Pure ffmpeg argument builder for compositing offscreen Chromium BGRA
 * overlay frames onto a base clip using hardware-accelerated H.264 encoders
 * (VideoToolbox / NVENC / QSV) with automatic libx264 fallback.
 */
import { colorOutputArgs } from "../color";
import { ffmpegAudioStreamSpecifier, ffmpegVideoStreamSpecifier } from "../probe";
import { videoEncoderArgs, type VideoEncoder } from "../video-encoder";
import type { OverlayOutputOptions } from "./payload";

/** Default H.264 CRF for overlay compositing (balanced speed + crisp text edges). */
export const OVERLAY_DEFAULT_CRF = 19;
/** Default software fallback preset when hardware H.264 is unavailable. */
export const OVERLAY_DEFAULT_PRESET = "veryfast";

export function buildOverlayFfmpegArgs(
  basePath: string,
  outPath: string,
  width: number,
  height: number,
  fps: number,
  encoder: VideoEncoder,
  options: OverlayOutputOptions = {}
): string[] {
  const baseVideo = ffmpegVideoStreamSpecifier(options.videoStreamIndex);
  const crf = Number.isFinite(options.crf) ? Number(options.crf) : OVERLAY_DEFAULT_CRF;
  const preset = options.preset ?? OVERLAY_DEFAULT_PRESET;
  return [
    "-hide_banner",
    "-y",
    "-i",
    basePath,
    "-f",
    "rawvideo",
    "-pix_fmt",
    "bgra",
    "-video_size",
    `${width}x${height}`,
    "-framerate",
    String(fps),
    "-i",
    "pipe:0",
    // Chromium hands back premultiplied alpha; overlay expects straight.
    "-filter_complex",
    `[1:v:0]unpremultiply=inplace=1[ov];[${baseVideo}][ov]overlay=eof_action=pass[vout]`,
    "-map",
    "[vout]",
    "-map",
    ffmpegAudioStreamSpecifier(options.audioStreamIndex, 0, true),
    "-c:a",
    "copy",
    ...videoEncoderArgs(encoder, crf, preset),
    "-pix_fmt",
    "yuv420p",
    ...colorOutputArgs(options.color),
    "-movflags",
    "+faststart",
    outPath,
  ];
}
