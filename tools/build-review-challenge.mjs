// Run from the repository root with node --import tsx tools/build-review-challenge.mjs.
// No customer media or model access. Each run creates genuinely new review identities.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { stationFrame } from "./review-scene.mjs";

const require = createRequire(import.meta.url);
const { resolveFfmpegPath, resolveFfprobePath } = require("../src/core/binaries.ts");
const { REVIEW_TAGS, revisionMaterial, validateReviewFeedback } = require("../src/core/review-feedback.ts");
const { serializeEmbeddedJson, verifyReviewFeedback } = require("../src/core/review-page.ts");
const root = resolve("release/review-challenge");
await mkdir(root, { recursive: true });
const dir = await mkdtemp(join(root, "render-"));
console.log(dir);
const ff = (...args) => execFileSync(resolveFfmpegPath(), ["-v", "error", "-xerror", ...args], { maxBuffer: 24 << 20 });
const cli = (...args) => JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "src/cli/index.ts", ...args, "--json"],
  { encoding: "utf8", env: { PATH: process.env.PATH, HOME: dir, APPDATA: dir, XDG_CONFIG_HOME: dir, TMPDIR: dir, SystemRoot: process.env.SystemRoot } }));
const sha = data => createHash("sha256").update(data).digest("hex");
const source = join(dir, "source.mp4");
const cuts = join(dir, "cuts.json");
const recipePath = join(dir, "platform.hotclip.json");
const segments = [{ startSec: 0.5, endSec: 2.5 }, { startSec: 4.5, endSec: 6.5 }];
const fps = 16;
const expectedFrames = segments.flatMap(({ startSec, endSec }) =>
  Array.from({ length: fps * (endSec - startSec) }, (_, i) => startSec * fps + i));
await writeFile(cuts, JSON.stringify([{ startSec: 0.5, endSec: 6.5, title: "Coastal Express", pieces: segments }]));
await writeFile(join(dir, "style.json"), JSON.stringify({
  format: "hotclip-episode", version: 1, name: "Coastal Express",
  settings: { vertical: false, captionStyle: "minimal", titleCard: false, jumpCut: false },
  brand: { highlightColor: "#FFC04B" }, assets: {},
}));
const recipe = cli("sanitize-recipe", join(dir, "style.json"), "--out", recipePath);

async function makeSource(page) {
  for (let frame = 0; frame < 7 * fps; frame++) {
    const data = await page.evaluate(stationFrame, { frame, fps });
    await writeFile(join(dir, frame + ".png"), Buffer.from(data, "base64"));
  }
  // A seeded, filtered rush of air for a non-silent, non-musical audio comparison.
  ff("-framerate", String(fps), "-i", join(dir, "%d.png"), "-f", "lavfi", "-i",
    "anoisesrc=color=pink:seed=27:sample_rate=48000:duration=7,lowpass=f=1100,volume='0.1+0.15*abs(sin(3*t))':eval=frame",
    "-vf", "scale=768:432", "-c:a", "aac", "-c:v", "libx264", "-crf", "14", "-pix_fmt", "yuv420p", source);
}

async function issue(page, id, platform, previous) {
  const subtitles = join(dir, id + ".srt");
  await writeFile(subtitles, "1\n00:00:00,500 --> 00:00:02,500\nPlatform " + platform +
    "\n\n2\n00:00:04,500 --> 00:00:06,500\nAll aboard!\n");
  const out = join(dir, id);
  // Use the editor's approved pieces for A, then A's actual cut receipt for the correction.
  const input = previous ? join(dir, previous, "clips.json") : cuts;
  const result = cli("clip", source, "--recipe", recipePath, "--captions-only", "--clips", input, "--subtitles", subtitles, "--out", out);
  const pack = result.reviewDirectory;
  const delivery = JSON.parse(await readFile(join(pack, "review.json"), "utf8"));
  const path = join(pack, delivery.clips[0].videoSrc);
  const video = await readFile(path);
  const approvalPath = join(dir, id + "-approval.json");
  await page.goto(pathToFileURL(join(pack, "review.html")).href);
  await page.locator("#verify-media").setInputFiles(path);
  await page.waitForSelector('#media-status[data-state="verified"]');
  await page.locator("[data-verdict=approve]").click();
  const pending = page.waitForEvent("download");
  await page.locator("#download-feedback").click();
  await (await pending).saveAs(approvalPath);
  const approval = JSON.parse(await readFile(approvalPath, "utf8"));
  const verified = await verifyReviewFeedback(pack, approvalPath);
  assert.equal(verified.clips[0].verdict, "approve");
  assert.equal(sha(video), delivery.clips[0].mediaDigest);
  assert.equal(delivery.clips.length, 1);
  assert.deepEqual(result.clips[0].cutLock.segments, segments);
  assert.equal(result.clips[0].cutLock.frameCount, expectedFrames.length);
  console.log(id, video.length, delivery.deliveryId, delivery.clips[0].captions);
  return { path, video, pack, approvalPath, delivery, approval };
}

// Read every source-frame code after H.264 decoding, compare presentation times,
// and compare signed PCM samples without mixing or changing the sample rate.
function measure(path) {
  const { streams, frames } = JSON.parse(execFileSync(resolveFfprobePath(), ["-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=width,height,time_base:frame=best_effort_timestamp", "-of", "json", path]));
  const { width, height, time_base } = streams[0];
  const pts = frames.map(f => f.best_effort_timestamp);
  const [num, den] = time_base.split("/").map(Number);
  assert.equal(pts.length, expectedFrames.length);
  pts.forEach((tick, i) => assert.equal(tick * num * fps, i * den));
  const codes = ff("-i", path, "-vf", "scale=960:540,crop=144:4:782:36,format=gray", "-vsync", "0", "-f", "rawvideo", "-");
  assert.equal(codes.length, pts.length * 144 * 4);
  const decoded = pts.map((_, i) => {
    let value = 0;
    for (let bit = 0; bit < 8; bit++) value = (value << 1) | Number(codes[i * 576 + 8 + bit * 18] > 150);
    return value;
  });
  assert.deepEqual(decoded, expectedFrames);
  const audio = JSON.parse(execFileSync(resolveFfprobePath(), ["-v", "error", "-select_streams", "a:0",
    "-show_entries", "stream=sample_rate,channels,start_time,duration", "-of", "json", path])).streams[0];
  assert.equal(Number(audio.start_time), 0);
  assert(Math.abs(Number(audio.duration) - pts.length / fps) < 0.001);
  const aac = ff("-i", path, "-map", "0:a:0", "-c:a", "copy", "-f", "adts", "-");
  const pcm = ff("-i", path, "-map", "0:a:0", "-f", "s16le", "-");
  assert(pcm.length && pcm.some(n => n !== 0));
  return { width, height, time_base, pts, decoded, audio, aacSHA256: sha(aac), pcm };
}

const browser = await chromium.launch({ channel: "chrome", args: ["--use-mock-keychain", "--disable-background-networking"] });
let a, b;
try {
  const page = await browser.newPage({ offline: true, acceptDownloads: true });
  await makeSource(page);
  a = await issue(page, "A", "04");
  b = await issue(page, "corrected", "07", "A");
  await assert.rejects(verifyReviewFeedback(b.pack, a.approvalPath), /Wrong delivery/);
  assert.notEqual(a.delivery.deliveryId, b.delivery.deliveryId);
  assert.notEqual(a.delivery.clips[0].mediaDigest, b.delivery.clips[0].mediaDigest);
  assert.deepEqual(JSON.parse(JSON.stringify(a.delivery.clips[0].captions).replace("Platform 04", "Platform 07")), b.delivery.clips[0].captions);
} finally {
  await browser.close();
}
const { pcm: before, decoded: first, ...timing } = measure(a.path);
const { pcm: after, decoded: second, ...correctedTiming } = measure(b.path);
assert.deepEqual(timing, correctedTiming);
assert.equal(before.length, after.length);
let pcmDiff = 0;
for (let offset = 0; offset < before.length; offset += 2) {
  if (before.readInt16LE(offset) !== after.readInt16LE(offset)) pcmDiff++;
}
const frameOffset = Math.max(...first.map((f, i) => Math.abs(f - second[i])));
assert.equal(pcmDiff, 0);
assert.equal(frameOffset, 0);
const measurements = {
  fps, segments, frameCount: first.length, frameOffset, pcmDiff, ...timing,
  sourceFrames: first, decoder: ff("-version").toString().split(" Copyright")[0], pcmFormat: "s16le", pcmSamples: before.length / 2, pcmSHA256: sha(before), sourceSHA256: sha(await readFile(source)),
};
const proof = { measurements, recipe, deliveries: [a.delivery, b.delivery], approvals: [a.approval, b.approval] };
const scripts = {
  evidence: serializeEmbeddedJson(proof),
  movies: serializeEmbeddedJson([a.video.toString("base64"), b.video.toString("base64")]),
  rules: [revisionMaterial.toString(), validateReviewFeedback.toString(), "const REVIEW_TAGS = " + JSON.stringify(REVIEW_TAGS) + ";"].join("\n"),
};
await writeFile(join(dir, "scripts.json"), JSON.stringify(scripts));
console.log("Measured", frameOffset, pcmDiff, before.length / 2, sha(before));
const target = resolve("docs/review-challenge.html");
let html = await readFile(target, "utf8");
for (const [id, src] of Object.entries(scripts)) {
  const pattern = new RegExp('(<script id="' + id + '"[^>]*>)[\\s\\S]*?(</script>)');
  assert(pattern.test(html));
  html = html.replace(pattern, (_, open, close) => open + src + close);
}
await writeFile(target, html);
