import { afterEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join, resolve } from "path";
import {
  applyCreatorProfileBoost,
  buildCreatorProfilePromptHint,
  computeCreatorProfileBoost,
  CREATOR_PROFILE_MAX_BOOST,
  CREATOR_PROFILE_MAX_PROMPT_CHARS,
  creatorProfilePath,
  deleteCreatorProfile,
  listCreatorProfiles,
  loadCreatorProfile,
  mergeCreatorProfile,
  mergeCreatorProfileKeywords,
  normalizeCreatorProfile,
  saveCreatorProfile,
  type CreatorProfile,
} from "../creator-profile";
import { highlightSystemPrompt } from "../highlight/prompt";
import type { HighlightCandidate } from "../../shared/api-types";

let tempDir: string | undefined;

afterEach(async () => {
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
    tempDir = undefined;
  }
});

async function makeTempDir(): Promise<string> {
  tempDir = await mkdtemp(join(tmpdir(), "hotclip-creator-profile-"));
  return tempDir;
}

function makeCandidate(over: Partial<HighlightCandidate> = {}): HighlightCandidate {
  return {
    id: 1,
    startSec: 10,
    endSec: 30,
    text: "Baseline ordinary segment without channel hooks.",
    title: "Ordinary clip",
    hook: "Hello everyone today we chat.",
    score: 80,
    reason: "solid clip",
    boundary: "exact",
    keywords: [],
    recommended: true,
    reviewNote: "",
    ...over,
  };
}

describe("CreatorProfile normalization, merging, and safe disk persistence", () => {
  it("normalizes, deduplicates entities/aliases/phrases, and merges patches cleanly", () => {
    const first = normalizeCreatorProfile({
      channelId: "UC_BUILDER_01",
      channelName: "Builder Uncut",
      entities: [
        { name: "Maya Chen", role: "co-host", aliases: ["Maya", "maya"] },
        { name: "maya chen", aliases: ["MC"] },
        "HotClip",
      ],
      catchphrases: ["ship it live", "SHIP IT LIVE", "  clip that!  "],
      seriesThemes: ["Founder Postmortem", "Live Teardown"],
      preferredHookStyles: ["contrarian-claim", "number-payoff"],
    });
    expect(first).not.toBeNull();
    expect(first!.entities).toEqual([
      { name: "Maya Chen", role: "co-host", aliases: ["Maya", "MC"] },
      { name: "HotClip" },
    ]);
    expect(first!.catchphrases).toEqual(["ship it live", "clip that!"]);

    const merged = mergeCreatorProfile(first, {
      channelId: "UC_BUILDER_01",
      entities: [{ name: "Sam", role: "guest" }],
      catchphrases: ["zero markup"],
      seriesThemes: ["Live Teardown", "Revenue Breakdown"],
    });
    expect(merged.entities.map((e) => e.name)).toEqual(["Maya Chen", "HotClip", "Sam"]);
    expect(merged.catchphrases).toEqual(["ship it live", "clip that!", "zero markup"]);
    expect(merged.seriesThemes).toEqual(["Founder Postmortem", "Live Teardown", "Revenue Breakdown"]);
  });

  it("saves, loads, lists, deletes profiles safely and prevents path traversal", async () => {
    const dir = await makeTempDir();
    const evilId = "../../etc/passwd";
    const safePath = creatorProfilePath(dir, evilId);
    expect(safePath.startsWith(resolve(dir, "creator-profiles"))).toBe(true);

    const savedA = await saveCreatorProfile(dir, {
      channelId: "@builder_uncut",
      channelName: "Builder Uncut",
      entities: [{ name: "Maya", role: "host" }],
      catchphrases: ["ship it live"],
      seriesThemes: ["Launch Postmortem"],
      preferredHookStyles: ["contrarian-claim"],
      updatedAt: "2026-01-10T00:00:00.000Z",
    });
    const savedB = await saveCreatorProfile(dir, {
      channelId: evilId,
      channelName: "Weird ID Channel",
      catchphrases: ["test phrase"],
      updatedAt: "2026-01-12T00:00:00.000Z",
    });

    expect(await loadCreatorProfile(dir, "@builder_uncut")).toEqual(savedA);
    expect(await loadCreatorProfile(dir, evilId)).toEqual(savedB);
    expect(await loadCreatorProfile(dir, "non-existent")).toBeNull();

    // Corrupt file on disk is skipped cleanly when listing
    await mkdir(join(dir, "creator-profiles"), { recursive: true });
    await writeFile(join(dir, "creator-profiles", "corrupt.json"), "{ not valid json", "utf8");
    const listed = await listCreatorProfiles(dir);
    expect(listed.map((p) => p.channelId)).toEqual([evilId, "@builder_uncut"]);

    expect(await deleteCreatorProfile(dir, evilId)).toBe(true);
    expect(await loadCreatorProfile(dir, evilId)).toBeNull();
    expect(await deleteCreatorProfile(dir, evilId)).toBe(false);
  });
});

describe("buildCreatorProfilePromptHint", () => {
  const profile: CreatorProfile = {
    version: 1,
    channelId: "UC_01",
    channelName: "Indie Foundry",
    entities: [{ name: "Maya", role: "host", aliases: ["M"] }, { name: "Alex", role: "guest" }],
    catchphrases: ["ship it live", "receipts or it didn't happen"],
    seriesThemes: ["Founder Postmortem", "Pricing Teardown"],
    preferredHookStyles: ["contrarian-claim", "number-payoff"],
    notes: "Fast-paced audience; hates slow intros.",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  it("renders concise bilingual advisory prompt hints and returns empty string for empty profiles", () => {
    expect(buildCreatorProfilePromptHint(null, false)).toBe("");
    const empty: CreatorProfile = {
      version: 1,
      channelId: "empty",
      channelName: "Empty",
      entities: [],
      catchphrases: [],
      seriesThemes: [],
      preferredHookStyles: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    expect(buildCreatorProfilePromptHint(empty, true)).toBe("");

    const en = buildCreatorProfilePromptHint(profile, false);
    expect(en).toContain("Indie Foundry");
    expect(en).toContain("Maya(host, aka M)");
    expect(en).toContain("ship it live");
    expect(en).toContain("Founder Postmortem");
    expect(en).toContain("contrarian-claim");
    expect(en.length).toBeLessThanOrEqual(CREATOR_PROFILE_MAX_PROMPT_CHARS);

    const zh = buildCreatorProfilePromptHint(profile, true);
    expect(zh).toContain("频道知识画像");
    expect(zh).toContain("Indie Foundry");
    expect(zh.length).toBeLessThanOrEqual(CREATOR_PROFILE_MAX_PROMPT_CHARS);
  });

  it("caps oversized profiles strictly to CREATOR_PROFILE_MAX_PROMPT_CHARS", () => {
    const huge: CreatorProfile = {
      ...profile,
      entities: Array.from({ length: 20 }, (_, i) => ({
        name: `LongRecurringGuestName_${i}_EpisodeRegular`,
        role: "co-host",
        aliases: [`AliasOne_${i}`, `AliasTwo_${i}`],
      })),
      catchphrases: Array.from({ length: 15 }, (_, i) => `Very signature inside joke catchphrase number ${i}`),
      seriesThemes: Array.from({ length: 10 }, (_, i) => `Deep dive recurring series theme ${i}`),
      notes: "X".repeat(250),
    };
    const prompt = buildCreatorProfilePromptHint(huge, false);
    expect(prompt.length).toBeLessThanOrEqual(CREATOR_PROFILE_MAX_PROMPT_CHARS);
  });
});

describe("computeCreatorProfileBoost & applyCreatorProfileBoost", () => {
  const profile: CreatorProfile = {
    version: 1,
    channelId: "UC_01",
    channelName: "Indie Foundry",
    entities: [
      { name: "Maya", aliases: ["M-Dog"] },
      { name: "AI" },
      { name: "Stripe" },
      { name: "Alex" },
    ],
    catchphrases: ["ship it live", "pull the receipts", "zero fluff"],
    seriesThemes: ["Founder Postmortem", "Pricing Teardown", "Retention Lab"],
    preferredHookStyles: ["contrarian-claim", "number-payoff"],
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  it("matches entity aliases, catchphrases, themes, and hook styles without false ASCII substring hits", () => {
    // "wait" contains "ai" as a substring — must NOT match short entity "AI"
    const neutral = computeCreatorProfileBoost(
      makeCandidate({ text: "Please wait a second before leaving.", title: "Wait here", hook: "Wait a moment." }),
      profile
    );
    expect(neutral.matchedEntities).toEqual([]);
    expect(neutral.boost).toBe(0);

    // Alias + catchphrase + contrarian/numeric hook matches cleanly
    const hit = computeCreatorProfileBoost(
      makeCandidate({
        title: "Founder Postmortem with M-Dog",
        hook: "Actually 90% of teams fail because they never ship it live.",
        text: "M-Dog said we should ship it live and check our AI metrics.",
      }),
      profile
    );
    expect(hit.matchedEntities).toEqual(["Maya", "AI"]);
    expect(hit.matchedCatchphrases).toEqual(["ship it live"]);
    expect(hit.matchedThemes).toEqual(["Founder Postmortem"]);
    expect(hit.matchedHookStyles).toEqual(["contrarian-claim", "number-payoff"]);
    expect(hit.boost).toBeGreaterThan(0);
    expect(hit.boost).toBeLessThanOrEqual(CREATOR_PROFILE_MAX_BOOST);
  });

  it("strictly caps total boost at CREATOR_PROFILE_MAX_BOOST even when everything matches", () => {
    const everything = computeCreatorProfileBoost(
      makeCandidate({
        title: "Founder Postmortem Pricing Teardown Retention Lab",
        hook: "Actually 99% of people never ship it live or pull the receipts!",
        text: "Maya and Alex on Stripe and AI said zero fluff, ship it live, pull the receipts.",
      }),
      profile
    );
    expect(everything.boost).toBe(CREATOR_PROFILE_MAX_BOOST);
  });

  it("applies capped boost to text candidates, skips signal candidates, and clamps score at 99", () => {
    const out = applyCreatorProfileBoost(
      [
        makeCandidate({ id: 1, score: 96, text: "Maya said ship it live on Founder Postmortem!" }),
        makeCandidate({ id: 2, score: 80, boundary: "signal", text: "Maya said ship it live!" }),
        makeCandidate({ id: 3, score: 80, text: "Unrelated clip." }),
      ],
      profile,
      false
    );
    expect(out[0].score).toBe(99);
    expect(out[0].reason).toContain("channel profile boost +");
    expect(out[1].score).toBe(80); // signal candidate skipped
    expect(out[2].score).toBe(80); // no match
  });

  it("merges matched catchphrases and entities into export keywords without hallucinating absent terms", () => {
    const merged = mergeCreatorProfileKeywords(
      ["已有关键词"],
      "今天 Maya 现场聊 AI 指标，一定要 ship it live！",
      profile
    );
    expect(merged).toEqual(["已有关键词", "ship it live", "Maya", "AI"]);

    // 片段里没有出现任何档案词时保持原样,绝不幻觉注入
    const untouched = mergeCreatorProfileKeywords(["原词"], "Please wait a second.", profile);
    expect(untouched).toEqual(["原词"]);
  });

  it("injects CreatorProfile hint into highlightSystemPrompt when selected", () => {
    const transcript = {
      language: "zh",
      engine: "sensevoice-local",
      durationSec: 60,
      segments: [{ id: 1, startSec: 0, endSec: 5, text: "大家好欢迎回来", words: [] }],
    };
    const promptWithProfile = highlightSystemPrompt(
      transcript,
      "standard",
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      profile
    );
    expect(promptWithProfile).toContain("频道知识画像");
    expect(promptWithProfile).toContain("Indie Foundry");
    expect(promptWithProfile).toContain("ship it live");
  });
});
