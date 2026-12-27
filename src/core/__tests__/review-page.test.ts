import { describe, it, expect } from "vitest";
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from "fs/promises";
import { runFfmpeg } from "../cut";
import { createHash } from "node:crypto";
import { REVIEW_TAGS, validateReviewFeedback } from "../review-feedback";
import { tmpdir } from "os";
import { join } from "path";
import {
  buildReviewPageHtml,
  escapeHtml,
  loadReviewPageInputFromDir,
  parseSimpleSrt,
  serializeEmbeddedJson,
  writeReviewPage,
  writePortableReview,
  verifyReviewFeedback,
} from "../review-page";

describe("offline phone-frame review.html generator", () => {
  it("builds a self-contained zero-CDN offline HTML page with safe-zone overlays and revision prompt controls", () => {
    const html = buildReviewPageHtml({
      projectTitle: "Founder Interview Highlights",
      sourcePath: "/videos/interview.mp4",
      defaultPlatform: "tiktok",
      clips: [
        {
          id: 1,
          title: "Why Local AI Wins",
          videoSrc: "01-why-local-ai-wins.mp4",
          posterSrc: "01-why-local-ai-wins.jpg",
          durationSec: 28.4,
          sourceStartSec: 120.5,
          sourceEndSec: 148.9,
          hook: "Nobody talks about the zero-upload speed advantage",
          score: 94,
          reason: "Strong contrarian hook + concrete numbers",
          transform: { score: 82, level: "strong" },
          qa: { status: "pass", issues: [] },
          captions: [
            { startSec: 0, endSec: 2.5, text: "Nobody talks about local speed" },
            { startSec: 2.5, endSec: 5.0, text: "Zero upload wait time" },
          ],
        },
        {
          id: 2,
          title: "Low Transform Warning Clip",
          videoSrc: "02-raw-cut.mp4",
          durationSec: 19,
          transform: { score: 26, level: "warn" },
          qa: { status: "warn", issues: ["Loudness below target"] },
        },
      ],
    });

    expect(html.toLowerCase()).toContain("<!doctype html>");
    // Zero external CDN script/style dependencies
    expect(html).not.toMatch(/https?:\/\/(cdn\.|fonts\.googleapis|unpkg\.com)/i);
    // Contains interactive phone frame & safe zones for TikTok / Douyin / Reels / Shorts
    expect(html).toContain("phone-screen");
    expect(html).toContain("safe-overlay");
    expect(html).toContain('"id":"tiktok"');
    expect(html).toContain('"id":"douyin"');
    expect(html).toContain('"id":"reels"');
    expect(html).toContain('"id":"shorts"');
    // Contains Transform Score metadata, click-to-annotate controls, and revision prompt synthesizer
    expect(html).toContain("Transform Score");
    expect(html).toContain("Approve");
    expect(html).toContain("Revise");
    expect(html).toContain("Drop");
    expect(html).toContain("revision-prompt");
    expect(html).toContain("Copy Revision Prompt");
    expect(html).toContain("01-why-local-ai-wins.mp4");
  });

  it("safely escapes hostile HTML and </script> payloads in titles and captions", () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'y'`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;"
    );
    const json = serializeEmbeddedJson({ title: "</script><img src=x onerror=alert(1)>" });
    expect(json).not.toContain("</script>");
    expect(json).toContain("\\u003c/script\\u003e");

    const html = buildReviewPageHtml({
      projectTitle: "</script><script>evil()</script>",
      clips: [
        {
          id: 1,
          title: "<b>Injected</b>",
          videoSrc: "01.mp4",
          hook: "</script><svg onload=alert(1)>",
        },
      ],
    });
    // Only the two intentional <script> tags (JSON data + review app) exist
    expect((html.match(/<\/script>/gi) ?? []).length).toBe(2);
    expect(html).not.toContain("<script>evil()");
  });

  it("parses simple SRT files for live caption preview", () => {
    const cues = parseSimpleSrt(
      "1\n00:00:00,500 --> 00:00:02,250\nFirst line\n\n2\n00:00:02,500 --> 00:00:04,000\nSecond\nline\n"
    );
    expect(cues).toEqual([
      { startSec: 0.5, endSec: 2.25, text: "First line" },
      { startSec: 2.5, endSec: 4, text: "Second line" },
    ]);
  });

  it("loads clips.json + sibling .srt from an export directory and writes review.html atomically", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-review-"));
    try {
      await writeFile(
        join(dir, "clips.json"),
        JSON.stringify({
          source: "/videos/episode-12.mp4",
          exportedAt: "2026-12-18T00:00:00.000Z",
          clips: [
            {
              file: "01-highlight.mp4",
              cover: "01-highlight.jpg",
              title: "Best Moment",
              durationSec: 22.5,
              sourceStartSec: 40,
              sourceEndSec: 62.5,
              hook: "Watch what happens next",
              score: 91,
              reason: "High retention arc",
              transform: { score: 74, level: "strong" },
              qa: { status: "pass", issues: [] },
              render: { captionStyle: "hormozi-kinetic" },
            },
          ],
        }),
        "utf8"
      );
      await writeFile(
        join(dir, "01-highlight.srt"),
        "1\n00:00:00,000 --> 00:00:02,000\nWatch what happens next\n",
        "utf8"
      );

      const loaded = await loadReviewPageInputFromDir(dir, { defaultPlatform: "douyin" });
      expect(loaded.projectTitle).toBe("HotClip Review");
      expect(loaded.defaultPlatform).toBe("douyin");
      expect(loaded.clips).toHaveLength(1);
      expect(loaded.clips[0].captions).toEqual([
        { startSec: 0, endSec: 2, text: "Watch what happens next" },
      ]);

      const outPath = join(dir, "review.html");
      const receipt = await writeReviewPage(outPath, loaded);
      expect(receipt.clipCount).toBe(1);
      expect(receipt.htmlBytes).toBeGreaterThan(3000);
      const onDisk = await readFile(outPath, "utf8");
      expect(onDisk).toContain("Best Moment");
      expect(onDisk).toContain("Watch what happens next");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("portable, version-bound feedback", () => {
  const payload = (html: string) => JSON.parse(html.match(/<script id="hotclip-review-data" type="application\/json">([^<]+)<\/script>/)![1]);

  it("never embeds internal fields, unsafe HTML, source filenames or raw nested objects", () => {
    const cue = { startSec: 1, endSec: 2, text: "subtitle", extra: "PRIVATE" };
    const transform = { score: 40, level: "warn" as const, reviewer: "PRIVATE" };
    const html = buildReviewPageHtml({
      sourcePath: "/Users/PRIVATE/original.mp4", projectTitle: "C:\\PRIVATE\\project.mp4",
      clips: [{
        id: "C:\\PRIVATE\\one", videoSrc: "./final.mp4", title: "Weekly",
        reviewNote: "PRIVATE", transcriptText: "PRIVATE", reason: "PRIVATE", hook: "PRIVATE",
        teaser: "PRIVATE", keywords: ["PRIVATE"], posterSrc: "/PRIVATE/cover.jpg",
        qa: { status: "warn", issues: ["PRIVATE"] },
        captions: [cue], transform,
      }],
    });
    expect(html).not.toContain("PRIVATE");
    expect(payload(html).clips[0].captions).toEqual([{ startSec: 1, endSec: 2, text: "subtitle" }]);
    expect(payload(html).clips[0].mediaDigest).toBeNull();
    for (const videoSrc of ["../secret.mp4", "https://example.org/a.mp4", "file:///etc/a.mp4", "/root/a.mp4", "C:\\Users\\a.mp4", "a.srt"]) {
      expect(() => buildReviewPageHtml({ clips: [{ id: 1, title: "Example", videoSrc }] })).toThrow();
    }
  });

  it("binds SHA-256 to each actual copy, subtitles and source cuts, and never writes back stale feedback", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-delivery-"));
    try {
      const clip = { file: "private-name.mp4", title: "Offer A", durationSec: 35,
        sourceStartSec: 5, sourceEndSec: 40, sourcePieces: [{ startSec: 5, endSec: 40 }],
        reviewNote: "PRIVATE", products: ["PRIVATE"], text: "PRIVATE", render: { sensitiveWords: ["PRIVATE"] } };
      await writeFile(join(dir, "clips.json"), JSON.stringify({ source: "/Users/PRIVATE/file.mov", clips: [clip] }));
      await runFfmpeg(["-hide_banner", "-f", "lavfi", "-i", "color=c=red:s=160x90:r=1:d=35",
        "-metadata", "comment=/Users/PRIVATE/source.mov", "-metadata:s:v", "handler_name=PRIVATE",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", join(dir, clip.file)]);
      const video = await readFile(join(dir, clip.file));
      expect(video.includes("PRIVATE")).toBe(true);
      await writeFile(join(dir, "private-name.srt"), "1\n00:00:01,000 --> 00:00:02,000\nFirst\n");
      const input = await loadReviewPageInputFromDir(dir);
      const again = await loadReviewPageInputFromDir(dir);
      expect(input.deliveryId).not.toEqual(again.deliveryId);
      expect(input.clips[0].mediaDigest).toBe(createHash("sha256").update(video).digest("hex"));
      const pack = await writePortableReview(input);
      expect((await readdir(pack.directory)).sort()).toEqual(["media", "review.html", "review.json"]);
      expect(await readdir(join(pack.directory, "media"))).toEqual(["01.mp4"]);
      const raw = await readFile(pack.outputPath, "utf8");
      const info = await readFile(join(pack.directory, "review.json"), "utf8");
      expect(raw + info).not.toMatch(/private-name|PRIVATE|sensitiveWords|reviewNote/);
      const data = payload(raw);
      expect(JSON.parse(info).clips).toEqual(data.clips);
      const { index, id, mediaDigest, clipRevision } = data.clips[0];
      expect(clipRevision).toMatch(/^[0-9a-f]{64}$/);
      const publicVideo = await readFile(join(pack.directory, "media/01.mp4"));
      expect(publicVideo.includes("PRIVATE")).toBe(false);
      expect(mediaDigest).toBe(createHash("sha256").update(publicVideo).digest("hex"));
      for (const change of [
        { title: "Offer B" }, { sourceStartSec: 6 }, { sourcePieces: [{ startSec: 4, endSec: 39 }] },
        { captions: [{ startSec: 1, endSec: 2, text: "Different" }] },
      ]) {
        const revised = payload(buildReviewPageHtml({ ...input, clips: [{ ...input.clips[0], ...change }] }));
        expect(revised.clips[0].clipRevision).not.toBe(clipRevision);
      }
      const row = { index, id, mediaDigest, clipRevision, verdict: "revise", tags: ["Trim start"],
        notes: [{ text: "Change the price", atSec: 3 }] };
      const feedback = { format: "hotclip-review-feedback", version: 1, deliveryId: data.deliveryId, clips: [row] };
      const file = join(dir, "returned.json");
      await writeFile(file, JSON.stringify({ ...feedback, ignored: "PRIVATE" }));
      expect(await verifyReviewFeedback(pack.directory, file)).toEqual(feedback);
      expect(await verifyReviewFeedback(pack.outputPath, file)).toEqual(feedback);
      for (const patch of [
        { version: 2 }, { deliveryId: again.deliveryId }, { clips: [row, row] },
        ...[{ id: 2 }, { index: 3 }, { mediaDigest: "b".repeat(64) }, { clipRevision: "c".repeat(64) },
          { verdict: "forged" }, { tags: ["<script>"] }, { notes: [{ text: "x", atSec: 36 }] },
          { notes: [{ text: "x", atSec: -1 }] }].map((change) => ({ clips: [{ ...row, ...change }] })),
      ]) {
        expect(() => validateReviewFeedback(JSON.stringify({ ...feedback, ...patch }), data, REVIEW_TAGS)).toThrow();
      }
      await expect(writePortableReview(input, pack.directory)).rejects.toThrow(/已存在/);
      await writeFile(join(pack.directory, "review.json"), info.replace("Offer A", "Offer B"));
      await expect(verifyReviewFeedback(pack.directory, file)).rejects.toThrow(/版本变更/);
      await writeFile(join(pack.directory, "review.json"), info);
      await writeFile(join(dir, clip.file), "bbbbbbbb");
      // A fresh copy must not be a hard link to the original.
      await expect(verifyReviewFeedback(pack.directory, file)).resolves.toEqual(feedback);
      await writeFile(join(pack.directory, "media/01.mp4"), "bbbbbbbb");
      await expect(verifyReviewFeedback(pack.directory, file)).rejects.toThrow(/版本变更/);
      await rm(join(pack.directory, "media/01.mp4"));
      await expect(verifyReviewFeedback(pack.directory, file)).rejects.toThrow();
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("does not include stale subtitles when the latest export omitted SRT", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-stale-"));
    try {
      await writeFile(join(dir, "one.srt"), "1\n00:00:00,000 --> 00:00:01,000\nSTALE\n");
      for (const data of [{ clips: [{ file: "one.mp4", subtitleFile: null }] },
        { options: { subtitleFile: false }, clips: [{ file: "one.mp4" }] }]) {
        await writeFile(join(dir, "clips.json"), JSON.stringify(data));
        expect(buildReviewPageHtml(await loadReviewPageInputFromDir(dir))).not.toContain("STALE");
      }
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it.skipIf(process.platform === "win32")("rejects symlinked media and subtitles", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-delivery-link-"));
    try {
      await writeFile(join(dir, "clips.json"), JSON.stringify({ clips: [{ file: "one.mp4" }] }));
      await symlink("clips.json", join(dir, "one.mp4"));
      await expect(loadReviewPageInputFromDir(dir)).rejects.toThrow(/普通文件/);
      await rm(join(dir, "one.mp4"));
      await symlink("clips.json", join(dir, "one.srt"));
      await expect(loadReviewPageInputFromDir(dir)).rejects.toThrow(/普通文件/);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
