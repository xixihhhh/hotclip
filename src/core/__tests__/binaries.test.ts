import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { resolveMediaBinary } from "../binaries";

describe("optional FFmpeg installs", () => {
  for (const name of ["ffmpeg", "ffprobe"] as const) {
    it("prefers a real unpacked " + name + " and recovers via PATH with install scripts disabled", () => {
      const root = mkdtempSync(join(tmpdir(), "hotclip-path-"));
      try {
        const token = process.platform === "win32" ? name + ".exe" : name;
        const dir = join(root, "system tools");
        const first = join(root, "wrong");
        const installed = join(dir, token);
        const bundled = join(root, "app.asar", token);
        const unpacked = join(root, "app.asar.unpacked", token);
        const system = [".", "", "relative", first, dir].join(delimiter);
        mkdirSync(dir);
        mkdirSync(join(first, token), { recursive: true });
        mkdirSync(join(root, "app.asar.unpacked"));
        writeFileSync(installed, "system", { mode: 0o755 });
        expect(resolveMediaBinary(name, () => { throw new Error("missing optional module"); }, system)).toBe(installed);
        expect(resolveMediaBinary(name, () => null, system)).toBe(installed);
        expect(resolveMediaBinary(name, () => bundled, system)).toBe(installed);
        if (process.platform !== "win32") {
          writeFileSync(unpacked, "private", { mode: 0o644 });
          expect(resolveMediaBinary(name, () => bundled, system)).toBe(installed);
          expect(statSync(unpacked).mode & 0o111).toBe(0);
          rmSync(unpacked);
        }
        writeFileSync(unpacked, "bundled", { mode: 0o755 });
        expect(resolveMediaBinary(name, () => bundled, system)).toBe(unpacked);
        expect(() => resolveMediaBinary(name, () => null, first)).toThrow(/FFmpeg/);
      } finally { rmSync(root, { recursive: true, force: true }); }
    });
  }
});
