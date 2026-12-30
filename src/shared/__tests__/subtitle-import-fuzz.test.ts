import { describe, expect, it } from "vitest";
import { captionOnlyOptions, captionPauseBreaks, clipTimelineWords, lockedCaptionPlan, readCaptionCuts } from "../../core/caption-lock";
import { buildSrt, buildTranscriptSrt, srtLinesFromWords } from "../../core/srt";
import type { TranscriptWord } from "../api-types";
import { alignEdit } from "../edit-transcript";
import { parseSubtitleTranscript } from "../subtitle-import";

// Each case has its own xorshift32 stream, so a failing seed can run alone with -t.
function generate(seed: number) {
  let state = seed;
  const random = (max: number) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return Math.floor((state >>> 0) / 0x100000000 * max);
  };
  const pick = <T>(values: readonly T[]) => values[random(values.length)];
  const kind = seed % 8;
  const vocabulary = ["HotClip", "访谈", "café", "hello", "世界", "字幕", "take-2", "今天"];
  const offset = random(vocabulary.length);
  let ms = random(1500);
  const startSec = ms / 1000;
  const words = Array.from({ length: 4 + random(5) }, (_, i): TranscriptWord => {
    // The second and third words always touch. The first can have a real pause.
    if (i === 1 && (kind === 6 || random(2))) ms += 50 + random(1200);
    const start = ms / 1000;
    ms += 50 + random(650);
    return {
      text: vocabulary[(offset + i) % vocabulary.length] + pick(["", "", "！", ",", "。", "?", "，", "…"]),
      startSec: start, endSec: ms / 1000, speaker: random(3),
      timingSource: pick(["native", "aligned", "interpolated", "estimated"] as const),
    };
  });
  const endSec = ms / 1000;
  const single = pick(["new", "呀", "AI!", "试，", "(new)", "¿listo?", "“好”", "«café»", "「试」", '"new"']);
  const extra = Array.from({ length: 2 + random(4) }, () =>
    pick(["再", "见！", "新词", "naïve…", "好？", "new", "it's", "“新词”", "（中文）", "¡bien!", "‘双语’", "「新词」"]));
  const parts = words.map(w => w.text);
  switch (kind) {
    case 0: parts.splice(2, 0, single); break;
    case 1: parts.splice(2, 0, ...extra); break;
    case 2: parts.splice(1, 1 + random(words.length - 2)); break;
    case 3: parts.unshift(...extra); break;
    case 4: parts.push(...extra); break;
    case 5: parts.splice(1, 1, ...extra); break;
    case 6: parts.splice(1, 0, single); break;
    case 7: parts.splice(2, 0, ...extra); parts.splice(0, 1); break;
  }
  const pieces = random(2)
    ? [{ startSec, endSec: words[1].endSec }, { startSec: words[2].startSec, endSec }]
    : [{ startSec, endSec }];
  return { kind, parts, pieces, segment: { startSec, endSec, words, text: parts.join(" ") } };
}

const compact = (values: { text: string }[]) => values.map(v => v.text).join("").replace(/\s/g, "");
const seeds = Array.from({ length: 640 }, (_, i) => (0x5eed1234 + Math.imul(i, 0x9e3779b9)) >>> 0);

describe("seeded subtitle round trips", () => {
  it.each(seeds)("preserves edits, anchors and locked cuts for seed %i", seed => {
    const { kind, parts, pieces, segment } = generate(seed);
    const { startSec, endSec, words, text } = segment;
    const parse = (value: unknown) => parseSubtitleTranscript(JSON.stringify(value), "json", endSec);
    const first = parse({ segments: [segment] });
    const aligned = alignEdit(words, text, startSec, endSec);
    expect(first.segments[0].words).toEqual(aligned);
    expect(compact(aligned)).toBe(text.replace(/\s/g, ""));
    expect(aligned.filter(w => w.timingSource !== "edited")).toEqual(words.filter(w => parts.includes(w.text)));
    for (const [i, word] of aligned.entries()) {
      expect(word.startSec).toBeGreaterThanOrEqual(aligned[i - 1]?.endSec ?? startSec);
      expect(word.endSec).toBeLessThanOrEqual(endSec);
      if (word.endSec === word.startSec) expect(word.timingSource).toBe("edited");
      else expect(word.endSec).toBeGreaterThan(word.startSec);
    }
    if (kind === 0 || kind === 1) {
      const inserted = aligned.filter(w => w.timingSource === "edited");
      expect(inserted.length).toBeGreaterThanOrEqual(kind === 0 ? 1 : 2);
      expect(inserted.every(w => w.startSec === words[1].endSec && w.endSec === words[2].startSec)).toBe(true);
    }
    const second = parse(first);
    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(parse(second)).toEqual(second);

    // SRT carries sentence text and milliseconds, without speaker or word timing metadata.
    const srt = buildTranscriptSrt(first.segments);
    const imported = parseSubtitleTranscript(srt, "srt", endSec);
    expect(imported.segments[0]).toMatchObject({ startSec, endSec, text });
    expect(buildTranscriptSrt(imported.segments)).toBe(srt);
    expect(parse(parse(imported))).toEqual(parse(imported));

    // Exercise both --captions-only time bases, including a splice exactly at an edit.
    const options = captionOnlyOptions({ captionStyle: "keyword", jumpCut: true, excludedRanges: pieces });
    expect(options).toMatchObject({ captionsOnly: true, jumpCut: false, excludedRanges: undefined, subtitleFile: true });
    const { cutLock } = readCaptionCuts([{ startSec, endSec, pieces }], endSec).clips[0];
    const plan = lockedCaptionPlan(cutLock, first.segments[0].words);
    expect(plan.segments).toEqual(pieces);
    expect(plan.words.map(w => w.text)).toEqual(aligned.map(w => w.text));
    const restored = clipTimelineWords(cutLock, plan.words).words;
    expect(restored).toHaveLength(aligned.length);
    restored.forEach((word, i) => {
      expect(word).toEqual({ ...aligned[i],
        startSec: expect.closeTo(aligned[i].startSec, 9), endSec: expect.closeTo(aligned[i].endSec, 9) });
    });
    const breaks = captionPauseBreaks(plan.words, plan.breaks);
    const lines = srtLinesFromWords(plan.words, breaks, [], { readability: true, endSec: plan.durationSec });
    const sidecar = parseSubtitleTranscript(buildSrt(lines), "srt", plan.durationSec);
    expect(compact(sidecar.segments)).toBe(compact(aligned));
    expect(sidecar.segments.every(s => s.endSec > s.startSec && s.endSec <= plan.durationSec)).toBe(true);

    const point = { ...words[1], startSec: words[1].endSec };
    expect(() => parse({ segments: [{ ...segment, words: [point] }] })).toThrow("subtitle-import:cue:1");
    expect(() => parse([{ ...point, timingSource: "edited" }])).toThrow("subtitle-import:cue:1");
    expect(() => parse({ segments: [{ ...point, timingSource: "edited" }] })).toThrow("subtitle-import:cue:1");
    expect(parse({ words }).segments.flatMap(s => s.words)).toEqual(words);
  });

  it.each(seeds.slice(0, 128))("keeps literal SRT text and sub-millisecond boundaries for seed %i", seed => {
    const { segment: { text, startSec, endSec } } = generate(seed);
    const delta = (1 + (seed % 490)) / 1_000_000;
    const edge = seed % 2 ? startSec + delta : endSec - delta;
    const literal = ["原文 <tag>", "A --> B", "&#39; &amp;", "{\\an8} 示例", "R&D"][seed % 5];
    const lines = [{ startSec, endSec: edge, text: literal }, { startSec: edge, endSec, text }];
    const parsed = parseSubtitleTranscript(buildTranscriptSrt(lines), "srt", endSec);
    expect(parsed.segments.map(s => s.text).join(" ")).toBe(literal + " " + text);
    expect(parsed.segments[0].startSec).toBe(startSec);
    expect(parsed.segments.at(-1)?.endSec).toBe(endSec);
    expect(parseSubtitleTranscript(buildTranscriptSrt(parsed.segments), "srt", endSec)).toEqual(parsed);
  });
});
