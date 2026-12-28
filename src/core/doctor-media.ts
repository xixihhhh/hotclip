import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { demoSourcePath, readDemoMedia } from "./demo-media";
import { buildCaptionAss, VERTICAL_LAYOUT } from "./subtitle";
import type { DoctorCheck } from "./doctor";

const run = promisify(execFile);
const limits = { windowsHide: true, maxBuffer: 1024 * 1024, timeout: 20_000 };

export function textFilters(list: string) {
  const has = (name: string) => list.split(/\r?\n/).some(row => {
    const columns = row.trim().split(/\s+/);
    return columns[1] === name && columns[2] === "V->V";
  });
  return { drawtext: has("drawtext"), subtitles: has("subtitles"), ass: has("ass") };
}

export async function checkMediaExport(options: {
  ffmpeg?: string; ffprobe?: string; outDir: string; zh: boolean; windows: boolean;
}): Promise<DoctorCheck[]> {
  const { ffmpeg, ffprobe, zh, windows, outDir } = options;
  const checks: DoctorCheck[] = [];
  const toolsFix = windows
    ? (zh ? "安装包含字幕支持的 FFmpeg，把 ffmpeg.exe 和 ffprobe.exe 所在的 bin 目录加入用户 Path，再打开新终端。"
      : "Install FFmpeg with subtitle support, add the bin directory with ffmpeg.exe and ffprobe.exe to your user Path, then open a new terminal.")
    : (zh ? "请安装支持 libass 和 H.264 的 FFmpeg 与 ffprobe，确认两者能在终端运行。"
      : "Install FFmpeg with libass and H.264 plus ffprobe, and make both tools available on PATH.");
  const sample = await readDemoMedia().catch(() => null);
  checks.push({ id: "sample", name: zh ? "内置示例" : "Bundled demo", status: sample ? "ok" : "fail",
    detail: sample ? (zh ? "60 秒视频与字幕的 SHA-256 校验通过" : "60s video and subtitles passed SHA-256 verification")
      : (zh ? "示例缺失或内容已改变" : "Sample missing or changed"),
    ...(!sample && { fix: zh ? "从当前版本的正式安装包恢复示例。" : "Restore the sample from the same release." }) });

  let scratch: string | undefined;
  try {
    await mkdir(resolve(outDir), { recursive: true });
    scratch = await mkdtemp(join(resolve(outDir), ".hotclip-doctor-"));
    await writeFile(join(scratch, "test.ass"), buildCaptionAss([], 0, VERTICAL_LAYOUT, "keyword",
      { titleCard: { text: "HotClip", durationSec: 1 } }), { flag: "wx" });
    checks.push({ id: "output", name: zh ? "输出目录" : "Output folder", status: "ok",
      detail: zh ? "已写入测试文件" : "Test file written" });
  } catch {
    if (scratch) await rm(scratch, { force: true, recursive: true }).catch(() => {});
    scratch = undefined;
    checks.push({ id: "output", name: zh ? "输出目录" : "Output folder", status: "fail",
      detail: zh ? "无法写入选定目录" : "The selected folder cannot be written to",
      fix: zh ? "请用 --out 指定自己可写的目录，并检查剩余空间。" : "Choose a writable folder with --out and check free space." });
  }

  try {
    const listed = ffmpeg ? await run(ffmpeg, ["-hide_banner", "-filters"], limits).catch(() => null) : null;
    const filters = textFilters(listed?.stdout ?? "");
    const names = [filters.drawtext && "drawtext", filters.subtitles && "libass (subtitles)", filters.ass && "ass"].filter(Boolean);
    // The actual burn-in pipeline needs subtitles, even if drawtext is available for simple text.
    checks.push({ id: "text-filters", name: zh ? "文字与字幕" : "Text and captions",
      status: filters.subtitles ? "ok" : "fail",
      detail: filters.subtitles ? names.join(" + ") : names.join(" + ") +
        (zh ? " 缺少烧录字幕所需的 subtitles 滤镜" : " Missing the subtitles filter required to burn captions"),
      ...(!filters.subtitles && { fix: toolsFix }) });

    const mini = { id: "mini-encode", name: zh ? "1 秒试导出" : "One-second export" };
    if (!ffmpeg || !ffprobe || !scratch || !sample || !names.length) {
      checks.push({ ...mini, status: "fail", detail: zh ? "前面的检查未通过，无法试导出" : "A prerequisite prevented the test export",
        fix: zh ? "先解决前面的错误，再运行自检。" : "Resolve the earlier errors, then run the check again." });
    } else {
      const filter = filters.subtitles ? "subtitles=test.ass" : filters.ass ? "ass=test.ass" : "drawtext=text=HotClip";
      await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-nostdin", "-xerror", "-ss", "16.4",
        "-i", demoSourcePath(), "-t", "1", "-map", "0:v:0", "-map", "0:a:0", "-vf", "scale=270:480," + filter,
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", "48000",
        "check.mp4"], { ...limits, cwd: scratch });
      const { stdout } = await run(ffprobe, ["-v", "error", "-count_frames", "-show_entries",
        "stream=codec_name,codec_type,nb_read_frames,width,height,duration", "-of", "json", "check.mp4"], { ...limits, cwd: scratch });
      const streams = JSON.parse(stdout).streams as Array<Record<string, string | number>>;
      const video = streams.find(s => s.codec_type === "video");
      const audio = streams.find(s => s.codec_type === "audio");
      if (video?.codec_name !== "h264" || video.width !== 270 || video.height !== 480 || Number(video.nb_read_frames) !== 24 ||
          !(Math.abs(Number(video.duration) - 1) <= 0.05) || audio?.codec_name !== "aac" ||
          !(Number(audio.nb_read_frames) > 0 && Math.abs(Number(audio.duration) - 1) < 0.1)) throw new Error();
      // A machine without a usable font can encode a perfectly valid but uncaptioned movie.
      // The top fifth of the known source is flat and dark until the title has actually burned in.
      const { stdout: pixels } = await run(ffmpeg, ["-v", "error", "-i", "check.mp4", "-frames:v", "1",
        "-vf", "crop=270:96:0:0,format=gray", "-f", "rawvideo", "pipe:1"],
        { ...limits, cwd: scratch, encoding: "buffer" });
      if (pixels.filter(pixel => pixel > 160).length < 20) {
        checks.push({ ...mini, status: "fail", detail: zh ? "视频没有显示测试文字" : "Test text was invisible",
          fix: zh ? "请安装系统字体并确认 FFmpeg 支持 libass 字幕。" : "Install system fonts and confirm FFmpeg supports libass." });
      } else {
        checks.push({ ...mini, status: "ok", detail: zh ? "已回读 24 帧 H.264 视频和 AAC 音轨，字幕可见" : "Read back 24 H.264 frames, visible captions and AAC audio" });
      }
    }
  } catch {
    checks.push({ id: "mini-encode", name: zh ? "1 秒试导出" : "One-second export", status: "fail",
      detail: zh ? "未能生成并读回带字幕和声音的测试片" : "Could not encode and read back a captioned clip with audio", fix: toolsFix });
  } finally {
    if (scratch) await rm(scratch, { force: true, recursive: true }).catch(() => {
      checks.push({ id: "cleanup", name: zh ? "清理测试文件" : "Cleanup", status: "warn",
        detail: zh ? "请删除输出目录中的 .hotclip-doctor- 临时目录。" : "Remove the temporary .hotclip-doctor- folder in the output directory." });
    });
  }
  return checks;
}
