#!/usr/bin/env node
/**
 * Release & Ecosystem Sync Verifier (`tools/check-release-sync.mjs`).
 *
 * Ensures version numbers, tarball URLs, plugin/marketplace schemas,
 * MCP registry metadata, landing pages, llms.txt, and community health files
 * stay 100% synchronized with root `package.json`.
 */
import { existsSync, readFileSync, readdirSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

const errors = [];
const checked = [];

function fail(msg) {
  errors.push(msg);
}

function readText(relPath) {
  const full = join(repoRoot, relPath);
  if (!existsSync(full)) {
    fail(`Missing required file: ${relPath}`);
    return null;
  }
  checked.push(relPath);
  return readFileSync(full, "utf8").replace(/\r\n/g, "\n");
}

function readJson(relPath) {
  const raw = readText(relPath);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch (err) {
    fail(`Invalid JSON in ${relPath}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

function assertVersion(relPath, actual, expected, field = "version") {
  if (actual !== expected) {
    fail(`${relPath}: expected ${field}="${expected}", got "${String(actual)}"`);
  }
}

function assertExists(relPath, context) {
  const full = join(repoRoot, relPath);
  if (!existsSync(full)) {
    fail(`${context}: referenced path does not exist on disk: ${relPath}`);
  }
}

export function runReleaseSyncCheck() {
  errors.length = 0;
  checked.length = 0;

  const rootPkg = readJson("package.json");
  if (!rootPkg || typeof rootPkg.version !== "string" || !/^\d+\.\d+\.\d+$/.test(rootPkg.version)) {
    fail(`package.json: invalid semver version "${String(rootPkg?.version)}"`);
    return { ok: false, version: "", checked: [...checked], errors: [...errors] };
  }
  const version = rootPkg.version;
  const expectedTarball = `https://github.com/xixihhhh/hotclip/releases/download/v${version}/hotclip-mcp-${version}.tgz`;

  // Keep agent-facing instructions and old release notes copyable before npm publication.
  const installSurfaces = [
    ...readdirSync(repoRoot).filter((name) => /^README.*\.md$/.test(name)),
    ...readdirSync(join(repoRoot, "docs/releases")).filter((name) => name.endsWith(".md")).map((name) => `docs/releases/${name}`),
    "install.md", "skills/hotclip/SKILL.md", "packages/hotclip-mcp/README.md",
    "packages/hotclip-mcp/bin/hotclip-mcp.mjs", "src/mcp/server.ts",
  ];
  for (const file of installSurfaces) {
    const text = readText(file);
    if (text && /(?:\bnpx\s+(?:(?:-y|--yes)\s+)?(?:--package[= ])?|["']-y["']\s*,\s*["'])hotclip-mcp\b/i.test(text)) {
      fail(`${file}: use the versioned GitHub Release tarball or link to install.md`);
    }
  }

  // 1. packages/hotclip-mcp
  const mcpPkg = readJson("packages/hotclip-mcp/package.json");
  if (mcpPkg) {
    assertVersion("packages/hotclip-mcp/package.json", mcpPkg.version, version);
    if (mcpPkg.bin?.hotclip !== "./dist/cli.cjs" || mcpPkg.bin?.["hotclip-mcp"] !== "./bin/hotclip-mcp.mjs") {
      fail("packages/hotclip-mcp/package.json: keep both the hotclip CLI and hotclip-mcp stdio entry points");
    }
    if (!mcpPkg.mcpName) fail("packages/hotclip-mcp/package.json: missing mcpName for MCP Registry ownership");
  }

  const mcpServerJson = readJson("packages/hotclip-mcp/server.json");
  if (mcpServerJson) {
    assertVersion("packages/hotclip-mcp/server.json", mcpServerJson.version, version);
    if (typeof mcpServerJson.name !== "string" || !mcpServerJson.name.includes("/")) {
      fail("packages/hotclip-mcp/server.json: invalid reverse-DNS server name");
    }
    if (mcpServerJson.$schema !== "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json" ||
        mcpServerJson.name !== mcpPkg?.mcpName || typeof mcpServerJson.description !== "string" ||
        !mcpServerJson.description.trim() || [...mcpServerJson.description].length > 100) {
      fail("packages/hotclip-mcp/server.json: check the Registry schema, name and 1–100 character description");
    }
    // GitHub Release tarballs are a manual install, not an npm registry listing.
    if (mcpServerJson.packages !== undefined || mcpServerJson.remotes !== undefined ||
        mcpServerJson.websiteUrl !== `https://github.com/xixihhhh/hotclip/blob/v${version}/install.md`) {
      fail("packages/hotclip-mcp/server.json: point to the versioned manual installation guide");
    }
  }

  const mcpBin = readText("packages/hotclip-mcp/bin/hotclip-mcp.mjs");
  if (mcpBin) {
    const m = mcpBin.match(/const VERSION = "([^"]+)"/);
    assertVersion("packages/hotclip-mcp/bin/hotclip-mcp.mjs", m?.[1], version, "VERSION");
  }

  const mcpBuild = readText("packages/hotclip-mcp/build.mjs");
  if (mcpBuild && !mcpBuild.includes(`v${version}`)) {
    fail(`packages/hotclip-mcp/build.mjs: banner missing v${version}`);
  }

  // 2. skills/hotclip/SKILL.md
  const skillMd = readText("skills/hotclip/SKILL.md");
  if (skillMd) {
    const fm = skillMd.match(/^---\n([\s\S]*?)\n---/);
    if (!fm) {
      fail("skills/hotclip/SKILL.md: missing YAML frontmatter");
    } else {
      const vm = fm[1].match(/^version:\s*([^\s]+)\s*$/m);
      assertVersion("skills/hotclip/SKILL.md", vm?.[1], version, "frontmatter.version");
    }
    if (!skillMd.includes(expectedTarball)) {
      fail(`skills/hotclip/SKILL.md: missing release tarball URL ${expectedTarball}`);
    }
  }

  // 3. Universal root plugin.json (with extensions["com.openai"])
  const rootPlugin = readJson("plugin.json");
  if (rootPlugin) {
    assertVersion("plugin.json", rootPlugin.version, version);
    if (!rootPlugin.extensions || !rootPlugin.extensions["com.openai"]) {
      fail('plugin.json: missing extensions["com.openai"]');
    }
    for (const s of rootPlugin.skills ?? []) assertExists(s, "plugin.json");
    const args = rootPlugin.mcpServers?.hotclip?.args ?? [];
    if (!args.includes(expectedTarball)) {
      fail(`plugin.json: mcpServers.hotclip.args must reference ${expectedTarball}`);
    }
  }

  // 4. .agents/plugins/marketplace.json (standard Codex format)
  const agentsMarket = readJson(".agents/plugins/marketplace.json");
  if (agentsMarket) {
    assertVersion(".agents/plugins/marketplace.json", agentsMarket.metadata?.version, version, "metadata.version");
    const p0 = Array.isArray(agentsMarket.plugins) ? agentsMarket.plugins[0] : null;
    if (!p0) {
      fail(".agents/plugins/marketplace.json: missing plugins[0]");
    } else {
      assertVersion(".agents/plugins/marketplace.json", p0.version, version, "plugins[0].version");
      if (!p0.source || typeof p0.source !== "object" || p0.source.source !== "local" || p0.source.path !== "./") {
        fail('.agents/plugins/marketplace.json: plugins[0].source must be { "source": "local", "path": "./" }');
      }
      if (!p0.policy || typeof p0.policy !== "object" || !p0.policy.installation) {
        fail(".agents/plugins/marketplace.json: plugins[0].policy is required");
      }
      for (const s of p0.skills ?? []) assertExists(s, ".agents/plugins/marketplace.json");
    }
  }

  // 5. .claude-plugin (marketplace.json + plugin.json)
  const claudeMarket = readJson(".claude-plugin/marketplace.json");
  if (claudeMarket) {
    assertVersion(".claude-plugin/marketplace.json", claudeMarket.metadata?.version, version, "metadata.version");
    assertVersion(".claude-plugin/marketplace.json", claudeMarket.plugins?.[0]?.version, version, "plugins[0].version");
  }
  const claudePlugin = readJson(".claude-plugin/plugin.json");
  if (claudePlugin) {
    assertVersion(".claude-plugin/plugin.json", claudePlugin.version, version);
    for (const s of claudePlugin.skills ?? []) assertExists(s, ".claude-plugin/plugin.json");
  }

  // 6. .codex-plugin/plugin.json
  const codexPlugin = readJson(".codex-plugin/plugin.json");
  if (codexPlugin) {
    assertVersion(".codex-plugin/plugin.json", codexPlugin.version, version);
    if (!codexPlugin.interface?.displayName) {
      fail(".codex-plugin/plugin.json: missing interface.displayName");
    }
    for (const s of codexPlugin.skills ?? []) assertExists(s, ".codex-plugin/plugin.json");
  }

  // 7. .cursor-plugin (plugin.json + marketplace.json)
  const cursorPlugin = readJson(".cursor-plugin/plugin.json");
  if (cursorPlugin) {
    assertVersion(".cursor-plugin/plugin.json", cursorPlugin.version, version);
    for (const s of cursorPlugin.skills ?? []) assertExists(s, ".cursor-plugin/plugin.json");
  }
  const cursorMarket = readJson(".cursor-plugin/marketplace.json");
  if (cursorMarket) {
    assertVersion(".cursor-plugin/marketplace.json", cursorMarket.metadata?.version, version, "metadata.version");
    assertVersion(".cursor-plugin/marketplace.json", cursorMarket.plugins?.[0]?.version, version, "plugins[0].version");
  }

  // 8. .clawhub/manifest.json
  const clawhub = readJson(".clawhub/manifest.json");
  if (clawhub) {
    assertVersion(".clawhub/manifest.json", clawhub.version, version);
    if (clawhub.schema_version !== "1.0") fail(".clawhub/manifest.json: schema_version must be '1.0'");
    if (!clawhub.mcp_servers?.hotclip) fail(".clawhub/manifest.json: missing mcp_servers.hotclip");
    for (const s of clawhub.skills ?? []) {
      if (s?.path) assertExists(s.path, ".clawhub/manifest.json");
    }
  }

  // 9. skills.sh.json & install.md
  const skillsSh = readJson("skills.sh.json");
  if (skillsSh) {
    assertVersion("skills.sh.json", skillsSh.version, version);
    if (skillsSh.install?.mcp && !skillsSh.install.mcp.includes(expectedTarball)) {
      fail(`skills.sh.json: install.mcp must reference ${expectedTarball}`);
    }
    for (const s of skillsSh.skills ?? []) {
      if (s?.path) assertExists(s.path, "skills.sh.json");
    }
  }

  const installMd = readText("install.md");
  if (installMd && !installMd.includes(expectedTarball)) {
    fail(`install.md: missing working release tarball URL ${expectedTarball}`);
  }

  // 10. Landing pages & docs/llms.txt
  for (const file of readdirSync(join(repoRoot, "docs"), { recursive: true })) {
    if (!file.endsWith(".html")) continue;
    const path = file.replaceAll("\\", "/");
    const head = readText(`docs/${path}`)?.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? "";
    const links = head.match(/<link\b[^>]*\brel=["']canonical["'][^>]*>/gi) ?? [];
    const expected = "https://xixihhhh.github.io/hotclip/" + path.replace(/(^|\/)index\.html$/, "$1");
    if (links.length !== 1 || links[0].match(/\bhref=["']([^"']+)["']/i)?.[1] !== expected) {
      fail(`docs/${path}: expected one canonical link to ${expected}`);
    }
  }

  for (const page of ["docs/index.html", "docs/en.html"]) {
    const html = readText(page);
    if (!html) continue;
    const sw = html.match(/"softwareVersion":\s*"([^"]+)"/);
    assertVersion(page, sw?.[1], version, "JSON-LD softwareVersion");
    const badge = html.match(/id="gh-version">v([^<]+)</);
    assertVersion(page, badge?.[1], version, "id=gh-version");
  }

  const llmsTxt = readText("docs/llms.txt");
  if (llmsTxt) {
    const lm = llmsTxt.match(/Current release:\s*v(\d+\.\d+\.\d+)/);
    assertVersion("docs/llms.txt", lm?.[1], version, "Current release");
  }

  // 11. README line-2 AI agent pointer & community health files
  for (const readme of ["README.md", "README.zh-CN.md"]) {
    const txt = readText(readme);
    if (!txt) continue;
    const secondLine = txt.split(/\r?\n/)[1] ?? "";
    if (!secondLine.includes("[install.md](install.md)")) {
      fail(`${readme}: line 2 must point AI agents to install.md (got: ${JSON.stringify(secondLine)})`);
    }
  }

  for (const requiredFile of [
    "SECURITY.md",
    "PRIVACY.md",
    "CODE_OF_CONDUCT.md",
    ".github/FUNDING.yml",
    ".github/AGENT_ISSUE.md",
    ".github/ISSUE_TEMPLATE/agent_report.yml",
  ]) {
    assertExists(requiredFile, "community health");
  }

  return { ok: errors.length === 0, version, checked: [...checked], errors: [...errors] };
}

// Run as CLI script when invoked directly
const isDirectRun =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const result = runReleaseSyncCheck();
  if (result.ok) {
    process.stdout.write(
      `[check-release-sync] OK — v${result.version} synced across ${result.checked.length} manifests & docs.\n`
    );
    process.exit(0);
  } else {
    process.stderr.write(`[check-release-sync] FAILED (${result.errors.length} issue(s)):\n`);
    for (const e of result.errors) {
      process.stderr.write(`  - ${e}\n`);
    }
    process.exit(1);
  }
}
