import { describe, it, expect } from "vitest";
import {
  LINE_END_FORBIDDEN,
  LINE_START_FORBIDDEN,
  alignBilingualTracks,
  buildBilingualSubtitles,
  cpsThresholdsForText,
  evaluateReadingSpeed,
  exportBilingualAss,
  exportBilingualSrt,
  exportBilingualVtt,
  opticalWidthUnits,
  opticalWrapLine,
  parseBilingualAss,
  parseBilingualSrt,
  parseBilingualVtt,
  parseSubtitleCues,
} from "../bilingual-subtitles";

describe("opticalWrapLine — CJK/Latin mixed optical wrapping & kinsoku rules", () => {
  it("never places forbidden Chinese/Latin punctuation at the start of any wrapped line", () => {
    const forbiddenSamples = [
      "今天我们发布了新版本，欢迎大家体验！",
      "这个方法太有效了。你绝对应该试一试！",
      "记住这三个重点：速度、精度、稳定性；全部离线运行。",
      "他引用了《代码大全》和「简洁架构」里的原话。",
      "核心指标包括【延迟】、（吞吐量）、《准确率》！",
      "如果声音太大，请开启降噪；如果太小，开启响度母带。",
    ];
    for (const sample of forbiddenSamples) {
      for (const maxUnits of [10, 12, 14, 16, 18, 20, 22]) {
        const res = opticalWrapLine(sample, maxUnits, 3);
        expect(res.lines.length).toBeGreaterThanOrEqual(1);
        for (const line of res.lines) {
          const first = Array.from(line)[0];
          expect(LINE_START_FORBIDDEN.has(first), `line "${line}" started with forbidden "${first}" (maxUnits=${maxUnits})`).toBe(false);
        }
      }
    }
  });

  it("never leaves opening quotes or left brackets dangling at the end of a line", () => {
    const samples = [
      "接下来请看「双语字幕光学断行引擎」的真实效果演示",
      "他在书里写道：“真正的专业工具应该像水电一样隐形”",
      "打开设置并选择（广播级 EBU R128 母带）即可一键完成",
      "推荐阅读《深入理解数字音频》和【混音实战手册】两本书",
      "Please check (Broadcast EBU R128) and [Auto-Ducking] presets now",
    ];
    for (const sample of samples) {
      for (const maxUnits of [12, 14, 16, 18, 20, 24]) {
        const res = opticalWrapLine(sample, maxUnits, 3);
        for (const line of res.lines) {
          const chars = Array.from(line);
          const last = chars[chars.length - 1];
          expect(LINE_END_FORBIDDEN.has(last), `line "${line}" ended with forbidden "${last}" (maxUnits=${maxUnits})`).toBe(false);
        }
      }
    }
  });

  it("keeps English words, versions, and numbers intact in CJK/Latin mixed sentences", () => {
    const text = "HotClip v0.43.0 支持 EBU-R128 和 100% 本地 sidechaincompress 避让";
    const res = opticalWrapLine(text, 26, 2);
    expect(res.lines).toHaveLength(2);
    const joined = res.lines.join(" ");
    expect(joined).toContain("HotClip");
    expect(joined).toContain("v0.43.0");
    expect(joined).toContain("EBU-R128");
    expect(joined).toContain("100%");
    expect(joined).toContain("sidechaincompress");
    // No line splits inside an English word
    for (const word of ["HotClip", "v0.43.0", "EBU-R128", "100%", "sidechaincompress"]) {
      expect(res.lines.some((line) => line.includes(word))).toBe(true);
    }
  });

  it("avoids single-character orphan lines and balances two-line visual widths", () => {
    // 11 Chinese chars (22 units) with maxUnits=20: greedy wrap would put 10 chars + 1 orphan char!
    const text = "本地离线剪辑引擎已经正式上线";
    const res = opticalWrapLine(text, 22, 2);
    expect(res.lines).toHaveLength(2);
    expect(Array.from(res.lines[1]).length).toBeGreaterThanOrEqual(3);
    const diff = Math.abs(opticalWidthUnits(res.lines[0]) - opticalWidthUnits(res.lines[1]));
    expect(diff).toBeLessThanOrEqual(6);
    expect(res.balanced).toBe(true);
  });

  it("keeps short lines unwrapped on a single line", () => {
    const res = opticalWrapLine("短句不换行", 22, 2);
    expect(res.lines).toEqual(["短句不换行"]);
    expect(res.lineWidths).toEqual([10]);
  });
});

describe("CPS reading speed & script-aware heat alerts", () => {
  it("applies stricter thresholds for Chinese than English and interpolates mixed text", () => {
    const zh = cpsThresholdsForText("这是一个标准中文测试句子");
    const en = cpsThresholdsForText("This is a standard English caption line");
    const mixed = cpsThresholdsForText("HotClip 支持本地双语字幕");

    expect(zh.warn).toBe(9);
    expect(en.warn).toBe(20);
    expect(mixed.warn).toBeGreaterThan(zh.warn);
    expect(mixed.warn).toBeLessThan(en.warn);
  });

  it("classifies ok, fast, and critical heat levels accurately", () => {
    // 10 CJK chars over 2.0s => 5.0 CPS => ok
    expect(evaluateReadingSpeed("本地视频剪辑工具很稳", 2.0).heat).toBe("ok");
    // 11 CJK chars over 1.0s => 11.0 CPS => fast (>9, <=13)
    expect(evaluateReadingSpeed("这个地方语速明显有一点快", 1.0).heat).toBe("fast");
    // 16 CJK chars over 1.0s => 16.0 CPS => critical (>13)
    expect(evaluateReadingSpeed("这段字幕信息密度实在太高完全看不完", 1.0).heat).toBe("critical");

    // 15 Latin chars over 1.0s => 15.0 CPS => ok for English (threshold 20)
    expect(evaluateReadingSpeed("Hello world now", 1.0).heat).toBe("ok");
    // 28 Latin chars over 1.0s => 28.0 CPS => critical for English (>26)
    expect(evaluateReadingSpeed("Super fast subtitle line right here now", 1.0).heat).toBe("critical");
  });
});

describe("track import, time alignment, and ASS / SRT / WebVTT round-trip", () => {
  const primarySrt = `1
00:00:00,000 --> 00:00:03,600
今天我们聊聊「本地离线剪辑」，为什么速度这么快？

2
00:00:03,700 --> 00:00:04,500
这段超短时间内塞满了特别特别多汉字用来测试过快热力提醒

3
00:00:04,600 --> 00:00:08,600
支持 YouTube -14 LUFS 与广播级 -23 LUFS 母带输出。
`;

  const secondaryJson = JSON.stringify({
    segments: [
      { startSec: 0.05, endSec: 1.8, text: "Today we talk about local offline editing" },
      { startSec: 1.85, endSec: 3.55, text: "and why it runs so fast." },
      { startSec: 3.7, endSec: 4.5, text: "Way too fast caption line for CPS heat warning test" },
      { startSec: 4.65, endSec: 8.55, text: "Supports YouTube -14 LUFS and broadcast -23 LUFS mastering." },
    ],
  });

  it("imports SRT and JSON tracks, merges overlapping secondary cues, and flags CPS hotspots", () => {
    const pCues = parseSubtitleCues(primarySrt, "srt");
    const sCues = parseSubtitleCues(secondaryJson, "json");
    expect(pCues).toHaveLength(3);
    expect(sCues).toHaveLength(4);

    const aligned = alignBilingualTracks(pCues, sCues);
    expect(aligned).toHaveLength(3);
    expect(aligned[0].secondary).toBe("Today we talk about local offline editing and why it runs so fast.");

    const doc = buildBilingualSubtitles(primarySrt, secondaryJson, {
      vertical: false,
      maxPrimaryUnits: 26,
      maxSecondaryUnits: 38,
      primaryStyle: { fontSize: 60, primaryColor: "#FFFFFF", marginV: 120 },
      secondaryStyle: { fontSize: 38, primaryColor: "#80E5FF", marginV: 48 },
    });

    expect(doc.report.cueCount).toBe(3);
    expect(doc.report.alignedCount).toBe(3);
    expect(doc.report.missingSecondaryCount).toBe(0);
    expect(doc.report.criticalCueCount).toBeGreaterThanOrEqual(1);
    expect(doc.report.hotspotCueIds).toContain(2);
    expect(doc.cues[1].cpsStatus).toBe("critical");
    expect(doc.cues[1].warnings.some((w) => w.code === "primary-cps-critical")).toBe(true);
    expect(doc.cues[0].cpsStatus).toBe("ok");
  });

  it("exports dual-style ASS, bilingual SRT, and bilingual WebVTT and round-trips cleanly", () => {
    const doc = buildBilingualSubtitles(primarySrt, secondaryJson, {
      vertical: true,
      primaryStyle: { fontSize: 66, primaryColor: "#FFFFFF", marginV: 550 },
      secondaryStyle: { fontSize: 42, primaryColor: "#FFE28A", marginV: 450 },
    });

    // 1. Dual-style ASS
    const ass = exportBilingualAss(doc);
    expect(ass).toContain("PlayResX: 1080");
    expect(ass).toContain("PlayResY: 1920");
    expect(ass).toContain("WrapStyle: 2");
    expect(ass).toContain("Style: Primary,Source Han Sans SC,66,&H00FFFFFF,");
    expect(ass).toContain("Style: Secondary,Source Han Sans SC,42,&H008AE2FF,");
    expect(ass).toContain(",550,1");
    expect(ass).toContain(",450,1");

    const parsedAss = parseBilingualAss(ass);
    expect(parsedAss).toHaveLength(3);
    expect(parsedAss[0].primaryLines).toEqual(doc.cues[0].primaryLines);
    expect(parsedAss[0].secondaryLines).toEqual(doc.cues[0].secondaryLines);
    expect(parsedAss[2].primaryLines.join("")).toContain("-23 LUFS");

    // 2. Bilingual SRT
    const srt = exportBilingualSrt(doc);
    const parsedSrt = parseBilingualSrt(srt);
    expect(parsedSrt).toHaveLength(3);
    expect(parsedSrt[0].lines).toEqual([...doc.cues[0].primaryLines, ...doc.cues[0].secondaryLines]);
    expect(parsedSrt[0].startSec).toBeCloseTo(0, 2);
    expect(parsedSrt[0].endSec).toBeCloseTo(3.6, 2);

    // 3. Bilingual WebVTT
    const vtt = exportBilingualVtt(doc);
    expect(vtt.startsWith("WEBVTT")).toBe(true);
    expect(vtt).toContain("::cue(.primary)");
    expect(vtt).toContain("::cue(.secondary)");
    const parsedVtt = parseBilingualVtt(vtt);
    expect(parsedVtt).toHaveLength(3);
    expect(parsedVtt[0].primaryLines).toEqual(doc.cues[0].primaryLines);
    expect(parsedVtt[0].secondaryLines).toEqual(doc.cues[0].secondaryLines);
  });
});
