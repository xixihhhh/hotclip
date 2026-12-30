import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveFfmpegPath, resolveFfprobePath } from "../binaries";
import { runFfmpeg } from "../cut";
import { probeMedia } from "../probe";
import { recipeLibrary } from "../recipe-library";
import { reviewMediaDigest, verifyReviewFeedback } from "../review-page";
import { executeTool } from "../../mcp/server";
import { parseSubtitleTranscript } from "../../shared/subtitle-import";

const exec = promisify(execFile);
let dir: string;
let video: string;
let track: string;
let cuts: string;

async function clip(...args: string[]) {
  const { stdout } = await exec(process.execPath, [
    "--import", "tsx", "src/cli/index.ts", "clip", ...args, "--json",
  ], { timeout: 90_000, env: { ...process.env, HOTCLIP_LLM_BASE_URL: "", HOTCLIP_LLM_MODEL: "", HOTCLIP_LLM_API_KEY: "" } });
  return JSON.parse(stdout);
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "hotclip-recipe-media-"));
  video = join(dir, "source.mp4");
  track = join(dir, "base.srt");
  cuts = join(dir, "cuts.json");
  await runFfmpeg([
    "-v", "error", "-f", "lavfi", "-i",
    "color=c=0x174641:s=480x270:r=12:d=6,drawbox=x=0:y=0:w=150:h=105:color=red:t=fill,drawbox=x=175:y=20:w=120:h=38:color=white:t=fill:enable='between(t,2,4)'",
    "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=6",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", video,
  ]);
  await writeFile(track, "1\n00:00:01,000 --> 00:00:01,500\nNew\n\n2\n00:00:03,900 --> 00:00:04,750\nBrand\n");
  await writeFile(cuts, JSON.stringify([{ startSec: 0.5, endSec: 5, title: "Chapter 04" }]));
}, 30_000);
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

describe("real offline recipe exports", () => {
  for (const { id, recipe } of recipeLibrary) {
    it("CLI renders and decodes " + id + " with the declared layout", async () => {
      const out = join(dir, id);
      const result = await clip(video, "--recipe", resolve("docs/recipes", id + ".hotclip.json"),
        "--clips", cuts, "--subtitles", track, "--no-jump-cut", "--out", out);
      expect(result.clips).toHaveLength(id === "course-chapter-reel" ? 2 : 1);
      for (const [index, row] of result.clips.entries()) {
        const info = await probeMedia(row.path);
        const folder = index ? join(out, "横屏") : out;
        const receipt = JSON.parse(await readFile(join(folder, "clips.json"), "utf8"));
        expect([info.width, info.height, info.frameCount, info.hasAudio]).toEqual(index ? [1920, 1080, 54, true] : [1080, 1920, 54, true]);
        expect(receipt.clips[0].render).toMatchObject({
          captionsBurned: true, captionStyle: recipe.settings.captionStyle,
          reframe: index ? "none" : recipe.settings.gameCameraEnabled ? "game-camera" : "center-crop",
        });
        expect(receipt.options.titleCard).toBe(recipe.settings.titleCard);
        expect(receipt.options.gameCamera).toEqual(recipe.settings.cameraRegion);
        expect(receipt.clips[0].cutLock.segments).toEqual([{ startSec: 0.5, endSec: 5 }]);
        await runFfmpeg(["-v", "error", "-xerror", "-i", row.path, "-f", "null", "-"]);
        const { stdout } = await exec(resolveFfmpegPath(), ["-v", "error", "-i", row.path,
          "-vf", "scale=108:192", "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], { encoding: "buffer" });
        const rgb = (x: number, y: number) => [...stdout.subarray((y * 108 + x) * 3, (y * 108 + x) * 3 + 3)];
        if (recipe.settings.gameCameraEnabled) {
          expect(rgb(54, 30)[0]).toBeGreaterThan(200);  // upper facecam is the red source inset
          expect(rgb(54, 135)[0]).toBeLessThan(100); // full gameplay remains in the lower pane
        }
        if (recipe.settings.chapterLayout) {
          const blue = [...Array(108 * 40).keys()].filter((i) => {
            const [r, g, b] = rgb(i % 108, Math.floor(i / 108));
            return b > 115 && b > g + 30 && b > r + 45;
          });
          expect(blue.length).toBeGreaterThan(30); // chapter plate in the top safe area of BOTH versions
          expect(Math.min(...blue)).toBeGreaterThan(108 * 10);
        }
      }
    }, 120_000);
  }
});

describe("locked captions over real media", () => {
  it("exports edits at a shared cut only with their own cue in --captions-only", async () => {
    const ranges = [{ startSec: 0.5, endSec: 1.5 }, { startSec: 1.5, endSec: 2.5 }];
    const selection = join(dir, "adjacent-cuts.json");
    const edited = join(dir, "point-edits.json");
    await writeFile(selection, JSON.stringify(ranges));
    await writeFile(edited, JSON.stringify({ segments: [
      { ...ranges[0], text: "Hello “新词” again there!", words: [
        { startSec: 0.5, endSec: 1, text: "Hello", speaker: 0 },
        { startSec: 1, endSec: 1.5, text: "again", speaker: 1 },
      ] },
      { ...ranges[1], text: "新！ Next done.", words: [{ ...ranges[1], text: "Next", speaker: 1 }] },
    ] }));
    const result = await clip(video, "--captions-only", "--clips", selection, "--subtitles", edited,
      "--no-vertical", "--out", join(dir, "adjacent"));
    expect(result.clips).toHaveLength(2);
    for (const [i, row] of result.clips.entries()) {
      expect(row.cutLock).toMatchObject({ segments: [ranges[i]], frameCount: 12 });
      const srt = await readFile(row.path.replace(/\.mp4$/, ".srt"), "utf8");
      const parsed = parseSubtitleTranscript(srt, "srt", 1);
      expect(parsed.segments.map(s => s.text.replace(/\s/g, ""))).toEqual(
        i === 0 ? ["Hello", "“新词”againthere!"] : ["新！Nextdone."]);
    }
  }, 120_000);

  it("keeps normalized audio on the sample clock through a splice and the AAC tail", async () => {
    const selection = join(dir, "spliced-audio.json");
    await writeFile(selection, JSON.stringify([{ startSec: 0.5, endSec: 5.5, pieces: [
      { startSec: 0.5, endSec: 2.5 }, { startSec: 3.5, endSec: 5.5 },
    ] }]));
    const result = await clip(video, "--captions-only", "--clips", selection, "--subtitles", track,
      "--no-vertical", "--out", join(dir, "spliced-audio"));
    const { stdout } = await exec(resolveFfprobePath(), ["-v", "error", "-select_streams", "a:0",
      "-show_entries", "stream=sample_rate,duration:packet=pts", "-of", "json", join(result.reviewDirectory, "media", "01.mp4")]);
    const { streams, packets } = JSON.parse(stdout);
    expect(Number(streams[0].sample_rate)).toBe(48000);
    expect(Math.abs(Number(streams[0].duration) - 4)).toBeLessThan(0.025);
    expect(packets.length).toBeGreaterThan(180);
    for (let i = 1; i < packets.length; i++) {
      expect(Math.abs(packets[i].pts - packets[i - 1].pts - 1024)).toBeLessThanOrEqual(1);
    }
  }, 120_000);

  it("preserves every frame time, the 2.4s pause and all audio while replacing the delivery and rejecting old approval", async () => {
    const out = join(dir, "corrected");
    const first = await clip(video, "--captions-only", "--clips", cuts, "--subtitles", track, "--no-vertical", "--out", out);
    const firstClip = first.clips[0];
    const firstReview = JSON.parse(await readFile(join(first.reviewDirectory, "review.json"), "utf8"));
    const approval = join(dir, "approved.json");
    const { index, id, mediaDigest, clipRevision } = firstReview.clips[0];
    await writeFile(approval, JSON.stringify({ format: "hotclip-review-feedback", version: 1, deliveryId: first.deliveryId,
      clips: [{ index, id, mediaDigest, clipRevision, verdict: "approve", tags: [], notes: [] }] }));
    expect((await verifyReviewFeedback(first.reviewDirectory, approval)).clips[0].verdict).toBe("approve");
    const words = join(dir, "edited.json");
    await writeFile(words, JSON.stringify({ segments: [{ text: "New BrandX", startSec: 1, endSec: 4.75, words: [
      { text: "New", startSec: 1, endSec: 1.5 }, { text: "Brand", startSec: 3.9, endSec: 4.75 },
    ] }] }));
    const second = JSON.parse(await executeTool("clip_video", {
      videoPath: video, clipsPath: join(out, "clips.json"), subtitlePath: words, captionsOnly: true, outDir: out,
    }));
    const secondClip = second.clips[0];
    expect(secondClip.cutLock).toEqual(firstClip.cutLock);
    expect(secondClip.cutLock.frameCount).toBe(54);
    expect(second.deliveryId).not.toBe(first.deliveryId);
    expect(secondClip.mediaDigest).not.toBe(firstClip.mediaDigest);
    expect(secondClip.mediaDigest).toBe(await reviewMediaDigest(secondClip.path));
    expect(await readFile(secondClip.path.replace(/\.mp4$/, ".srt"), "utf8")).toContain(
      "00:00:00,500 --> 00:00:01,000\nNew\n\n2\n00:00:03,400 --> 00:00:04,250\nBrandX");
    const secondReview = JSON.parse(await readFile(join(second.reviewDirectory, "review.json"), "utf8"));
    expect(secondReview.deliveryId).toBe(second.deliveryId);
    expect(secondReview.clips[0].mediaDigest).not.toEqual(mediaDigest);
    expect(secondReview.clips[0].mediaDigest).toBe(secondClip.reviewMediaDigest);
    expect(secondReview.clips[0].clipRevision).not.toEqual(clipRevision);
    const original = join(first.reviewDirectory, "media", "01.mp4");
    const changed = join(second.reviewDirectory, "media", "01.mp4");
    const signatures = async (file: string) => {
      const { stdout } = await exec(resolveFfmpegPath(), ["-v", "error", "-i", file, "-map", "0:v:0", "-map", "0:a:0",
        "-vf", "crop=32:32:208:24,scale=1:1,format=gray,lut=y='if(gt(val,125),255,0)'", "-f", "framemd5", "-"]);
      return stdout;
    };
    // This source has a timed white flash in a patch outside the caption area.
    expect(await signatures(changed)).toEqual(await signatures(original));
    await expect(verifyReviewFeedback(second.reviewDirectory, approval)).rejects.toThrow();
    expect((await verifyReviewFeedback(first.reviewDirectory, approval)).clips[0].verdict).toBe("approve");
  }, 120_000);

  it("replays an automatic jump cut without recalculating it and stages failures away from the approved files", async () => {
    const original = join(dir, "auto");
    const silent = join(dir, "auto-source.mp4");
    await runFfmpeg(["-v", "error", "-i", video, "-c:v", "copy", "-an", silent]);
    const previous = await clip(silent, "--recipe", "weekly-recap", "--no-vertical", "--jump-cut",
      "--clips", cuts, "--subtitles", track, "--out", original);
    const input = join(original, "clips.json");
    const exported = previous.clips[0];
    expect(exported.cutLock.segments).toHaveLength(2);
    const revised = join(dir, "auto-correction.srt");
    await writeFile(revised, (await readFile(track, "utf8")).replace("Brand", "BrandX"));
    const corrected = await clip(silent, "--captions-only", "--clips", input, "--subtitles", revised, "--out", original);
    expect(corrected.clips[0].cutLock).toEqual(exported.cutLock);
    const receipt = await readFile(input, "utf8");
    const corrupt = JSON.parse(receipt);
    corrupt.clips[0].cutLock.frameCount++;
    const wrong = join(dir, "mismatch.json");
    await writeFile(wrong, JSON.stringify(corrupt));
    const files = await readdir(original);
    await expect(clip(silent, "--captions-only", "--clips", wrong, "--subtitles", track, "--out", original)).rejects.toThrow(/帧数/);
    expect(await readdir(original)).toEqual(files);
    expect(await readFile(input, "utf8")).toBe(receipt);
    expect(await reviewMediaDigest(exported.path)).toBe(corrected.clips[0].mediaDigest);
  }, 120_000);

  it("keeps non-contiguous video-only cuts verbatim and never reinserts dialogue in between", async () => {
    const silent = join(dir, "silent.mp4");
    await runFfmpeg(["-v", "error", "-i", video, "-c:v", "copy", "-an", silent]);
    const multi = join(dir, "segments.json");
    const segments = [{ startSec: 0.5, endSec: 1.75 }, { startSec: 3.75, endSec: 5 }];
    await writeFile(multi, JSON.stringify([{ startSec: 0.5, endSec: 5, segments }]));
    const subtitle = join(dir, "tokens.json");
    await writeFile(subtitle, JSON.stringify([
      { startSec: 1, endSec: 1.5, text: "um" }, { startSec: 2, endSec: 3, text: "dropped" },
      { startSec: 4, endSec: 4.5, text: "BrandX" },
    ]));
    const args = [silent, "--captions-only", "--no-vertical", "--subtitles", subtitle];
    const first = await clip(...args, "--clips", multi, "--out", join(dir, "multi"));
    const second = await clip(...args, "--clips", join(dir, "multi", "clips.json"), "--out", join(dir, "multi2"));
    const row = second.clips[0];
    expect(row.cutLock).toMatchObject({ segments, frameCount: 30 });
    expect(row.cutLock).toEqual(first.clips[0].cutLock);
    expect(row.mediaDigest).not.toEqual(first.clips[0].mediaDigest);
    const srt = await readFile(row.path.replace(/\.mp4$/, ".srt"), "utf8");
    expect(srt).toContain("um");
    expect(srt).not.toContain("dropped");
    expect(srt).toContain("00:00:01,500 --> 00:00:02,000\nBrandX");
    const sidecar = row.path.replace(/\.mp4$/, ".srt");
    await writeFile(sidecar, srt.replace("BrandX", "ACME"));
    const revised = await clip(silent, "--captions-only", "--subtitles", sidecar,
      "--clips", join(dir, "multi2", "clips.json"), "--out", join(dir, "multi3"));
    expect(revised.clips[0].cutLock).toEqual(row.cutLock);
    expect(await readFile(revised.clips[0].path.replace(/\.mp4$/, ".srt"), "utf8")).toBe(srt.replace("BrandX", "ACME"));
  }, 120_000);
});
