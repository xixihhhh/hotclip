import { describe, it, expect } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import {
  buildReviewPageHtml,
  escapeHtml,
  loadReviewPageInputFromDir,
  parseSimpleSrt,
  serializeEmbeddedJson,
  writeReviewPage,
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
      expect(loaded.projectTitle).toBe("episode-12.mp4");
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
