import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { parseCoverMetricFrames, selectQualityCoverTime } from "../cover-quality";
import { runFfmpeg } from "../cut";

describe("quality cover FFmpeg golden set", () => {
  it("rejects black/white frames and ranks the sharp frame above its blurred twin", async () => {
    const root = await mkdtemp(join(tmpdir(), "hotclip-cover-quality-"));
    const video = join(root, "golden.mkv");
    try {
      await runFfmpeg([
        "-hide_banner", "-y",
        "-f", "lavfi", "-i", "color=c=black:size=320x180:rate=24:duration=1",
        "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=24:duration=1",
        "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=24:duration=1",
        "-f", "lavfi", "-i", "color=c=white:size=320x180:rate=24:duration=1",
        "-filter_complex",
        "[0:v]format=yuv420p[v0];[1:v]gblur=sigma=14,format=yuv420p[v1];[2:v]format=yuv420p[v2];[3:v]format=yuv420p[v3];[v0][v1][v2][v3]concat=n=4:v=1:a=0[out]",
        "-map", "[out]", "-c:v", "ffv1", "-level", "3", "-g", "1", video,
      ]);

      const selection = await selectQualityCoverTime({
        videoPath: video,
        candidates: [0.5, 1.5, 2.5, 3.5].map((atSec) => ({ atSec, source: "uniform" as const, priority: 0.5 })),
        fallbackSec: 0.5,
      });
      expect(selection.mode).toBe("quality-ranked");
      expect(selection.candidatesEvaluated).toBe(4);
      expect(selection.candidatesRejected).toBeGreaterThanOrEqual(2);
      expect(selection.selectedSec).toBe(2.5);
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  }, 30_000);

  it("handles Windows CRT NaN tokens, carriage-return stats, and broadcast white cleanly", async () => {
    const winStderr = [
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] frame:0    pts:0       pts_time:0",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.blur=-1.#IND00",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.entropy.normalized_entropy.normal.Y=0.000000",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.signalstats.YLOW=235",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.signalstats.YAVG=235",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.signalstats.YHIGH=235",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.signalstats.SATAVG=0",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.signalstats.YDIF=0",
      "frame=    1 fps=0.0 q=-0.0 size=       0kB time=00:00:00.08 bitrate=N/A speed=   0x    \r[Parsed_metadata_6 @ 000001e2a3b4c5d0] frame:1    pts:1       pts_time:0.0833333",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.blur=-nan(ind)",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.entropy.normalized_entropy.normal.Y=0.150000",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.signalstats.YLOW=235",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.signalstats.YAVG=235",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.signalstats.YHIGH=235",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.signalstats.SATAVG=0",
      "[Parsed_metadata_6 @ 000001e2a3b4c5d0] lavfi.signalstats.YDIF=0",
    ].join("\r\n");

    const parsed = parseCoverMetricFrames(winStderr);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].blur).toBe(100);
    expect(parsed[1].blur).toBe(100);

    const selection = await selectQualityCoverTime({
      videoPath: "C:\\Users\\test\\golden.mkv",
      candidates: [{ atSec: 3.5, source: "uniform", priority: 0.5 }],
      fallbackSec: 0.5,
      probe: async () => parsed[1],
    });
    expect(selection.mode).toBe("fallback");
    expect(selection.candidatesRejected).toBe(1);
  });
});
