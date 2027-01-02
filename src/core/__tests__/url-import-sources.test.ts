import { mkdtemp, readFile, rm, stat, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it, vi } from "vitest";
import { downloadMedia } from "../atlas-media";
import { danmakuHeatCurve, danmakuPeaks, readDanmakuItems } from "../danmaku";
import {
  buildYtDlpArgs,
  convertLiveChatJsonToDanmakuEvents,
  detectMediaSourcePlatform,
  discoverLiveChatSidecar,
  extractPodcastEnclosureFromRss,
  importMediaFromUrl,
  isPrivateIpv6,
  parseIpv6Groups,
  toHotClipDanmakuItems,
  unwrapIpv4MappedIp,
  validateMediaUrl,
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

describe("IPv6 / IPv4-mapped SSRF hardening (parseIpv6Groups, unwrapIpv4MappedIp, isPrivateIpv6, validateMediaUrl)", () => {
  it("parses compressed, expanded, bracketed, and dotted-quad IPv6 literals into 8 canonical 16-bit groups", () => {
    expect(parseIpv6Groups("::")).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(parseIpv6Groups("0:0:0:0:0:0:0:1")).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIpv6Groups("[::FFFF:127.0.0.1]")).toEqual([0, 0, 0, 0, 0, 0xffff, 0x7f00, 0x0001]);
    expect(parseIpv6Groups("::ffff:7f00:1")).toEqual([0, 0, 0, 0, 0, 0xffff, 0x7f00, 0x0001]);
    expect(parseIpv6Groups("::127.0.0.1")).toEqual([0, 0, 0, 0, 0, 0, 0x7f00, 0x0001]);
    expect(parseIpv6Groups("64:ff9b::169.254.169.254")).toEqual([0x0064, 0xff9b, 0, 0, 0, 0, 0xa9fe, 0xa9fe]);
  });

  it("rejects zone-scoped and malformed IPv6 literals by returning null from parseIpv6Groups", () => {
    for (const bad of [
      "",
      "127.0.0.1",
      "fe80::1%eth0",
      "fe80::1%25eth0",
      "::1%lo0",
      "2606:4700:4700::1111%eth0",
      "1::2::3",
      ":::1",
      ":1:2:3:4:5:6:7:8",
      "1:2:3:4:5:6:7:8::",
      "12345::1",
      "gggg::1",
      "::ffff:0127.0.0.1",
      "::ffff:256.0.0.1",
      "127.0.0.1::1",
    ]) {
      expect(parseIpv6Groups(bad), bad).toBeNull();
      expect(isPrivateIpv6(bad), `fail-closed for ${bad}`).toBe(true);
    }
  });

  it("unwraps embedded IPv4 addresses across all 6 transition prefixes", () => {
    expect(unwrapIpv4MappedIp("::ffff:127.0.0.1")).toBe("127.0.0.1");
    expect(unwrapIpv4MappedIp("::ffff:7f00:1")).toBe("127.0.0.1");
    expect(unwrapIpv4MappedIp("::ffff:a9fe:a9fe")).toBe("169.254.169.254");
    expect(unwrapIpv4MappedIp("::ffff:8.8.8.8")).toBe("8.8.8.8");
    expect(unwrapIpv4MappedIp("::127.0.0.1")).toBe("127.0.0.1");
    expect(unwrapIpv4MappedIp("::ffff:0:127.0.0.1")).toBe("127.0.0.1");
    expect(unwrapIpv4MappedIp("64:ff9b::169.254.169.254")).toBe("169.254.169.254");
    expect(unwrapIpv4MappedIp("64:ff9b:1::10.0.0.1")).toBe("10.0.0.1");
    expect(unwrapIpv4MappedIp("2002:7f00:0001::")).toBe("127.0.0.1");
    expect(unwrapIpv4MappedIp("2002:0808:0808::1")).toBe("8.8.8.8");
    expect(unwrapIpv4MappedIp("::")).toBeNull();
    expect(unwrapIpv4MappedIp("::1")).toBeNull();
    expect(unwrapIpv4MappedIp("2606:4700:4700::1111")).toBeNull();
  });

  it("blocks expanded unspecified :: and loopback ::1 forms", () => {
    expect(isPrivateIpv6("0:0:0:0:0:0:0:0")).toBe(true);
    expect(isPrivateIpv6("0:0:0:0:0:0:0:1")).toBe(true);
    expect(isPrivateIpv6("::0001")).toBe(true);
    expect(() => validateMediaUrl("http://[0:0:0:0:0:0:0:0]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[0:0:0:0:0:0:0:1]/video.mp4")).toThrow(/Local network/i);
  });

  it("blocks WHATWG hex-normalized IPv4-mapped loopback (::ffff:127.0.0.1 -> ::ffff:7f00:1)", () => {
    expect(() => validateMediaUrl("http://[::ffff:127.0.0.1]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[::ffff:7f00:1]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[0:0:0:0:0:ffff:127.0.0.1]:8080/video.mp4")).toThrow(/Local network/i);
  });

  it("blocks IPv4-mapped cloud metadata 169.254.169.254", () => {
    expect(() => validateMediaUrl("http://[::ffff:169.254.169.254]/latest/meta-data/")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[::ffff:a9fe:a9fe]/latest/meta-data/")).toThrow(/Local network/i);
  });

  it("blocks IPv4-mapped RFC1918, CGNAT, unspecified, and multicast ranges", () => {
    for (const url of [
      "http://[::ffff:10.0.0.1]/video.mp4",
      "http://[::ffff:172.16.0.1]/video.mp4",
      "http://[::ffff:172.31.255.254]/video.mp4",
      "http://[::ffff:192.168.1.1]/video.mp4",
      "http://[::ffff:100.64.0.1]/video.mp4",
      "http://[::ffff:0.0.0.0]/video.mp4",
      "http://[::ffff:224.0.0.1]/video.mp4",
    ]) {
      expect(() => validateMediaUrl(url), url).toThrow(/Local network/i);
    }
  });

  it("blocks IPv4-compatible (::/96) private, loopback, and metadata addresses", () => {
    expect(() => validateMediaUrl("http://[::127.0.0.1]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[::7f00:1]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[::169.254.169.254]/latest/meta-data/")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[::10.0.0.8]/video.mp4")).toThrow(/Local network/i);
  });

  it("blocks IPv4-translated (::ffff:0:0:0/96) private, loopback, and metadata addresses", () => {
    expect(() => validateMediaUrl("http://[::ffff:0:127.0.0.1]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[::ffff:0:7f00:1]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[::ffff:0:169.254.169.254]/latest/meta-data/")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[::ffff:0:192.168.0.1]/video.mp4")).toThrow(/Local network/i);
  });

  it("blocks NAT64 well-known (64:ff9b::/96) private, loopback, and metadata addresses", () => {
    expect(() => validateMediaUrl("http://[64:ff9b::127.0.0.1]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[64:ff9b::169.254.169.254]/latest/meta-data/")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[64:ff9b::10.0.0.1]/video.mp4")).toThrow(/Local network/i);
  });

  it("blocks NAT64 local-use (64:ff9b:1::/48) regardless of embedded suffix", () => {
    expect(() => validateMediaUrl("http://[64:ff9b:1::127.0.0.1]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[64:ff9b:1::169.254.169.254]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[64:ff9b:1::8.8.8.8]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[64:ff9b:1:cafe::1]/video.mp4")).toThrow(/Local network/i);
  });

  it("blocks 6to4 (2002::/16) embedding private, loopback, or metadata IPv4", () => {
    expect(() => validateMediaUrl("http://[2002:7f00:0001::]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[2002:a9fe:a9fe::1]/latest/meta-data/")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[2002:0a00:0001::1]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[2002:ac10:0001::1]/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://[2002:c0a8:0101::1]/video.mp4")).toThrow(/Local network/i);
  });

  it("blocks the full fe80::/10 link-local range (fe80:: through febf::) and fec0::/10 site-local", () => {
    for (const url of [
      "http://[fe80::1]/video.mp4",
      "http://[fe9f::1]/video.mp4",
      "http://[fea0::1]/video.mp4",
      "http://[febf:ffff::1]/video.mp4",
      "http://[fec0::1]/video.mp4",
    ]) {
      expect(() => validateMediaUrl(url), url).toThrow(/Local network/i);
    }
  });

  it("blocks fc00::/7 ULA and ff00::/8 multicast IPv6 ranges", () => {
    for (const url of [
      "http://[fc00::1]/video.mp4",
      "http://[fd12:3456:789a::1]/video.mp4",
      "http://[fdff:ffff::1]/video.mp4",
      "http://[ff00::1]/video.mp4",
      "http://[ff02::1]/video.mp4",
      "http://[ffff::1]/video.mp4",
    ]) {
      expect(() => validateMediaUrl(url), url).toThrow(/Local network/i);
    }
  });

  it("blocks zone-scoped IPv6 URLs, trailing-dot local hostnames, and alternate IPv4 encodings", () => {
    expect(() => validateMediaUrl("http://[fe80::1%25eth0]/video.mp4")).toThrow();
    expect(() => validateMediaUrl("http://[fe80::1%eth0]/video.mp4")).toThrow();
    expect(() => validateMediaUrl("http://localhost./video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://sub.localhost./video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://printer.local./video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://0x7f000001/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://2130706433/video.mp4")).toThrow(/Local network/i);
    expect(() => validateMediaUrl("http://127.1/video.mp4")).toThrow(/Local network/i);
  });

  it("allows legitimate public IPv6 URLs", () => {
    expect(validateMediaUrl("https://[2606:4700:4700::1111]/video.mp4")).toBe(
      "https://[2606:4700:4700::1111]/video.mp4"
    );
    expect(validateMediaUrl("https://[2001:4860:4860::8888]/watch.mp4")).toBe(
      "https://[2001:4860:4860::8888]/watch.mp4"
    );
    expect(isPrivateIpv6("2606:4700:4700::1111")).toBe(false);
    expect(isPrivateIpv6("2001:4860:4860::8888")).toBe(false);
  });

  it("allows public IPv4 embedded in IPv4-mapped, NAT64 well-known, IPv4-translated, IPv4-compatible, and 6to4", () => {
    expect(validateMediaUrl("https://[::ffff:8.8.8.8]/video.mp4")).toBe("https://[::ffff:808:808]/video.mp4");
    expect(validateMediaUrl("https://[64:ff9b::8.8.8.8]/video.mp4")).toBe("https://[64:ff9b::808:808]/video.mp4");
    expect(validateMediaUrl("https://[::ffff:0:8.8.8.8]/video.mp4")).toBe("https://[::ffff:0:808:808]/video.mp4");
    expect(validateMediaUrl("https://[::8.8.8.8]/video.mp4")).toBe("https://[::808:808]/video.mp4");
    expect(validateMediaUrl("https://[2002:0808:0808::1]/video.mp4")).toBe("https://[2002:808:808::1]/video.mp4");
  });

  it("blocks IPv4-mapped SSRF inside Podcast RSS enclosures", () => {
    const rss = `<rss><channel><item><title>Mapped SSRF</title><enclosure url="http://[::ffff:127.0.0.1]:8080/secret.mp3" type="audio/mpeg" /></item></channel></rss>`;
    expect(() => extractPodcastEnclosureFromRss(rss)).toThrow(/Local network/i);

    const metadataRss = `<rss><channel><item><title>Metadata SSRF</title><enclosure url="http://[64:ff9b::169.254.169.254]/latest.mp3" type="audio/mpeg" /></item></channel></rss>`;
    expect(() => extractPodcastEnclosureFromRss(metadataRss)).toThrow(/Local network/i);
  });

  it("blocks Podcast RSS HTTP redirects targeting IPv4-mapped loopback or metadata endpoints", async () => {
    const root = await mkdtemp(join(tmpdir(), "hotclip-rss-redirect-ssrf-"));
    try {
      const fetchImpl: typeof fetch = async () =>
        new Response(null, {
          status: 302,
          headers: { location: "http://[::ffff:127.0.0.1]/internal.mp3" },
        });
      await expect(
        importMediaFromUrl("https://example.com/feed.rss", {
          toolsDir: join(root, "tools"),
          destDir: join(root, "media"),
          fetchImpl,
        })
      ).rejects.toThrow(/Local network/i);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("blocks SSRF targets and unsafe redirects inside Atlas downloadMedia()", async () => {
    const root = await mkdtemp(join(tmpdir(), "hotclip-atlas-ssrf-"));
    const fetchSpy = vi.fn(async () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://[::ffff:169.254.169.254]/latest/meta-data/" },
      })
    );
    vi.stubGlobal("fetch", fetchSpy);
    try {
      await expect(downloadMedia("http://[::ffff:127.0.0.1]/cover.jpg", join(root, "a.jpg"))).rejects.toThrow(
        /Local network/i
      );
      expect(fetchSpy).not.toHaveBeenCalled();

      await expect(downloadMedia("https://cdn.example.com/cover.jpg", join(root, "b.jpg"))).rejects.toThrow(
        /Local network/i
      );
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      await rm(root, { recursive: true, force: true });
    }
  });
});
