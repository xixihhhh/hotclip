import { describe, it, expect } from "vitest";
import { mkdtemp, readFile, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import {
  buildFcpxml,
  escapeXml,
  fpsToRationalFrameDuration,
  framesToFcpxmlTime,
  secToFcpxmlTime,
  toFileUri,
  writeFcpxml,
} from "../fcpxml";
import type { CropPlan } from "../reframe";

describe("FCPXML rational time math & URI / XML escaping", () => {
  it("recognizes standard NTSC and integer frame rates", () => {
    expect(fpsToRationalFrameDuration(29.97)).toEqual({ num: 1001, den: 30000 });
    expect(fpsToRationalFrameDuration(30000 / 1001)).toEqual({ num: 1001, den: 30000 });
    expect(fpsToRationalFrameDuration(23.976)).toEqual({ num: 1001, den: 24000 });
    expect(fpsToRationalFrameDuration(59.94)).toEqual({ num: 1001, den: 60000 });
    expect(fpsToRationalFrameDuration(30)).toEqual({ num: 1, den: 30 });
    expect(fpsToRationalFrameDuration(25)).toEqual({ num: 1, den: 25 });
    expect(fpsToRationalFrameDuration(60)).toEqual({ num: 1, den: 60 });
  });

  it("formats frame-quantized rational timestamps accurately", () => {
    const ntsc = fpsToRationalFrameDuration(29.97);
    expect(framesToFcpxmlTime(0, ntsc)).toBe("0s");
    expect(framesToFcpxmlTime(1, ntsc)).toBe("1001/30000s");
    expect(framesToFcpxmlTime(30, ntsc)).toBe("1001/1000s");

    const p30 = fpsToRationalFrameDuration(30);
    expect(secToFcpxmlTime(0, p30)).toBe("0s");
    expect(secToFcpxmlTime(1, p30)).toBe("1s");
    expect(secToFcpxmlTime(1.5, p30)).toBe("3/2s");
    expect(secToFcpxmlTime(1 / 30, p30)).toBe("1/30s");
  });

  it("escapes XML special characters and strips illegal XML 1.0 control chars", () => {
    expect(escapeXml(`Hook <1> & "quote" 'single'\u0000\u0007`)).toBe(
      "Hook &lt;1&gt; &amp; &quot;quote&quot; &apos;single&apos;"
    );
  });

  it("encodes POSIX, CJK, space, and Windows paths as valid file:// URIs", () => {
    expect(toFileUri("/Users/alice/我的直播 01.mp4")).toBe(
      "file:///Users/alice/%E6%88%91%E7%9A%84%E7%9B%B4%E6%92%AD%2001.mp4"
    );
    expect(toFileUri("C:\\Videos\\Clip 1.mp4")).toBe("file:///C:/Videos/Clip%201.mp4");
    expect(toFileUri("file:///already/encoded.mp4")).toBe("file:///already/encoded.mp4");
  });
});

describe("buildFcpxml v1.10 document generation", () => {
  it("emits valid FCPXML v1.10 header, resources, asset, and single-span spine clips", () => {
    const xml = buildFcpxml({
      projectName: "Live Stream Highlights",
      sourcePath: "/videos/stream & raw.mp4",
      sourceDurationSec: 3600,
      fps: 30,
      width: 1080,
      height: 1920,
      sourceWidth: 1920,
      sourceHeight: 1080,
      clips: [
        {
          title: 'Epic "Comeback" <1>',
          startSec: 60,
          endSec: 75,
          hook: "Nobody saw this coming!",
          score: 93,
          reason: "Peak crowd reaction + 3x comeback",
        },
        {
          title: "Clip Two",
          startSec: 200,
          endSec: 210,
        },
      ],
    });

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain("<!DOCTYPE fcpxml>");
    expect(xml).toContain('<fcpxml version="1.10">');
    // Both 9:16 sequence format and 16:9 source asset format declared cleanly
    expect(xml).toContain('<format id="r1" name="FFVideoFormat1080x1920p30" frameDuration="1/30s" width="1080" height="1920"');
    expect(xml).toContain('<format id="r2" name="FFVideoFormat1080p30" frameDuration="1/30s" width="1920" height="1080"');
    expect(xml).toContain('<media-rep kind="original-media" src="file:///videos/stream%20%26%20raw.mp4"/>');
    // Sequence duration = 15s + 10s = 25s
    expect(xml).toContain('<sequence format="r1" duration="25s" tcStart="0s" tcFormat="NDF"');
    // Escaped clip name + exact offsets
    expect(xml).toContain(
      '<asset-clip ref="r3" offset="0s" name="Epic &quot;Comeback&quot; &lt;1&gt;" start="60s" duration="15s" format="r2" tcFormat="NDF">'
    );
    expect(xml).toContain(
      '<asset-clip ref="r3" offset="15s" name="Clip Two" start="200s" duration="10s" format="r2" tcFormat="NDF"/>'
    );
    // Auto marker with hook, score, and reason
    expect(xml).toContain(
      '<marker start="60s" duration="1/30s" value="Nobody saw this coming!" note="Score: 93/100 | Hook: Nobody saw this coming! | Reason: Peak crowd reaction + 3x comeback"/>'
    );
  });

  it("supports non-contiguous multi-segment stitches / jump cuts with continuous spine offsets", () => {
    const xml = buildFcpxml({
      sourcePath: "/v/podcast.mp4",
      sourceDurationSec: 600,
      fps: 29.97,
      clips: [
        {
          title: "Stitched Recap",
          segments: [
            { startSec: 10, endSec: 14 }, // 120 frames
            { startSec: 18, endSec: 23 }, // 150 frames
            { startSec: 120, endSec: 125 }, // 150 frames
          ],
          captions: [
            // Spans across the splice boundary at t=4s (3.0s..6.0s in clip time)!
            { startSec: 3.0, endSec: 6.0, text: "Bridge across jump cut" },
            { startSec: 9.5, endSec: 13.0, text: "Final punchline & CTA" },
          ],
        },
      ],
    });

    expect(xml).toContain('frameDuration="1001/30000s"');
    expect(xml).toContain('name="Stitched Recap (1/3)"');
    expect(xml).toContain('name="Stitched Recap (2/3)"');
    expect(xml).toContain('name="Stitched Recap (3/3)"');
    // Basic Title effect declared when captions exist
    expect(xml).toContain('name="Basic Title"');
    // Caption spanning the splice (3..6s) is cleanly split across seg 1 (3..4s) and seg 2 (0..2s)
    const titles = xml.match(/<title ref="r3" lane="1"[^>]*>/g) ?? [];
    expect(titles.length).toBe(3);
    expect(xml).toContain("Bridge across jump cut");
    expect(xml).toContain("Final punchline &amp; CTA");
  });

  it("emits keyframed adjust-transform and adjust-crop from CropPlan", () => {
    const cropPlan: CropPlan = {
      keyframes: [
        { t: 0, x: 200 },
        { t: 2, x: 900, hold: true },
      ],
      cropW: 606,
      cropH: 980,
      cropY: 50,
      x0: 200,
      composition: {
        totalShots: 1,
        lockedShots: 0,
        groupLockedShots: 0,
        trackedShots: 1,
        recoveryShots: 0,
        centeredShots: 0,
      },
      coverageSamples: [],
    };
    const xml = buildFcpxml({
      sourcePath: "/v/talk.mp4",
      sourceDurationSec: 120,
      fps: 30,
      width: 1080,
      height: 1920,
      sourceWidth: 1920,
      sourceHeight: 1080,
      clips: [
        {
          title: "Tracked Clip",
          startSec: 10,
          endSec: 14,
          cropPlan,
        },
      ],
    });

    expect(xml).toContain('<adjust-crop mode="trim">');
    expect(xml).toContain("<trim-rect");
    expect(xml).toContain("<adjust-transform");
    expect(xml).toContain('<param name="position"');
    expect(xml).toContain("<keyframeAnimation>");
    expect(xml).toContain('<keyframe time="10s"');
    expect(xml).toContain('<keyframe time="12s"');
  });

  it("emits neutral identity transform for portrait passthrough CropPlan", () => {
    const passthroughPlan: CropPlan = {
      keyframes: [{ t: 0, x: 0, hold: true }],
      cropW: 1080,
      cropH: 1920,
      cropY: 0,
      x0: 0,
      passthrough: true,
      composition: {
        totalShots: 1,
        lockedShots: 1,
        groupLockedShots: 0,
        trackedShots: 0,
        recoveryShots: 0,
        centeredShots: 0,
      },
      coverageSamples: [],
    };
    const xml = buildFcpxml({
      sourcePath: "/v/vertical-live.mp4",
      sourceDurationSec: 60,
      fps: 30,
      width: 1080,
      height: 1920,
      clips: [{ title: "Vertical Live", startSec: 5, endSec: 20, cropPlan: passthroughPlan }],
    });

    expect(xml).toContain('<adjust-transform position="0 0" scale="1 1"/>');
    expect(xml).not.toContain("<keyframeAnimation>");
  });

  it("writes FCPXML atomically to disk via writeFcpxml", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-fcpxml-"));
    try {
      const outPath = join(dir, "nle", "timeline.fcpxml");
      const { xml } = await writeFcpxml(outPath, {
        sourcePath: "/v/demo.mp4",
        sourceDurationSec: 30,
        fps: 30,
        clips: [{ title: "Demo", startSec: 2, endSec: 12 }],
      });
      const onDisk = await readFile(outPath, "utf8");
      expect(onDisk).toBe(xml);
      expect(onDisk).toContain('<fcpxml version="1.10">');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
