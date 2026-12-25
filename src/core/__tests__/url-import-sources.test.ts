import { mkdtemp, readFile, rm, stat, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { danmakuHeatCurve, danmakuPeaks, readDanmakuItems } from "../danmaku";
import {
  buildYtDlpArgs,
  convertLiveChatJsonToDanmakuEvents,
  detectMediaSourcePlatform,
  discoverLiveChatSidecar,
  extractPodcastEnclosureFromRss,
  importMediaFromUrl,
  toHotClipDanmakuItems,
} from "../url-import";

describe("detectMediaSourcePlatform", () => {
  it("classifies YouTube, Twitch, Kick, Bilibili, Douyin, Podcast RSS, and generic URLs", () => {
    expect(detectMediaSourcePlatform("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("youtube");
    expect(detectMediaSourcePlatform("https://youtu.be/dQw4w9WgXcQ")).toBe("youtube");
    expect(detectMediaSourcePlatform("https://www.twitch.tv/videos/123456789")).toBe("twitch");
    expect(detectMediaSourcePlatform("https://clips.twitch.tv/FunClip")).toBe("twitch");
    expect(detectMediaSourcePlatform("https://kick.com/streamer/videos/abc")).toBe("kick");
    expect(detectMediaSourcePlatform("https://www.bilibili.com/video/BV1xx411c7mD")).toBe("bilibili");
    expect(detectMediaSourcePlatform("https://b23.tv/abc123")).toBe("bilibili");
    expect(detectMediaSourcePlatform("https://live.douyin.com/123456")).toBe("douyin");
    expect(detectMediaSourcePlatform("https://v.douyin.com/iXyZ/")).toBe("douyin");
    expect(detectMediaSourcePlatform("https://feeds.transistor.fm/my-tech-podcast")).toBe("podcast-rss");
    expect(detectMediaSourcePlatform("https://example.com/shows/daily.rss")).toBe("podcast-rss");
    expect(detectMediaSourcePlatform("https://example.com/podcast/feed.xml")).toBe("podcast-rss");
    expect(detectMediaSourcePlatform("https://example.com/feed/podcast")).toBe("podcast-rss");
    expect(detectMediaSourcePlatform("https://vimeo.com/12345678")).toBe("generic");
    expect(detectMediaSourcePlatform("not-a-valid-url")).toBe("generic");
  });
});

describe("extractPodcastEnclosureFromRss", () => {
  it("extracts audio enclosure URL and episode title from RSS 2.0 feeds", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0">
        <channel>
          <title>Founders Uncut</title>
          <item>
            <title><![CDATA[Episode 42: Scaling & Survival]]></title>
            <enclosure url="https://cdn.example.com/ep42.mp3?token=a&amp;b=1" length="987654" type="audio/mpeg" />
          </item>
        </channel>
      </rss>`;
    expect(extractPodcastEnclosureFromRss(xml)).toEqual({
      url: "https://cdn.example.com/ep42.mp3?token=a&b=1",
      type: "audio/mpeg",
      title: "Episode 42: Scaling & Survival",
      feedTitle: "Founders Uncut",
    });
  });

  it("extracts video enclosures from Atom feeds and skips non-media enclosures", () => {
    const atom = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <title>Video Pod</title>
        <entry>
          <title>Ep 1</title>
          <link rel="enclosure" type="image/jpeg" href="https://cdn.example.com/thumb.jpg" />
          <link rel="enclosure" type="video/mp4" href="https://cdn.example.com/ep1.mp4" />
        </entry>
      </feed>`;
    expect(extractPodcastEnclosureFromRss(atom)).toEqual({
      url: "https://cdn.example.com/ep1.mp4",
      type: "video/mp4",
      title: "Ep 1",
      feedTitle: "Video Pod",
    });
  });

  it("rejects private/SSRF enclosure URLs via validateMediaUrl", () => {
    const ssrfRss = `<rss><channel><item><title>Bad</title><enclosure url="http://127.0.0.1:8080/secret.mp3" type="audio/mpeg" /></item></channel></rss>`;
    expect(() => extractPodcastEnclosureFromRss(ssrfRss)).toThrow(/Local network/i);

    const fileRss = `<rss><channel><item><title>Bad2</title><enclosure url="file:///etc/passwd.mp3" type="audio/mpeg" /></item></channel></rss>`;
    expect(() => extractPodcastEnclosureFromRss(fileRss)).toThrow(/HTTP\(S\)/i);
  });

  it("returns null when feed has no audio/video enclosure", () => {
    expect(extractPodcastEnclosureFromRss("<rss><channel><item><title>Text only</title></item></channel></rss>")).toBeNull();
  });
});

describe("convertLiveChatJsonToDanmakuEvents", () => {
  it("converts YouTube live_chat.json NDJSON (text + Super Chat + membership) and tolerates bad lines", () => {
    const ndjson = [
      JSON.stringify({
        replayChatItemAction: {
          videoOffsetTimeMsec: "-5000",
          actions: [{ addChatItemAction: { item: { liveChatTextMessageRenderer: { message: { runs: [{ text: "pre-stream" }] } } } } }],
        },
      }),
      JSON.stringify({
        replayChatItemAction: {
          videoOffsetTimeMsec: "12500",
          actions: [
            {
              addChatItemAction: {
                item: {
                  liveChatTextMessageRenderer: {
                    message: { runs: [{ text: "LMAO " }, { emoji: { shortcuts: [":pog:"] } }] },
                    authorExternalChannelId: "UC111",
                  },
                },
              },
            },
          ],
        },
      }),
      JSON.stringify({
        replayChatItemAction: {
          videoOffsetTimeMsec: "14000",
          actions: [
            {
              addChatItemAction: {
                item: {
                  liveChatPaidMessageRenderer: {
                    purchaseAmountText: { simpleText: "$20.00" },
                    message: { runs: [{ text: "Best clip ever" }] },
                    authorExternalChannelId: "UC222",
                  },
                },
              },
            },
          ],
        },
      }),
      "{truncated-json-line",
    ].join("\n");

    const events = convertLiveChatJsonToDanmakuEvents(ndjson);
    expect(events).toEqual([
      { timeSec: 12.5, text: "LMAO :pog:", weight: 2, userId: "UC111" },
      { timeSec: 14, text: "$20.00 Best clip ever", weight: 6, userId: "UC222" },
    ]);
  });

  it("converts Twitch chat JSON into HotClip danmaku events and feeds danmakuPeaks()", () => {
    const comments = [
      // Quiet baseline
      ...Array.from({ length: 6 }, (_, i) => ({
        content_offset_seconds: i * 10 + 1,
        commenter: { _id: `base-${i}`, display_name: `u${i}` },
        message: { body: "nice stream" },
      })),
      // Big hype spike around 62-68s
      ...Array.from({ length: 12 }, (_, i) => ({
        content_offset_seconds: 62 + i * 0.4,
        commenter: { _id: `hype-${i}`, display_name: `h${i}` },
        message: { body: i === 0 ? "POGGERS!" : "KEKW clip it!!!", bits_spent: i === 0 ? 500 : 0 },
      })),
    ];

    const events = convertLiveChatJsonToDanmakuEvents(JSON.stringify({ comments }));
    expect(events).toHaveLength(18);
    const cheer = events.find((e) => e.userId === "hype-0");
    expect(cheer?.weight).toBe(6);

    const peaks = danmakuPeaks(toHotClipDanmakuItems(events), 90);
    expect(peaks.length).toBeGreaterThanOrEqual(1);
    expect(peaks.some((p) => p.startSec <= 65 && p.endSec >= 62)).toBe(true);
  });
});

describe("importMediaFromUrl integration with Podcast RSS & yt-dlp live-chat args", () => {
  it("resolves a Podcast RSS feed and downloads its audio enclosure directly without yt-dlp", async () => {
    const root = await mkdtemp(join(tmpdir(), "hotclip-rss-import-"));
    try {
      const feedXml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Pod</title><item><title>Ep 7: AI Audio</title><enclosure url="https://cdn.example.com/ep7.mp3" type="audio/mpeg"/></item></channel></rss>`;
      const fakeAudio = Buffer.from("ID3-fake-mp3-payload");
      const stages: string[] = [];

      const fetchImpl: typeof fetch = async (input) => {
        const url = String(input);
        if (url.endsWith("/feed.rss")) {
          return new Response(feedXml, { status: 200, headers: { "content-type": "application/rss+xml" } });
        }
        if (url === "https://cdn.example.com/ep7.mp3") {
          return new Response(fakeAudio, {
            status: 200,
            headers: { "content-type": "audio/mpeg", "content-length": String(fakeAudio.byteLength) },
          });
        }
        return new Response("Not Found", { status: 404 });
      };

      const result = await importMediaFromUrl("https://example.com/feed.rss", {
        toolsDir: join(root, "tools"),
        destDir: join(root, "media"),
        fetchImpl,
        onProgress: (e) => stages.push(e.stage),
      });

      expect(result.platform).toBe("podcast-rss");
      expect(result.title).toBe("Ep 7: AI Audio");
      expect(result.filePath.endsWith(".mp3")).toBe(true);
      expect((await stat(result.filePath)).size).toBe(fakeAudio.byteLength);
      expect((await readFile(result.filePath)).toString()).toBe("ID3-fake-mp3-payload");
      expect(stages[0]).toBe("resolving");
      expect(stages[stages.length - 1]).toBe("done");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("includes --write-subs --sub-langs live_chat only when includeLiveChat is enabled", () => {
    const baseArgs = buildYtDlpArgs("https://www.youtube.com/watch?v=abc", {
      outputTemplate: "/tmp/out.%(ext)s",
      ffmpegPath: "/usr/bin/ffmpeg",
    });
    expect(baseArgs).not.toContain("--write-subs");

    const chatArgs = buildYtDlpArgs("https://www.youtube.com/watch?v=abc", {
      outputTemplate: "/tmp/out.%(ext)s",
      includeLiveChat: true,
      ffmpegPath: "/usr/bin/ffmpeg",
    });
    expect(chatArgs).toContain("--write-subs");
    expect(chatArgs).toContain("--sub-langs");
    expect(chatArgs).toContain("live_chat");
  });

  it("uses --write-subs --sub-langs danmaku for Bilibili URLs (bilibili.com & b23.tv) when includeLiveChat is enabled", () => {
    for (const biliUrl of [
      "https://www.bilibili.com/video/BV1xx411c7mD",
      "https://b23.tv/abc123",
    ]) {
      const args = buildYtDlpArgs(biliUrl, {
        outputTemplate: "/tmp/bili.%(ext)s",
        includeLiveChat: true,
        ffmpegPath: "/usr/bin/ffmpeg",
      });
      const subLangIdx = args.indexOf("--sub-langs");
      expect(args).toContain("--write-subs");
      expect(subLangIdx).toBeGreaterThan(-1);
      expect(args[subLangIdx + 1]).toBe("danmaku");
    }

    const disabledArgs = buildYtDlpArgs("https://www.bilibili.com/video/BV1xx411c7mD", {
      outputTemplate: "/tmp/bili.%(ext)s",
      includeLiveChat: false,
      ffmpegPath: "/usr/bin/ffmpeg",
    });
    expect(disabledArgs).not.toContain("--write-subs");
  });

  it("discovers Bilibili .danmaku.xml sidecars, materializes standard .xml, and feeds danmaku heat curves & peaks", async () => {
    const root = await mkdtemp(join(tmpdir(), "hotclip-bili-danmaku-"));
    try {
      const mediaPath = join(root, "直播高能回放 [BV1xx411c7mD].mp4");
      const biliSidecarPath = join(root, "直播高能回放 [BV1xx411c7mD].danmaku.xml");
      const standardXmlPath = join(root, "直播高能回放 [BV1xx411c7mD].xml");
      await writeFile(mediaPath, Buffer.from("fake-mp4"));

      const xmlLines: string[] = [];
      for (let t = 5; t <= 115; t += 10) {
        xmlLines.push(`<d p="${t},1,25,16777215,1720000000,0,bg${t},1">日常弹幕</d>`);
      }
      for (let i = 0; i < 14; i++) {
        xmlLines.push(`<d p="${(60 + i * 0.4).toFixed(1)},1,25,16777215,1720000000,0,hype${i},2">${i % 2 === 0 ? "哈哈哈哈" : "666"}</d>`);
      }
      xmlLines.push(`<sc ts="63.0" uid="vip1" price="50">这段封神了</sc>`);
      await writeFile(biliSidecarPath, `<?xml version="1.0" encoding="UTF-8"?><i>\n${xmlLines.join("\n")}\n</i>`, "utf8");

      const discovered = await discoverLiveChatSidecar(mediaPath);
      expect(discovered).not.toBeNull();
      expect(discovered!.liveChatPath).toBe(standardXmlPath);
      expect(discovered!.danmakuEvents).toHaveLength(xmlLines.length);
      expect(discovered!.danmakuEvents.find((e) => e.userId === "vip1")?.weight).toBe(6);

      // 标准同名 .xml 副本已自动落盘,且 danmaku.ts 可零配置自动发现并生成热度曲线
      expect((await stat(standardXmlPath)).isFile()).toBe(true);
      const autoLoaded = await readDanmakuItems(mediaPath);
      expect(autoLoaded).not.toBeNull();
      expect(autoLoaded!.length).toBe(xmlLines.length);

      const curve = danmakuHeatCurve(toHotClipDanmakuItems(discovered!.danmakuEvents), 120, 24);
      expect(curve).toHaveLength(24);
      expect(Math.max(...curve)).toBe(1);
      // 60s 处位于第 12 格,热度显著高于平淡的开头格
      expect(curve[12]).toBeGreaterThan(curve[1]);

      const peaks = danmakuPeaks(toHotClipDanmakuItems(discovered!.danmakuEvents), 120);
      expect(peaks.length).toBeGreaterThanOrEqual(1);
      expect(peaks.some((p) => p.startSec <= 65 && p.endSec >= 60)).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
