import { describe, it, expect } from "vitest";
import {
  tokenizeForWords,
  rebuildWords,
  editSegmentText,
  toggleSegmentExcluded,
  toggleWordRangeExcluded,
  computeExcludedRanges,
  activeTranscriptWords,
  mergeExcludedRanges,
} from "../../shared/edit-transcript";
import type { Transcript } from "../../shared/api-types";

describe("tokenizeForWords", () => {
  it("CJK 逐字,latin 按词,标点附着前词", () => {
    expect(tokenizeForWords("你好世界")).toEqual(["你", "好", "世", "界"]);
    expect(tokenizeForWords("hello world")).toEqual(["hello", "world"]);
    expect(tokenizeForWords("对,就是 GPT-5 啊!")).toEqual(["对,", "就", "是", "GPT-5", "啊!"]);
  });

  it("binds paired and inverted punctuation to the enclosed text, keeping contractions intact", () => {
    expect(tokenizeForWords("hello“新词”world")).toEqual(["hello", "“新", "词”", "world"]);
    expect(tokenizeForWords("‘中文’ (don't) ¿listo? ¡sí!")).toEqual(["‘中", "文’", "(don't)", "¿listo?", "¡sí!"]);
    expect(tokenizeForWords('I’m "still here"')).toEqual(["I’m", '"still', 'here"']);
  });

  it("空串/纯空白返回空;开头标点独立成词后续附着", () => {
    expect(tokenizeForWords("   ")).toEqual([]);
    expect(tokenizeForWords("——转折")).toEqual(["——", "转", "折"]);
  });
});

describe("rebuildWords", () => {
  it("时间无缝铺满区间,首尾精确对齐", () => {
    const words = rebuildWords("你好word", 10, 14);
    expect(words[0].startSec).toBe(10);
    expect(words[words.length - 1].endSec).toBe(14);
    expect(words.every((word) => word.timingSource === "edited")).toBe(true);
    for (let i = 1; i < words.length; i++) {
      expect(words[i].startSec).toBeCloseTo(words[i - 1].endSec, 10);
    }
  });

  it("CJK 字比 latin 字符占更多时长(视觉宽度权重)", () => {
    const words = rebuildWords("好ok", 0, 3); // 好=2,ok=2 → 各 1.5s
    expect(words[0].endSec).toBeCloseTo(1.5, 5);
  });

  it("空文本/零时长返回空", () => {
    expect(rebuildWords("", 0, 5)).toEqual([]);
    expect(rebuildWords("字", 5, 5)).toEqual([]);
  });
});

describe("editSegmentText", () => {
  const t: Transcript = {
    language: "zh", engine: "x", durationSec: 20,
    segments: [
      { id: 1, startSec: 0, endSec: 4, text: "错误的橘子", words: [{ text: "错", startSec: 0, endSec: 4 }] },
      { id: 2, startSec: 5, endSec: 9, text: "第二句", words: [] },
    ],
  };

  it("替换文本并重建该句词轴,其余句原样,原对象不变", () => {
    const next = editSegmentText(t, 1, "正确的句子");
    expect(next.segments[0].text).toBe("正确的句子");
    expect(next.segments[0].words.length).toBe(5);
    expect(next.segments[0].words[0].startSec).toBe(0);
    expect(next.segments[0].words[4].endSec).toBe(4);
    expect(next.segments[1]).toBe(t.segments[1]);
    expect(t.segments[0].text).toBe("错误的橘子"); // 不可变
  });

  it("preserves a 2.4 s pause and native word provenance when correcting New Brand", () => {
    const words = [
      { text: "New", startSec: 0, endSec: 0.4, timingSource: "native" as const, speaker: 2 },
      { text: "Brand", startSec: 2.8, endSec: 4, speaker: 2 },
    ];
    const source = { ...t, segments: [{ ...t.segments[0], words, text: "New Brand" }] };
    const next = editSegmentText(source, 1, "New BrandX").segments[0].words;
    expect(next[0]).toBe(words[0]);
    expect(next[1]).toEqual({ ...words[1], text: "BrandX", timingSource: "edited" });
    expect(next[1].startSec - next[0].endSec).toBe(2.4);
    expect(editSegmentText(source, 1, "New Big BrandX").segments[0].words[1].startSec).toBe(2.8);
    expect(editSegmentText(source, 1, "Brand").segments[0].words).toEqual([words[1]]);
    const inserted = editSegmentText(source, 1, "New test Brand").segments[0].words;
    expect(inserted[1]).toMatchObject({ startSec: 0.4, endSec: 2.8, text: "test" });
    expect(inserted[2]).toBe(words[1]);
  });

  it("keeps interior anchors, CJK word groups and strike-through flags through multiple changes", () => {
    const words = [
      { text: "开场", startSec: 0, endSec: 0.5 },
      { text: "old", startSec: 1, endSec: 1.4 },
      { text: "中间", startSec: 1.5, endSec: 2.5, timingSource: "aligned" as const, excluded: true },
      { text: "old", startSec: 3.7, endSec: 4 },
    ];
    const source = { ...t, segments: [{ ...t.segments[0], words, text: "开场 old 中间 old" }] };
    const next = editSegmentText(source, 1, "开场 new name 中间 end").segments[0].words;
    expect(next[0]).toBe(words[0]);
    expect(next[1].startSec).toBe(1);
    expect(next[2].endSec).toBe(1.4);
    expect(next[3]).toBe(words[2]);
    expect(next[4]).toMatchObject({ text: "end", startSec: 3.7, endSec: 4 });
  });

  it("空文本视为误操作,原样返回", () => {
    expect(editSegmentText(t, 1, "   ")).toBe(t);
  });
});

describe("text-based cutting (strike-through excludedRanges)", () => {
  const sample: Transcript = {
    language: "en",
    engine: "sensevoice-local",
    durationSec: 20,
    segments: [
      {
        id: 1,
        startSec: 0,
        endSec: 4,
        text: "Welcome back everyone",
        words: [
          { text: "Welcome", startSec: 0.0, endSec: 1.2 },
          { text: "back", startSec: 1.2, endSec: 2.3 },
          { text: "everyone", startSec: 2.3, endSec: 4.0 },
        ],
      },
      {
        id: 2,
        startSec: 4.02,
        endSec: 8.0,
        text: "Um ignore this tangent",
        words: [
          { text: "Um", startSec: 4.02, endSec: 4.6 },
          { text: "ignore", startSec: 4.6, endSec: 5.8 },
          { text: "this", startSec: 5.8, endSec: 6.8 },
          { text: "tangent", startSec: 6.8, endSec: 8.0 },
        ],
      },
      {
        id: 3,
        startSec: 8.5,
        endSec: 12.0,
        text: "Here is the real insight",
        words: [
          { text: "Here", startSec: 8.5, endSec: 9.2 },
          { text: "is", startSec: 9.2, endSec: 9.7 },
          { text: "the", startSec: 9.7, endSec: 10.2 },
          { text: "real", startSec: 10.2, endSec: 11.0 },
          { text: "insight", startSec: 11.0, endSec: 12.0 },
        ],
      },
    ],
  };

  it("toggleSegmentExcluded toggles whole segment & all words immutably", () => {
    const struck = toggleSegmentExcluded(sample, 2);
    expect(struck.segments[1].excluded).toBe(true);
    expect(struck.segments[1].words.every((w) => w.excluded === true)).toBe(true);
    expect(sample.segments[1].excluded).toBeUndefined(); // immutable

    const restored = toggleSegmentExcluded(struck, 2);
    expect(restored.segments[1].excluded).toBeUndefined();
    expect(restored.segments[1].words.every((w) => w.excluded === undefined)).toBe(true);
    // unknown segment id is a no-op returning the same reference
    expect(toggleSegmentExcluded(sample, 999)).toBe(sample);
  });

  it("toggleWordRangeExcluded supports sub-sentence word ranges and auto-syncs segment flag", () => {
    // Reversed indices (2..1) should still normalize cleanly
    const partial = toggleWordRangeExcluded(sample, 1, 2, 1);
    expect(partial.segments[0].excluded).toBeUndefined();
    expect(partial.segments[0].words.map((w) => Boolean(w.excluded))).toEqual([false, true, true]);

    // Striking the remaining word automatically marks the entire segment excluded
    const full = toggleWordRangeExcluded(partial, 1, 0, 0, true);
    expect(full.segments[0].excluded).toBe(true);
    expect(full.segments[0].words.every((w) => w.excluded === true)).toBe(true);
  });

  it("computeExcludedRanges merges adjacent struck-through phrases and respects clipRange clamping", () => {
    let t = toggleWordRangeExcluded(sample, 1, 2, 2, true); // 2.3..4.0
    t = toggleSegmentExcluded(t, 2, true); // 4.02..8.0 (gap 0.02 <= 0.05 merge gap!)
    t = toggleWordRangeExcluded(t, 3, 1, 2, true); // 9.2..10.2

    const merged = computeExcludedRanges(t);
    expect(merged).toEqual([
      { startSec: 2.3, endSec: 8.0 },
      { startSec: 9.2, endSec: 10.2 },
    ]);

    const clamped = computeExcludedRanges(t, { clipRange: { startSec: 3.0, endSec: 9.5 } });
    expect(clamped).toEqual([
      { startSec: 3.0, endSec: 8.0 },
      { startSec: 9.2, endSec: 9.5 },
    ]);

    expect(activeTranscriptWords(t).map((w) => w.text)).toEqual(["Welcome", "back", "Here", "real", "insight"]);
  });

  it("mergeExcludedRanges filters invalid spans and merges overlapping intervals", () => {
    expect(
      mergeExcludedRanges([
        { startSec: 5, endSec: 3 },
        { startSec: 2, endSec: 4 },
        { startSec: 3.8, endSec: 6 },
        { startSec: 10, endSec: 11 },
      ])
    ).toEqual([
      { startSec: 2, endSec: 6 },
      { startSec: 10, endSec: 11 },
    ]);
  });
});
