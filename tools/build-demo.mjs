/** Rebuild only. Neither the application nor the CLI loads a speech engine for this demo.
 * See docs/offline-demo.md. Run via node --import tsx tools/build-demo.mjs [local espeak-ng.js].
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolveFfmpegPath } from "../src/core/binaries.ts";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createSampleProjectSnapshot } from "../src/core/sample-project.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const ffmpeg = process.env.FFMPEG_BIN || resolveFfmpegPath();
const runtime = process.argv[2] ?? join(root, "release/voice/node_modules/@echogarden/espeak-ng-emscripten/espeak-ng.js");
const { default: create } = await import(pathToFileURL(resolve(runtime)).href).catch(() => {
  throw new Error("Install the optional speech synthesizer as described in docs/offline-demo.md, then run pnpm demo:build.");
});
// eSpeak seeds the voice texture from the Emscripten clock during initialization.
// Freeze only the build process's initialization and restore it before any encoding.
const now = Date.now;
let speaker;
try {
  Date.now = () => Date.UTC(2026, 0, 1);
  const engine = await create();
  speaker = new engine.eSpeakNGWorker();
} finally {
  Date.now = now;
}
const hz = speaker.get_samplerate();
const { checkpoint } = createSampleProjectSnapshot();
const script = checkpoint.transcript.segments;
const output = join(root, "resources", "demo");
mkdirSync(output, { recursive: true });
const work = mkdtempSync(join(output, ".build-"));
const clock = (seconds) => new Date(seconds * 1000).toISOString().slice(11, 23);
const stamp = (seconds) => clock(seconds).slice(1, -1);
const two = (i) => String(i).padStart(2, "0");
const ass = [
  "[Script Info]", "ScriptType: v4.00+", "PlayResX: 540", "PlayResY: 960", "WrapStyle: 2",
  "[V4+ Styles]", "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding",
  "Style: Display,Source Han Sans SC,32,&HFFFFFF,&HFFFFFF,&H0,&H0,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1",
  "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
];
const color = hex => "&H" + hex.match(/../g).reverse().join("") + "&";
const draw = (from, to, layer, tags, body) =>
  ass.push("Dialogue: " + layer + "," + stamp(from) + "," + stamp(to) + ",Display,,0,0,0,,{" + tags + "}" + body);
function label(text, y, size, ink, start = 0, end = 60, x = 270) {
  draw(start, end, 2, "\\an5\\pos(" + x + "," + y + ")\\fs" + size + "\\1c" + color(ink), text);
}
function rect(x, y, width, height, ink, start = 0, end = 60) {
  draw(start, end, 1, "\\an7\\pos(" + x + "," + y + ")\\1c" + color(ink) + "\\p1",
    "m 0 0 l " + width + " 0 " + width + " " + height + " 0 " + height + " 0 0");
}
const white = "F5F0DF", teal = "71EBC5", amber = "FFC05D";
const chapters = ["THE PITCH", "THE PITCH", "THE PITCH", "FIRST IMPRESSIONS", "FIRST IMPRESSIONS",
  "FIRST IMPRESSIONS", "FIRST IMPRESSIONS", "THE RECEIPT", "THE RECEIPT", "THE RECEIPT"];
// The countdown, chapter track and waveform are all drawn from the same timeline.
label("BUILDER   /   UNCUT", 274, 28, white);
rect(62, 318, 416, 2, "334950");
rect(62, 828, 416, 3, "334950");
label("SOURCE TC     /     24 FPS", 857, 20, "9EB5BD");
for (let sec = 0; sec < 60; sec++) {
  label("00:" + two(sec), 410, 128, white, sec, sec + 1);
  rect(62, 828, Math.round(416 * (sec + 1) / 60), 3, teal, sec, sec + 1);
  for (let frame = 0; frame < 24; frame++) {
    label(two(frame), 410, 32, teal, sec + frame / 24, sec + (frame + 1) / 24, 454);
  }
}
const audio = new Int16Array(60 * hz);
try {
  for (const [index, seg] of script.entries()) {
    const { startSec, endSec, text } = seg;
    const guest = Boolean(seg.speaker);
    const ink = guest ? teal : amber;
    const next = script[index + 1]?.startSec ?? 60;
    label(chapters[index], 794, 23, "9EB5BD", index ? startSec : 0, next);
    label(guest ? "02    /    MAYA" : "01    /    HOST", 545, 32, ink, startSec, endSec);
    speaker.set_voice(guest ? "en-us+f3" : "en-us+m3", "");
    speaker.set_pitch(guest ? 59 : 40);
    speaker.set_rate(174);
    const parts = [];
    // Exactly one proofreading exercise. The synth reads the correct word.
    speaker.synthesize(text.replace("editting", "editing"), samples => {
      parts.push(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
      return false;
    });
    const original = Buffer.concat(parts);
    const duration = endSec - startSec - 0.1;
    const factor = original.length / (2 * hz * duration);
    if (!(factor >= 0.5 && factor < 2)) throw new Error("Unexpected speech length in cue " + seg.id);
    const timed = execFileSync(ffmpeg, ["-loglevel", "error", "-f", "s16le", "-ar", String(hz), "-i", "pipe:0",
      "-af", "atempo=" + factor + ",alimiter=limit=0.84:level=false", "-f", "s16le", "pipe:1"], { input: original });
    audio.set(new Int16Array(timed.buffer, timed.byteOffset, timed.length / 2)
      .subarray(0, Math.round((endSec - startSec) * hz)), Math.round(hz * startSec));
  }
  // A single short cue at the head of each chapter. No recordings or music.
  for (const sec of [0.08, 16.1, 45.3]) {
    for (let i = 0; i < hz * 0.11; i++) {
      const t = i / hz;
      audio[Math.round(sec * hz) + i] = Math.round(5500 * Math.sin(2 * Math.PI * 880 * t) * Math.sin(Math.PI * t / 0.11) ** 2);
    }
  }
  for (let tick = 0; tick < 480; tick++) {
    const t = tick / 8;
    const active = script.find(seg => seg.startSec <= t && seg.endSec >= t);
    for (let bar = 0; bar < 35; bar++) {
      const offset = Math.round((t + (bar - 17) / 80) * hz);
      const slice = audio.subarray(Math.max(0, offset), Math.max(0, offset + 276));
      const rms = Math.sqrt(slice.reduce((sum, s) => sum + s * s, 0) / 276);
      const h = 2 + Math.min(26, Math.round(rms / 175));
      rect(63 + 12 * bar, 493 - h, 6, h * 2, active ? active.speaker ? teal : amber : "637E85", t, t + 0.125);
    }
  }
  writeFileSync(join(work, "voice.raw"), Buffer.from(audio.buffer));
  writeFileSync(join(work, "scene.ass"), ass.join("\n") + "\n");
  const video = "hotclip-demo-60s.mp4";
  execFileSync(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=c=0x101F28:s=540x960:r=24:d=60",
    "-f", "s16le", "-ar", String(hz), "-ac", "1", "-i", "voice.raw", "-vf", "ass=scene.ass:fontsdir=../../fonts",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "1", "-preset", "medium", "-crf", "23",
    "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", "-t", "60", video], { cwd: work });
  const srt = script.map(seg => [seg.id, clock(seg.startSec).replace(".", ",") + " --> " + clock(seg.endSec).replace(".", ","), seg.text, ""].join("\n")).join("\n");
  const pack = { [video]: readFileSync(join(work, video)), "source.srt": Buffer.from(srt) };
  const manifest = {};
  const bytes = Object.values(pack).reduce((sum, data) => sum + data.length, 0);
  if (bytes > 1_990_000) throw new Error("Demo exceeds size limit " + bytes);
  for (const [name, data] of Object.entries(pack)) {
    writeFileSync(join(output, name), data);
    manifest[name] = createHash("sha256").update(data).digest("hex");
  }
  writeFileSync(join(output, "sha256.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log("Built 60s demo,", bytes, "bytes", manifest);
} finally {
  rmSync(work, { recursive: true, force: true });
}
