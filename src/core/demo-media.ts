import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import digests from "../../resources/demo/sha256.json";
import { SAMPLE_SOURCE_PATH } from "./sample-project";

/** Never resolve the demo against the current directory or a path from a receipt. */
export function demoDirectory(): string {
  if (basename(__dirname) === "dist") return join(__dirname, "demo"); // standalone CLI / MCP
  if (process.versions.electron && /[\\/]app\.asar[\\/]/.test(__dirname)) return join(process.resourcesPath, "demo");
  return resolve(__dirname, "../../resources/demo"); // src/core or out/main
}
export function demoSourcePath() { return join(demoDirectory(), SAMPLE_SOURCE_PATH); }

async function checkedFile(directory: string, name: keyof typeof digests) {
  const path = join(directory, name);
  const info = await lstat(path);
  if (!info.isFile() || info.size > 2_000_000) throw new Error("Invalid sample file");
  const bytes = await readFile(path);
  if (createHash("sha256").update(bytes).digest("hex") !== digests[name]) throw new Error("Invalid sample digest");
  return bytes;
}

export async function readDemoMedia(directory = demoDirectory()) {
  try {
    // Compare to the manifest compiled into the runtime, never trust a replacement manifest on disk.
    const info = await lstat(join(directory, "sha256.json"));
    if (!info.isFile() || info.size > 1024) throw new Error();
    const [video, subtitles, manifest] = await Promise.all([
      checkedFile(directory, SAMPLE_SOURCE_PATH), checkedFile(directory, "source.srt"),
      readFile(join(directory, "sha256.json"), "utf8"),
    ]);
    const actual = JSON.parse(manifest);
    if (video.length + subtitles.length + Buffer.byteLength(manifest) > 2_000_000 ||
        Object.keys(actual).length !== 2 || Object.entries(digests).some(([key, digest]) => actual[key] !== digest)) throw new Error();
    return { video, subtitles, manifest };
  } catch {
    throw new Error("示例素材缺失或内容已改变。请从同一版本的正式安装包恢复示例文件。");
  }
}
