// Run with node --import tsx tools/smoke-review.mjs. Requires Chrome and playwright-core.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { cp, mkdtemp, readFile, rm, unlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const { loadReviewPageInputFromDir, writeReviewPage, writePortableReview, verifyReviewFeedback } = require("../src/core/review-page.ts");

const root = await mkdtemp(join(tmpdir(), "hotclip-review-smoke-"));
const media = join(root, "final.mp4");
const html = join(root, "review.html");
const note = "Old feedback belongs to A";
const errors = [];
const server = createServer(async (req, res) => {
  const path = req.url === "/review.html" ? html : req.url === "/final.mp4" ? media : null;
  const bytes = path && await readFile(path).catch(() => null);
  if (!bytes) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "Content-Type": path === html ? "text/html; charset=utf-8" : "video/mp4" }).end(bytes);
});
let browser;
try {
  const videos = {};
  for (const [name, color, duration] of [["A", "red", 35], ["B", "green", 35], ["short", "blue", 2]]) {
    const path = join(root, name + ".mp4");
    execFileSync(process.env.FFMPEG_PATH || require("ffmpeg-static"), ["-loglevel", "error", "-f", "lavfi", "-i",
      "color=c=" + color + ":s=320x180:r=25:d=" + duration, "-c:v", "libx264", "-pix_fmt", "yuv420p", path]);
    videos[name] = await readFile(path);
  }
  const size = Math.max(videos.A.length, videos.B.length) + 8;
  for (const name of ["A", "B"]) {
    const pad = Buffer.alloc(size - videos[name].length);
    pad.writeUInt32BE(pad.length);
    pad.write("free", 4);
    videos[name] = Buffer.concat([videos[name], pad]);
  }
  async function swap(name) {
    await unlink(media).catch(() => {});
    if (name === "missing") return;
    await writeFile(media, videos[name]);
    await utimes(media, 1700000000, 1700000000);
  }
  await swap("A");
  await writeFile(join(root, "clips.json"), JSON.stringify({ source: "/Users/PRIVATE/source.mov",
    clips: [{ file: "final.mp4", title: "Offer", durationSec: 35, reviewNote: "PRIVATE", text: "PRIVATE",
      sensitiveWords: ["PRIVATE"], qa: { status: "warn", issues: ["PRIVATE"] } }] }));
  await writeFile(join(root, "final.srt"), "1\n00:00:00,000 --> 00:00:02,000\nNew Brand\n");
  const delivery = await loadReviewPageInputFromDir(root, { projectTitle: "Weekly" });
  await writeReviewPage(html, delivery);
  assert(!String(await readFile(html)).includes("PRIVATE"));
  const pack = await writePortableReview(delivery);
  await new Promise((resolve, reject) => server.once("error", reject).listen(4352, "127.0.0.1", resolve));
  browser = await chromium.launch({ channel: "chrome", headless: true, chromiumSandbox: true, args: ["--use-mock-keychain", "--disable-background-networking"] });
  console.log("Chrome", browser.version(), "equal size:", size, "bytes");
  for (const mode of ["file", "http"]) {
    const local = mode === "file";
    const context = await browser.newContext({ offline: local, viewport: { width: 1440, height: 1024 } });
    const url = local ? pathToFileURL(html).href : "http://127.0.0.1:4352/review.html";
    const feedbackPath = join(root, mode + ".json");
    async function visit(target, file, state) {
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(target);
      if (local && file) {
        await page.waitForSelector('#media-status[data-state="manual"], #media-status[data-state="changed"]');
        assert.equal(await page.locator("[data-verdict=approve]").isDisabled(), true);
        assert(!(await page.locator("#revision-prompt").inputValue()).includes(note));
        await page.locator("#verify-media").setInputFiles(file);
      }
      await page.waitForSelector('#media-status[data-state="' + state + '"]');
      await page.waitForFunction(() => document.querySelector("video").readyState >= 2 || document.querySelector("video").error);
      return page;
    }
    for (const name of ["A", "reopen", "B", "short", "missing"]) {
      if (name !== "reopen") await swap(name);
      const valid = name === "A" || name === "reopen";
      const page = await visit(url, name === "missing" ? null : media, valid ? "verified" : name === "missing" ? "missing" : "changed");
      if (name === "A") {
        await page.locator("[data-verdict=approve]").click();
        await page.locator("#note-input").fill(note);
        await page.locator("#add-note-btn").click();
        const download = page.waitForEvent("download");
        await page.locator("#download-feedback").click();
        await (await download).saveAs(feedbackPath);
        assert.equal((await verifyReviewFeedback(root, feedbackPath)).clips[0].notes[0].text, note);
      }
      const obs = await page.evaluate((text) => ({
        duration: document.querySelector("video").duration || 0, error: document.querySelector("video").error?.code || 0,
        approved: document.querySelector("[data-verdict=approve]").classList.contains("active"),
        prompt: document.querySelector("#revision-prompt").value.includes(text),
        history: document.querySelector("#history").textContent.includes(text),
        exportDisabled: document.querySelector("#download-feedback").disabled,
      }), note);
      console.log(mode, name, JSON.stringify(obs));
      assert.equal(obs.approved, valid);
      assert.equal(obs.prompt, valid);
      assert.equal(obs.history, !valid);
      assert.equal(obs.exportDisabled, !valid);
      if (name === "missing") assert.equal(obs.error, 4);
      if (!valid) {
        await assert.rejects(verifyReviewFeedback(root, feedbackPath));
        await page.locator("#import-feedback").setInputFiles(feedbackPath);
        await page.waitForFunction(() => document.querySelector("#feedback-status").textContent.includes("不匹配"));
        assert(await page.locator("#apply-feedback").isHidden());
      }
      await page.close();
    }
    if (local) {
      const recipient = join(root, "recipient");
      await cp(pack.directory, recipient, { recursive: true });
      const reviewer = await visit(pathToFileURL(join(recipient, "review.html")).href, join(recipient, "media/01.mp4"), "verified");
      await reviewer.locator("#note-input").fill(note);
      await reviewer.locator("#add-note-btn").click();
      const download = reviewer.waitForEvent("download");
      await reviewer.locator("#download-feedback").click();
      const returned = join(root, "returned.json");
      await (await download).saveAs(returned);
      await reviewer.close();
      assert.equal((await verifyReviewFeedback(pack.directory, returned)).clips[0].notes[0].text, note);
      const page = await visit(pathToFileURL(pack.outputPath).href, join(pack.directory, "media/01.mp4"), "verified");
      await page.locator("#import-feedback").setInputFiles(returned);
      await page.waitForSelector("#apply-feedback");
      assert(!(await page.locator("#revision-prompt").inputValue()).includes(note));
      await page.locator("#apply-feedback").click();
      assert((await page.locator("#revision-prompt").inputValue()).includes(note));
      await page.locator("#import-feedback").setInputFiles(returned);
      await page.locator("#apply-feedback").click();
      assert.equal(await page.locator("#notes-list li").count(), 1);
      await page.close();
      await swap("A");
      await writeReviewPage(html, { ...delivery, clips: [{ ...delivery.clips[0], title: "New offer" }] });
      const revised = await visit(url, media, "verified");
      assert(!(await revised.locator("#revision-prompt").inputValue()).includes(note));
      assert((await revised.locator("#history").textContent()).includes(note));
      await assert.rejects(verifyReviewFeedback(root, feedbackPath));
      await revised.close();
      await writeReviewPage(html, delivery);
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log("Verified offline and HTTP delivery, read-only history, JSON import and rejection.");
} finally {
  await browser?.close();
  server.close();
  await rm(root, { recursive: true, force: true });
}
