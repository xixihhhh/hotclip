import { describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { stageCaptionOutput } from "../caption-output";
import { captionOnlyOptions, captionPauseBreaks, clipTimelineWords, cutLockFor, lockedCaptionPlan, readCaptionCuts, validateCutLock } from "../caption-lock";
import { parseSubtitleTranscript } from "../../shared/subtitle-import";
import { buildSrt, srtLinesFromWords } from "../srt";
import { planReadableCaptions } from "../subtitle";
import { safeCaptionExport } from "../../shared/export-transcript";
import { parseCliArgs } from "../../cli";
import { MCP_TOOLS, validateToolArgs } from "../../mcp/protocol";
import { useSession } from "../../renderer/src/stores/session-store";
import type { ProbedFile } from "../../renderer/src/stores/session-store";

const lock = {
  startSec: 0.625, endSec: 8.125, frameCount: 98,
  segments: [{ startSec: 0.625, endSec: 3.125 }, { startSec: 5.01, endSec: 5.05 }, { startSec: 6.613579, endSec: 8.125 }],
};
describe("captions-only cut lock", () => {
  it("displays point edits once at the start, a splice and the final out-point without moving the cut", () => {
    const cuts = { startSec: 2, endSec: 4, segments: [{ startSec: 2, endSec: 3 }, { startSec: 3, endSec: 4 }] };
    const words = [
      { text: "Hi!", startSec: 2, endSec: 2, timingSource: "edited" as const },
      { text: "A", startSec: 2, endSec: 3, speaker: 0 },
      { text: "新！", startSec: 3, endSec: 3, timingSource: "edited" as const },
      { text: "B.", startSec: 3, endSec: 4, speaker: 1 },
      { text: "完", startSec: 4, endSec: 4, timingSource: "edited" as const },
    ];
    const plan = lockedCaptionPlan(cuts, words);
    expect(plan.segments).toEqual(cuts.segments);
    expect(clipTimelineWords(cuts, plan.words).words).toEqual(words);
    const breaks = captionPauseBreaks(plan.words, plan.breaks);
    const rows = planReadableCaptions(plan.words, 22, breaks, plan.durationSec);
    expect(rows.map(r => [r.startSec, r.endSec, r.words.map(w => w.text)])).toEqual([
      [0, 1, ["Hi!", "A"]], [1, 2, ["新！", "B.", "完"]],
    ]);
    const lines = srtLinesFromWords(plan.words, breaks, [], { readability: true, endSec: plan.durationSec });
    expect(parseSubtitleTranscript(buildSrt(lines), "srt", 2).segments.map(s => s.text)).toEqual(["Hi! A", "新！ B.完"]);
    expect(() => clipTimelineWords(cuts, [{ ...words[4], startSec: 2.1, endSec: 2.1 }])).toThrow(/成片时长/);
  });

  it("never pads, rounds, drops or recomputes a short segment, even with a word exclusion", () => {
    expect(validateCutLock(lock, 10)).toEqual(lock);
    expect(cutLockFor({ startSec: 0, endSec: 10, cutLock: lock }, 10)).toEqual(lock);
    const plan = lockedCaptionPlan(lock, [
      { text: "um", startSec: 1, endSec: 1.5 },
      { text: "skip", startSec: 1.6, endSec: 2, excluded: true },
      { text: "missing", startSec: 3.25, endSec: 4.5 },
      { text: "BrandX", startSec: 7, endSec: 7.25, speaker: 2 },
    ]);
    expect(plan.segments).toEqual(lock.segments);
    expect(plan.words.map((v) => v.text)).toEqual(["um", "BrandX"]);
    expect(plan.words[1].startSec).toBeCloseTo(2.54 + 7 - 6.613579, 10);
    expect(plan.words[1].speaker).toBe(2);
    expect(plan.breaks[1]).toBeCloseTo(2.54, 10);
    expect(() => lockedCaptionPlan(lock, [])).toThrow(/没有字幕/);
    expect(captionPauseBreaks(plan.words, plan.breaks)).toContain(0.875);
  });

  it("accepts raw ranges, full export receipts, and unambiguous legacy cuts only", () => {
    const raw = [{ startSec: 0.625, endSec: 8.125, pieces: lock.segments }];
    expect(readCaptionCuts(raw, 10).clips[0].cutLock.segments).toEqual(lock.segments);
    const bounds = { sourceStartSec: 0.625, sourceEndSec: 8.125 };
    const prior = { ...bounds, cutLock: lock, render: { edit: { splices: 3 } } };
    const received = readCaptionCuts({ clips: [prior], options: {
      vertical: false, captionStyle: "minimal", brand: { watermark: { path: "/private" } }, bgmPath: "/private", apiKey: "PRIVATE",
    } }, 10);
    expect(received.layout).toMatchObject({ vertical: false, captionStyle: "minimal" });
    expect(JSON.stringify(received.layout)).not.toMatch(/private|PRIVATE/);
    expect(received.clips[0].cutLock).toEqual(lock);
    expect(readCaptionCuts({ clips: [{ ...bounds, durationSec: 7.5 }] }, 10).clips[0].cutLock.segments).toEqual([
      { startSec: 0.625, endSec: 8.125 },
    ]);
    for (const row of [
      { ...prior, sourceEndSec: 8.3 }, { ...bounds, durationSec: 3 },
      { ...bounds, render: { edit: { keptSec: 5 } } }, { ...bounds, qa: { repair: { applied: true } } },
      { ...bounds, render: { coldOpenSec: 0.5 } }, { ...bounds, sourcePieces: lock.segments },
    ]) expect(() => readCaptionCuts({ clips: [row] }, 10)).toThrow(/原剪点/);
    for (const bad of [
      { segments: [] }, { segments: [...lock.segments].reverse() }, { startSec: 1 }, { endSec: 11 },
      { segments: [{ startSec: 1, endSec: 4 }, { startSec: 3, endSec: 4 }] },
      { intro: { startSec: 0, endSec: 15 } }, { frameCount: 3.5 }, { trim: { startSec: 0, endSec: 2e4, loudness: true } },
    ]) expect(() => validateCutLock({ ...lock, ...bad }, 10)).toThrow();
  });

  it("maps edited clip time back across a repeated intro and a previous QA trim", () => {
    const timeline = { ...lock, intro: { startSec: 6.75, endSec: 7.75 }, trim: { startSec: 0.25, endSec: 4.9, loudness: false } };
    const revised = clipTimelineWords(timeline, [
      { text: "Intro", startSec: 0, endSec: 0.5 }, { text: "First", startSec: 1, endSec: 1.5 },
      { text: "Last", startSec: 3.5, endSec: 4 },
    ]);
    expect(revised.introWords).toEqual([{ text: "Intro", startSec: 7, endSec: 7.5 }]);
    expect(revised.words[0]).toEqual({ text: "First", startSec: 0.875, endSec: 1.375 });
    expect(revised.words[1].startSec).toBeCloseTo(6.613579 + 0.21, 10);
    expect(() => clipTimelineWords(timeline, [{ text: "late", startSec: 5, endSec: 6 }])).toThrow(/成片时长/);
  });

  it("keeps measured pauses, speaker IDs and local edit anchors on timed JSON", () => {
    const words = [{ text: "New", startSec: 0, endSec: 0.4, speaker: 0, timingSource: "native" },
      { text: "Brand", startSec: 2.8, endSec: 3.4, speaker: 1 }];
    const parse = (value: unknown) => parseSubtitleTranscript(JSON.stringify(value), "json", 4);
    const track = parse({ segments: [{ text: "New BrandX", startSec: 0, endSec: 4, words }] });
    expect(track.segments[0].words).toEqual([words[0], { ...words[1], text: "BrandX", timingSource: "edited" }]);
    expect(track.segments[0].words[1].startSec - track.segments[0].words[0].endSec).toBe(2.4);
    expect(parse(words).segments.flatMap((s) => s.words)).toEqual(words);
    expect(parse({ words }).segments.flatMap((s) => s.words)).toEqual(words);
    for (const bad of [null, [], { words: [words[1], words[0]] }, [{ ...words[0], endSec: 10 }],
      [{ ...words[0], startSec: "0" }], { segments: [{ startSec: 0, endSec: 1, text: "x", words }] }]) {
      expect(() => parse(bad)).toThrow(/subtitle-import/);
    }
  });

  it("overrides all implicit recuts and paid preparation on both sides of IPC and in the renderer", () => {
    const alignWords = vi.fn();
    const opts = captionOnlyOptions({
      captionStyle: "keyword", jumpCut: true, cleanFillers: true, cutRetakes: true, alignWords, snapToShots: true,
      flashForward: true, coldOpen: true, qaRepair: true, excludedRanges: lock.segments,
    });
    expect(opts).toMatchObject({ jumpCut: false, cleanFillers: false, cutRetakes: false, alignWords: undefined, snapToShots: false,
      flashForward: false, coldOpen: false, qaRepair: false, excludedRanges: undefined, reviewPage: true, subtitleFile: true });
    expect(() => captionOnlyOptions({})).toThrow(/字幕样式/);
    const llm = { model: "ignore", baseUrl: "ignore", apiKey: "PRIVATE" };
    const ui = safeCaptionExport({
      captionsOnly: true, vertical: true, captionStyle: "none", jumpCut: true, preciseAlign: true, trimUi: false, titleCard: false,
      translate: { targetLang: "en", llm }, publishCopy: { llm }, variants: { count: 2, llm }, aiCover: { tier: "volume", llm },
    });
    expect(ui).toMatchObject({ jumpCut: false, captionStyle: "keyword", preciseAlign: false, reviewPage: true, subtitleFile: true });
    expect(JSON.stringify(ui)).not.toContain("PRIVATE");
  });

  it("never lets an incomplete or contradictory request fall into ASR or highlight detection", () => {
    const base = ["clip", "input.mp4", "--captions-only", "--clips", "locked.json", "--subtitles", "words.json"];
    expect(parseCliArgs(base)).toMatchObject({ captionsOnly: true, subtitlePath: "words.json" });
    for (const args of [base.slice(0, 3), base.slice(0, 5), [...base, "--jump-cut"], [...base, "--reference", "a.mp4"],
      [...base, "--restart-transcription"], [...base, "--no-captions"], [...base, "--max-clips", "1"]]) {
      expect(() => parseCliArgs(args)).toThrow(/仅校字幕/);
    }
    const tool = MCP_TOOLS.find((t) => t.name === "clip_video")!;
    const valid = { videoPath: "a.mp4", captionsOnly: true, clipsPath: "cuts.json", subtitlePath: "words.json" };
    expect(validateToolArgs(tool, valid)).toBeNull();
    for (const patch of [{ clipsPath: undefined }, { subtitlePath: undefined }, { jumpCut: true }, { restart: true }, { referencePath: "v" }]) {
      expect(validateToolArgs(tool, { ...valid, ...patch })).toBeTruthy();
    }
  });

  it("cancels without publishing partial files, also if an input changes during the render", async () => {
    const root = await mkdtemp(join(tmpdir(), "hotclip-staging-"));
    const input = join(root, "original.mp4");
    const video = join(root, "edited.mp4");
    try {
      await writeFile(input, "input");
      await writeFile(video, "approved");
      for (const action of ["abort", "change", "collision"]) {
        const abort = new AbortController();
        await expect(stageCaptionOutput(input, root, async (stage) => {
          await writeFile(join(stage, "edited.mp4"), "staged");
          if (action === "abort") abort.abort();
          if (action === "change") await writeFile(input, "changed");
          if (action === "collision") await writeFile(join(stage, "original.mp4"), "wrong destination");
          return [];
        }, abort.signal)).rejects.toThrow();
        expect(await readFile(video, "utf8")).toBe("approved");
        expect((await readdir(root)).sort()).toEqual(["edited.mp4", "original.mp4"]);
      }
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it("keeps the lock local to the active source and never carries it to the next episode", () => {
    const s = useSession.getState();
    s.reset();
    s.setFile({ path: "a.mp4" } as ProbedFile);
    s.setCaptionsOnly(true);
    const result = { id: 5, title: "a", path: "clip.mp4", durationSec: 4, sizeBytes: 10, cutLock: lock };
    s.rememberCuts("b.mp4", [result]);
    expect(useSession.getState().cutLocks).toEqual({});
    s.rememberCuts("a.mp4", [result]);
    expect(useSession.getState().cutLocks[5]).toEqual(lock);
    s.setFile({ path: "b.mp4" } as ProbedFile);
    expect(useSession.getState()).toMatchObject({ captionsOnly: false, cutLocks: {} });
    s.reset();
  });
});
