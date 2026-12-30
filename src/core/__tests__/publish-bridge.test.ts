import { describe, it, expect } from "vitest";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import {
  buildPostizPostPayload,
  buildWebhookPublishPayload,
  fetchPostizAnalytics,
  mapPostizAnalyticsToPerformanceEntries,
  publishClip,
  publishToPostiz,
  publishToWebhookBridge,
  pushDraftViaBridge,
  syncPostizAnalyticsToMemory,
  testPublishBridgeConnection,
  validateBridgeUrl,
  validatePublishRequest,
  type PublishFetchFn,
} from "../publish-bridge";
import { readPublishBridgeConfig, writePublishBridgeConfig } from "../app-settings";
import { loadPerformanceMemory } from "../performance-memory";

function mockFetch(
  handler: (url: string, init?: RequestInit) => { ok?: boolean; status?: number; body?: unknown }
): { fn: PublishFetchFn; calls: Array<{ url: string; init?: RequestInit }> } {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn: PublishFetchFn = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    const res = handler(url, init);
    const bodyStr = typeof res.body === "string" ? res.body : JSON.stringify(res.body ?? {});
    return {
      ok: res.ok ?? true,
      status: res.status ?? 200,
      text: async () => bodyStr,
    };
  };
  return { fn, calls };
}

describe("publish-bridge URL & payload validation and draft-by-default compliance", () => {
  it("enforces draft: true strictly by default unless explicitly opted out", () => {
    const def = validatePublishRequest({
      platform: "tiktok",
      title: "Local AI Editing",
      videoPath: "/out/01.mp4",
    });
    expect(def.draft).toBe(true);

    const live = validatePublishRequest({
      platform: "youtube",
      title: "Local AI Editing",
      videoPath: "/out/01.mp4",
      draft: false,
    });
    expect(live.draft).toBe(false);
  });

  it("rejects unsafe URLs, embedded credentials, bad platforms, missing media, and bad scheduleAt", () => {
    expect(() => validateBridgeUrl("file:///etc/passwd")).toThrow(/http/);
    expect(() => validateBridgeUrl("javascript:alert(1)")).toThrow(/http/);
    expect(() => validateBridgeUrl("https://user:secret@api.postiz.com")).toThrow(/credentials/);
    expect(() => validateBridgeUrl("")).toThrow(/required/);

    expect(() =>
      validatePublishRequest({ platform: "myspace", title: "Hi", videoPath: "/a.mp4" })
    ).toThrow(/Unsupported publish platform/);
    expect(() =>
      validatePublishRequest({ platform: "tiktok", title: "   ", videoPath: "/a.mp4" })
    ).toThrow(/title/);
    expect(() =>
      validatePublishRequest({ platform: "tiktok", title: "Hi" })
    ).toThrow(/videoPath or mediaUrl/);
    expect(() =>
      validatePublishRequest({ platform: "tiktok", title: "Hi", videoPath: "/a.mp4", scheduleAt: "not-a-date" })
    ).toThrow(/scheduleAt/);
  });
});

describe("Postiz REST API adapter & analytics loop", () => {
  it("builds draft Postiz payloads by default and posts to /public/v1/posts with API key", async () => {
    const payload = buildPostizPostPayload(
      {
        platform: "tiktok",
        title: "Why Local AI Wins",
        description: "Zero upload wait time.",
        hashtags: ["ai", "#videoediting"],
        videoPath: "/out/01.mp4",
        contentId: "hc-001",
      },
      "integ-tiktok-1"
    );
    expect(payload.type).toBe("draft");
    expect((payload.posts as Array<{ settings: Record<string, unknown> }>)[0].settings).toMatchObject({
      __type: "tiktok",
      privacy_level: "SELF_ONLY",
      content_posting_method: "UPLOAD",
    });

    const { fn, calls } = mockFetch(() => ({
      status: 201,
      body: [{ postId: "pst_123", releaseURL: "https://postiz.local/posts/pst_123" }],
    }));

    const result = await publishToPostiz(
      {
        kind: "postiz",
        baseUrl: "https://api.postiz.com/",
        apiKey: "pk_test_123",
        defaultIntegrationId: "integ-tiktok-1",
      },
      {
        platform: "tiktok",
        title: "Why Local AI Wins",
        videoPath: "/out/01.mp4",
        contentId: "hc-001",
      },
      fn
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.postiz.com/public/v1/posts");
    expect((calls[0].init?.headers as Record<string, string> | undefined)?.authorization).toBe("pk_test_123");
    expect(result).toMatchObject({
      ok: true,
      adapter: "postiz",
      platform: "tiktok",
      draft: true,
      status: "draft",
      remoteId: "pst_123",
      remoteUrl: "https://postiz.local/posts/pst_123",
      contentId: "hc-001",
    });
  });

  it("supports explicit scheduled publishing when draft: false and scheduleAt are given", async () => {
    const { fn, calls } = mockFetch(() => ({ body: { id: "pst_sched" } }));
    const res = await publishClip(
      {
        kind: "postiz",
        baseUrl: "http://127.0.0.1:5000",
        apiKey: "pk_local",
        defaultIntegrationId: "integ-yt",
      },
      {
        platform: "youtube",
        title: "Shorts Launch",
        mediaUrl: "https://cdn.example.com/clip.mp4",
        draft: false,
        scheduleAt: "2026-12-25T15:00:00Z",
      },
      fn
    );
    expect(res.draft).toBe(false);
    expect(res.status).toBe("scheduled");
    const sent = JSON.parse(String(calls[0].init?.body)) as { type: string; date: string };
    expect(sent.type).toBe("schedule");
    expect(sent.date).toBe("2026-12-25T15:00:00.000Z");
  });

  it("maps Postiz analytics cleanly into PerformanceEntry[] and syncs into performance-memory", async () => {
    const mapped = mapPostizAnalyticsToPerformanceEntries(
      {
        posts: [
          {
            postId: "pst_1",
            contentId: "hc-001",
            title: "Why Local AI Wins",
            hook: "Zero upload wait",
            integration: { providerIdentifier: "tiktok" },
            stats: { views: "12.5k", likes: 980, comments: 64, shares: 140, saves: 310 },
            publishDate: "2026-12-18T10:00:00Z",
          },
          {
            // Zero views entry should be filtered out cleanly
            postId: "pst_empty",
            title: "Draft only",
            stats: { views: 0 },
          },
        ],
      },
      "postiz",
      "2026-12-18T12:00:00.000Z"
    );

    expect(mapped).toHaveLength(1);
    expect(mapped[0]).toMatchObject({
      id: "pst_1",
      contentId: "hc-001",
      title: "Why Local AI Wins",
      hook: "Zero upload wait",
      platform: "tiktok",
      views: 12500,
      likes: 980,
      comments: 64,
      shares: 140,
      saves: 310,
      importedAt: "2026-12-18T12:00:00.000Z",
    });

    const { fn } = mockFetch(() => ({
      body: {
        data: [
          {
            id: "pst_2",
            title: "Podcast Hook #2",
            platform: "reels",
            metrics: { plays: 42000, likes: 3100, comments: 95, shares: 410, saves: 820 },
          },
        ],
      },
    }));

    const fetched = await fetchPostizAnalytics(
      { kind: "postiz", baseUrl: "https://api.postiz.com", apiKey: "pk_key", defaultIntegrationId: "integ-1" },
      { days: 14 },
      fn
    );
    expect(fetched).toHaveLength(1);
    expect(fetched[0].views).toBe(42000);

    const dir = await mkdtemp(join(tmpdir(), "hotclip-postiz-sync-"));
    try {
      const synced = await syncPostizAnalyticsToMemory(
        dir,
        { kind: "postiz", baseUrl: "https://api.postiz.com", apiKey: "pk_key" },
        { postId: "pst_2" },
        fn
      );
      expect(synced.fetched).toBe(1);
      expect(synced.total).toBe(1);
      const persisted = await loadPerformanceMemory(dir);
      expect(persisted).toHaveLength(1);
      expect(persisted[0].title).toBe("Podcast Hook #2");
      expect(persisted[0].platform).toBe("reels");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Generic Webhook & social-auto-upload local bridge", () => {
  it("formats social-auto-upload payload for Douyin/Xiaohongshu/Channels/Bilibili with draft: true default", async () => {
    const payload = buildWebhookPublishPayload(
      {
        platform: "douyin",
        title: "本地切片提速 5 倍",
        description: "不上传云端也能剪爆款",
        hashtags: ["#AI剪辑", "短视频"],
        videoPath: "/out/01-douyin.mp4",
        coverPath: "/out/01-douyin.jpg",
        aigcLabel: true,
        contentId: "hc-dy-01",
      },
      "social-auto-upload"
    );
    expect(payload).toMatchObject({
      source: "hotclip",
      platform: "douyin",
      draft: true,
      publish_mode: "draft",
      file_path: "/out/01-douyin.mp4",
      thumbnail_path: "/out/01-douyin.jpg",
      tags: ["AI剪辑", "短视频"],
      hashtags: ["#AI剪辑", "#短视频"],
      aigc_disclosure: true,
      content_id: "hc-dy-01",
    });

    const { fn, calls } = mockFetch(() => ({
      status: 200,
      body: { jobId: "sau_889", status: "draft" },
    }));

    const result = await publishToWebhookBridge(
      {
        kind: "social-auto-upload",
        endpointUrl: "http://127.0.0.1:5409/api/upload",
        token: "local-secret",
      },
      {
        platform: "xiaohongshu",
        title: "干货清单",
        videoPath: "/out/02-xhs.mp4",
      },
      fn
    );

    expect(calls).toHaveLength(1);
    expect((calls[0].init?.headers as Record<string, string> | undefined)?.["x-hotclip-token"]).toBe("local-secret");
    expect((calls[0].init?.headers as Record<string, string> | undefined)?.authorization).toBe("Bearer local-secret");
    expect(result).toMatchObject({
      ok: true,
      adapter: "social-auto-upload",
      platform: "xiaohongshu",
      draft: true,
      status: "draft",
      remoteId: "sau_889",
    });
  });

  it("surfaces HTTP failures clearly without swallowing errors", async () => {
    const { fn } = mockFetch(() => ({ ok: false, status: 502, body: "bridge offline" }));
    await expect(
      publishToWebhookBridge(
        { kind: "webhook", endpointUrl: "http://127.0.0.1:9000/hook" },
        { platform: "bilibili", title: "Test", videoPath: "/tmp/a.mp4" },
        fn
      )
    ).rejects.toThrow(/502.*bridge offline/);
  });
});

describe("Desktop IPC bridge helpers: strict draft:true lock, connection test & settings persistence", () => {
  it("forces draft: true even if a caller attempts to pass draft: false at runtime", async () => {
    const { fn, calls } = mockFetch(() => ({ status: 200, body: { id: "bili_draft_01" } }));
    const res = await pushDraftViaBridge(
      {
        enabled: true,
        kind: "webhook",
        url: "http://127.0.0.1:5409/api/upload",
        apiKey: "tok_abc",
        platform: "bilibili",
      },
      {
        title: "B站高能切片",
        videoPath: "/out/01.mp4",
        // 模拟运行时恶意/误传 draft: false,主进程封装必须强制覆写为 draft: true
        ...({ draft: false } as unknown as { draft: true }),
      },
      fn
    );

    expect(res.draft).toBe(true);
    expect(res.platform).toBe("bilibili");
    expect(res.remoteId).toBe("bili_draft_01");
    const sent = JSON.parse(String(calls[0].init?.body)) as { draft: boolean; status: string };
    expect(sent.draft).toBe(true);
    expect(sent.status).toBe("draft");
  });

  it("tests Webhook (accepts 200 and 405 HEAD) and Postiz (GET /public/v1/posts) read-only without mutating", async () => {
    const { fn: head405, calls: headCalls } = mockFetch(() => ({ ok: false, status: 405, body: "Method Not Allowed" }));
    const webhookRes = await testPublishBridgeConnection(
      { enabled: true, kind: "webhook", url: "http://127.0.0.1:5409/api/upload", apiKey: "sec", platform: "douyin" },
      head405
    );
    expect(webhookRes.ok).toBe(true);
    expect(headCalls[0].init?.method).toBe("HEAD");

    const { fn: postiz401 } = mockFetch(() => ({ ok: false, status: 401, body: "Unauthorized" }));
    const authFail = await testPublishBridgeConnection(
      { enabled: true, kind: "postiz", url: "https://api.postiz.com", apiKey: "bad_key", platform: "youtube" },
      postiz401
    );
    expect(authFail.ok).toBe(false);
    expect(authFail.status).toBe(401);

    const invalidUrl = await testPublishBridgeConnection({
      enabled: true,
      kind: "webhook",
      url: "file:///etc/passwd",
      apiKey: "",
      platform: "tiktok",
    });
    expect(invalidUrl.ok).toBe(false);
  });

  it("persists PublishBridgeConfig cleanly in app settings without losing other fields", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hotclip-bridge-settings-"));
    try {
      const saved = writePublishBridgeConfig(dir, {
        enabled: true,
        kind: "social-auto-upload",
        url: "http://127.0.0.1:5409/api/upload",
        apiKey: "tok_secret",
        platform: "bilibili",
      });
      expect(saved.enabled).toBe(true);
      expect(readPublishBridgeConfig(dir)).toEqual(saved);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
