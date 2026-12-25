import { describe, expect, it } from "vitest";
import { execFileSync } from "child_process";
import { resolve } from "path";

describe("release & plugin ecosystem sync", () => {
  it("passes tools/check-release-sync.mjs across package.json, MCP, plugins, and docs", () => {
    const script = resolve(__dirname, "../../../tools/check-release-sync.mjs");
    const out = execFileSync(process.execPath, [script], { encoding: "utf8" });
    expect(out).toContain("[check-release-sync] OK");
  });
});
