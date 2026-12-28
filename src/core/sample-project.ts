/**
 * Zero-Key 60-second Demo Project generator:
 * Produces a realistic, completely self-contained Workbench snapshot
 * (`SessionCheckpoint` + `TimelineData` + `MediaSignals` + multimodal evidence
 * summary + `CreatorProfile`) with word-level transcript timestamps, simulated
 * YouTube Most-Replayed heatmap & danmaku spikes, and 3 pre-scored highlight
 * clips (including a non-contiguous multi-part stitch example!) so first-time
 * users can inspect every Workbench surface immediately without an API key or Ollama.
 */
import type {
  HighlightCandidate,
  MediaInfo,
  SessionCheckpoint,
  TimelineData,
  Transcript,
  TranscriptSegment,
  TranscriptWord,
} from "../shared/api-types";
import { clipDurationSec, isStitched } from "../shared/pieces";
import {
  blendAudienceHeatCurves,
  youtubeHeatmapCurve,
  youtubeHeatmapPeaks,
  type HeatmapPoint,
  type MediaChapter,
  type MediaSignals,
} from "./signals";
import type { CreatorProfile } from "./creator-profile";

export const SAMPLE_PROJECT_ID = "sample-demo-60s";
export const SAMPLE_PROJECT_DURATION_SEC = 60;
export const SAMPLE_SOURCE_PATH = "sample://hotclip-demo-60s.mp4";

export interface SampleEvidenceSummary {
  durationSec: number;
  wordCount: number;
  segmentCount: number;
  speakerCount: number;
  heatmapPeakCount: number;
  danmakuSpikeCount: number;
  chapterCount: number;
  loudnessPeakCount: number;
  sceneCutWindowCount: number;
  stitchedClipCount: number;
  requiresApiKey: false;
  highlights: string[];
}

export interface SampleProjectSnapshot {
  id: string;
  name: string;
  isSample: true;
  locale: "en" | "zh";
  checkpoint: SessionCheckpoint;
  timeline: TimelineData;
  signals: MediaSignals;
  evidenceSummary: SampleEvidenceSummary;
  creatorProfile: CreatorProfile;
}

export interface SampleProjectOptions {
  locale?: "en" | "zh";
  savedAt?: string;
  sourcePath?: string;
}

interface RawDemoSegment {
  id: number;
  startSec: number;
  endSec: number;
  speaker: number;
  text: string;
}

const EN_DEMO_SEGMENTS: RawDemoSegment[] = [
  {
    id: 1,
    startSec: 0.4,
    endSec: 4.8,
    speaker: 0,
    text: "Welcome back to Builder Uncut! Today Maya is telling us how she ships solo.",
  },
  {
    id: 2,
    startSec: 5.0,
    endSec: 11.4,
    speaker: 1,
    text: "Let me go on record right now: we will never pay a dollar for ads because organic hooks are easy.",
  },
  {
    id: 3,
    startSec: 11.8,
    endSec: 16.0,
    speaker: 0,
    text: "Bold claim! Walk us through what happened during your first launch week.",
  },
  {
    id: 4,
    startSec: 16.4,
    endSec: 22.8,
    speaker: 1,
    text: "Everyone thinks editing takes six hours, but 90% of retention is decided in the first three seconds.",
  },
  {
    id: 5,
    startSec: 23.0,
    endSec: 29.5,
    speaker: 1,
    text: "Step one: cut the greeting. Step two: open on the sharpest contradiction. Step three: keep each caption under four words.",
  },
  {
    id: 6,
    startSec: 29.8,
    endSec: 34.4,
    speaker: 0,
    text: "Wait, did that three-step checklist actually triple your save rate overnight?",
  },
  {
    id: 7,
    startSec: 34.8,
    endSec: 40.6,
    speaker: 1,
    text: "It jumped from 1.2% to 6.8% in four days, and watch time stayed above 72% through the ending.",
  },
  {
    id: 8,
    startSec: 41.0,
    endSec: 45.2,
    speaker: 0,
    text: "Hold on—chat just pulled up your receipt from Tuesday. Clip that moment right now!",
  },
  {
    id: 9,
    startSec: 45.6,
    endSec: 52.8,
    speaker: 1,
    text: "Okay fine, you caught me! On launch day our video got twelve views so I panicked and spent forty bucks on ads.",
  },
  {
    id: 10,
    startSec: 53.2,
    endSec: 59.4,
    speaker: 0,
    text: "So remember that lesson when you edit tonight, because the real shortcut is testing three openings first.",
  },
];

const ZH_DEMO_SEGMENTS: RawDemoSegment[] = [
  {
    id: 1,
    startSec: 0.4,
    endSec: 4.8,
    speaker: 0,
    text: "欢迎回到独立开发者访谈，今天请到林夏聊她一个人怎么做短视频增长。",
  },
  {
    id: 2,
    startSec: 5.0,
    endSec: 11.4,
    speaker: 1,
    text: "我先把话放这儿：我们绝对不花一分钱投流，靠自然钩子就能轻松跑爆。",
  },
  {
    id: 3,
    startSec: 11.8,
    endSec: 16.0,
    speaker: 0,
    text: "好大的口气，那你上线第一周到底发生了什么？",
  },
  {
    id: 4,
    startSec: 16.4,
    endSec: 22.8,
    speaker: 1,
    text: "很多人以为剪辑要花六小时，其实90%的完播率在前三秒就已经决定了。",
  },
  {
    id: 5,
    startSec: 23.0,
    endSec: 29.5,
    speaker: 1,
    text: "第一步删掉寒暄，第二步直接丢最强反差，第三步把字幕控在四个字以内。",
  },
  {
    id: 6,
    startSec: 29.8,
    endSec: 34.4,
    speaker: 0,
    text: "这套三步清单真的让你的收藏率一夜翻三倍了吗？",
  },
  {
    id: 7,
    startSec: 34.8,
    endSec: 40.6,
    speaker: 1,
    text: "四天里收藏率从1.2%涨到6.8%，全程平均完播稳在72%以上。",
  },
  {
    id: 8,
    startSec: 41.0,
    endSec: 45.2,
    speaker: 0,
    text: "等等，弹幕刚刚把你周二的账单翻出来了，这段剪下来！",
  },
  {
    id: 9,
    startSec: 45.6,
    endSec: 52.8,
    speaker: 1,
    text: "好吧我坦白，上线当天只有十二个播放，我慌得立刻充了两百块投流。",
  },
  {
    id: 10,
    startSec: 53.2,
    endSec: 59.4,
    speaker: 0,
    text: "所以今晚剪片记住这条经验，真正省事的办法是先测三个开头。",
  },
];

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

/** Deterministically split a demo sentence into realistic word-level timed tokens. */
function buildWordTimings(seg: RawDemoSegment): TranscriptWord[] {
  const tokens = CJK_RE.test(seg.text)
    ? Array.from(seg.text).filter((ch) => ch.trim().length > 0)
    : seg.text.trim().split(/\s+/).filter(Boolean);
  const span = Math.max(0.2, seg.endSec - seg.startSec);
  const weights = tokens.map((tok) => Math.max(1, tok.length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let cursor = seg.startSec;

  return tokens.map((tok, index) => {
    const step = (span * weights[index]) / totalWeight;
    const startSec = Number(cursor.toFixed(3));
    const nextCursor = index === tokens.length - 1 ? seg.endSec : Math.min(seg.endSec, cursor + step);
    const endSec = Number(Math.max(startSec + 0.02, nextCursor).toFixed(3));
    cursor = nextCursor;
    return {
      text: tok,
      startSec,
      endSec: Math.min(seg.endSec, endSec),
      speaker: seg.speaker,
      timingSource: "native",
    };
  });
}

function buildDemoHeatmap(): HeatmapPoint[] {
  // 20 × 3-second buckets across 60s with 3 clear Most-Replayed spikes:
  // Peak 1: 6-12s (bold claim), Peak 2: 18-30s (3-step retention method), Peak 3: 45-54s (caught-out confession).
  const values = [
    0.18, 0.28, 0.72, 0.64, 0.24,
    0.42, 0.88, 0.96, 0.91, 0.76,
    0.48, 0.58, 0.74, 0.36, 0.52,
    0.94, 1.0, 0.84, 0.34, 0.22,
  ];
  return values.map((value, i) => ({
    startSec: i * 3,
    endSec: (i + 1) * 3,
    value,
  }));
}

function buildDemoChapters(zh: boolean): MediaChapter[] {
  return zh
    ? [
        { startSec: 0, endSec: 16, title: "开场立誓：绝不投流" },
        { startSec: 16, endSec: 41, title: "三步完播清单与真实数据" },
        { startSec: 41, endSec: 60, title: "弹幕拆台：现场打脸坦白" },
      ]
    : [
        { startSec: 0, endSec: 16, title: "Cold Open & Bold Promise" },
        { startSec: 16, endSec: 41, title: "3-Step Retention Playbook & Metrics" },
        { startSec: 41, endSec: 60, title: "Live Chat Receipt & Confession" },
      ];
}

function buildDemoCurves(heatmap: HeatmapPoint[]): {
  loudness: number[];
  motion: number[];
  danmaku: number[];
} {
  const bins = SAMPLE_PROJECT_DURATION_SEC; // 1s per bin
  const loudness: number[] = [];
  const motion: number[] = [];
  const rawDanmaku: number[] = [];

  for (let s = 0; s < bins; s++) {
    const spike1 = Math.exp(-((s - 8.5) ** 2) / 10);
    const spike2 = Math.exp(-((s - 25) ** 2) / 36);
    const spike3 = Math.exp(-((s - 48.5) ** 2) / 14);
    const wave = 0.08 * Math.sin(s * 0.7) + 0.08;
    loudness.push(Number(Math.min(1, Math.max(0.08, 0.2 + 0.45 * spike1 + 0.55 * spike2 + 0.78 * spike3 + wave)).toFixed(4)));
    motion.push(Number(Math.min(1, Math.max(0.05, 0.14 + 0.35 * spike1 + 0.42 * spike2 + 0.68 * spike3 + 0.06 * Math.cos(s))).toFixed(4)));
    rawDanmaku.push(Number(Math.min(1, Math.max(0.04, 0.08 + 0.4 * spike1 + 0.62 * spike2 + 0.96 * spike3)).toFixed(4)));
  }

  const heatCurve = youtubeHeatmapCurve(heatmap, SAMPLE_PROJECT_DURATION_SEC, bins, 0.85);
  const danmaku = blendAudienceHeatCurves(rawDanmaku, heatCurve, { heatmapWeight: 0.4, heatmapCap: 0.85 });
  return { loudness, motion, danmaku };
}

function buildDemoCandidates(segments: TranscriptSegment[], zh: boolean): HighlightCandidate[] {
  const byId = new Map(segments.map((s) => [s.id, s]));
  const s2 = byId.get(2)!;
  const s4 = byId.get(4)!;
  const s5 = byId.get(5)!;
  const s6 = byId.get(6)!;
  const s7 = byId.get(7)!;
  const s9 = byId.get(9)!;
  const s10 = byId.get(10)!;

  if (zh) {
    return [
      {
        id: 1,
        startSec: s4.startSec,
        endSec: s7.endSec,
        text: [s4.text, s5.text, s6.text, s7.text].join(" "),
        title: "前三秒定生死：收藏率翻三倍的3步清单",
        hook: s4.text,
        score: 96,
        reason: "反常识数字开场 + 可直接照抄的三步方法论 + 真实指标验证；YouTube 回放热区与弹幕双峰共振",
        boundary: "exact",
        keywords: ["90%", "前三秒", "三步", "收藏率", "72%"],
        scoreDims: { hook: 96, flow: 94, value: 98, trend: 92 },
        dimNotes: {
          hook: "直接击中剪辑痛点并给出 90% 强数字对比",
          flow: "论点→三步清单→数据自证，完整闭环",
          value: "高可收藏干货，离开原片独立成立",
          trend: "创作者冷启动方法论在短视频平台高收藏",
        },
        teaser: "90%完播率藏在前3秒",
        recommended: true,
        reviewNote: "节奏紧凑、干货密度高，可直接发布",
        gate: "publish",
        gateNotes: ["四维均分 95，无规则层硬伤"],
        utility: { score: 9, hits: ["第一步", "第二步", "90%", "6.8%"] },
      },
      {
        id: 2,
        startSec: s2.startSec,
        endSec: s9.endSec,
        pieces: [
          { startSec: s2.startSec, endSec: s2.endSec },
          { startSec: s9.startSec, endSec: s9.endSec },
        ],
        text: `${s2.text} …… ${s9.text}`,
        title: "前脚立誓绝不投流，转头被弹幕扒出充了200块",
        hook: s2.text,
        score: 93,
        reason: "非连续两段拼接（5s 立誓 → 45s 现场打脸坦白），强烈反差喜剧效果 + 全场最高弹幕与回放峰值",
        boundary: "exact",
        keywords: ["绝对不花一分钱", "投流", "坦白", "十二个播放"],
        scoreDims: { hook: 97, flow: 90, value: 88, trend: 96 },
        dimNotes: {
          hook: "立誓金句天然带悬念，观众想看后面怎么翻车",
          flow: "两段原话直接对照，没有断章取义",
          value: "真实创业反差感，情绪传播力极强",
          trend: "前后打脸拼接是直播切片完播率最高结构",
        },
        teaser: "立完Flag 35秒后当场破防",
        recommended: true,
        reviewNote: "典型非连续双段拼接爆点，建议优先导出",
        gate: "publish",
        gateNotes: ["2段非连续拼接，原意一致，回放热度最高"],
      },
      {
        id: 3,
        startSec: s9.startSec,
        endSec: s10.endSec,
        text: `${s9.text} ${s10.text}`,
        title: "先测三个开头：上线首日12播放的教训",
        hook: s10.text,
        score: 79,
        reason: "结尾金句扎实但开头略依赖前文上下文，标为 review 供人工微调起点",
        boundary: "anchored",
        keywords: ["十二个播放", "三个开头"],
        scoreDims: { hook: 76, flow: 74, value: 84, trend: 80 },
        dimNotes: {
          hook: "「好吧我坦白」缺少前文 Flag 铺垫，冲击力弱于拼接版",
          flow: "结尾收束完整，但建议微调入点或优先使用拼接版 #2",
          value: "总结建议具体可执行",
          trend: "创作者复盘类内容表现稳健",
        },
        teaser: "上线只有12播放怎么办",
        recommended: false,
        reviewNote: "缺少前文立誓铺垫，建议人工确认入点或改发 #2 拼接版",
        gate: "review",
        gateNotes: ["开头依赖前文铺垫，质量门标记需人工确认"],
      },
    ];
  }

  return [
    {
      id: 1,
      startSec: s4.startSec,
      endSec: s7.endSec,
      text: [s4.text, s5.text, s6.text, s7.text].join(" "),
      title: "The 3-Second Rule That Tripled Save Rate",
      hook: s4.text,
      score: 96,
      reason: "Contrarian stat opener + actionable 3-step checklist + real metrics payoff; corroborated by YouTube Most-Replayed & chat spikes",
      boundary: "exact",
      keywords: ["90%", "first three seconds", "Step one", "6.8%", "72%"],
      scoreDims: { hook: 96, flow: 94, value: 98, trend: 92 },
      dimNotes: {
        hook: "Stops the scroll with an immediate contrarian stat (90% in 3 seconds)",
        flow: "Claim -> 3-step playbook -> concrete metric proof; stands completely alone",
        value: "High save-worthy density with concrete steps and numbers",
        trend: "Creator growth playbooks drive strong saves on Shorts/Reels",
      },
      teaser: "90% of retention is won in 3s",
      recommended: true,
      reviewNote: "Tight pacing, high saveable value, ready to publish as-is",
      gate: "publish",
      gateNotes: ["Passed 4-dim review (95 avg) with zero rule-gate issues"],
      utility: { score: 9, hits: ["Step one", "Step two", "90%", "6.8%"] },
    },
    {
      id: 2,
      startSec: s2.startSec,
      endSec: s9.endSec,
      pieces: [
        { startSec: s2.startSec, endSec: s2.endSec },
        { startSec: s9.startSec, endSec: s9.endSec },
      ],
      text: `${s2.text} …… ${s9.text}`,
      title: "She Swore 'Zero Ad Spend' — Chat Pulled the Receipt",
      hook: s2.text,
      score: 93,
      reason: "Non-contiguous 2-part stitch (5s bold promise -> 45s caught-out confession) aligned with peak Most-Replayed & chat surge",
      boundary: "exact",
      keywords: ["never pay", "organic hooks", "caught me", "twelve views"],
      scoreDims: { hook: 97, flow: 90, value: 88, trend: 96 },
      dimNotes: {
        hook: "Bold on-record promise immediately sets up anticipation for a twist",
        flow: "Clean 2-part stitch preserves authentic meaning without quote-mining",
        value: "Relatable founder confession with strong comedic payoff",
        trend: "Promise-vs-reality contradiction stitches maximize completion rate",
      },
      teaser: "35 seconds later, chat pulled receipts",
      recommended: true,
      reviewNote: "Signature non-contiguous stitch highlight; strong viral contrast",
      gate: "publish",
      gateNotes: ["2-part non-contiguous stitch; verified against peak audience replay"],
    },
    {
      id: 3,
      startSec: s9.startSec,
      endSec: s10.endSec,
      text: `${s9.text} ${s10.text}`,
      title: "Why Testing Three Openings Beats Paid Ads",
      hook: s10.text,
      score: 79,
      reason: "Strong closing takeaway, but opening relies slightly on earlier promise context — flagged for quick review",
      boundary: "anchored",
      keywords: ["twelve views", "three openings"],
      scoreDims: { hook: 76, flow: 74, value: 84, trend: 80 },
      dimNotes: {
        hook: "Opening on 'Okay fine' loses setup impact without Clip #2's promise",
        flow: "Lands cleanly on a takeaway, though trimming start or using Clip #2 is stronger",
        value: "Clear, practical closing advice",
        trend: "Solid creator postmortem angle",
      },
      teaser: "12 views on launch day taught this",
      recommended: false,
      reviewNote: "Needs context from the earlier promise — review start trim or prefer Clip #2",
      gate: "review",
      gateNotes: ["Opens with callback ('Okay fine'); quality gate flagged for human review"],
    },
  ];
}

function buildDemoCreatorProfile(zh: boolean, savedAt: string): CreatorProfile {
  return zh
    ? {
        version: 1,
        channelId: "demo-builder-uncut-zh",
        channelName: "独立开发者访谈",
        entities: [
          { name: "林夏", role: "guest", aliases: ["Maya"] },
          { name: "HotClip", role: "product" },
        ],
        catchphrases: ["先把话放这儿", "这段剪下来"],
        seriesThemes: ["独立开发冷启动", "三步清单", "真实数据复盘"],
        preferredHookStyles: ["反常识数字", "前后打脸反转"],
        notes: "免 Key 示例项目预置频道画像",
        updatedAt: savedAt,
      }
    : {
        version: 1,
        channelId: "demo-builder-uncut",
        channelName: "Builder Uncut",
        entities: [
          { name: "Maya", role: "guest" },
          { name: "HotClip", role: "product" },
        ],
        catchphrases: ["on record right now", "clip that"],
        seriesThemes: ["solo founder launch", "retention playbook", "launch postmortem"],
        preferredHookStyles: ["contrarian-claim", "number-payoff", "cold-open-conflict"],
        notes: "Built-in zero-key demo channel profile",
        updatedAt: savedAt,
      };
}

/**
 * Create a self-contained, Zero-Key 60-second Demo Project snapshot ready to
 * hydrate HotClip's Workbench immediately (transcript, timeline curves, YouTube
 * heatmap, danmaku spikes, multimodal evidence, and 3 pre-scored clips including
 * a non-contiguous multi-part stitch). Pure & deterministic.
 */
export function createSampleProjectSnapshot(options: SampleProjectOptions = {}): SampleProjectSnapshot {
  const locale: "en" | "zh" = options.locale === "zh" ? "zh" : "en";
  const zh = locale === "zh";
  const savedAt = options.savedAt ?? "2026-01-15T10:00:00.000Z";
  const sourcePath = options.sourcePath ?? SAMPLE_SOURCE_PATH;

  const rawSegments = zh ? ZH_DEMO_SEGMENTS : EN_DEMO_SEGMENTS;
  const segments: TranscriptSegment[] = rawSegments.map((seg) => ({
    id: seg.id,
    startSec: seg.startSec,
    endSec: seg.endSec,
    text: seg.text,
    speaker: seg.speaker,
    words: buildWordTimings(seg),
  }));

  const transcript: Transcript = {
    language: locale,
    engine: "sample-demo",
    durationSec: SAMPLE_PROJECT_DURATION_SEC,
    segments,
  };

  const heatmapSamples = buildDemoHeatmap();
  const heatmapPeaks = youtubeHeatmapPeaks(heatmapSamples, SAMPLE_PROJECT_DURATION_SEC);
  const chapters = buildDemoChapters(zh);
  const curves = buildDemoCurves(heatmapSamples);

  const signals: MediaSignals = {
    loudPeaks: [
      { startSec: 5.5, endSec: 10.8 },
      { startSec: 23.0, endSec: 29.0 },
      { startSec: 45.6, endSec: 52.2 },
    ],
    cutDense: [
      { startSec: 17.0, endSec: 28.5 },
      { startSec: 44.5, endSec: 53.0 },
    ],
    motionPeaks: [
      { startSec: 22.5, endSec: 29.5 },
      { startSec: 45.0, endSec: 52.5 },
    ],
    emotionPeaks: [
      { startSec: 6.0, endSec: 11.0 },
      { startSec: 46.0, endSec: 52.0 },
    ],
    voiceEmotionPeaks: [
      { startSec: 5.2, endSec: 11.2 },
      { startSec: 45.6, endSec: 52.5 },
    ],
    audioEventPeaks: [{ startSec: 49.5, endSec: 53.0 }],
    danmakuPeaks: [
      { startSec: 21.0, endSec: 29.5 },
      { startSec: 44.0, endSec: 53.0 },
    ],
    heatmapSamples,
    heatmapPeaks,
    chapters,
    clipCommandMarks: [44.2],
  };

  const candidates = buildDemoCandidates(segments, zh);
  const file: MediaInfo & { path: string } = {
    path: sourcePath,
    durationSec: SAMPLE_PROJECT_DURATION_SEC,
    // Only the illustrative transcript and timeline exist. No decodable media.
    hasVideo: false,
    hasAudio: false,
    width: 0,
    height: 0,
    fps: 0,
    bitRate: 0,
    videoCodec: "",
    videoStreamIndex: -1,
    audioCodec: "",
    audioStreamIndex: -1,
  };

  const checkpoint: SessionCheckpoint = {
    file,
    transcript,
    candidates,
    selected: candidates.filter((c) => c.recommended).map((c) => c.id),
    focusedId: candidates[0].id,
    stats: {
      funnel: null,
      vision: null,
      emotion: { framesTotal: 60, facesScored: 54, peakCount: signals.emotionPeaks?.length ?? 0 },
      danmaku: { count: 148, peakCount: signals.danmakuPeaks?.length ?? 0 },
      voice: {
        windowsPlanned: 10,
        windowsScored: 10,
        emotionPeakCount: signals.voiceEmotionPeaks?.length ?? 0,
        eventPeakCount: signals.audioEventPeaks?.length ?? 0,
      },
      reference: null,
      referenceError: null,
    },
    diarize: true,
    referencePath: null,
    paramsDirty: false,
    savedAt,
  };

  const timeline: TimelineData = {
    loudness: curves.loudness,
    motion: curves.motion,
    danmaku: curves.danmaku,
    thumbs: [],
    binSec: 1,
  };

  const wordCount = segments.reduce((sum, s) => sum + s.words.length, 0);
  const speakers = new Set(segments.map((s) => s.speaker).filter((v): v is number => v !== undefined));
  const stitchedClipCount = candidates.filter((c) => isStitched(c.pieces)).length;
  const stitchedClip = candidates.find((c) => isStitched(c.pieces));
  const stitchedDur = stitchedClip ? Math.round(clipDurationSec(stitchedClip)) : 0;

  const evidenceSummary: SampleEvidenceSummary = {
    durationSec: SAMPLE_PROJECT_DURATION_SEC,
    wordCount,
    segmentCount: segments.length,
    speakerCount: speakers.size,
    heatmapPeakCount: heatmapPeaks.length,
    danmakuSpikeCount: signals.danmakuPeaks?.length ?? 0,
    chapterCount: chapters.length,
    loudnessPeakCount: signals.loudPeaks.length,
    sceneCutWindowCount: signals.cutDense.length,
    stitchedClipCount,
    requiresApiKey: false,
    highlights: zh
      ? [
          `零 API Key 体验 60 秒工作台界面，示例不含视频（${segments.length} 句 / ${wordCount} 词级时间戳）`,
          `融合 YouTube 回放热区（${heatmapPeaks.length} 个峰值）+ 弹幕峰值（${signals.danmakuPeaks?.length ?? 0} 个）+ ${chapters.length} 个章节边界`,
          `含 3 条预评分切片：2 条模拟通过（含 1 条 ${stitchedDur} 秒非连续前后打脸拼接示例）+ 1 条质量门 review 示例`,
        ]
      : [
          `60s workbench demo without a video stream or API key (${segments.length} segments, ${wordCount} word-level timestamps)`,
          `Combines YouTube Most-Replayed heatmap (${heatmapPeaks.length} peaks) + live-chat spikes (${signals.danmakuPeaks?.length ?? 0}) + ${chapters.length} chapters`,
          `Includes 3 pre-scored clips: 2 mock approvals (including a ${stitchedDur}s non-contiguous promise-vs-confession stitch) + 1 quality-gate review example`,
        ],
  };

  return {
    id: SAMPLE_PROJECT_ID,
    name: zh ? "60 秒工作台示例 · 无视频" : "60s workbench demo · No video",
    isSample: true,
    locale,
    checkpoint,
    timeline,
    signals,
    evidenceSummary,
    creatorProfile: buildDemoCreatorProfile(zh, savedAt),
  };
}
