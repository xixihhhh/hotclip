import { describe, expect, it, vi } from "vitest";
import {
  buildListwiseRerankPrompt,
  calibrateListwiseScores,
  LISTWISE_RERANK_MAX_CANDIDATES,
  parseListwiseRerankResponse,
  rerankCandidatesListwise,
  shouldUseListwiseRerank,
  type RerankChatFn,
} from "../highlight/gate";
import type { HighlightCandidate, LlmConfig } from "../../shared/api-types";

function makeCandidate(id: number, over: Partial<HighlightCandidate> = {}): HighlightCandidate {
  return {
    id,
    startSec: id * 30,
    endSec: id * 30 + 20,
    text: `Candidate ${id} complete punchline and setup.`,
    title: `Clip #${id}`,
    hook: `Wait until you hear point #${id}`,
    score: 84, // clumped compact-model score
    reason: "solid moment",
    boundary: "exact",
    keywords: [`point-${id}`],
    recommended: true,
    reviewNote: "",
    ...over,
  };
}

const OLLAMA_QWEN_8B: LlmConfig = {
  baseUrl: "http://127.0.0.1:11434/v1",
  apiKey: "ollama",
  model: "qwen3:8b",
};

const CLOUD_FRONTIER: LlmConfig = {
  baseUrl: "https://api.openai.com/v1",
  apiKey: "sk-test",
  model: "gpt-5.6-luna",
};

describe("shouldUseListwiseRerank", () => {
  it("auto-triggers for compact local models (7B-14B / gemma4 / llama3:8b / qwen3:8b)", () => {
    for (const model of [
      "qwen3:8b",
      "qwen3.5:4b",
      "qwen2.5:7b",
      "gemma4",
      "gemma4:latest",
      "gemma4:e4b",
      "gemma2:9b",
      "llama3:8b",
      "llama3.1:8b-instruct",
      "llama3.2:3b",
      "mistral:7b",
      "deepseek-r1:8b",
      "phi4:14b",
    ]) {
      expect(shouldUseListwiseRerank(model), model).toBe(true);
    }
  });

  it("stays off by default for frontier cloud models and >=15B local models", () => {
    for (const model of [
      "gpt-5.6-luna",
      "gpt-5",
      "claude-sonnet-4-5",
      "deepseek-v4-flash",
      "deepseek/deepseek-v4-flash",
      "deepseek-ai/DeepSeek-V4-Flash",
      "deepseek-reasoner",
      "qwen/qwen3.5-flash",
      "qwen-plus",
      "qwen-max",
      "glm-4.7",
      "kimi-k2.5",
      "qwen3:32b",
      "llama3.1:70b",
      "gemma4:31b",
      "gemini-2.5-pro",
      "",
    ]) {
      expect(shouldUseListwiseRerank(model), model).toBe(false);
    }
  });

  it("respects explicit enabled opt-in/opt-out and candidateCount < 2 guard", () => {
    expect(shouldUseListwiseRerank("gpt-5.6-luna", { enabled: true, candidateCount: 4 })).toBe(true);
    expect(shouldUseListwiseRerank("qwen3:8b", { enabled: false, candidateCount: 4 })).toBe(false);
    expect(shouldUseListwiseRerank("qwen3:8b", { enabled: true, candidateCount: 1 })).toBe(false);
  });
});

describe("parseListwiseRerankResponse", () => {
  const validIds = new Set([1, 2, 3, 4]);

  it("parses think-wrapped fenced JSON, strips hallucinated/duplicate IDs, and keeps valid matches/notes", () => {
    const raw = `<think>Comparing 3 vs 1...</think>
\`\`\`json
{
  "rankedIds": [3, 999, 1, 3, "4", 2],
  "matches": [
    {"winner": 3, "loser": 1, "reason": "much sharper opening hook"},
    {"winner": 3, "loser": 3, "reason": "self-match ignored"},
    {"winner": 99, "loser": 2, "reason": "hallucinated ignored"}
  ],
  "notes": {"3": "Strongest scroll-stopper", "999": "ignored"}
}
\`\`\``;
    const res = parseListwiseRerankResponse(raw, validIds);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.rankedIds).toEqual([3, 1, 4, 2]);
    expect(res.data.matches).toEqual([{ winner: 3, loser: 1, reason: "much sharper opening hook" }]);
    expect(res.data.notes).toEqual({ 3: "Strongest scroll-stopper" });
  });

  it("derives Copeland tournament ranking from pairwise matches when rankedIds is omitted", () => {
    const raw = JSON.stringify({
      matches: [
        { winner: 4, loser: 1 },
        { winner: 4, loser: 2 },
        { winner: 2, loser: 1 },
      ],
    });
    const res = parseListwiseRerankResponse(raw, validIds);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.rankedIds).toEqual([4, 2, 1]);
  });

  it("rejects malformed JSON and schemas with fewer than 2 valid IDs", () => {
    expect(parseListwiseRerankResponse("not json at all", validIds)).toEqual({
      ok: false,
      reason: "invalid-json",
    });
    expect(parseListwiseRerankResponse(JSON.stringify({ rankedIds: [999, 1] }), validIds)).toEqual({
      ok: false,
      reason: "invalid-schema",
    });
    expect(parseListwiseRerankResponse("[]", validIds)).toEqual({
      ok: false,
      reason: "invalid-schema",
    });
  });
});

describe("rerankCandidatesListwise", () => {
  it("incurs zero extra LLM calls when disabled or using a frontier model", async () => {
    const chat = vi.fn<RerankChatFn>(async () => "{}");
    const list = [makeCandidate(1, { score: 85 }), makeCandidate(2, { score: 84 })];

    const res = await rerankCandidatesListwise(list, { llm: CLOUD_FRONTIER, chat });
    expect(res.applied).toBe(false);
    expect(res.fallbackReason).toBe("disabled");
    expect(res.candidates).toBe(list);
    expect(chat).not.toHaveBeenCalled();

    const optOut = await rerankCandidatesListwise(list, { llm: OLLAMA_QWEN_8B, chat, enabled: false });
    expect(optOut.applied).toBe(false);
    expect(chat).not.toHaveBeenCalled();
  });

  it("reranks clumped compact-model candidates and spreads calibrated scores monotonically", async () => {
    const clumped = [
      makeCandidate(1, { score: 85 }),
      makeCandidate(2, { score: 84 }),
      makeCandidate(3, { score: 84 }),
      makeCandidate(4, { score: 83, reviewNote: "keep existing note" }),
      makeCandidate(5, { score: 82 }),
    ];
    const chat = vi.fn<RerankChatFn>(async () =>
      JSON.stringify({
        rankedIds: [4, 2, 5, 1, 3],
        matches: [{ winner: 4, loser: 2, reason: "stronger payoff" }],
        notes: {
          "4": "should not overwrite existing reviewNote",
          "2": "crisp contrarian hook",
        },
      })
    );

    const res = await rerankCandidatesListwise(clumped, { llm: OLLAMA_QWEN_8B, chat, zh: false });
    expect(chat).toHaveBeenCalledTimes(1);
    expect(res.applied).toBe(true);
    expect(res.shortlistedCount).toBe(5);
    expect(res.rankedIds).toEqual([4, 2, 5, 1, 3]);
    expect(res.candidates.map((c) => c.id)).toEqual([4, 2, 5, 1, 3]);

    // Scores are de-clumped and strictly descending
    const scores = res.candidates.map((c) => c.score);
    expect(scores[0]).toBe(97);
    expect(scores[scores.length - 1]).toBe(81);
    for (let i = 1; i < scores.length; i++) {
      expect(scores[i]).toBeLessThan(scores[i - 1]);
    }
    // Existing reviewNote is preserved; empty reviewNote receives reranker note
    expect(res.candidates[0].reviewNote).toBe("keep existing note");
    expect(res.candidates[1].reviewNote).toBe("crisp contrarian hook");
  });

  it("completes partial LLM rankings deterministically without dropping omitted candidates", async () => {
    const candidates = [
      makeCandidate(1, { score: 86 }),
      makeCandidate(2, { score: 85 }),
      makeCandidate(3, { score: 84 }),
      makeCandidate(4, { score: 83 }),
    ];
    const chat = vi.fn<RerankChatFn>(async () =>
      JSON.stringify({ rankedIds: [3, 1] }) // omitted 2 and 4
    );

    const res = await rerankCandidatesListwise(candidates, { llm: OLLAMA_QWEN_8B, chat });
    expect(res.applied).toBe(true);
    expect(res.rankedIds).toEqual([3, 1, 2, 4]);
    expect(res.candidates.map((c) => c.id)).toEqual([3, 1, 2, 4]);
  });

  it("shortlists at most 12 candidates and keeps un-shortlisted tail below shortlist scores", async () => {
    const fifteen = Array.from({ length: 15 }, (_, idx) =>
      makeCandidate(idx + 1, { score: 90 - idx })
    );
    let capturedPrompt = "";
    const chat = vi.fn<RerankChatFn>(async (_llm, _sys, user) => {
      capturedPrompt = user;
      // Reverse the 12 shortlisted IDs
      return JSON.stringify({ rankedIds: Array.from({ length: 12 }, (_, i) => 12 - i) });
    });

    const res = await rerankCandidatesListwise(fifteen, { llm: OLLAMA_QWEN_8B, chat });
    expect(res.applied).toBe(true);
    expect(res.shortlistedCount).toBe(LISTWISE_RERANK_MAX_CANDIDATES);
    expect(capturedPrompt).not.toContain("[13]");
    expect(capturedPrompt).toContain("/no_think");
    expect(res.candidates).toHaveLength(15);
    expect(res.candidates[0].id).toBe(12);
    // Tail items (13, 14, 15) stay strictly below lowest shortlisted item
    const lowestShort = Math.min(...res.candidates.slice(0, 12).map((c) => c.score));
    for (const tail of res.candidates.slice(12)) {
      expect(tail.score).toBeLessThan(lowestShort);
    }
  });

  it("keeps non-recommended candidates calibrated strictly below recommended ones", () => {
    const mixed = [
      makeCandidate(1, { score: 84, recommended: true }),
      makeCandidate(2, { score: 84, recommended: false }),
      makeCandidate(3, { score: 84, recommended: true }),
      makeCandidate(4, { score: 84, recommended: false }),
    ];
    const calibrated = calibrateListwiseScores(mixed, [2, 3, 1, 4]);
    const rec = calibrated.filter((c) => c.recommended);
    const rej = calibrated.filter((c) => !c.recommended);
    expect(rec.map((c) => c.id)).toEqual([3, 1]);
    expect(rej.map((c) => c.id)).toEqual([2, 4]);
    expect(Math.min(...rec.map((c) => c.score))).toBeGreaterThan(Math.max(...rej.map((c) => c.score)));
  });

  it("falls back gracefully on invalid JSON, invalid schema, or LLM errors, and rethrows aborts", async () => {
    const list = [makeCandidate(1, { score: 85 }), makeCandidate(2, { score: 83 })];

    const badJson = await rerankCandidatesListwise(list, {
      llm: OLLAMA_QWEN_8B,
      chat: async () => "sorry I cannot rank these right now",
    });
    expect(badJson.applied).toBe(false);
    expect(badJson.fallbackReason).toBe("invalid-json");
    expect(badJson.candidates).toBe(list);

    const badSchema = await rerankCandidatesListwise(list, {
      llm: OLLAMA_QWEN_8B,
      chat: async () => JSON.stringify({ rankedIds: [999] }),
    });
    expect(badSchema.applied).toBe(false);
    expect(badSchema.fallbackReason).toBe("invalid-schema");
    expect(badSchema.candidates).toBe(list);

    const llmErr = await rerankCandidatesListwise(list, {
      llm: OLLAMA_QWEN_8B,
      chat: async () => {
        throw new Error("ECONNREFUSED");
      },
    });
    expect(llmErr.applied).toBe(false);
    expect(llmErr.fallbackReason).toBe("llm-error");
    expect(llmErr.candidates).toBe(list);

    const controller = new AbortController();
    controller.abort();
    await expect(
      rerankCandidatesListwise(list, {
        llm: OLLAMA_QWEN_8B,
        signal: controller.signal,
        chat: async () => {
          throw new DOMException("Aborted", "AbortError");
        },
      })
    ).rejects.toThrow(/Aborted/);
  });

  it("builds bilingual zh and en prompts cleanly", () => {
    const list = [makeCandidate(1), makeCandidate(2)];
    const zhPrompt = buildListwiseRerankPrompt(list, true, "gemma4");
    expect(zhPrompt.system).toContain("Head-to-Head");
    expect(zhPrompt.user).not.toContain("/no_think");

    const enPrompt = buildListwiseRerankPrompt(list, false, "qwen3:8b");
    expect(enPrompt.system).toContain("head-to-head");
    expect(enPrompt.user).toContain("/no_think");
  });
});
