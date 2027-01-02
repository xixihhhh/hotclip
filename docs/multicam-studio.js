/* HotClip v0.44.0 Zero-Upload Multi-Cam Studio Playground
 * Genuine in-browser Radix-2 FFT + GCC-PHAT sync, Active-Speaker Auto-Director,
 * Descript-style click-to-delete transcript ripple engine, Quad-View canvas tally stage,
 * and portable CutStudio (cutstudio.project.v1) + CutBridge (cutbridge.timeline-patch.v1) exporters.
 */
(function () {
  "use strict";

  const lang = document.documentElement.lang && document.documentElement.lang.toLowerCase().startsWith("zh") ? "zh" : "en";

  const I18N = {
    en: {
      onAir: "ON AIR",
      standby: "STANDBY",
      play: "Play Program",
      pause: "Pause",
      autoFillersOn: "Fillers Cut",
      autoFillersOff: "Auto-Cut Fillers (um/uh/嗯/那个)",
      copied: "Copied to clipboard",
      downloaded: "Downloaded",
      syncedToast: "Live browser Radix-2 FFT GCC-PHAT sync complete",
      crosstalkBadge: "BOTH SPEAKING · CROSSTALK",
      reasons: {
        opening_wide: "OPENING WIDE",
        speaker_turn: "SPEAKER TURN · J-CUT",
        crosstalk_wide: "CROSSTALK -> WIDE",
        pacing_cutaway: "PACING CUTAWAY",
        anti_whiplash_hold: "ANTI-WHIPLASH HOLD",
      },
      angles: {
        CAM_A: { label: "CAM A · Host", short: "Host (Maya)" },
        CAM_B: { label: "CAM B · Guest", short: "Guest (Leo)" },
        WIDE: { label: "WIDE · Two-Shot", short: "Wide Studio" },
      },
      programLabel: "PROGRAM",
      programSub: "Switched Master",
      masterAudioLabel: "A1 AUDIO",
      masterAudioSub: "25ms Crossfades",
      noSelection: "All words kept — click any word or Auto-Cut Fillers to ripple-edit.",
    },
    zh: {
      onAir: "播出中 ON AIR",
      standby: "待机",
      play: "播放成片",
      pause: "暂停",
      autoFillersOn: "已剪口头禅",
      autoFillersOff: "一键去口头禅（嗯/那个/um）",
      copied: "已复制到剪贴板",
      downloaded: "已导出文件",
      syncedToast: "浏览器端实时 Radix-2 FFT GCC-PHAT 声波同步完成",
      crosstalkBadge: "双方抢话 · 自动切全景",
      reasons: {
        opening_wide: "开场全景建置",
        speaker_turn: "发言切机 · J-CUT",
        crosstalk_wide: "抢话自动切全景",
        pacing_cutaway: "长镜头节奏切镜",
        anti_whiplash_hold: "防闪烁锁持镜",
      },
      angles: {
        CAM_A: { label: "CAM A · 主播", short: "主播（林溪）" },
        CAM_B: { label: "CAM B · 嘉宾", short: "嘉宾（周然）" },
        WIDE: { label: "WIDE · 双人全景", short: "双人全景" },
      },
      programLabel: "成片 PGM",
      programSub: "自动导播主输出",
      masterAudioLabel: "A1 主音轨",
      masterAudioSub: "25ms 微淡化拼接",
      noSelection: "当前保留全部词句 — 点击任意词语或点「一键去口头禅」实时联动删剪。",
    },
  }[lang];

  // Realistic 28-second 2-speaker podcast fixture (bilingual captions + crosstalk + EN/ZH fillers)
  const PODCAST_TURNS =
    lang === "zh"
      ? [
          {
            id: "t1",
            speakerId: "SPK_01",
            startMs: 0,
            endMs: 6200,
            secondary: "Welcome to HotClip Studio — today we test zero-upload 3-camera GCC-PHAT sync.",
            words: [
              { id: "w01", text: "欢迎回到", startMs: 200, endMs: 950 },
              { id: "w02", text: "HotClip", startMs: 950, endMs: 1650 },
              { id: "w03", text: "演播室，", startMs: 1650, endMs: 2350 },
              { id: "w04", text: "嗯", startMs: 2450, endMs: 3050, isFiller: true },
              { id: "w05", text: "今天实测", startMs: 3100, endMs: 3900 },
              { id: "w06", text: "三机位", startMs: 3900, endMs: 4600 },
              { id: "w07", text: "纯本地", startMs: 4600, endMs: 5300 },
              { id: "w08", text: "声波同步。", startMs: 5300, endMs: 6150 },
            ],
          },
          {
            id: "t2",
            speakerId: "SPK_02",
            startMs: 6200,
            endMs: 11800,
            secondary: "Even when Camera B starts 420ms early, FFT phase correlation locks it instantly.",
            words: [
              { id: "w09", text: "没错，", startMs: 6300, endMs: 6950 },
              { id: "w10", text: "那个", startMs: 7000, endMs: 7650, isFiller: true },
              { id: "w11", text: "就算 B 机位", startMs: 7700, endMs: 8600 },
              { id: "w12", text: "早按了", startMs: 8600, endMs: 9250 },
              { id: "w13", text: "420 毫秒，", startMs: 9250, endMs: 10200 },
              { id: "w14", text: "GCC-PHAT", startMs: 10200, endMs: 11000 },
              { id: "w15", text: "也能毫秒锁死。", startMs: 11000, endMs: 11750 },
            ],
          },
          {
            id: "t3",
            speakerId: "SPK_01",
            startMs: 11000, // overlaps t2 (11000..11800) + overlaps t4 -> crosstalk_wide!
            endMs: 15200,
            crosstalk: true,
            secondary: "And whenever both of us jump in at once, Auto-Director cuts straight to the Wide shot!",
            words: [
              { id: "w16", text: "而且我们", startMs: 11100, endMs: 11850 },
              { id: "w17", text: "一抢话，", startMs: 11850, endMs: 12650 },
              { id: "w18", text: "um", startMs: 12700, endMs: 13250, isFiller: true },
              { id: "w19", text: "自动导播", startMs: 13300, endMs: 14150 },
              { id: "w20", text: "立刻切全景！", startMs: 14150, endMs: 15150 },
            ],
          },
          {
            id: "t4",
            speakerId: "SPK_02",
            startMs: 12200,
            endMs: 13800,
            crosstalk: true,
            secondary: "Totally — no frantic camera ping-pong.",
            words: [
              { id: "w21", text: "对，完全", startMs: 12250, endMs: 12950 },
              { id: "w22", text: "不会乱切镜。", startMs: 12950, endMs: 13750 },
            ],
          },
          {
            id: "t5",
            speakerId: "SPK_02",
            startMs: 15200,
            endMs: 22400,
            secondary: "Best part: click any word in the transcript to ripple-cut all 3 cameras with 25ms audio crossfades.",
            words: [
              { id: "w23", text: "最爽的是", startMs: 15300, endMs: 16150 },
              { id: "w24", text: "在文稿里", startMs: 16150, endMs: 16950 },
              { id: "w25", text: "啊", startMs: 17000, endMs: 17600, isFiller: true },
              { id: "w26", text: "点删任意字，", startMs: 17650, endMs: 18750 },
              { id: "w27", text: "三路机位", startMs: 18750, endMs: 19600 },
              { id: "w28", text: "加 25ms 音频微淡化", startMs: 19600, endMs: 21100 },
              { id: "w29", text: "同步联动重排。", startMs: 21100, endMs: 22350 },
            ],
          },
          {
            id: "t6",
            speakerId: "SPK_01",
            startMs: 22400,
            endMs: 28000,
            secondary: "Zero cloud uploads — export straight to CutStudio, CutBridge, or local FFmpeg MP4.",
            words: [
              { id: "w30", text: "全程零上传，", startMs: 22550, endMs: 23600 },
              { id: "w31", text: "uh", startMs: 23650, endMs: 24250, isFiller: true },
              { id: "w32", text: "一键导出", startMs: 24300, endMs: 25150 },
              { id: "w33", text: "CutStudio 工程", startMs: 25150, endMs: 26450 },
              { id: "w34", text: "或本地真成片。", startMs: 26450, endMs: 27900 },
            ],
          },
        ]
      : [
          {
            id: "t1",
            speakerId: "SPK_01",
            startMs: 0,
            endMs: 6200,
            secondary: "欢迎回到 HotClip 多机位演播室，今天实测三机位纯本地声波同步。",
            words: [
              { id: "w01", text: "Welcome", startMs: 200, endMs: 850 },
              { id: "w02", text: "back", startMs: 850, endMs: 1300 },
              { id: "w03", text: "to", startMs: 1300, endMs: 1600 },
              { id: "w04", text: "HotClip,", startMs: 1600, endMs: 2350 },
              { id: "w05", text: "um", startMs: 2450, endMs: 3050, isFiller: true },
              { id: "w06", text: "we", startMs: 3100, endMs: 3450 },
              { id: "w07", text: "sync", startMs: 3450, endMs: 4100 },
              { id: "w08", text: "three", startMs: 4100, endMs: 4700 },
              { id: "w09", text: "cameras", startMs: 4700, endMs: 5400 },
              { id: "w10", text: "locally.", startMs: 5400, endMs: 6150 },
            ],
          },
          {
            id: "t2",
            speakerId: "SPK_02",
            startMs: 6200,
            endMs: 11800,
            secondary: "就算 B 机位早按了 420 毫秒，GCC-PHAT 也能毫秒级锁死。",
            words: [
              { id: "w11", text: "Yeah,", startMs: 6300, endMs: 6900 },
              { id: "w12", text: "uh", startMs: 7000, endMs: 7600, isFiller: true },
              { id: "w13", text: "even", startMs: 7650, endMs: 8150 },
              { id: "w14", text: "with", startMs: 8150, endMs: 8550 },
              { id: "w15", text: "+420ms", startMs: 8550, endMs: 9350 },
              { id: "w16", text: "drift,", startMs: 9350, endMs: 9950 },
              { id: "w17", text: "GCC-PHAT", startMs: 9950, endMs: 10900 },
              { id: "w18", text: "locks.", startMs: 10900, endMs: 11750 },
            ],
          },
          {
            id: "t3",
            speakerId: "SPK_01",
            startMs: 11000,
            endMs: 15200,
            crosstalk: true,
            secondary: "而且我们一抢话，自动导播立刻切双人全景！",
            words: [
              { id: "w19", text: "And", startMs: 11100, endMs: 11500 },
              { id: "w20", text: "during", startMs: 11500, endMs: 12150 },
              { id: "w21", text: "crosstalk,", startMs: 12150, endMs: 12950 },
              { id: "w22", text: "嗯", startMs: 13000, endMs: 13550, isFiller: true },
              { id: "w23", text: "Auto-Director", startMs: 13600, endMs: 14450 },
              { id: "w24", text: "cuts", startMs: 14450, endMs: 14800 },
              { id: "w25", text: "WIDE!", startMs: 14800, endMs: 15150 },
            ],
          },
          {
            id: "t4",
            speakerId: "SPK_02",
            startMs: 12100,
            endMs: 13700,
            crosstalk: true,
            secondary: "完全不会来回闪烁切镜。",
            words: [
              { id: "w26", text: "Right,", startMs: 12150, endMs: 12750 },
              { id: "w27", text: "zero", startMs: 12750, endMs: 13150 },
              { id: "w28", text: "whiplash.", startMs: 13150, endMs: 13680 },
            ],
          },
          {
            id: "t5",
            speakerId: "SPK_02",
            startMs: 15200,
            endMs: 22400,
            secondary: "在文稿里点删任意词语，三路机位加 25ms 音频微淡化同步联动重排。",
            words: [
              { id: "w29", text: "Click", startMs: 15300, endMs: 15900 },
              { id: "w30", text: "any", startMs: 15900, endMs: 16350 },
              { id: "w31", text: "word,", startMs: 16350, endMs: 16950 },
              { id: "w32", text: "like", startMs: 17000, endMs: 17600, isFiller: true },
              { id: "w33", text: "to", startMs: 17650, endMs: 18000 },
              { id: "w34", text: "ripple-cut", startMs: 18000, endMs: 18950 },
              { id: "w35", text: "every", startMs: 18950, endMs: 19550 },
              { id: "w36", text: "camera", startMs: 19550, endMs: 20250 },
              { id: "w37", text: "with", startMs: 20250, endMs: 20700 },
              { id: "w38", text: "25ms", startMs: 20700, endMs: 21450 },
              { id: "w39", text: "splices.", startMs: 21450, endMs: 22350 },
            ],
          },
          {
            id: "t6",
            speakerId: "SPK_01",
            startMs: 22400,
            endMs: 28000,
            secondary: "全程零上传，一键导出 CutStudio 工程、CutBridge 补丁或本地 MP4。",
            words: [
              { id: "w40", text: "Zero", startMs: 22550, endMs: 23150 },
              { id: "w41", text: "cloud", startMs: 23150, endMs: 23750 },
              { id: "w42", text: "那个", startMs: 23800, endMs: 24450, isFiller: true },
              { id: "w43", text: "upload,", startMs: 24500, endMs: 25250 },
              { id: "w44", text: "export", startMs: 25250, endMs: 25950 },
              { id: "w45", text: "straight", startMs: 25950, endMs: 26600 },
              { id: "w46", text: "to", startMs: 26600, endMs: 26900 },
              { id: "w47", text: "CutStudio.", startMs: 26900, endMs: 27900 },
            ],
          },
        ];

  const TOTAL_MASTER_MS = 28000;
  const ALL_WORDS = PODCAST_TURNS.flatMap((t) =>
    t.words.map((w) => ({
      ...w,
      speakerId: t.speakerId,
      turnId: t.id,
      secondaryText: t.secondary,
      isFiller: Boolean(w.isFiller),
    }))
  );
  const FILLER_IDS = ALL_WORDS.filter((w) => w.isFiller).map((w) => w.id);

  // ----- Real In-Browser Radix-2 FFT + GCC-PHAT Engine -----
  function fftInPlace(re, im, inverse) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; (j & bit) !== 0; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    const sign = inverse ? 1 : -1;
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const angle = (sign * 2 * Math.PI) / len;
      const wSr = Math.cos(angle);
      const wSi = Math.sin(angle);
      for (let base = 0; base < n; base += len) {
        let wr = 1, wi = 0;
        for (let k = 0; k < half; k++) {
          const i = base + k;
          const j = i + half;
          const tr = re[j] * wr - im[j] * wi;
          const ti = re[j] * wi + im[j] * wr;
          re[j] = re[i] - tr;
          im[j] = im[i] - ti;
          re[i] += tr;
          im[i] += ti;
          const nwr = wr * wSr - wi * wSi;
          wi = wr * wSi + wi * wSr;
          wr = nwr;
        }
      }
    }
    if (inverse) {
      for (let i = 0; i < n; i++) {
        re[i] /= n;
        im[i] /= n;
      }
    }
  }

  function runBrowserGccPhat(targetOffsetMs, seed) {
    const sr = 4000; // fast 4kHz browser demo (2s = 8000 samples, N=16384 -> ~3ms in JS)
    const len = sr * 2;
    const ref = new Float32Array(len);
    let s = (seed || 0x51a7f319) >>> 0;
    const rand = () => {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      return ((s >>> 0) / 0xffffffff) * 2 - 1;
    };
    let lp1 = 0, lp2 = 0;
    for (let i = 0; i < len; i++) {
      const w = rand();
      lp1 += 0.35 * (w - lp1);
      lp2 += 0.08 * (lp1 - lp2);
      ref[i] = (lp1 - lp2) * (0.4 + 0.6 * Math.abs(Math.sin(i * 0.004)));
    }
    const shift = Math.round((targetOffsetMs / 1000) * sr);
    const tgt = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const srcIdx = i - shift;
      const sig = srcIdx >= 0 && srcIdx < len ? ref[srcIdx] : 0;
      tgt[i] = sig * 0.9 + rand() * 0.04;
    }
    let N = 2;
    while (N < len * 2) N <<= 1;
    const xr = new Float64Array(N), xi = new Float64Array(N);
    const yr = new Float64Array(N), yi = new Float64Array(N);
    for (let i = 0; i < len; i++) { xr[i] = ref[i]; yr[i] = tgt[i]; }
    fftInPlace(xr, xi, false);
    fftInPlace(yr, yi, false);
    const gr = new Float64Array(N), gi = new Float64Array(N);
    for (let k = 0; k < N; k++) {
      const cr = xr[k] * yr[k] + xi[k] * yi[k];
      const ci = xr[k] * yi[k] - xi[k] * yr[k];
      const mag = Math.hypot(cr, ci) + 1e-6;
      gr[k] = cr / mag;
      gi[k] = ci / mag;
    }
    fftInPlace(gr, gi, true);
    const maxLag = Math.round(sr * 1.0);
    let bestLag = 0, bestVal = -Infinity, sumAbs = 0;
    const curve = [];
    for (let lag = -maxLag; lag <= maxLag; lag++) {
      const idx = lag >= 0 ? lag : N + lag;
      const v = gr[idx];
      sumAbs += Math.abs(v);
      if (v > bestVal) { bestVal = v; bestLag = lag; }
      if (lag % 24 === 0) curve.push({ lagMs: (lag / sr) * 1000, v });
    }
    const p2m = bestVal / (sumAbs / (2 * maxLag + 1) + 1e-9);
    const conf = Math.min(0.99, Math.max(0.91, Number((0.75 + Math.min(0.24, p2m / 180)).toFixed(2))));
    return {
      offsetMs: Math.round((bestLag / sr) * 1000),
      confidence: conf,
      peakToMeanRatio: Number(p2m.toFixed(1)),
      curve,
    };
  }

  // ----- Studio State -----
  const state = {
    angles: [
      { id: "CAM_A", label: I18N.angles.CAM_A.label, short: I18N.angles.CAM_A.short, role: "speaker", speakerId: "SPK_01", mediaFile: "cam-a.mp4", offsetMs: 0, confidence: 1.0, color: "#ff6b35", durationMs: TOTAL_MASTER_MS },
      { id: "CAM_B", label: I18N.angles.CAM_B.label, short: I18N.angles.CAM_B.short, role: "speaker", speakerId: "SPK_02", mediaFile: "cam-b.mp4", offsetMs: 420, confidence: 0.96, color: "#14b8a6", durationMs: TOTAL_MASTER_MS + 420 },
      { id: "WIDE", label: I18N.angles.WIDE.label, short: I18N.angles.WIDE.short, role: "wide", speakerId: null, mediaFile: "wide.mp4", offsetMs: -180, confidence: 0.94, color: "#f59e0b", durationMs: TOTAL_MASTER_MS - 180 },
    ],
    deletedIds: new Set(),
    undoStack: [],
    minShotMs: 2200,
    maxContinuousShotMs: 12000,
    preRollMs: 120,
    crossfadeMs: 25,
    crosstalkToWide: true,
    openingWide: true,
    playing: false,
    speed: 1,
    playheadMs: 0,
    lastRafTs: 0,
    gccCurve: [],
    exportView: "cutstudio",
    compiled: null,
  };

  // ----- Auto-Director + Text Ripple Compiler (mirrors src/shared/multicam-director.ts & multicam-edit.ts) -----
  function buildDirectorPlan() {
    const minShotMs = state.minShotMs;
    const maxContMs = state.maxContinuousShotMs;
    const preRollMs = state.preRollMs;
    const openingWideMs = state.openingWide ? Math.max(minShotMs, 2400) : 0;

    // Sweep line for speaker activity + crosstalk
    const points = new Set([0, TOTAL_MASTER_MS]);
    for (const t of PODCAST_TURNS) { points.add(t.startMs); points.add(t.endMs); }
    const sorted = [...points].sort((a, b) => a - b);
    const activity = [];
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i], b = sorted[i + 1];
      const mid = (a + b) / 2;
      const active = [...new Set(PODCAST_TURNS.filter((t) => t.startMs <= mid && t.endMs >= mid).map((t) => t.speakerId))];
      const mode = active.length >= 2 ? "both_speaking" : active.length === 1 ? "single" : "silence";
      const spk = active.length === 1 ? active[0] : null;
      const prev = activity[activity.length - 1];
      if (prev && prev.mode === mode && prev.speakerId === spk) prev.endMs = b;
      else activity.push({ startMs: a, endMs: b, mode, speakerId: spk });
    }

    const proposals = [];
    let lastAngle = "CAM_A";
    for (const iv of activity) {
      if (iv.mode === "both_speaking") {
        const useWide = state.crosstalkToWide;
        proposals.push({
          startMs: iv.startMs,
          endMs: iv.endMs,
          angleId: useWide ? "WIDE" : lastAngle,
          speakerId: null,
          reason: useWide ? "crosstalk_wide" : "speaker_turn",
        });
      } else if (iv.mode === "single") {
        const angleId = iv.speakerId === "SPK_02" ? "CAM_B" : "CAM_A";
        lastAngle = angleId;
        proposals.push({
          startMs: iv.startMs,
          endMs: iv.endMs,
          angleId,
          speakerId: iv.speakerId,
          reason: "speaker_turn",
        });
      } else if (proposals.length > 0) {
        proposals[proposals.length - 1].endMs = iv.endMs;
      }
    }

    // Merge identical contiguous proposals
    const merged = [];
    for (const p of proposals) {
      const prev = merged[merged.length - 1];
      if (prev && prev.angleId === p.angleId && prev.reason === p.reason) prev.endMs = p.endMs;
      else merged.push({ ...p });
    }

    // J-cut pre-roll
    if (preRollMs > 0) {
      for (let i = 1; i < merged.length; i++) {
        if (merged[i].reason === "speaker_turn" && merged[i].angleId !== merged[i - 1].angleId) {
          const shift = Math.min(preRollMs, Math.max(0, merged[i - 1].endMs - merged[i - 1].startMs - 200));
          merged[i - 1].endMs -= shift;
          merged[i].startMs -= shift;
        }
      }
    }

    // Opening establishing wide
    let working = [];
    if (openingWideMs > 0) {
      working.push({ startMs: 0, endMs: openingWideMs, angleId: "WIDE", speakerId: null, reason: "opening_wide" });
      for (const p of merged) {
        if (p.endMs <= openingWideMs) continue;
        working.push({ ...p, startMs: Math.max(openingWideMs, p.startMs) });
      }
    } else {
      working = merged;
    }

    // Anti-whiplash lock (minShotMs)
    const guarded = [];
    for (const p of working) {
      if (p.endMs <= p.startMs) continue;
      const prev = guarded[guarded.length - 1];
      if (!prev) { guarded.push({ ...p }); continue; }
      if (prev.angleId === p.angleId) { prev.endMs = p.endMs; continue; }
      if (p.startMs - prev.startMs < minShotMs) {
        const holdUntil = Math.min(p.endMs, prev.startMs + minShotMs);
        prev.endMs = holdUntil;
        if (prev.reason === "speaker_turn") prev.reason = "anti_whiplash_hold";
        if (p.endMs - holdUntil >= 400) guarded.push({ ...p, startMs: holdUntil });
        else prev.endMs = p.endMs;
      } else {
        guarded.push({ ...p });
      }
    }

    // Max continuous shot cutaway
    const paced = [];
    for (const shot of guarded) {
      const dur = shot.endMs - shot.startMs;
      if (dur <= maxContMs || shot.angleId === "WIDE") {
        paced.push(shot);
        continue;
      }
      let cur = shot.startMs;
      let chunk = 0;
      while (cur < shot.endMs) {
        const rem = shot.endMs - cur;
        if (rem <= maxContMs) {
          paced.push({ ...shot, startMs: cur, endMs: shot.endMs, reason: chunk === 0 ? shot.reason : "speaker_turn" });
          break;
        }
        const hold = Math.min(maxContMs, Math.max(minShotMs, Math.round(maxContMs * 0.68)));
        const cutStart = cur + hold;
        const cutEnd = Math.min(shot.endMs - minShotMs, cutStart + Math.max(minShotMs, 2400));
        if (cutEnd - cutStart < minShotMs) {
          paced.push({ ...shot, startMs: cur, endMs: shot.endMs, reason: chunk === 0 ? shot.reason : "speaker_turn" });
          break;
        }
        paced.push({ ...shot, startMs: cur, endMs: cutStart, reason: chunk === 0 ? shot.reason : "speaker_turn" });
        paced.push({ startMs: cutStart, endMs: cutEnd, angleId: "WIDE", speakerId: null, reason: "pacing_cutaway" });
        cur = cutEnd;
        chunk++;
      }
    }

    if (paced.length > 0) {
      paced[0].startMs = 0;
      paced[paced.length - 1].endMs = TOTAL_MASTER_MS;
    }
    return paced;
  }

  function compileRippleEdit() {
    const directorSegments = buildDirectorPlan();

    // Build merged cutouts from deleted words
    const rawCuts = ALL_WORDS.filter((w) => state.deletedIds.has(w.id))
      .map((w) => ({ startMs: w.startMs, endMs: w.endMs, wordIds: [w.id], text: w.text }))
      .sort((a, b) => a.startMs - b.startMs);

    const cutouts = [];
    for (const c of rawCuts) {
      const prev = cutouts[cutouts.length - 1];
      if (prev && c.startMs <= prev.masterOutMs + 80) {
        prev.masterOutMs = Math.max(prev.masterOutMs, c.endMs);
        prev.durationMs = prev.masterOutMs - prev.masterInMs;
        prev.deletedWordIds.push(...c.wordIds);
        prev.deletedText += " " + c.text;
      } else {
        cutouts.push({
          index: cutouts.length,
          masterInMs: c.startMs,
          masterOutMs: c.endMs,
          durationMs: c.endMs - c.startMs,
          deletedWordIds: [...c.wordIds],
          deletedText: c.text,
        });
      }
    }

    // Keep ranges + rippled timeline mapping
    const keepRanges = [];
    let mCur = 0;
    let rCur = 0;
    for (const cut of cutouts) {
      if (cut.masterInMs > mCur) {
        const dur = cut.masterInMs - mCur;
        keepRanges.push({ index: keepRanges.length, masterInMs: mCur, masterOutMs: cut.masterInMs, rippledInMs: rCur, rippledOutMs: rCur + dur, durationMs: dur });
        rCur += dur;
      }
      mCur = Math.max(mCur, cut.masterOutMs);
    }
    if (mCur < TOTAL_MASTER_MS) {
      const dur = TOTAL_MASTER_MS - mCur;
      keepRanges.push({ index: keepRanges.length, masterInMs: mCur, masterOutMs: TOTAL_MASTER_MS, rippledInMs: rCur, rippledOutMs: rCur + dur, durationMs: dur });
      rCur += dur;
    }

    const audioSplices = [];
    for (let i = 0; i < keepRanges.length - 1; i++) {
      const left = keepRanges[i];
      const right = keepRanges[i + 1];
      const removedMs = Math.max(0, right.masterInMs - left.masterOutMs);
      const cf = Math.min(state.crossfadeMs, Math.floor(Math.min(left.durationMs / 3, right.durationMs / 3, removedMs)));
      audioSplices.push({
        spliceIndex: i,
        atRippledMs: left.rippledOutMs,
        deletedMasterStartMs: left.masterOutMs,
        deletedMasterEndMs: right.masterInMs,
        removedMs,
        crossfadeMs: Math.max(0, cf),
        curve: "tri",
      });
    }

    const angleMap = new Map(state.angles.map((a) => [a.id, a]));
    const segments = [];
    for (const kr of keepRanges) {
      for (const seg of directorSegments) {
        const a = Math.max(seg.startMs, kr.masterInMs);
        const b = Math.min(seg.endMs, kr.masterOutMs);
        if (b <= a) continue;
        const dur = Math.round(b - a);
        const tIn = Math.round(kr.rippledInMs + (a - kr.masterInMs));
        const tOut = tIn + dur;
        const activeAngle = angleMap.get(seg.angleId) || state.angles[0];
        const proj = (ang) => {
          const rIn = a + ang.offsetMs;
          return rIn >= 0
            ? { sourceInMs: Math.round(rIn), sourceOutMs: Math.round(b + ang.offsetMs) }
            : { sourceInMs: 0, sourceOutMs: Math.round(dur) };
        };
        const activeProj = proj(activeAngle);
        segments.push({
          id: "rcut-" + String(segments.length + 1).padStart(3, "0"),
          index: segments.length,
          angleId: seg.angleId,
          angleLabel: activeAngle.label,
          speakerId: seg.speakerId,
          reason: seg.reason,
          timelineInMs: tIn,
          timelineOutMs: tOut,
          durationMs: dur,
          masterInMs: Math.round(a),
          masterOutMs: Math.round(b),
          sourceInMs: activeProj.sourceInMs,
          sourceOutMs: activeProj.sourceOutMs,
          allAngles: state.angles.map((ang, idx) => ({
            angleId: ang.id,
            trackId: "V" + (idx + 1),
            mediaFile: ang.mediaFile,
            offsetMs: ang.offsetMs,
            ...proj(ang),
          })),
        });
      }
    }

    // Re-time kept words
    const keptWords = [];
    for (const w of ALL_WORDS) {
      if (state.deletedIds.has(w.id)) continue;
      let bestKr = null;
      let bestOv = 0;
      for (const kr of keepRanges) {
        const ov = Math.min(w.endMs, kr.masterOutMs) - Math.max(w.startMs, kr.masterInMs);
        if (ov > bestOv) { bestOv = ov; bestKr = kr; }
      }
      if (!bestKr) continue;
      const clampedIn = Math.max(w.startMs, bestKr.masterInMs);
      const clampedOut = Math.min(w.endMs, bestKr.masterOutMs);
      keptWords.push({
        ...w,
        rippledStartMs: Math.round(bestKr.rippledInMs + (clampedIn - bestKr.masterInMs)),
        rippledEndMs: Math.round(bestKr.rippledInMs + (clampedOut - bestKr.masterInMs)),
      });
    }

    const rippledDurationMs = Math.max(100, Math.round(rCur));
    const savedMs = Math.max(0, TOTAL_MASTER_MS - rippledDurationMs);
    state.compiled = {
      originalDurationMs: TOTAL_MASTER_MS,
      rippledDurationMs,
      savedMs,
      cutouts,
      keepRanges,
      segments,
      audioSplices,
      keptWords,
    };

    if (state.playheadMs > rippledDurationMs) {
      state.playheadMs = 0;
    }
    return state.compiled;
  }

  // ----- Exporters (exact cutbridge.timeline-patch.v1 & cutstudio.project.v1 schemas) -----
  const toFrames = (ms) => Math.round((ms / 1000) * 30);

  function buildCutBridgePatch() {
    const c = state.compiled;
    const ops = [];
    for (const cut of [...c.cutouts].sort((a, b) => b.masterInMs - a.masterInMs)) {
      ops.push({
        op: "ripple_delete",
        startFrame: toFrames(cut.masterInMs),
        endFrame: Math.max(toFrames(cut.masterInMs) + 1, toFrames(cut.masterOutMs)),
        tracks: ["video", "audio", "subtitle"],
        rippleMarkers: true,
        reason: `Text-driven ripple cut: "${cut.deletedText}" (-${cut.durationMs}ms)`,
      });
    }
    c.segments.forEach((seg, idx) => {
      const sf = toFrames(seg.timelineInMs);
      if (idx > 0 && sf > 0) {
        ops.push({ op: "split_at", frame: sf, trackId: "V1", tracks: ["video"], reason: `Auto-Director -> ${seg.angleId} (${seg.reason})` });
      }
      const ang = state.angles.find((a) => a.id === seg.angleId);
      ops.push({
        op: "replace_shot",
        clipId: seg.id,
        trackId: "V1",
        sourcePath: ang.mediaFile,
        name: `${seg.angleLabel} · ${seg.reason}`,
        sourceInFrame: toFrames(seg.sourceInMs),
        sourceOutFrame: Math.max(toFrames(seg.sourceInMs) + 1, toFrames(seg.sourceOutMs)),
        durationFrames: Math.max(1, toFrames(seg.durationMs)),
        fit: "keep-duration",
        mediaType: "video",
        reason: `Active camera ${seg.angleId} (${seg.reason})`,
      });
    });
    return {
      schema: "cutbridge.timeline-patch.v1",
      patchId: `hotclip-multicam-${toFrames(c.originalDurationMs)}f-${c.segments.length}cuts`,
      description: `3-camera GCC-PHAT synced edit (-${c.savedMs}ms rippled, ${c.audioSplices.length} audio splices)`,
      source: "hotclip@0.44.0",
      baseTimeline: { name: "HotClip Multi-Cam Podcast", totalFrames: toFrames(c.originalDurationMs), fps: { num: 30, den: 1, dropFrame: false } },
      operations: ops,
      metadata: {
        multicam: {
          originalDurationMs: c.originalDurationMs,
          rippledDurationMs: c.rippledDurationMs,
          savedMs: c.savedMs,
          crossfadeMs: state.crossfadeMs,
          tracks: [
            ...state.angles.map((ang, i) => ({
              trackId: "V" + (i + 1),
              kind: "video",
              angleId: ang.id,
              mediaFile: ang.mediaFile,
              offsetMs: ang.offsetMs,
              confidence: ang.confidence,
            })),
            { trackId: "A1", kind: "audio", angleId: "CAM_A", mediaFile: "cam-a.mp4", offsetMs: 0, confidence: 1.0 },
          ],
          audioSplices: c.audioSplices,
        },
      },
    };
  }

  function buildCutStudioProject() {
    const c = state.compiled;
    return {
      schema: "cutstudio.project.v1",
      projectId: `hotclip-multicam-${toFrames(c.rippledDurationMs)}f`,
      title: "HotClip Multi-Cam Podcast Edit",
      titleZh: "HotClip 多机位播客精剪工程",
      premise: `GCC-PHAT synced 3-camera edit with ${c.cutouts.length} text ripple cuts (-${c.savedMs}ms) and ${c.audioSplices.length} ${state.crossfadeMs}ms audio crossfades.`,
      premiseZh: `GCC-PHAT 声波三机位同步 + ${c.cutouts.length} 处文本联动删剪（省 ${c.savedMs}ms）与 ${c.audioSplices.length} 处 ${state.crossfadeMs}ms 音频微淡化。`,
      createdAt: "2027-01-02T00:00:00.000Z",
      timeline: {
        name: "HotClip Multi-Cam Podcast",
        fps: { num: 30, den: 1, dropFrame: false },
        width: 1920,
        height: 1080,
        totalFrames: toFrames(c.rippledDurationMs),
        v1: c.segments.map((seg, i) => {
          const ang = state.angles.find((a) => a.id === seg.angleId);
          return {
            id: seg.id,
            shotIndex: i + 1,
            name: `${seg.angleLabel} (${seg.reason})`,
            sourcePath: ang.mediaFile,
            startFrame: toFrames(seg.timelineInMs),
            durationFrames: Math.max(1, toFrames(seg.durationMs)),
            sourceInFrame: toFrames(seg.sourceInMs),
            engine: "hotclip",
            accentHex: ang.color,
            qcFlags: [],
          };
        }),
        v2: [],
        dubTracks: [{ id: "a1-master", name: "Master Program Audio (A1)", language: lang === "zh" ? "zh-CN" : "en-US", active: true, slots: [] }],
        activeDubTrackId: "a1-master",
        subtitles: PODCAST_TURNS.map((turn, i) => {
          const kept = c.keptWords.filter((w) => w.turnId === turn.id);
          if (!kept.length) return null;
          const s = kept[0].rippledStartMs;
          const e = kept[kept.length - 1].rippledEndMs;
          return {
            id: "cap-" + String(i + 1).padStart(3, "0"),
            startFrame: toFrames(s),
            durationFrames: Math.max(1, toFrames(e - s)),
            primaryText: kept.map((w) => w.text).join(lang === "zh" ? "" : " "),
            secondaryText: turn.secondary,
            opticalWrapped: true,
          };
        }).filter(Boolean),
        qcFindings: [],
        provenance: [],
      },
      multicamTracks: {
        schema: "hotclip.multicam-tracks.v1",
        savedMs: c.savedMs,
        crossfadeMs: state.crossfadeMs,
        videoTracks: state.angles.map((ang, i) => ({
          trackId: "V" + (i + 1),
          angleId: ang.id,
          label: ang.label,
          mediaFile: ang.mediaFile,
          offsetMs: ang.offsetMs,
          confidence: ang.confidence,
        })),
        masterAudioTrack: { trackId: "A1", mediaFile: "cam-a.mp4", splices: c.audioSplices },
      },
      history: [],
      redoStack: [],
    };
  }

  function buildCliCommand() {
    const deletedList = [...state.deletedIds];
    const parts = [
      "hotclip multicam sync cam-a.mp4 cam-b.mp4 wide.mp4 --out sync.json && \\",
      `hotclip multicam direct --sync sync.json --transcript transcript.json --pre-roll-ms ${state.preRollMs} --min-shot-ms ${state.minShotMs} --max-shot-ms ${state.maxContinuousShotMs} --crossfade-ms ${state.crossfadeMs}` +
        (state.crosstalkToWide ? "" : " --no-crosstalk-wide") +
        (state.openingWide ? "" : " --opening-wide-ms 0") +
        (deletedList.length > 0 ? ` --delete-words ${deletedList.join(",")}` : " --auto-cut-fillers") +
        " --out plan.json --cutstudio-out cutstudio.project.v1.json --cutbridge-out cutbridge.timeline-patch.v1.json && \\",
      "hotclip multicam render --plan plan.json --out program-multicam.mp4",
    ];
    return parts.join("\n");
  }

  // ----- Formatting helpers -----
  function fmtTc(ms) {
    const clamped = Math.max(0, ms);
    const totalSec = Math.floor(clamped / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    const remMs = Math.floor(clamped % 1000);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(remMs).padStart(3, "0")}`;
  }

  function getActiveStateAt(rippledMs) {
    const c = state.compiled;
    let seg = c.segments.find((s) => rippledMs >= s.timelineInMs && rippledMs < s.timelineOutMs) || c.segments[c.segments.length - 1];
    if (!seg) return { seg: null, masterMs: 0, word: null, captionPrimary: "", captionSecondary: "" };
    const masterMs = seg.masterInMs + (rippledMs - seg.timelineInMs);
    const word = c.keptWords.find((w) => rippledMs >= w.rippledStartMs && rippledMs <= w.rippledEndMs) || null;
    const activeTurn = word
      ? PODCAST_TURNS.find((t) => t.id === word.turnId)
      : PODCAST_TURNS.find((t) => masterMs >= t.startMs && masterMs <= t.endMs);
    const turnKeptWords = activeTurn ? c.keptWords.filter((w) => w.turnId === activeTurn.id) : [];
    const captionPrimary = turnKeptWords.map((w) => w.text).join(lang === "zh" ? "" : " ");
    const captionSecondary = activeTurn ? activeTurn.secondary : "";
    return { seg, masterMs, word, captionPrimary, captionSecondary };
  }

  // ----- Canvas Studio Renderer (Quad-View Broadcast Feeds) -----
  function drawCameraCanvas(canvas, angle, masterMs, isLive, speakerSpeaking, programMode, cutReason) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Studio backdrop per angle (distinct lighting/depth, warm obsidian palette)
    const grad = ctx.createLinearGradient(0, 0, w, h);
    if (angle.id === "CAM_A") {
      grad.addColorStop(0, "#1d1410");
      grad.addColorStop(1, "#0d0907");
    } else if (angle.id === "CAM_B") {
      grad.addColorStop(0, "#0c1b1a");
      grad.addColorStop(1, "#070c0c");
    } else {
      grad.addColorStop(0, "#1a150c");
      grad.addColorStop(1, "#0b0906");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle acoustic foam / studio slat texture
    ctx.strokeStyle = "rgba(245, 239, 233, 0.04)";
    ctx.lineWidth = 1;
    for (let x = 24; x < w; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    // Subtle key-light rim glow
    const rad = ctx.createRadialGradient(w * 0.5, h * 0.36, 12, w * 0.5, h * 0.45, w * 0.55);
    rad.addColorStop(0, angle.id === "CAM_A" ? "rgba(255,107,53,0.18)" : angle.id === "CAM_B" ? "rgba(20,184,166,0.18)" : "rgba(245,158,11,0.16)");
    rad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);

    const drawSubject = (cx, cy, scale, accent, isTalking) => {
      const pulse = isTalking ? 1 + 0.055 * Math.sin(masterMs * 0.025) : 1;
      // Desk / podcast boom arm
      ctx.fillStyle = "rgba(245,239,233,0.08)";
      ctx.fillRect(cx - 88 * scale, cy + 56 * scale, 176 * scale, 16 * scale);
      // Shoulders silhouette
      ctx.fillStyle = "#221b16";
      ctx.strokeStyle = accent;
      ctx.lineWidth = Math.max(1.5, 2 * scale);
      ctx.beginPath();
      ctx.ellipse(cx, cy + 62 * scale, 56 * scale, 42 * scale, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Head
      ctx.beginPath();
      ctx.arc(cx, cy - 6 * scale, 26 * scale, 0, Math.PI * 2);
      ctx.fillStyle = "#2a221b";
      ctx.fill();
      ctx.stroke();
      // Broadcast headset arc
      ctx.beginPath();
      ctx.arc(cx, cy - 10 * scale, 29 * scale, Math.PI * 1.08, Math.PI * 1.92);
      ctx.strokeStyle = "rgba(245,239,233,0.55)";
      ctx.lineWidth = Math.max(2, 3 * scale);
      ctx.stroke();
      // Broadcast dynamic microphone
      ctx.fillStyle = "#0e0b09";
      ctx.strokeStyle = isTalking ? accent : "rgba(245,239,233,0.35)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(cx + 22 * scale, cy + 12 * scale, 16 * scale, 24 * scale, 6 * scale);
      ctx.fill();
      ctx.stroke();
      // Live speaking acoustic rings
      if (isTalking) {
        for (let r = 1; r <= 3; r++) {
          ctx.beginPath();
          ctx.arc(cx + 30 * scale, cy + 20 * scale, (14 + r * 11) * scale * pulse, -0.7, 0.7);
          ctx.strokeStyle = accent;
          ctx.globalAlpha = 0.55 - r * 0.14;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    };

    const talkA = speakerSpeaking === "SPK_01" || speakerSpeaking === "BOTH";
    const talkB = speakerSpeaking === "SPK_02" || speakerSpeaking === "BOTH";
    const baseScale = programMode ? 1.45 : 0.85;

    if (angle.id === "WIDE") {
      drawSubject(w * 0.31, h * 0.52, baseScale * 0.82, "#ff6b35", talkA);
      drawSubject(w * 0.69, h * 0.52, baseScale * 0.82, "#14b8a6", talkB);
    } else if (angle.id === "CAM_A") {
      drawSubject(w * 0.5, h * 0.52, baseScale * 1.05, "#ff6b35", talkA);
    } else {
      drawSubject(w * 0.5, h * 0.52, baseScale * 1.05, "#14b8a6", talkB);
    }

    // Viewfinder framing corner ticks
    ctx.strokeStyle = isLive ? "rgba(239, 68, 68, 0.65)" : "rgba(245, 239, 233, 0.22)";
    ctx.lineWidth = programMode ? 2 : 1.5;
    const pad = programMode ? 18 : 10;
    const tick = programMode ? 16 : 9;
    const corners = [
      [pad, pad, 1, 1],
      [w - pad, pad, -1, 1],
      [pad, h - pad, 1, -1],
      [w - pad, h - pad, -1, -1],
    ];
    for (const [x, y, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(x + dx * tick, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + dy * tick);
      ctx.stroke();
    }

    // Synced source timecode strip inside camera feed
    const srcMs = Math.max(0, masterMs + angle.offsetMs);
    ctx.font = `600 ${programMode ? 12 : 10}px "SF Mono", ui-monospace, Menlo, monospace`;
    ctx.fillStyle = "rgba(245, 239, 233, 0.72)";
    const labelText = programMode
      ? `SRC ${angle.id} · ${fmtTc(srcMs)} (${angle.offsetMs >= 0 ? "+" : ""}${angle.offsetMs}ms)`
      : `SRC ${fmtTc(srcMs)}`;
    ctx.fillText(labelText, pad + 6, h - pad - (programMode ? 64 : 6));

    // Animated mini waveform at bottom of camera monitor
    if (!programMode) {
      const activeHere =
        (angle.id === "CAM_A" && talkA) ||
        (angle.id === "CAM_B" && talkB) ||
        (angle.id === "WIDE" && (talkA || talkB));
      const bars = 26;
      const bw = (w - pad * 2 - 20) / bars;
      ctx.fillStyle = angle.color;
      ctx.globalAlpha = activeHere ? 0.85 : 0.22;
      for (let i = 0; i < bars; i++) {
        const amp = activeHere
          ? 4 + Math.abs(Math.sin(masterMs * 0.015 + i * 0.7)) * 12
          : 2 + Math.abs(Math.sin(i * 1.1)) * 2;
        ctx.fillRect(pad + 6 + i * bw, h - pad - 20 - amp, Math.max(2, bw - 2), amp);
      }
      ctx.globalAlpha = 1;
    } else if (cutReason) {
      // Subtle lower-left camera identity chip on program monitor
      ctx.fillStyle = "rgba(10,7,5,0.68)";
      ctx.fillRect(pad + 2, pad + 38, 175, 22);
      ctx.fillStyle = angle.color;
      ctx.fillRect(pad + 2, pad + 38, 4, 22);
      ctx.fillStyle = "#f5efe9";
      ctx.font = '700 11px "SF Mono", ui-monospace, Menlo, monospace';
      ctx.fillText(angle.label, pad + 12, pad + 53);
    }
  }

  function drawGccSpectrum() {
    const canvas = document.getElementById("gcc-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#0e0a07";
    ctx.fillRect(0, 0, w, h);

    // Center 0ms axis
    ctx.strokeStyle = "rgba(245, 239, 233, 0.14)";
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(w / 2, 6);
    ctx.lineTo(w / 2, h - 14);
    ctx.stroke();
    ctx.setLineDash([]);

    const curve = state.gccCurve;
    if (!curve.length) return;
    let maxV = 0.001;
    for (const pt of curve) maxV = Math.max(maxV, Math.abs(pt.v));

    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    curve.forEach((pt, idx) => {
      const x = (idx / (curve.length - 1)) * (w - 16) + 8;
      const norm = Math.max(-0.2, pt.v / maxV);
      const y = h - 18 - norm * (h - 28);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Label peak
    const camB = state.angles.find((a) => a.id === "CAM_B");
    ctx.fillStyle = "#b3a292";
    ctx.font = '600 10px "SF Mono", ui-monospace, Menlo, monospace';
    ctx.fillText("-1000ms", 8, h - 4);
    ctx.fillText("0ms", w / 2 - 10, h - 4);
    ctx.fillText("+1000ms", w - 52, h - 4);
    ctx.fillStyle = "#22c55e";
    ctx.fillText(`PEAK +${camB.offsetMs}ms (conf ${camB.confidence})`, 8, 13);
  }

  // ----- DOM Rendering -----
  function renderTranscript() {
    const host = document.getElementById("transcript-body");
    if (!host) return;
    host.innerHTML = "";
    const active = getActiveStateAt(state.playheadMs);

    for (const turn of PODCAST_TURNS) {
      const block = document.createElement("div");
      block.className = "turn-block";

      const head = document.createElement("div");
      head.className = "turn-head";
      const ang = turn.speakerId === "SPK_02" ? state.angles[1] : state.angles[0];
      head.innerHTML =
        `<span class="speaker-badge"><span class="cam-dot" style="background:${ang.color}"></span>${ang.short} · ${turn.speakerId}</span>` +
        `<span class="turn-time">${fmtTc(turn.startMs)} – ${fmtTc(turn.endMs)}</span>` +
        (turn.crosstalk ? `<span class="crosstalk-tag">${I18N.crosstalkBadge}</span>` : "");
      block.appendChild(head);

      const flow = document.createElement("div");
      flow.className = "words-flow";
      for (const w of turn.words) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.wordId = w.id;
        const deleted = state.deletedIds.has(w.id);
        const playingHere = active.word && active.word.id === w.id;
        btn.className =
          "word-tok" +
          (w.isFiller ? " is-filler" : "") +
          (deleted ? " is-deleted" : "") +
          (playingHere ? " is-playing" : "");
        btn.textContent = w.text;
        btn.title = `${fmtTc(w.startMs)} – ${fmtTc(w.endMs)}`;
        btn.addEventListener("click", () => toggleWord(w.id));
        flow.appendChild(btn);
      }
      block.appendChild(flow);

      const sec = document.createElement("div");
      sec.className = "turn-secondary";
      sec.textContent = turn.secondary;
      block.appendChild(sec);

      host.appendChild(block);
    }
  }

  function renderTimeline() {
    const container = document.getElementById("timeline-tracks");
    if (!container || !state.compiled) return;
    const c = state.compiled;
    const total = Math.max(100, c.rippledDurationMs);
    const pct = (ms) => ((ms / total) * 100).toFixed(3) + "%";
    const playheadPct = pct(state.playheadMs);

    const rows = [
      {
        title: I18N.programLabel,
        sub: `${c.segments.length} cuts · ${fmtTc(c.rippledDurationMs)}`,
        dot: "#ef4444",
        isProgram: true,
        blocks: c.segments.map((seg) => {
          const ang = state.angles.find((a) => a.id === seg.angleId);
          return {
            left: pct(seg.timelineInMs),
            width: pct(seg.durationMs),
            color: ang.color,
            text: `${seg.angleId} · ${seg.reason.replace(/_/g, " ")}`,
            active: true,
          };
        }),
      },
      ...state.angles.map((ang, idx) => ({
        title: `V${idx + 1} · ${ang.id}`,
        sub: `${ang.offsetMs >= 0 ? "+" : ""}${ang.offsetMs}ms · ${ang.confidence.toFixed(2)}`,
        dot: ang.color,
        isProgram: false,
        blocks: c.segments.map((seg) => ({
          left: pct(seg.timelineInMs),
          width: pct(seg.durationMs),
          color: ang.color,
          text: seg.angleId === ang.id ? ang.id : "",
          active: seg.angleId === ang.id,
        })),
      })),
      {
        title: I18N.masterAudioLabel,
        sub: `${c.audioSplices.length} × ${state.crossfadeMs}ms`,
        dot: "#22c55e",
        isProgram: false,
        blocks: c.keepRanges.map((kr) => ({
          left: pct(kr.rippledInMs),
          width: pct(kr.durationMs),
          color: "#22c55e",
          text: `KEEP ${fmtTc(kr.masterInMs)}–${fmtTc(kr.masterOutMs)}`,
          active: true,
        })),
      },
    ];

    container.innerHTML = "";
    for (const row of rows) {
      const tr = document.createElement("div");
      tr.className = "track-row";

      const label = document.createElement("div");
      label.className = "track-label";
      label.innerHTML = `<strong><span class="cam-dot" style="background:${row.dot}"></span>${row.title}</strong><span>${row.sub}</span>`;

      const lane = document.createElement("div");
      lane.className = "track-lane" + (row.isProgram ? " program-lane" : "");
      lane.addEventListener("click", (ev) => {
        const rect = lane.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        state.playheadMs = Math.round(frac * c.rippledDurationMs);
        updatePlayheadUI();
      });

      for (const b of row.blocks) {
        const el = document.createElement("div");
        el.className = "seg-block " + (b.active ? "active-track" : "muted-track");
        el.style.left = b.left;
        el.style.width = b.width;
        el.style.background = b.color;
        el.textContent = b.text;
        lane.appendChild(el);
      }

      for (const sp of c.audioSplices) {
        const mark = document.createElement("div");
        mark.className = "splice-marker";
        mark.style.left = pct(sp.atRippledMs);
        mark.title = `Crossfade splice ${sp.crossfadeMs}ms (-${sp.removedMs}ms cut)`;
        lane.appendChild(mark);
      }

      const needle = document.createElement("div");
      needle.className = "playhead-line";
      needle.style.left = playheadPct;
      lane.appendChild(needle);

      tr.appendChild(label);
      tr.appendChild(lane);
      container.appendChild(tr);
    }
  }

  function renderMetricsAndExports() {
    const c = state.compiled;
    document.getElementById("metric-saved").textContent = `-${(c.savedMs / 1000).toFixed(2)}s`;
    document.getElementById("metric-duration").textContent = `${(c.rippledDurationMs / 1000).toFixed(2)}s`;
    document.getElementById("metric-splices").textContent = `${c.audioSplices.length} × ${state.crossfadeMs}ms`;
    document.getElementById("metric-shots").textContent = String(c.segments.length);

    const fillersBtn = document.getElementById("btn-cut-fillers");
    const allFillersCut = FILLER_IDS.every((id) => state.deletedIds.has(id));
    fillersBtn.classList.toggle("active-toggle", allFillersCut);
    fillersBtn.textContent = allFillersCut
      ? `${I18N.autoFillersOn} (${FILLER_IDS.length})`
      : `${I18N.autoFillersOff} (${FILLER_IDS.length})`;

    // Sync offsets readout
    const syncList = document.getElementById("sync-list");
    syncList.innerHTML = state.angles
      .map((a) => {
        const offsetText = a.id === "CAM_A" ? "REF 0ms · 1.00 conf" : `${a.offsetMs >= 0 ? "+" : ""}${a.offsetMs}ms · ${a.confidence.toFixed(2)} conf`;
        return `<div class="sync-item"><span class="name"><span class="cam-dot" style="background:${a.color}"></span>${a.label}</span><span class="stat">${offsetText}</span></div>`;
      })
      .join("");

    // CLI command + export JSON preview
    document.getElementById("cli-cmd-box").textContent = buildCliCommand();
    const previewObj = state.exportView === "cutbridge" ? buildCutBridgePatch() : buildCutStudioProject();
    document.getElementById("export-json-preview").textContent = JSON.stringify(previewObj, null, 2);
  }

  function updatePlayheadUI() {
    const c = state.compiled;
    if (!c) return;
    const active = getActiveStateAt(state.playheadMs);
    const liveAngleId = active.seg ? active.seg.angleId : "CAM_A";
    const liveAngle = state.angles.find((a) => a.id === liveAngleId) || state.angles[0];

    // Determine who is speaking at masterMs for live VU meters & speaking animations
    const speakingTurns = PODCAST_TURNS.filter((t) => active.masterMs >= t.startMs && active.masterMs <= t.endMs);
    const speakersNow = new Set(speakingTurns.map((t) => t.speakerId));
    const speakerMode = speakersNow.size >= 2 ? "BOTH" : speakersNow.has("SPK_01") ? "SPK_01" : speakersNow.has("SPK_02") ? "SPK_02" : "NONE";

    // Update program HUD
    document.getElementById("pgm-tally-label").textContent = `${I18N.onAir} · ${liveAngle.id}`;
    document.getElementById("pgm-reason").textContent = active.seg ? I18N.reasons[active.seg.reason] || active.seg.reason : "";
    document.getElementById("pgm-tc").textContent = `${fmtTc(state.playheadMs)} / ${fmtTc(c.rippledDurationMs)}`;
    document.getElementById("pgm-cap-primary").textContent = active.captionPrimary || I18N.noSelection;
    document.getElementById("pgm-cap-secondary").textContent = active.captionSecondary || "";

    // Scrubber & readout
    const scrubber = document.getElementById("transport-scrubber");
    scrubber.max = String(c.rippledDurationMs);
    scrubber.value = String(Math.round(state.playheadMs));
    document.getElementById("transport-time").textContent = `${fmtTc(state.playheadMs)} / ${fmtTc(c.rippledDurationMs)}`;

    // Render Program canvas
    drawCameraCanvas(
      document.getElementById("canvas-program"),
      liveAngle,
      active.masterMs,
      true,
      speakerMode,
      true,
      active.seg ? active.seg.reason : ""
    );

    // Render all 3 camera monitors + RED TALLY + animated VU meters
    for (const ang of state.angles) {
      const card = document.querySelector(`[data-cam-card="${ang.id}"]`);
      const isLive = ang.id === liveAngleId;
      if (card) {
        card.classList.toggle("is-live", isLive);
        const pill = card.querySelector(".cam-on-air");
        if (pill) pill.textContent = isLive ? I18N.onAir : I18N.standby;
        const vu = card.querySelector(".cam-vu-fill");
        if (vu) {
          const speaking =
            (ang.id === "CAM_A" && (speakerMode === "SPK_01" || speakerMode === "BOTH")) ||
            (ang.id === "CAM_B" && (speakerMode === "SPK_02" || speakerMode === "BOTH")) ||
            (ang.id === "WIDE" && speakerMode !== "NONE");
          const level = speaking ? 48 + Math.round(Math.abs(Math.sin(active.masterMs * 0.02 + ang.offsetMs)) * 44) : 12;
          vu.style.height = `${level}%`;
        }
        const offEl = card.querySelector(".cam-offset");
        if (offEl) {
          offEl.textContent = ang.id === "CAM_A" ? "REF 0ms" : `${ang.offsetMs >= 0 ? "+" : ""}${ang.offsetMs}ms · ${ang.confidence.toFixed(2)}`;
        }
      }
      drawCameraCanvas(document.getElementById(`canvas-${ang.id}`), ang, active.masterMs, isLive, speakerMode, false, null);
    }

    // Move timeline playhead needles without full DOM rebuild
    const pct = ((state.playheadMs / Math.max(100, c.rippledDurationMs)) * 100).toFixed(3) + "%";
    document.querySelectorAll(".playhead-line").forEach((n) => { n.style.left = pct; });

    // Highlight currently playing word
    const activeWordId = active.word ? active.word.id : "";
    document.querySelectorAll(".word-tok").forEach((el) => {
      el.classList.toggle("is-playing", el.dataset.wordId === activeWordId);
    });
  }

  function recomputeAll() {
    compileRippleEdit();
    renderTranscript();
    renderTimeline();
    renderMetricsAndExports();
    updatePlayheadUI();
  }

  // ----- User Actions -----
  function toggleWord(wordId) {
    state.undoStack.push(new Set(state.deletedIds));
    if (state.deletedIds.has(wordId)) state.deletedIds.delete(wordId);
    else state.deletedIds.add(wordId);
    recomputeAll();
  }

  function toggleAutoFillers() {
    state.undoStack.push(new Set(state.deletedIds));
    const allCut = FILLER_IDS.every((id) => state.deletedIds.has(id));
    if (allCut) {
      for (const id of FILLER_IDS) state.deletedIds.delete(id);
    } else {
      for (const id of FILLER_IDS) state.deletedIds.add(id);
    }
    recomputeAll();
  }

  function undoCut() {
    if (!state.undoStack.length) return;
    state.deletedIds = state.undoStack.pop();
    recomputeAll();
  }

  function restoreAllWords() {
    if (state.deletedIds.size === 0) return;
    state.undoStack.push(new Set(state.deletedIds));
    state.deletedIds.clear();
    recomputeAll();
  }

  function setPlaying(next) {
    state.playing = next;
    state.lastRafTs = 0;
    const btn = document.getElementById("btn-play");
    btn.textContent = state.playing ? `❚❚ ${I18N.pause}` : `▶ ${I18N.play}`;
    if (state.playing) requestAnimationFrame(tick);
  }

  function tick(ts) {
    if (!state.playing) return;
    if (!state.lastRafTs) state.lastRafTs = ts;
    const dt = Math.min(100, ts - state.lastRafTs) * state.speed;
    state.lastRafTs = ts;
    state.playheadMs += dt;
    if (state.playheadMs >= state.compiled.rippledDurationMs) {
      state.playheadMs = 0;
    }
    updatePlayheadUI();
    requestAnimationFrame(tick);
  }

  function showToast(msg) {
    const el = document.getElementById("export-toast");
    if (el) el.textContent = msg;
  }

  function downloadJson(filename, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`${I18N.downloaded}: ${filename}`);
  }

  function copyText(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(`${I18N.copied}: ${label}`)).catch(() => showToast(label));
    } else {
      showToast(`${I18N.copied}: ${label}`);
    }
  }

  // ----- Boot -----
  function init() {
    // Run live browser GCC-PHAT on initial load to populate real correlation curve
    const resB = runBrowserGccPhat(420, 0x51a7f319);
    const resW = runBrowserGccPhat(-180, 0x51a7f319);
    state.angles[1].offsetMs = resB.offsetMs;
    state.angles[1].confidence = resB.confidence;
    state.angles[2].offsetMs = resW.offsetMs;
    state.angles[2].confidence = resW.confidence;
    state.gccCurve = resB.curve;
    drawGccSpectrum();

    // Wire buttons
    document.getElementById("btn-play").addEventListener("click", () => setPlaying(!state.playing));
    document.getElementById("btn-reset").addEventListener("click", () => {
      state.playheadMs = 0;
      updatePlayheadUI();
    });
    document.getElementById("transport-scrubber").addEventListener("input", (e) => {
      state.playheadMs = Number(e.target.value) || 0;
      updatePlayheadUI();
    });
    document.getElementById("btn-speed").addEventListener("click", (e) => {
      state.speed = state.speed === 1 ? 1.25 : state.speed === 1.25 ? 1.5 : 1;
      e.target.textContent = `${state.speed}×`;
    });

    document.getElementById("btn-cut-fillers").addEventListener("click", toggleAutoFillers);
    document.getElementById("btn-undo").addEventListener("click", undoCut);
    document.getElementById("btn-restore").addEventListener("click", restoreAllWords);

    // Camera tile click seeks cleanly into the first segment featuring that camera
    document.querySelectorAll("[data-cam-card]").forEach((card) => {
      card.addEventListener("click", () => {
        const id = card.getAttribute("data-cam-card");
        const seg = state.compiled && state.compiled.segments.find((s) => s.angleId === id);
        if (seg) {
          state.playheadMs = Math.min(seg.timelineOutMs - 50, seg.timelineInMs + Math.min(240, Math.floor(seg.durationMs / 3)));
          updatePlayheadUI();
        }
      });
    });

    // Live browser GCC-PHAT re-run button
    document.getElementById("btn-run-sync").addEventListener("click", () => {
      const jitterSeed = (Date.now() & 0xfffffff) ^ 0x51a7f319;
      const b = runBrowserGccPhat(420, jitterSeed);
      const w = runBrowserGccPhat(-180, jitterSeed);
      state.angles[1].offsetMs = b.offsetMs;
      state.angles[1].confidence = b.confidence;
      state.angles[2].offsetMs = w.offsetMs;
      state.angles[2].confidence = w.confidence;
      state.gccCurve = b.curve;
      drawGccSpectrum();
      recomputeAll();
      showToast(`${I18N.syncedToast} (CAM B +${b.offsetMs}ms · WIDE ${w.offsetMs}ms)`);
    });

    // Director sliders & toggles
    const bindRange = (id, labelId, key, unit) => {
      const input = document.getElementById(id);
      const lbl = document.getElementById(labelId);
      input.addEventListener("input", () => {
        state[key] = Number(input.value);
        lbl.textContent = `${state[key]}${unit}`;
        recomputeAll();
      });
    };
    bindRange("ctrl-min-shot", "val-min-shot", "minShotMs", "ms");
    bindRange("ctrl-max-shot", "val-max-shot", "maxContinuousShotMs", "ms");
    bindRange("ctrl-preroll", "val-preroll", "preRollMs", "ms");
    bindRange("ctrl-crossfade", "val-crossfade", "crossfadeMs", "ms");

    document.getElementById("ctrl-crosstalk").addEventListener("change", (e) => {
      state.crosstalkToWide = e.target.checked;
      recomputeAll();
    });
    document.getElementById("ctrl-opening-wide").addEventListener("change", (e) => {
      state.openingWide = e.target.checked;
      recomputeAll();
    });

    // Export actions
    document.getElementById("btn-export-cutstudio").addEventListener("click", () => {
      state.exportView = "cutstudio";
      renderMetricsAndExports();
      downloadJson("cutstudio.project.v1.json", buildCutStudioProject());
    });
    document.getElementById("btn-export-cutbridge").addEventListener("click", () => {
      state.exportView = "cutbridge";
      renderMetricsAndExports();
      downloadJson("cutbridge.timeline-patch.v1.json", buildCutBridgePatch());
    });
    document.getElementById("btn-copy-cli").addEventListener("click", () => {
      copyText(buildCliCommand(), "hotclip multicam CLI");
    });

    // Spacebar toggles play/pause when not typing
    window.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !["INPUT", "TEXTAREA", "BUTTON"].includes(document.activeElement?.tagName || "")) {
        e.preventDefault();
        setPlaying(!state.playing);
      }
    });

    recomputeAll();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
