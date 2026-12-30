import { describe, expect, it } from "vitest";
import { parseSubtitleTranscript, SUBTITLE_IMPORT_MAX_BYTES, subtitleImportError } from "../subtitle-import";
import { summarizeTimingQuality } from "../transcript-quality";
import { editSegmentText, tokenizeForWords } from "../edit-transcript";

const srt = (body = "Hello world", start = "00:00:01,250", end = "00:00:03,750") => `1\n${start} --> ${end}\n${body}\n`;

describe("subtitle transcript interchange", () => {
  it("preserves BOM/CRLF cue boundaries and marks every word as estimated", () => {
    const transcript = parseSubtitleTranscript(`\uFEFF${srt("你好，world!").replace(/\n/g, "\r\n")}`, "srt", 8);
    expect(transcript).toMatchObject({ engine: "subtitle-srt", language: "auto", durationSec: 8 });
    const segment = transcript.segments[0];
    expect(segment).toMatchObject({ id: 1, startSec: 1.25, endSec: 3.75, text: "你好，world!" });
    expect(segment.words.map((word) => word.text)).toEqual(["你", "好，", "world!"]);
    expect(segment.words[0].startSec).toBe(1.25);
    expect(segment.words.at(-1)?.endSec).toBe(3.75);
    expect(summarizeTimingQuality(segment.words).uncertainWords).toBe(3);
    expect(segment.words.every((word) => word.timingSource === "estimated")).toBe(true);
  });

  it("imports long-hour SRT, optional indices and multiline payloads", () => {
    const transcript = parseSubtitleTranscript("26:00:01.000 --> 26:00:02.500\nFirst line\nsecond line", "srt", 100_000);
    expect(transcript.segments[0]).toMatchObject({ startSec: 93601, endSec: 93602.5, text: "First line second line" });
  });

  it("handles VTT headers, cue identifiers, settings, comments, regions and presentation tags", () => {
    const text = `WEBVTT - interview\nKind: captions\n\nNOTE an annotation\nnot spoken\n\nSTYLE\n::cue { color: lime; }\n\nREGION\nid:foo\n\nfirst\n00:01.000 --> 00:03.000 align:start position:10%\n<v Guest><c.green>Hello</c> <00:02.000><i>world</i></v>\n\n00:00:04.000 --> 00:00:06.000\n<ruby>字<rt>zi</rt></ruby> &amp; &#x1F408; &lt;tag&gt;`;
    const transcript = parseSubtitleTranscript(text, "vtt", 8);
    expect(transcript.segments.map((segment) => segment.text)).toEqual(["Hello world", "字 & 🐈 <tag>"]);
    expect(transcript.segments[0].speaker).toBeUndefined(); // names are not diarization evidence
    expect(transcript.engine).toBe("subtitle-vtt");
    expect(transcript.segments.flatMap((segment) => segment.words).every((word) => word.timingSource === "estimated")).toBe(true);
  });

  it("keeps encoded tags as plain text and strips SRT styling without executing markup", () => {
    const transcript = parseSubtitleTranscript(srt('{\\an8}<font color="red">2 &lt; 3</font><br>Tom &amp; Jerry &#39;yes&#39;'), "srt", 8);
    expect(transcript.segments[0].text).toBe("2 < 3 Tom & Jerry 'yes'");
  });

  it("preserves multilingual word units and combining marks during import and correction", () => {
    const text = "café mañana déjà nai\u0308ve Привет مرحبا";
    expect(tokenizeForWords(text)).toEqual(text.split(" "));
    const transcript = parseSubtitleTranscript(srt(text), "srt", 8);
    expect(transcript.segments[0].words.map((word) => word.text)).toEqual(text.split(" "));
    const edited = editSegmentText(transcript, 1, "café завтра");
    expect(edited.segments[0].words.map((word) => word.text)).toEqual(["café", "завтра"]);
    expect(edited.segments[0].words[0]).toBe(transcript.segments[0].words[0]);
    expect(edited.segments[0].words[0].timingSource).toBe("estimated");
    expect(edited.segments[0].words[1]).toMatchObject({
      timingSource: "edited", startSec: transcript.segments[0].words[1].startSec,
      endSec: transcript.segments[0].words.at(-1)!.endSec,
    });
    expect(transcript.segments[0].text).toBe(text);
  });

  it.each([
    ["", "empty"],
    ["not a subtitle", "cue"],
    [srt("", "00:00:01,000", "00:00:02,000"), "cue"],
    [srt("<b></b>"), "cue"],
    [srt("test", "00:60:00,000"), "cue"],
    [srt("test", "-00:00:01,000"), "cue"],
    [srt("test", "00:00:03,750"), "cue"],
    [srt("test", "00:00:04,000"), "cue"],
    [srt("test", "00:00:01,250", "00:00:09,000"), "range"],
    [srt("test\u0000"), "encoding"],
    [srt("test\uFFFD"), "encoding"],
    [srt("x") + srt("y"), "cue"],
    [srt("x") + "\n" + srt("y"), "overlap"],
    [srt("字".repeat(8001)), "limit"],
    ["x".repeat(SUBTITLE_IMPORT_MAX_BYTES + 1), "size"],
    ["字".repeat(Math.ceil(SUBTITLE_IMPORT_MAX_BYTES / 3)), "size"],
  ])("rejects invalid SRT input (%#) without a partial transcript", (text, code) => {
    expect(() => parseSubtitleTranscript(text, "srt", 8)).toThrow(`subtitle-import:${code}:`);
  });

  it("rejects backwards ordering and permits exactly touching cues", () => {
    expect(() => parseSubtitleTranscript(srt() + "\n" + srt("back", "00:00:00,000", "00:00:01,000"), "srt", 8)).toThrow("overlap:2");
    const t = parseSubtitleTranscript(srt() + "\n" + srt("next", "00:00:03,750", "00:00:08,000"), "srt", 8);
    expect(t.segments).toHaveLength(2);
    expect(t.segments[1].endSec).toBe(8);
  });

  it("rejects VTT clock mappings and a missing header", () => {
    expect(() => parseSubtitleTranscript("00:01.000 --> 00:02.000\nhi", "vtt", 8)).toThrow("format");
    expect(() => parseSubtitleTranscript("WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00.000,MPEGTS:900000\n\n00:01.000 --> 00:02.000\nhi", "vtt", 8)).toThrow("mapped");
    expect(() => parseSubtitleTranscript("WEBVTT\n00:01.000 --> 00:02.000\nhi", "vtt", 8)).toThrow("cue");
    expect(() => parseSubtitleTranscript("WEBVTT\n\nNOTE no captions", "vtt", 8)).toThrow("empty");
  });

  it("requires a finite positive source duration", () => {
    for (const duration of [0, -1, NaN, Infinity]) {
      expect(() => parseSubtitleTranscript(srt(), "srt", duration)).toThrow("range");
    }
  });

  it("can reimport timed JSON after inserting words between touching anchors", () => {
    const parse = (value: unknown) => parseSubtitleTranscript(JSON.stringify(value), "json", 2);
    const left = { text: "hello", startSec: 0, endSec: 0.5, speaker: 1, timingSource: "native" };
    const right = { ...left, text: "world", startSec: 0.5, endSec: 1 };
    const track = parse({ segments: [{ text: "hello brave new world", startSec: 0, endSec: 1, words: [left, right] }] });
    expect(track.segments[0].words).toEqual([
      left,
      { text: "brave", startSec: 0.5, endSec: 0.5, timingSource: "edited" },
      { text: "new", startSec: 0.5, endSec: 0.5, timingSource: "edited" },
      right,
    ]);
    expect(parse(track)).toEqual(track);
  });

  it.each(["“新词”", "「新词」", "(new)", "¿listo?", "¡bien!", "‘双语’", "（新词）", "«café»", '"new word"', "'word'", "【「好」】"])(
    "attaches opening punctuation to %s without changing either speaker's measured word", insertion => {
      const parse = (value: unknown) => parseSubtitleTranscript(JSON.stringify(value), "json", 1);
      const left = { text: "hello", startSec: 0, endSec: 0.5, speaker: 1, timingSource: "native" };
      const right = { ...left, text: "world", startSec: 0.5, endSec: 1, speaker: 2 };
      const text = "hello " + insertion + " world";
      const track = parse({ segments: [{ text, startSec: 0, endSec: 1, words: [left, right] }] });
      const words = track.segments[0].words;
      expect(words[0]).toEqual(left);
      expect(words.at(-1)).toEqual(right);
      const added = words.slice(1, -1);
      expect(added.map(w => w.text).join("")).toBe(insertion.replace(/\s/g, ""));
      for (const word of added) {
        expect(word).toEqual({ text: expect.any(String), startSec: 0.5, endSec: 0.5, timingSource: "edited" });
      }
      expect(JSON.stringify(parse(track))).toBe(JSON.stringify(track));
    });

  it("keeps interpolated anchors and emits byte-stable speaker metadata after a multi-word replacement", () => {
    const parse = (value: unknown) => parseSubtitleTranscript(JSON.stringify(value), "json", 2);
    const anchor = { text: "试", startSec: 0, endSec: 1, speaker: 0, timingSource: "interpolated" };
    const replaced = { text: "old", startSec: 1, endSec: 2, speaker: 1, timingSource: "native" };
    const track = parse({ segments: [{ text: "试 new words", startSec: 0, endSec: 2, words: [anchor, replaced] }] });
    expect(track.segments[0].words[0]).toEqual(anchor);
    expect(track.segments[0].words.map(w => w.speaker)).toEqual([0, 1, 1]);
    expect(JSON.stringify(parse(track))).toBe(JSON.stringify(track));
  });

  it("does not push a replacement past an almost touching anchor through accumulated rounding", () => {
    const parse = (value: unknown) => parseSubtitleTranscript(JSON.stringify(value), "json", 2);
    const left = { text: "a", startSec: 0, endSec: 1 };
    const right = { text: "b", startSec: 1 + Number.EPSILON * 7, endSec: 2 };
    const text = "a " + "word ".repeat(12) + "b";
    const track = parse({ segments: [{ text, startSec: 0, endSec: 2, words: [left, right] }] });
    const words = track.segments[0].words;
    expect(words).toHaveLength(14);
    expect(words[0]).toEqual(left);
    expect(words.at(-1)).toEqual(right);
    expect(parse(track)).toEqual(track);
  });

  it("keeps a positive estimated span when a rounded last cue has less than a word of precision", () => {
    const duration = 1 + Number.EPSILON;
    const track = parseSubtitleTranscript(srt("a b c", "00:00:01,000", "00:00:01,001"), "srt", duration);
    expect(track.segments[0].words).toEqual([{ text: "a b c", startSec: 1, endSec: duration, timingSource: "estimated" }]);
    expect(parseSubtitleTranscript(JSON.stringify(track), "json", duration).segments).toEqual(track.segments);
  });

  it("still requires positive cue and measured word durations in timed JSON", () => {
    const parse = (value: unknown) => parseSubtitleTranscript(JSON.stringify(value), "json", 2);
    const point = { text: "word", startSec: 0.5, endSec: 0.5, timingSource: "edited" };
    const nested = (word: unknown) => ({ segments: [{ text: "word", startSec: 0, endSec: 1, words: [word] }] });
    for (const bad of [[point], { words: [point] }, { segments: [point] },
      { words: [{ text: "word", startSec: 0, endSec: 1, words: [point] }] },
      ...["native", "interpolated", "aligned", "estimated", "unknown"].map(timingSource => nested({ ...point, timingSource })),
      nested({ ...point, timingSource: undefined }), nested({ ...point, endSec: 0.4 }),
      nested({ ...point, startSec: 1.5, endSec: 1.5 })]) {
      expect(() => parse(bad)).toThrow("subtitle-import:cue:1");
    }
  });

  it("recovers actionable cue errors through IPC wrappers", () => {
    expect(subtitleImportError(new Error("Error invoking remote method: Error: subtitle-import:overlap:12"))).toEqual({ code: "overlap", cue: 12 });
    expect(subtitleImportError(new Error("unrelated"))).toBeNull();
  });
});
