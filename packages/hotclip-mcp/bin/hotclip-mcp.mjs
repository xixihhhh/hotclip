#!/usr/bin/env node
import { createRequire } from "module";
import { existsSync } from "fs";
import { execFileSync, spawn } from "child_process";
import { homedir } from "os";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

const VERSION = "0.44.0";
const RELEASE_TARBALL = `https://github.com/xixihhhh/hotclip/releases/download/v${VERSION}/hotclip-mcp-${VERSION}.tgz`;
const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, "..");
const bundlePath = join(pkgRoot, "dist", "server.cjs");
const monorepoServerPath = resolve(pkgRoot, "..", "..", "src", "mcp", "server.ts");
const require = createRequire(import.meta.url);

const TOOLS = [
  "ingest_url",
  "transcribe_video",
  "search_evidence",
  "detect_highlights",
  "clip_video",
  "stitch_segments",
  "export_jianying",
  "export_shot_manifest",
  "score_deformation",
  "ingest_feedback",
  "export_fcpxml",
  "export_review_page",
  "inspect_recipe",
  "sanitize_recipe",
  "format_bilingual_subtitles",
  "master_audio_track",
  "export_beatdeck_recipe",
  "sync_multicam_angles",
  "plan_multicam_director_cut",
  "export_multicam_timeline",
];

function userDataDir() {
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "hotclip");
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "hotclip");
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "hotclip");
}

function printHelp() {
  process.stdout.write(`hotclip-mcp v${VERSION} — Local AI video clipping & multi-cam MCP server (${TOOLS.length} composable tools)

Usage:
  hotclip-mcp                 Start MCP server over stdio (default)
  hotclip-mcp --version       Print version
  hotclip-mcp --help          Show this help
  hotclip-mcp --print-config  Print ready-to-paste MCP client configuration JSON
  hotclip-mcp --doctor        Check Node.js, FFmpeg/ffprobe, and LLM environment variables

Tools (${TOOLS.length}):
  ${TOOLS.join(", ")}

Environment variables for AI highlight selection (recipe previews and fixed cuts work offline)
  HOTCLIP_LLM_BASE_URL        OpenAI-compatible endpoint (e.g. http://localhost:11434/v1)
  HOTCLIP_LLM_MODEL           Model name (e.g. qwen3:8b, deepseek-v4-flash, gpt-5.6-luna)
  HOTCLIP_LLM_API_KEY         API key (optional for local Ollama)

Quick install from a versioned GitHub Release tarball
  claude mcp add hotclip -- npx -y ${RELEASE_TARBALL}
  codex mcp add hotclip -- npx -y ${RELEASE_TARBALL}
`);
}

function printConfig() {
  const config = {
    mcpServers: {
      hotclip: {
        command: "npx",
        args: ["-y", RELEASE_TARBALL],
        env: {
          HOTCLIP_LLM_BASE_URL: process.env.HOTCLIP_LLM_BASE_URL || "http://localhost:11434/v1",
          HOTCLIP_LLM_MODEL: process.env.HOTCLIP_LLM_MODEL || "qwen3:8b",
          ...(process.env.HOTCLIP_LLM_API_KEY ? { HOTCLIP_LLM_API_KEY: process.env.HOTCLIP_LLM_API_KEY } : {}),
        },
      },
    },
    quickCommands: {
      claudeCode: `claude mcp add hotclip -- npx -y ${RELEASE_TARBALL}`,
      codex: `codex mcp add hotclip -- npx -y ${RELEASE_TARBALL}`,
      cursor: "Paste mcpServers.hotclip into ~/.cursor/mcp.json",
      claudeDesktop: "Paste mcpServers.hotclip into claude_desktop_config.json",
    },
  };
  process.stdout.write(`${JSON.stringify(config, null, 2)}\n`);
}

function checkBinary(label, pkgResolver, fallbackCmd) {
  let bundled;
  try { bundled = pkgResolver(); } catch { /* optional dependency */ }
  for (const cmd of [bundled, fallbackCmd]) {
    if (!cmd) continue;
    try {
      const out = execFileSync(cmd, ["-version"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10_000 });
      const firstLine = out.split(/\r?\n/)[0]?.trim() || "available";
      return { ok: true, label, detail: `${firstLine} (${cmd === fallbackCmd ? "system PATH" : "bundled npm binary"})` };
    } catch { /* postinstall may have been disabled */ }
  }
  return { ok: false, label, detail: "No executable found in the package or on PATH",
    fix: "Install FFmpeg and ffprobe on PATH, including subtitle support for caption rendering." };
}

function runDoctor() {
  const checks = [];

  const nodeMajor = Number(process.versions.node.split(".")[0]);
  checks.push({
    ok: nodeMajor >= 20,
    label: "Node.js",
    detail: `v${process.versions.node} (requires >=20)`,
    fix: nodeMajor >= 20 ? undefined : "Upgrade Node.js to v20 or newer.",
  });

  checks.push({
    ok: existsSync(bundlePath) || existsSync(monorepoServerPath),
    label: "MCP Server Runtime",
    detail: existsSync(bundlePath)
      ? `bundled (${bundlePath})`
      : existsSync(monorepoServerPath)
        ? `monorepo dev fallback (${monorepoServerPath})`
        : "missing dist/server.cjs",
    fix: existsSync(bundlePath) || existsSync(monorepoServerPath) ? undefined : "Run `node packages/hotclip-mcp/build.mjs`.",
  });

  checks.push(checkBinary("FFmpeg", () => require("ffmpeg-static"), "ffmpeg"));
  checks.push(checkBinary("FFprobe", () => require("@ffprobe-installer/ffprobe")?.path, "ffprobe"));

  const baseUrl = process.env.HOTCLIP_LLM_BASE_URL || "";
  const model = process.env.HOTCLIP_LLM_MODEL || "";
  const hasKey = Boolean(process.env.HOTCLIP_LLM_API_KEY);
  const llmOk = Boolean(baseUrl && model);
  checks.push({
    ok: llmOk,
    warnOnly: true,
    label: "LLM Env (HOTCLIP_LLM_*)",
    detail: llmOk
      ? `${model} @ ${baseUrl} (apiKey: ${hasKey ? "set" : "unset/local"})`
      : "not set (only AI highlight selection needs a model)",
    fix: llmOk
      ? undefined
      : "Set HOTCLIP_LLM_BASE_URL and HOTCLIP_LLM_MODEL (plus HOTCLIP_LLM_API_KEY for cloud endpoints).",
  });

  checks.push({
    ok: true,
    label: "HotClip Data Dir",
    detail: userDataDir(),
  });

  process.stdout.write(`HotClip MCP Doctor (v${VERSION})\n\n`);
  let fatal = false;
  for (const c of checks) {
    const icon = c.ok ? "[OK]" : c.warnOnly ? "[WARN]" : "[FAIL]";
    if (!c.ok && !c.warnOnly) fatal = true;
    process.stdout.write(`${icon} ${c.label}: ${c.detail}\n`);
    if (c.fix) process.stdout.write(`     Fix: ${c.fix}\n`);
  }
  process.exit(fatal ? 1 : 0);
}

const args = process.argv.slice(2);
if (args.includes("--version") || args.includes("-v")) {
  process.stdout.write(`hotclip-mcp ${VERSION}\n`);
  process.exit(0);
}
if (args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}
if (args.includes("--print-config")) {
  printConfig();
  process.exit(0);
}
if (args.includes("--doctor")) {
  runDoctor();
}

// Default: launch stdio MCP server
if (existsSync(bundlePath)) {
  require(bundlePath);
} else if (existsSync(monorepoServerPath)) {
  const child = spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["tsx", monorepoServerPath], {
    stdio: "inherit",
  });
  child.on("exit", (code) => process.exit(code ?? 0));
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => child.kill(sig));
  }
} else {
  process.stderr.write(
    `hotclip-mcp error: bundled server not found at ${bundlePath}.\nRun \`node packages/hotclip-mcp/build.mjs\` first.\n`
  );
  process.exit(1);
}
