import { describe, it, expect } from "vitest";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runMultiCamDemo } from "../multicam-render";

describe("Multi-Cam Real FFmpeg Integration (GCC-PHAT Sync + Auto-Director + Ripple Render)", () => {
  it(
    "recovers exact ms offsets within +-15ms on real offset MP4s and renders a playable switched MP4 verified by ffprobe",
    async () => {
      const workDir = await mkdtemp(join(tmpdir(), "hotclip-multicam-demo-"));
      try {
        const demo = await runMultiCamDemo(workDir, { width: 480, height: 270, fps: 24 });

        // 1. Real GCC-PHAT accuracy on FFmpeg-extracted PCM from offset MP4s
        expect(demo.syncReport.allLocked).toBe(true);
        const camA = demo.syncReport.angles.find((a) => a.id === "CAM_A")!;
        const camB = demo.syncReport.angles.find((a) => a.id === "CAM_B")!;
        const wide = demo.syncReport.angles.find((a) => a.id === "WIDE")!;

        expect(camA.offsetMs).toBe(0);
        expect(Math.abs(camB.offsetMs - demo.groundTruthOffsetsMs.CAM_B)).toBeLessThanOrEqual(15);
        expect(Math.abs(wide.offsetMs - demo.groundTruthOffsetsMs.WIDE)).toBeLessThanOrEqual(15);
        expect(camB.confidence).toBeGreaterThanOrEqual(0.75);
        expect(wide.confidence).toBeGreaterThanOrEqual(0.75);

        // 2. Auto-Director + Filler-word ripple edit verification
        expect(demo.directorPlan.stats.openingWideIncluded).toBe(true);
        expect(demo.directorPlan.stats.crosstalkCuts).toBeGreaterThanOrEqual(1);
        expect(demo.compiledEdit.deletedWordIds.sort()).toEqual(["w05", "w09", "w13"]);
        expect(demo.compiledEdit.savedMs).toBeGreaterThan(1000);
        expect(demo.compiledEdit.audioSplices.length).toBeGreaterThanOrEqual(2);

        // 3. Real FFmpeg rendered multi-cam MP4 verified via ffprobe
        const mp4Stat = await stat(demo.files.programMp4);
        expect(mp4Stat.size).toBeGreaterThan(20_000);
        expect(demo.renderResult.probe.hasVideo).toBe(true);
        expect(demo.renderResult.probe.hasAudio).toBe(true);
        expect(demo.renderResult.probe.width).toBe(480);
        expect(demo.renderResult.probe.height).toBe(270);
        expect(demo.renderResult.durationDeltaSec).toBeLessThanOrEqual(0.35);

        // 4. Portable CutBridge & CutStudio JSON bundles written with zero host path leakage
        const patchRaw = await readFile(demo.files.cutBridgePatchJson, "utf8");
        const studioRaw = await readFile(demo.files.cutStudioProjectJson, "utf8");
        expect(patchRaw).not.toContain(workDir);
        expect(studioRaw).not.toContain(workDir);
        expect(JSON.parse(patchRaw).schema).toBe("cutbridge.timeline-patch.v1");
        expect(JSON.parse(studioRaw).schema).toBe("cutstudio.project.v1");
      } finally {
        await rm(workDir, { recursive: true, force: true });
      }
    },
    60_000
  );
});
