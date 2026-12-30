import { createRequire } from "module";
import { existsSync, statSync } from "fs";
import { chmod, mkdir, copyFile } from "fs/promises";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = __dirname;
const repoRoot = resolve(pkgRoot, "..", "..");
const outDir = join(pkgRoot, "dist");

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
  await mkdir(outDir, { recursive: true });
  await esbuild.build({
    entryPoints: { server: join(repoRoot, "src", "mcp", "server.ts"), cli: join(repoRoot, "src", "cli", "index.ts") },
    outdir: outDir,
    outExtension: { ".js": ".cjs" },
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
      js: "#!/usr/bin/env node\n/* HotClip v0.42.1 — standalone bundle */",
    },
  });
  const demo = join(outDir, "demo");
  await mkdir(demo, { recursive: true });
  for (const file of ["hotclip-demo-60s.mp4", "source.srt", "sha256.json"]) {
    await copyFile(join(repoRoot, "resources", "demo", file), join(demo, file));
  }
  await chmod(join(outDir, "cli.cjs"), 0o755);
  for (const file of ["server.cjs", "cli.cjs"]) {
    const outFile = join(outDir, file);
    const kb = (statSync(outFile).size / 1024).toFixed(1);
    process.stdout.write(`Built ${outFile} (${kb} KB)\n`);
  }
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack || err.message : String(err)}\n`);
  process.exit(1);
});
