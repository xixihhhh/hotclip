// node tools/smoke-offline-demo.mjs [installed hotclip-mcp/dist/cli.cjs]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const base = resolve("release", "offline-demo");
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, "run-"));
const cli = process.argv[2] ? [resolve(process.argv[2])] : ["--import", "tsx", "src/cli/index.ts"];
const ffmpeg = require("ffmpeg-static");
const probe = require("@ffprobe-installer/ffprobe").path;
const env = { ...process.env, HOTCLIP_LLM_BASE_URL: "", HOTCLIP_LLM_API_KEY: "", HOTCLIP_LLM_MODEL: "" };
const readJson = path => JSON.parse(readFileSync(path, "utf8"));
const sha = data => createHash("sha256").update(data).digest("hex");
const invoke = args => JSON.parse(execFileSync(process.execPath, [...cli, ...args, "--json"],
  { env, encoding: "utf8", timeout: 300_000, stdio: ["ignore", "pipe", "pipe"] }));
console.log(output);
const doctor = invoke(["doctor", "--windows", "--out", output]);
assert(doctor.ok);
writeFileSync(join(output, "doctor.json"), JSON.stringify(doctor, null, 2));
const first = invoke(["demo-export", "--out", join(output, "initial")]);
const next = invoke(["demo-export", "--captions-only", "--clips", first.receipt, "--out", join(output, "corrected")]);
assert.notEqual(first.deliveryId, next.deliveryId);
assert.deepEqual(next.clips[0].cutLock, first.clips[0].cutLock);
assert.notEqual(first.clips[0].reviewMediaDigest, next.clips[0].reviewMediaDigest);
const proofs = [];
for (const [index, result] of [first, next].entries()) {
  const clip = result.clips[0];
  const working = readJson(result.receipt);
  assert.equal(working.clips.length, 1);
  assert(working.clips[0].render.captionsBurned);
  const srt = readFileSync(join(result.outDir, working.clips[0].subtitleFile), "utf8");
  assert.match(srt, index ? /\bediting\b/ : /\beditting\b/);
  const dir = result.reviewDirectory;
  assert.deepEqual(readdirSync(dir).sort(), ["media", "review.html", "review.json"]);
  const manifest = readJson(join(dir, "review.json"));
  assert.equal(manifest.deliveryId, result.deliveryId);
  assert(!JSON.stringify(manifest).includes(output));
  const { id, mediaDigest, clipRevision, videoSrc } = manifest.clips[0];
  const media = join(dir, videoSrc);
  assert.equal(mediaDigest, sha(readFileSync(media)));
  assert.equal(mediaDigest, clip.reviewMediaDigest);
  const approval = join(output, "test-only-" + index + ".json");
  writeFileSync(approval, JSON.stringify({ format: "hotclip-review-feedback", version: 1,
    deliveryId: result.deliveryId, clips: [{ id, index: 1, mediaDigest, clipRevision, tags: [], notes: [], verdict: "approve" }] }));
  assert.equal(invoke(["review", dir, "--feedback", approval]).clips[0].verdict, "approve");
  const ffprobe = (...args) => JSON.parse(execFileSync(probe, ["-v", "error", ...args, "-of", "json", media], { encoding: "utf8" }));
  const streams = ffprobe("-show_streams").streams;
  assert.equal(streams.length, 2);
  assert.deepEqual([streams[0].width, streams[0].height, streams[0].codec_name, streams[1].codec_name],
    [1080, 1920, "h264", "aac"]);
  const frames = ffprobe("-select_streams", "v:0", "-show_entries", "frame=best_effort_timestamp").frames;
  assert.equal(frames.length, clip.cutLock.frameCount);
  const pcm = execFileSync(ffmpeg, ["-v", "error", "-xerror", "-i", media, "-vn", "-f", "s16le", "-"], { maxBuffer: 16 * 1024 * 1024 });
  assert(pcm.some(v => v !== 0));
  proofs.push({ approval, mediaDigest, clipRevision, frames: frames.length, timeBase: streams[0].time_base,
    pts: sha(JSON.stringify(frames)), pcm: sha(pcm), pcmBytes: pcm.length, qa: clip.qa?.status });
}
assert.equal(proofs[0].pts, proofs[1].pts);
assert.equal(proofs[0].timeBase, proofs[1].timeBase);
assert.equal(proofs[0].pcm, proofs[1].pcm);
assert.notEqual(proofs[0].clipRevision, proofs[1].clipRevision);
assert.throws(() => invoke(["review", next.reviewDirectory, "--feedback", proofs[0].approval]));
const relabeled = readJson(proofs[0].approval);
relabeled.deliveryId = next.deliveryId;
const tampered = join(output, "test-only-relabeled.json");
writeFileSync(tampered, JSON.stringify(relabeled));
assert.throws(() => invoke(["review", next.reviewDirectory, "--feedback", tampered]));
writeFileSync(join(output, "proof.json"), JSON.stringify({ first, next, proofs }, null, 2));
console.log("PASS offline demo. Identical timestamps and PCM. Rejected old and relabeled approvals.", proofs);
