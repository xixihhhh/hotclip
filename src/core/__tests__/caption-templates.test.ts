import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "fs";
import { join, resolve } from "path";
import vm from "vm";
import {
  WEB_CAPTION_STYLE_IDS,
  WEB_CAPTION_TEMPLATES,
  isWebCaptionStyle,
  isCaptionStyleChoice,
  getWebCaptionTemplate,
} from "../../shared/caption-templates";
import { buildOverlayPayload } from "../caption-overlay/payload";
import { buildOverlayFfmpegArgs } from "../caption-overlay/ffmpeg-args";
import { VERTICAL_LAYOUT } from "../subtitle";

const TEMPLATES_DIR = resolve(__dirname, "../../../resources/caption-templates");

class StubElement {
  tagName: string;
  id = "";
  className = "";
  textContent = "";
  children: StubElement[] = [];
  style: Record<string, string> & { setProperty: (k: string, v: string) => void };
  private _innerHTML = "";

  constructor(tagName: string, id = "") {
    this.tagName = tagName.toUpperCase();
    this.id = id;
    const store: Record<string, string> = {};
    this.style = Object.assign(store, {
      setProperty(k: string, v: string) {
        store[k] = v;
      },
    });
  }

  get innerHTML(): string {
    return this._innerHTML;
  }

  set innerHTML(val: string) {
    this._innerHTML = val;
    if (val === "") this.children = [];
  }

  appendChild(child: StubElement): StubElement {
    this.children.push(child);
    return child;
  }

  animate(): { pause: () => void; cancel: () => void; currentTime: number } {
    return { pause: () => {}, cancel: () => {}, currentTime: 0 };
  }
}

function createTemplateSandbox(html: string): {
  window: Record<string, unknown>;
  document: { title: string; getElementById: (id: string) => StubElement | null };
  elements: Map<string, StubElement>;
} {
  const elements = new Map<string, StubElement>();
  const idMatches = html.matchAll(/id="([^"]+)"/g);
  for (const m of idMatches) {
    elements.set(m[1], new StubElement("div", m[1]));
  }
  const documentElement = new StubElement("html");
  const document = {
    title: "",
    documentElement,
    getElementById(id: string): StubElement | null {
      return elements.get(id) ?? null;
    },
    createElement(tag: string): StubElement {
      return new StubElement(tag);
    },
  };
  const win: Record<string, unknown> = { document };
  return { window: win, document, elements };
}

describe("12 HyperFrames-style web caption templates", () => {
  it("registers exactly 12 unique templates matching the specification", () => {
    expect(WEB_CAPTION_STYLE_IDS).toHaveLength(12);
    expect(WEB_CAPTION_TEMPLATES).toHaveLength(12);
    expect(new Set(WEB_CAPTION_STYLE_IDS).size).toBe(12);
    expect(WEB_CAPTION_STYLE_IDS).toEqual([
      "bubble",
      "hormozi-kinetic",
      "news-lower-third",
      "podcast-split-seam",
      "minimal-glass",
      "quote-card",
      "headline-progress",
      "step-counter",
      "gaming-gg-pop",
      "editorial-serif",
      "neon-pulse",
      "bilingual-cinema",
    ]);
    for (const id of WEB_CAPTION_STYLE_IDS) {
      expect(isWebCaptionStyle(id)).toBe(true);
      expect(isCaptionStyleChoice(id)).toBe(true);
      const meta = getWebCaptionTemplate(id);
      expect(meta.id).toBe(id);
      expect(meta.file).toBe(`${id}.html`);
      expect(meta.name.zh.length).toBeGreaterThan(0);
      expect(meta.name.en.length).toBeGreaterThan(0);
    }
    expect(isWebCaptionStyle("keyword")).toBe(false);
    expect(isCaptionStyleChoice("keyword")).toBe(true);
    expect(isCaptionStyleChoice("nonexistent")).toBe(false);
  });

  const samplePayload = buildOverlayPayload(
    [
      { text: "Step", startSec: 0.0, endSec: 0.35, speaker: 0 },
      { text: "1:", startSec: 0.35, endSec: 0.6, speaker: 0 },
      { text: "Ship", startSec: 0.6, endSec: 1.0, speaker: 0 },
      { text: "faster", startSec: 1.0, endSec: 1.5, speaker: 0 },
      { text: "locally!", startSec: 2.2, endSec: 2.8, speaker: 1 },
    ],
    VERTICAL_LAYOUT,
    {
      keywords: ["faster"],
      highlightHex: "#FF5C1A",
      title: "Why Local AI Wins",
      hook: "3x Faster Renders",
      durationSec: 4.0,
      translations: [
        { startSec: 0.0, endSec: 1.6, text: "第一步：更快地本地交付" },
        { startSec: 2.0, endSec: 3.2, text: "全链路本地运行！" },
      ],
    }
  );

  for (const tpl of WEB_CAPTION_TEMPLATES) {
    it(`template "${tpl.id}" (${tpl.file}) exists, parses cleanly, and satisfies deterministic seek contract`, () => {
      const filePath = join(TEMPLATES_DIR, tpl.file);
      expect(existsSync(filePath)).toBe(true);
      const html = readFileSync(filePath, "utf8");

      expect(html.toLowerCase()).toContain("<!doctype html>");
      expect(html).toContain("background: transparent");
      expect(html).toContain("__hotclip_load");
      expect(html).toContain("__hotclip_seek");
      // Must be deterministic: no wall-clock rAF or Date.now()
      expect(html).not.toMatch(/requestAnimationFrame|Date\.now\(/);

      const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/i);
      expect(scriptMatch).not.toBeNull();
      const scriptSource = scriptMatch![1];

      const { window, document } = createTemplateSandbox(html);
      const ctx = vm.createContext({ window, document, Math, Number, String, Array, RegExp, Object, Boolean });
      const script = new vm.Script(scriptSource, { filename: tpl.file });
      script.runInContext(ctx);

      expect(typeof window.__hotclip_load).toBe("function");
      expect(typeof window.__hotclip_seek).toBe("function");

      const load = window.__hotclip_load as (data: unknown) => void;
      const seek = window.__hotclip_seek as (tMs: number) => void;

      load(samplePayload);
      expect(document.title).toBe("loaded");

      // Scrub across line 0, active keyword, silence gap, line 1, and past clip end
      for (const tMs of [0, 200, 1100, 1800, 2350, 3900, 5000]) {
        expect(() => seek(tMs)).not.toThrow();
      }
      // Determinism: seeking back to an earlier timestamp should succeed identically
      expect(() => seek(1100)).not.toThrow();
    });
  }

  it("attaches aligned translations and optional title/hook/durationMs onto OverlayPayload", () => {
    expect(samplePayload.title).toBe("Why Local AI Wins");
    expect(samplePayload.hook).toBe("3x Faster Renders");
    expect(samplePayload.durationMs).toBe(4000);
    expect(samplePayload.lines[0].translation).toBe("第一步：更快地本地交付");
  });
});

describe("hardware-accelerated overlay ffmpeg argument builder", () => {
  it("uses VideoToolbox args on macOS instead of hardcoded libx264 -preset medium", () => {
    const args = buildOverlayFfmpegArgs("/tmp/base.mp4", "/tmp/out.mp4", 1080, 1920, 30, "h264_videotoolbox");
    expect(args).toContain("h264_videotoolbox");
    expect(args).toContain("-allow_sw");
    expect(args).toContain("0");
    expect(args).toContain("-pix_fmt");
    expect(args).toContain("yuv420p");
    expect(args).not.toContain("libx264");
    expect(args).not.toContain("medium");
  });

  it("supports NVENC, QSV, and libx264 software fallback cleanly", () => {
    const nvenc = buildOverlayFfmpegArgs("/tmp/base.mp4", "/tmp/out.mp4", 1080, 1920, 30, "h264_nvenc", { crf: 20 });
    expect(nvenc).toContain("h264_nvenc");
    expect(nvenc).toContain("-cq");
    expect(nvenc).toContain("20");

    const qsv = buildOverlayFfmpegArgs("/tmp/base.mp4", "/tmp/out.mp4", 1080, 1920, 30, "h264_qsv", { crf: 21 });
    expect(qsv).toContain("h264_qsv");
    expect(qsv).toContain("-global_quality");
    expect(qsv).toContain("21");

    const sw = buildOverlayFfmpegArgs("/tmp/base.mp4", "/tmp/out.mp4", 1080, 1920, 30, "libx264", { crf: 18, preset: "fast" });
    expect(sw).toContain("libx264");
    expect(sw).toContain("fast");
    expect(sw).toContain("18");
  });

  it("preserves overlay unpremultiply filter, audio stream copy, and faststart", () => {
    const args = buildOverlayFfmpegArgs("/tmp/base.mp4", "/tmp/out.mp4", 1080, 1920, 60, "h264_videotoolbox", {
      videoStreamIndex: 1,
      audioStreamIndex: 2,
    });
    const fc = args[args.indexOf("-filter_complex") + 1];
    expect(fc).toContain("[1:v:0]unpremultiply=inplace=1[ov];[0:1][ov]overlay=eof_action=pass[vout]");
    expect(args).toContain("0:2");
    expect(args).toContain("-c:a");
    expect(args).toContain("copy");
    expect(args).toContain("+faststart");

    const defaultArgs = buildOverlayFfmpegArgs("/tmp/base.mp4", "/tmp/out.mp4", 1080, 1920, 30, "libx264");
    expect(defaultArgs).toContain("0:a:0?");
  });
});
