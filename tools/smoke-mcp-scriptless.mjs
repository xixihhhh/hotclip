/** Exercise the release tarball in an npm install that cannot run postinstall. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const version = require("../package.json").version;
const work = realpathSync(mkdtempSync(join(tmpdir(), "hotclip-no-scripts-")));
const system = join(work, "system tools");
const env = { ...process.env, npm_config_ignore_scripts: "true",
  HOTCLIP_LLM_API_KEY: "", HOTCLIP_LLM_BASE_URL: "", HOTCLIP_LLM_MODEL: "" };
delete env.FFMPEG_BIN;
const invoke = (cmd, args, opts = {}) => execFileSync(cmd, args, {
  cwd: work, encoding: "utf8", timeout: 120_000, env, ...opts,
});

try {
  mkdirSync(system);
  // CI uses a private PATH with known-good tools. Only modify the fixture.
  for (const [name, executable] of [["ffmpeg", require("ffmpeg-static")], ["ffprobe", require("@ffprobe-installer/ffprobe").path]]) {
    const path = join(system, name);
    copyFileSync(executable, path);
    chmodSync(path, 0o755);
  }
  if (!process.argv[2]) invoke("npm", ["pack", "--ignore-scripts", "--pack-destination", work],
    { cwd: join(root, "packages/hotclip-mcp") });
  const tarball = process.argv[2] ? resolve(process.argv[2]) : join(work, "hotclip-mcp-" + version + ".tgz");
  writeFileSync(join(work, "package.json"), '{"name":"hotclip-install-check","private":true}');
  invoke("npm", ["install", "--ignore-scripts", "--no-fund", "--no-audit", "--no-package-lock", tarball]);

  const installed = join(work, "node_modules", "hotclip-mcp");
  const server = join(installed, "bin/hotclip-mcp.mjs");
  const cli = join(installed, "dist/cli.cjs");
  const modules = createRequire(server);
  const ffprobe = modules("@ffprobe-installer/ffprobe").path;
  assert.ok(ffprobe.startsWith(work));
  // Match the Darwin package mode even if a Linux registry archive carried +x.
  chmodSync(ffprobe, 0o644);
  assert.equal(existsSync(modules("ffmpeg-static")), false);
  env.PATH = system;
  const doctor = invoke(process.execPath, [server, "--doctor"]);
  assert.equal(doctor.match(/system PATH/g)?.length, 2);
  const check = JSON.parse(invoke(process.execPath, [cli, "doctor", "--windows", "--json", "--out", join(work, "sample exports")]));
  assert.equal(check.ok, true);
  assert.equal(check.ignoreScripts, true);
  assert.equal(check.platform, process.platform);
  for (const id of ["binary:ffmpeg", "binary:ffprobe", "text-filters", "output", "sample", "mini-encode"]) {
    assert.equal(check.checks.find(row => row.id === id)?.status, "ok", id);
  }
  const demo = JSON.parse(invoke(process.execPath, [cli, "demo-export", "--out", join(work, "sample exports"), "--json"], { timeout: 300_000 }));
  assert.equal(demo.clips.length, 1);
  assert.ok(demo.clips[0].cutLock.frameCount >= 580);
  assert.ok(existsSync(join(demo.reviewDirectory, "review.json")));
  assert.match(readFileSync(demo.clips[0].path.replace(/\.mp4$/, ".srt"), "utf8"), /editting/);
  console.log("PASS", version, "offline bundled demo, doctor, portable review", demo.clips[0].cutLock.frameCount, "frames");
  const source = join(work, "input.mp4");
  const track = join(work, "subtitles.srt");
  const clips = join(work, "selection.json");
  writeFileSync(track, "1\n00:00:00,500 --> 00:00:01,500\nBrandX\n");
  writeFileSync(clips, '[{"startSec":0.25,"endSec":1.75,"title":"test"}]');
  invoke(join(system, "ffmpeg"), ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=24:duration=2",
    "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", source]);
  const original = JSON.parse(invoke(process.execPath, [cli, "clip", source, "--no-vertical", "--captions-only",
    "--clips", clips, "--subtitles", track, "--out", join(work, "cli"), "--json"]));
  const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "clip_video", arguments: {
    videoPath: source, clipsPath: join(work, "cli", "clips.json"), subtitlePath: track,
    captionsOnly: true, outDir: join(work, "mcp"),
  } } };
  const response = JSON.parse(invoke(process.execPath, [server], { input: JSON.stringify(call) + "\n" })).result;
  assert(!response.isError, response.content[0].text);
  const revision = JSON.parse(response.content[0].text);
  const clip = revision.clips[0];
  assert.equal(clip.cutLock.frameCount, 36);
  assert.deepEqual(clip.cutLock, original.clips[0].cutLock);
  assert.notEqual(revision.deliveryId, original.deliveryId);
  assert.notEqual(clip.mediaDigest, original.clips[0].mediaDigest);
  assert.match(readFileSync(clip.path.replace(/\.mp4$/, ".srt"), "utf8"), /BrandX/);
  assert.equal(statSync(ffprobe).mode & 0o111, 0);
  console.log("PASS", version, "npm --ignore-scripts, system tools, CLI and MCP locked render, 36 frames");
} finally {
  rmSync(work, { recursive: true, force: true });
}
