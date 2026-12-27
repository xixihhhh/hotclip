/**
 * In a packaged Electron app the tools live beside the asar. In a CLI/MCP
 * installation optional dependencies may be absent or have skipped postinstall.
 */
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

/** Rewrite an asar-internal path to its unpacked twin (no-op outside asar). Pure. */
export function toUnpackedPath(p: string): string {
  return p.replace(/app\.asar([\\/])/, "app.asar.unpacked$1");
}

function executable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/** npm --ignore-scripts can leave a missing ffmpeg or mode-0644 ffprobe.
 * Never chmod dependencies, run installers, use a shell or search the working
 * directory. Resolve each tool independently for partial installations. */
export function resolveMediaBinary(
  name: "ffmpeg" | "ffprobe",
  bundled: () => string | null,
  path = process.env.PATH ?? "",
): string {
  try {
    const candidate = bundled();
    if (candidate) {
      const file = toUnpackedPath(candidate);
      if (executable(file)) return file;
    }
  } catch { /* package not installed or unsupported on this platform */ }
  const filename = process.platform === "win32" ? name + ".exe" : name;
  for (const dir of path.split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    const file = join(dir, filename);
    if (executable(file)) return file;
  }
  throw new Error("找不到可运行的 " + name + "，请安装 FFmpeg 和 ffprobe 并确认它们可在终端运行");
}

export function resolveFfmpegPath(): string {
  return resolveMediaBinary("ffmpeg", () => require("ffmpeg-static") as string | null);
}

export function resolveFfprobePath(): string {
  return resolveMediaBinary("ffprobe", () => (require("@ffprobe-installer/ffprobe") as { path: string }).path);
}
