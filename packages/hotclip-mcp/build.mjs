import { createRequire } from "module";
import { existsSync, statSync } from "fs";
import { mkdir } from "fs/promises";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = __dirname;
const repoRoot = resolve(pkgRoot, "..", "..");
const entryPoint = join(repoRoot, "src", "mcp", "server.ts");
const outFile = join(pkgRoot, "dist", "server.cjs");

function loadEsbuild() {
  const repoRequire = createRequire(join(repoRoot, "package.json"));
  const candidates = [
    () => repoRequire("esbuild"),
    () => {
      const tsxPkg = repoRequire.resolve("tsx/package.json");
      return createRequire(tsxPkg)("esbuild");
    },
    () => {
      const pnpmEsbuild = join(repoRoot, "node_modules", ".pnpm", "node_modules", "esbuild");
      if (!existsSync(pnpmEsbuild)) throw new Error("not found");
      return repoRequire(pnpmEsbuild);
    },
  ];
  for (const load of candidates) {
    try {
      return load();
    } catch {
      // try next resolution strategy
    }
  }
  throw new Error("Could not resolve esbuild from root node_modules. Run `pnpm install` at the repository root first.");
}

async function main() {
  const esbuild = loadEsbuild();
  await mkdir(dirname(outFile), { recursive: true });
  await esbuild.build({
    entryPoints: [entryPoint],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    sourcemap: false,
    minify: false,
    external: [
      "sherpa-onnx-node",
      "onnxruntime-node",
      "ffmpeg-static",
      "@ffprobe-installer/ffprobe",
      "electron",
    ],
    banner: {
      js: "/* HotClip MCP Server v0.37.0 — standalone bundle */",
    },
  });
  const kb = (statSync(outFile).size / 1024).toFixed(1);
  process.stdout.write(`Built ${outFile} (${kb} KB)\n`);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack || err.message : String(err)}\n`);
  process.exit(1);
});
