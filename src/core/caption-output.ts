import { lstat, mkdir, mkdtemp, readdir, rename, rm, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import type { ExportedClip } from "./export";

/** A re-render may target an existing batch. Keep the old working files and
 * approvals usable until all clips, frame checks and review packs succeed. */
export async function stageCaptionOutput(
  inputPath: string,
  outDir: string,
  produce: (stage: string) => Promise<ExportedClip[]>,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const source = await stat(inputPath);
  await mkdir(outDir, { recursive: true });
  const stage = await mkdtemp(join(outDir, ".hotclip-captions-"));
  const destination = (path: string) => join(outDir, relative(stage, path));
  const moves: { from: string; to: string }[] = [];
  async function collect(dir: string) {
    for (const item of await readdir(dir, { withFileTypes: true })) {
      const from = join(dir, item.name);
      const to = destination(from);
      const prior = await lstat(to).catch((e) => { if (e.code !== "ENOENT") throw e; return null; });
      if (resolve(to) === resolve(inputPath) || (prior && source.dev === prior.dev && source.ino === prior.ino)) {
        throw new Error("导出会覆盖原片，请另选输出目录");
      }
      if (prior && item.isDirectory() && prior.isDirectory() && !item.name.startsWith("review-")) {
        await collect(from);
      } else {
        if (prior && (!item.isFile() || !prior.isFile())) throw new Error("目标文件冲突，请另选输出目录");
        moves.push({ from, to });
      }
    }
  }
  try {
    const clips = await produce(stage);
    await collect(stage);
    const current = await stat(inputPath);
    if (source.dev !== current.dev || source.ino !== current.ino || source.size !== current.size || source.mtimeMs !== current.mtimeMs) {
      throw new Error("导出时原片发生变化，请重新选择原片");
    }
    signal?.throwIfAborted();
    // Each rename is on the same filesystem. Publish the new index last.
    moves.sort((a, b) => Number(a.from.endsWith("clips.json")) - Number(b.from.endsWith("clips.json")));
    for (const { from, to } of moves) await rename(from, to);
    return clips.map((clip) => ({
      ...clip, path: destination(clip.path),
      ...(clip.coverPath ? { coverPath: destination(clip.coverPath) } : {}),
      ...(clip.reviewDirectory ? { reviewDirectory: destination(clip.reviewDirectory) } : {}),
    }));
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
