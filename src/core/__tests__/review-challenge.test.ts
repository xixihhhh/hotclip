import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveFfmpegPath, resolveFfprobePath } from "../binaries";
import { parseRecipe, shareRecipe } from "../episode-recipes";
import { REVIEW_TAGS, revisionMaterial, validateReviewFeedback } from "../review-feedback";

const html = readFileSync("docs/review-challenge.html", "utf8");
const embedded = (id: string) => JSON.parse(html.split(`<script id="${id}" type="application/json">`)[1].split("</script>")[0]);
const { deliveries, approvals, recipe, measurements } = embedded("evidence");
const videos = (embedded("movies") as string[]).map(base64 => Buffer.from(base64, "base64"));
const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

describe("the single-file review challenge", () => {
  it("publishes real, independent approvals and a sanitized recipe without project data", () => {
    expect(videos).toHaveLength(2);
    expect(videos[0].equals(videos[1])).toBe(false);
    expect(shareRecipe(parseRecipe(JSON.stringify(recipe)))).toEqual(recipe);
    expect(recipe.name).toBe("HotClip style");
    for (const i of [0, 1]) {
      const clip = deliveries[i].clips[0];
      expect(sha(videos[i])).toBe(clip.mediaDigest);
      expect(sha(revisionMaterial(clip))).toBe(clip.clipRevision);
      const approved = validateReviewFeedback(JSON.stringify(approvals[i]), deliveries[i], REVIEW_TAGS);
      expect(approved.clips[0].verdict).toBe("approve");
      expect(clip.captions[0].text).toBe(i === 0 ? "Platform 04" : "Platform 07");
    }
    expect(deliveries[0].deliveryId).not.toBe(deliveries[1].deliveryId);
    expect(() => validateReviewFeedback(JSON.stringify(approvals[0]), deliveries[1], REVIEW_TAGS)).toThrow();
    const relabeled = { ...approvals[0], deliveryId: deliveries[1].deliveryId };
    expect(() => validateReviewFeedback(JSON.stringify(relabeled), deliveries[1], REVIEW_TAGS)).toThrow();
  });

  it("decodes both embedded MP4s and checks every frame, timestamp and audio sample", () => {
    const { frameCount, fps, sourceFrames, segments } = measurements;
    expect(measurements.frameOffset).toBe(0);
    expect(measurements.pcmDiff).toBe(0);
    expect(frameCount).toBe(64);
    expect(fps).toBe(16);
    expect(segments).toEqual([{ startSec: 0.5, endSec: 2.5 }, { startSec: 4.5, endSec: 6.5 }]);
    const decoded = videos.map(input => {
      const probe = JSON.parse(execFileSync(resolveFfprobePath(), ["-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=time_base:frame=best_effort_timestamp", "-of", "json", "pipe:0"], { input, encoding: "utf8" }));
      expect(probe.streams[0].time_base).toBe(measurements.time_base);
      const [num, den] = measurements.time_base.split("/").map(Number);
      expect(probe.frames).toHaveLength(frameCount);
      const ff = (...args: string[]) => execFileSync(resolveFfmpegPath(), ["-v", "error", "-xerror", "-i", "pipe:0", ...args, "-"], { input });
      const codes = ff("-vf", "scale=960:540,crop=144:4:782:36,format=gray", "-vsync", "0", "-f", "rawvideo");
      expect(codes.length).toBe(frameCount * 576);
      for (let i = 0; i < frameCount; i++) {
        const pts = probe.frames[i].best_effort_timestamp;
        expect(pts).toBe(measurements.pts[i]);
        expect(pts * num * fps).toBe(i * den);
        let code = 0;
        for (let bit = 0; bit < 8; bit++) code = (code << 1) | Number(codes[i * 576 + 8 + bit * 18] > 150);
        expect(code).toBe(sourceFrames[i]);
        expect(code).toBe(i + (i < 32 ? 8 : 40));
      }
      const aac = ff("-map", "0:a:0", "-c:a", "copy", "-f", "adts");
      expect(sha(aac)).toBe(measurements.aacSHA256);
      return ff("-map", "0:a:0", "-f", "s16le");
    });
    // AAC decoders can retain or remove the last packet's padding. Compare
    // A and A′ with the same decoder, including all of its output samples.
    expect(decoded[0].length).toBeGreaterThanOrEqual(4 * 48000 * 2);
    expect(decoded[0].some(n => n !== 0)).toBe(true);
    expect(decoded[0].equals(decoded[1])).toBe(true);
  }, 30_000);
});
