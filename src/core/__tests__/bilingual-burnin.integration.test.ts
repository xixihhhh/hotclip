import { describe, it, expect } from "vitest";
import { mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { spawn } from "child_process";
import { resolveFfmpegPath } from "../binaries";
import { escapeFilterPath, runFfmpeg } from "../cut";
import { probeMedia } from "../probe";
import { buildBilingualSubtitles, exportBilingualAss } from "../../shared/bilingual-subtitles";

function measureFrameAverageLuma(videoPath: string, atSec: number): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      resolveFfmpegPath(),
      [
        "-hide_banner",
        "-ss",
        atSec.toFixed(2),
        "-i",
        videoPath,
        "-frames:v",
        "1",
        "-vf",
        "signalstats,metadata=print:file=-",
        "-f",
        "null",
        "-",
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let out = "";
    child.stdout.on("data", (d: Buffer) => {
      out += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`signalstats exited ${code}`));
        return;
      }
      const m = /lavfi\.signalstats\.YAVG=([\d.]+)/.exec(out);
      resolvePromise(m ? Number(m[1]) : 0);
    });
  });
}

describe("bilingual dual-style ASS FFmpeg hard-burn integration", () => {
  it("burns optically wrapped dual-style ASS subtitles onto video and renders visible pixels", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-bilingual-burnin-"));
    try {
      const baseVideo = join(dir, "base.mp4");
      const assPath = join(dir, "bilingual.ass");
      const burnedVideo = join(dir, "burned.mp4");
      const fontsDir = resolve(__dirname, "..", "..", "..", "resources", "fonts");

      // Create 3s black 1280x720 test video
      await runFfmpeg([
        "-hide_banner",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=1280x720:r=24:d=3",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        baseVideo,
      ]);

      const doc = buildBilingualSubtitles(
        [
          {
            startSec: 0.2,
            endSec: 2.6,
            text: "欢迎使用「HotClip v0.43.0」双语光学断行引擎，中英混排绝不出错！",
          },
        ],
        [
          {
            startSec: 0.2,
            endSec: 2.6,
            text: "Welcome to HotClip v0.43.0 bilingual optical layout & CPS engine!",
          },
        ],
        {
          vertical: false,
          playResX: 1280,
          playResY: 720,
          maxPrimaryUnits: 28,
          maxSecondaryUnits: 42,
          primaryStyle: { fontSize: 54, primaryColor: "#FFFFFF", marginV: 110 },
          secondaryStyle: { fontSize: 34, primaryColor: "#FFE28A", marginV: 44 },
        }
      );

      await writeFile(assPath, exportBilingualAss(doc), "utf8");

      const filter = `subtitles=filename='${escapeFilterPath(assPath)}':fontsdir='${escapeFilterPath(fontsDir)}'`;
      await runFfmpeg([
        "-hide_banner",
        "-y",
        "-i",
        baseVideo,
        "-vf",
        filter,
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        burnedVideo,
      ]);

      const info = await probeMedia(burnedVideo);
      expect(info.hasVideo).toBe(true);
      expect(info.width).toBe(1280);
      expect(info.height).toBe(720);
      expect(info.durationSec).toBeGreaterThan(2.5);

      // Pure black in limited-range BT.709 has YAVG ~16; burned white/yellow subtitles raise YAVG noticeably
      const blankLuma = await measureFrameAverageLuma(baseVideo, 1.2);
      const burnedLuma = await measureFrameAverageLuma(burnedVideo, 1.2);
      expect(burnedLuma).toBeGreaterThan(blankLuma + 1.5);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
