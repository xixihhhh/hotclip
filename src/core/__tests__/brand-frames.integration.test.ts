import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { BRAND_PRESETS, brandLayout, readBrandStyle } from "../../shared/portable-brand";
import { VERTICAL_LAYOUT, buildCaptionAss } from "../subtitle";
import { resolveFfmpegPath } from "../binaries";
import { escapeFilterPath } from "../cut";
import clipforge from "../../../docs/brand-style/clipforge.brand-style.json";

const run = promisify(execFile);
const w = 1080, h = 1920;

describe("native libass title rendering", () => {
  for (const preset of [...BRAND_PRESETS, readBrandStyle(clipforge)]) {
    it("draws both labels and a rounded plate inside safe bounds for " + (preset.title.text || preset.name), async () => {
      const dir = await mkdtemp(join(tmpdir(), "hotclip-brand-"));
      try {
        const text = "剪辑实测 · Studio 07";
        const blocks = brandLayout(preset, text);
        const ass = buildCaptionAss([], 0, VERTICAL_LAYOUT, "keyword",
          { titleCard: { text, durationSec: 1, design: preset } });
        const fonts = escapeFilterPath(resolve("resources/fonts"));
        // Compare to the very same plates without text. This catches silent or missing
        // glyphs, drawing paths imported as captions, and glyphs escaping the plates.
        const render = async (script: string) => {
          await writeFile(join(dir, "test.ass"), script);
          const { stdout, stderr } = await run(resolveFfmpegPath(), ["-loglevel", "warning", "-xerror", "-f", "lavfi",
            "-i", "color=c=0x354959:s=1080x1920:d=1", "-vf", "subtitles=test.ass:fontsdir='" + fonts + "'",
            "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"],
          { cwd: dir, encoding: "buffer", maxBuffer: w * h * 4, timeout: 30_000 });
          expect(stderr.toString()).not.toMatch(/failed to find.*glyph|glyph .* not found|error initializing|invalid.*filter/i);
          expect(stdout.length).toBe(w * h * 3);
          return stdout;
        };
        const frame = await render(ass);
        const plates = await render(ass.replace(/^Dialogue: 2,.*$/gm, ""));
        const glyphs = [0, 0];
        let outside = 0;
        for (let p = 0; p < frame.length; p += 3) {
          const x = p / 3 % w, y = Math.floor(p / 3 / w);
          const glyph = Math.abs(frame[p] - plates[p]) + Math.abs(frame[p+1] - plates[p+1]) + Math.abs(frame[p+2] - plates[p+2]);
          const plate = Math.abs(plates[p] - plates[0]) + Math.abs(plates[p+1] - plates[1]) + Math.abs(plates[p+2] - plates[2]);
          if (plate > 45 && (Math.min(x, y, w - x, h - y) < preset.safeMargin - 2)) outside++;
          if (glyph < 48) continue;
          const i = blocks.findIndex(b => x > b.x + 2 && x < b.x + b.boxWidth - 2 &&
            y > b.y + 2 && y < b.y + b.boxHeight - 2);
          if (i < 0) outside++;
          else glyphs[i]++;
        }
        expect(outside).toBe(0);
        expect(glyphs[0]).toBeGreaterThan(160);
        expect(glyphs[1]).toBeGreaterThan(160);
        for (const b of blocks) {
          const center = 3 * (Math.round(b.y + b.boxHeight / 2) * w + Math.round(b.x + b.boxWidth / 2));
          expect(plates.subarray(center, center + 3)).not.toEqual(plates.subarray(0, 3));
          if (b.radius > 12) {
            const corner = 3 * (Math.ceil(b.y) * w + Math.ceil(b.x));
            expect(plates.subarray(corner, corner + 3)).toEqual(plates.subarray(0, 3));
          }
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }, 90_000);
  }
});
