import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCliArgs } from "../../cli";
import { demoExportOptions } from "../../shared/demo-options";
import { demoDirectory, demoSourcePath, readDemoMedia } from "../demo-media";
import { exportDemo } from "../demo-export";
import { textFilters } from "../doctor-media";
import { resolveFfmpegPath } from "../binaries";
import { probeMedia } from "../probe";
import { createSampleProjectSnapshot } from "../sample-project";

const run = promisify(execFile);
let work: string;
beforeEach(async () => { work = await mkdtemp(join(tmpdir(), "hotclip-demo-")); });
afterEach(async () => { await rm(work, { force: true, recursive: true }); });

describe("offline first run", () => {
  it("ships a 60-second H.264/AAC source, speech and pauses, a single spelling exercise and matching transcript", async () => {
    const { video, subtitles, manifest } = await readDemoMedia();
    expect(video.length + subtitles.length + Buffer.byteLength(manifest)).toBeLessThan(2_000_000);
    const file = demoSourcePath();
    expect(await probeMedia(file)).toMatchObject({ hasVideo: true, hasAudio: true, videoCodec: "h264",
      audioCodec: "aac", width: 540, height: 960, durationSec: 60, frameCount: 1440, fps: 24 });
    const lines = subtitles.toString("utf8");
    expect(lines.match(/editting/g)).toHaveLength(1);
    const { checkpoint } = createSampleProjectSnapshot({ sourcePath: file });
    for (const cue of checkpoint.transcript!.segments) expect(lines).toContain(cue.text);
    const { stdout: pcm } = await run(resolveFfmpegPath(), ["-v", "error", "-i", file, "-vn", "-ar", "8000",
      "-ac", "1", "-f", "s16le", "-"], { encoding: "buffer", maxBuffer: 2_000_000 });
    const energy = (start: number, end: number) => {
      let sum = 0;
      for (let i = Math.round(start * 8000); i < Math.round(end * 8000); i++) sum += pcm.readInt16LE(2 * i) ** 2;
      return Math.sqrt(sum / (8000 * (end - start)));
    };
    for (const cue of checkpoint.transcript!.segments) expect(energy(cue.startSec, cue.endSec)).toBeGreaterThan(450);
    expect(energy(22.8, 22.98)).toBeLessThan(90);
    expect(energy(34.45, 34.75)).toBeLessThan(90);
  }, 60_000);

  it("rejects a truncated source, a replaced manifest and a missing SRT before rendering", async () => {
    await cp(demoDirectory(), work, { recursive: true });
    const { video } = await readDemoMedia(work);
    const file = join(work, "hotclip-demo-60s.mp4");
    await writeFile(file, video.subarray(0, -1));
    await expect(readDemoMedia(work)).rejects.toThrow(/示例/);
    await writeFile(file, video);
    await writeFile(join(work, "sha256.json"), "{}");
    await expect(readDemoMedia(work)).rejects.toThrow(/示例/);
    await rm(join(work, "source.srt"));
    await expect(readDemoMedia(work)).rejects.toThrow(/示例/);
    await expect(exportDemo({ outDir: work })).rejects.toThrow(/空目录/);
  });

  it("never applies a creator's upload, music, model or watermark settings to a practice export", () => {
    const llm = { baseUrl: "https://example.invalid", apiKey: "SECRET", model: "test" };
    const safe = demoExportOptions({ jumpCut: true, titleCard: false, captionStyle: "none", vertical: false,
      preciseAlign: true, variants: { count: 3, llm }, translate: { targetLang: "en", llm },
      publishCopy: { llm }, aiCover: { tier: "premium", llm }, bgmPath: "PRIVATE",
      brand: { watermark: { path: "PRIVATE", opacity: 1, corner: "top-right" } } });
    expect(safe).toMatchObject({ vertical: true, captionStyle: "keyword", jumpCut: false,
      centerCrop: true, reviewPage: true, subtitleFile: true, titleCard: true, brand: { titleDesign: { preset: "hook-banner" } } });
    expect(JSON.stringify(safe)).not.toMatch(/PRIVATE|SECRET|example.invalid|preciseAlign/);
    expect(parseCliArgs(["demo-export", "--full"])).toMatchObject({ full: true });
    expect(parseCliArgs(["demo-export", "--captions-only", "--clips", "initial/clips.json"]).captionsOnly).toBe(true);
    for (const args of [["demo-export", "--captions-only"], ["demo-export", "--no-captions"], ["clip", "--full"],
      ["demo-export", "--windows"], ["demo-export", "--brand-style", "--out"], ["demo-export", "--engine", "qwen3"]]) {
      expect(() => parseCliArgs(args)).toThrow();
    }
  });

  it("handles builds without drawtext and checks encoding through a JSON-only CLI process", async () => {
    expect(textFilters(" ... subtitles V->V Render text\n ... ass V->V libass\n"))
      .toEqual({ drawtext: false, subtitles: true, ass: true });
    expect(textFilters(" ... highpass A->A Filter\n ... metadata V->V drawtext")).toEqual({
      drawtext: false, subtitles: false, ass: false,
    });
    const output = join(work, "试导出 folder");
    await mkdir(output);
    const args = ["--import", "tsx", "src/cli/index.ts", "doctor", "--json", "--windows", "--out"];
    const env = { ...process.env, npm_config_ignore_scripts: "true", HOTCLIP_LLM_MODEL: "",
      HOTCLIP_LLM_BASE_URL: "", HOTCLIP_LLM_API_KEY: "never-echo-this" };
    const { stdout } = await run(process.execPath, [...args, output], { env, timeout: 60_000 });
    const report = JSON.parse(stdout);
    expect(report).toMatchObject({ ok: true, windows: true, platform: process.platform, ignoreScripts: true });
    for (const id of ["binary:ffmpeg", "binary:ffprobe", "output", "sample", "text-filters", "mini-encode"]) {
      expect(report.checks).toContainEqual(expect.objectContaining({ id, status: "ok" }));
    }
    expect(stdout).not.toContain("never-echo-this");
    expect(await readdir(output)).toEqual([]);
    const bad = join(work, "not-a-directory.txt");
    await writeFile(bad, "keep");
    const result = await run(process.execPath, [...args, bad], { env, timeout: 60_000 }).catch(err => err);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout).checks).toContainEqual(expect.objectContaining({ id: "output", status: "fail", fix: expect.stringContaining("--out") }));
  }, 130_000);
});
