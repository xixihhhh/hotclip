/** Check what actually shipped in the esbuild bundle, with no model credentials. */
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const local = (name) => fileURLToPath(new URL("../" + name, import.meta.url));
const version = JSON.parse(readFileSync(local("package.json"), "utf8")).version;
const source = { id: "picture", source_uri: "picture.mp4", source_in_s: 10.000123, source_out_s: 11.000123,
  timeline_in_s: 0, timeline_out_s: 1, subtitles: [{ start_s: 0, end_s: 1, text: "Hi", dialogue_id: "same" }] };
const manifest = { schema_version: "1.0", source_tool: "example", fps: 30000 / 1001, extensions: { custom: [1, 2] },
  tracks: [{ id: "v1", kind: "video" }, { track_id: "a1", type: "audio" }],
  shots: [source, { ...source, id: "hidden", source_uri: "audio.wav", track_id: "a1" }] };
const recipe = local("docs/recipes/weekly-recap.hotclip.json");
const calls = [
  { id: 1, method: "initialize", params: {} },
  { method: "notifications/initialized" },
  { id: 2, method: "tools/list" },
  { id: 3, method: "tools/call", params: { name: "clip_video", arguments: { recipe, previewRecipe: true, vertical: false, maxClips: 1 } } },
  { id: 4, method: "tools/call", params: { name: "export_shot_manifest", arguments: { manifest } } },
  { id: 5, method: "tools/call", params: { name: "inspect_recipe", arguments: { recipePath: "course-chapter-reel" } } },
  { id: 6, method: "tools/call", params: { name: "sanitize_recipe", arguments: { recipePath: "gaming-facecam-pip" } } },
  {
    id: 7,
    method: "tools/call",
    params: {
      name: "format_bilingual_subtitles",
      arguments: {
        primaryCues: [{ startSec: 0, endSec: 3, text: "欢迎体验「HotClip v0.43.0」双语字幕引擎，中英混排更自然！" }],
        secondaryCues: [{ startSec: 0, endSec: 3, text: "Welcome to HotClip v0.43.0 bilingual optical layout engine." }],
        format: "ass",
      },
    },
  },
];
const entry = process.argv[2] || local("packages/hotclip-mcp/bin/hotclip-mcp.mjs");
const cli = join(dirname(entry), "..", "dist", "cli.cjs");
const recipes = JSON.parse(execFileSync(process.execPath, [cli, "list-recipes", "--json"], { encoding: "utf8" }));
assert.deepEqual(recipes.map((entry) => entry.id), ["weekly-recap", "podcast-dual-speaker", "gaming-facecam-pip", "course-chapter-reel"]);
const stdout = execFileSync(process.execPath, [entry], {
  input: calls.map((call) => JSON.stringify({ jsonrpc: "2.0", ...call })).join("\n") + "\n",
  env: { ...process.env, HOTCLIP_LLM_BASE_URL: "", HOTCLIP_LLM_MODEL: "", HOTCLIP_LLM_API_KEY: "" },
  timeout: 30_000, encoding: "utf8",
});
const messages = stdout.trim().split("\n").map((line) => JSON.parse(line));
const result = (id) => messages.find((message) => message.id === id).result;
assert.equal(messages.length, 7);
assert.equal(result(1).serverInfo.version, version);
assert.equal(result(2).tools.length, 16);
for (const tool of result(2).tools) {
  assert.equal(typeof tool.annotations?.title, "string", `${tool.name} missing annotations.title`);
  assert.ok(tool.annotations.title.trim().length > 0, `${tool.name} empty annotations.title`);
  for (const hint of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]) {
    assert.equal(typeof tool.annotations?.[hint], "boolean", `${tool.name} missing boolean annotations.${hint}`);
  }
}
assert.equal(JSON.parse(result(5).content[0].text).safeToShare, true);
assert.equal(JSON.parse(result(6).content[0].text).settings.gameCameraEnabled, true);
assert.ok(result(2).tools.find((tool) => tool.name === "clip_video").inputSchema.properties.recipe);
assert.ok(result(2).tools.find((tool) => tool.name === "format_bilingual_subtitles"));
assert.ok(result(2).tools.find((tool) => tool.name === "master_audio_track"));
const bilingual = JSON.parse(result(7).content[0].text);
assert.equal(bilingual.report.cueCount, 1);
assert.equal(bilingual.report.alignedCount, 1);
assert.match(bilingual.outputs.ass, /Style: Primary,/);
assert.match(bilingual.outputs.ass, /Style: Secondary,/);
const preview = JSON.parse(result(3).content[0].text);
assert.equal(preview.settings.maxClips, 1);
assert.equal(preview.settings.vertical, false);
assert.deepEqual(preview.settings.episode, { opening: 5, body: 20, ending: 5 });
const handoff = JSON.parse(result(4).content[0].text);
assert.equal(handoff.shotCount, 1);
assert.equal(handoff.ignoredShotCount, 1);
assert.equal(handoff.manifest.shots[0].id, source.id);
assert.equal(handoff.manifest.shots[0].source_in_s, source.source_in_s);
assert.equal(handoff.manifest.shots[0].subtitles[0].dialogue_id, "same");
assert.equal(handoff.manifest.fps, manifest.fps);
assert.deepEqual(handoff.manifest.extensions, manifest.extensions);
console.log("HotClip MCP", version, "OK: 16 tools, bilingual optical layout, audio mastering, recipe inspection/sanitization, overrides, visual track isolation and NTSC readback.");
