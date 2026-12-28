// Run after pnpm build, optionally passing the path to a packaged executable.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright-core";

const root = resolve("release", "desktop-demo");
await mkdir(root, { recursive: true });
const work = await mkdtemp(join(root, "run-"));
const profile = join(work, "profile");
const exportsDir = join(work, "exports");
await mkdir(exportsDir);
console.log(work);
const env = { ...process.env, HOTCLIP_LLM_MODEL: "", HOTCLIP_LLM_BASE_URL: "", HOTCLIP_LLM_API_KEY: "" };
delete env.ELECTRON_RENDERER_URL;
delete env.ELECTRON_RUN_AS_NODE;
const executablePath = process.argv[2] ? resolve(process.argv[2]) : undefined;
const app = await electron.launch({
  executablePath, chromiumSandbox: true, env, timeout: 60_000,
  args: ["--use-mock-keychain", "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND",
    "--user-data-dir=" + profile, ...(executablePath ? [] : ["."])],
});
let page;
try {
  const userData = await app.evaluate(({ app }, videos) => {
    app.setPath("videos", videos);
    return app.getPath("userData");
  }, exportsDir);
  assert.equal(userData, profile);
  assert.equal(await app.evaluate(({ app }) => app.isPackaged), Boolean(executablePath));
  page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.waitForLoadState("domcontentloaded");
  await page.evaluate(output => {
    localStorage.setItem("hotclip-locale", "en");
    // Prove the demo ignores previous cloud, reframe, model and auxiliary-file preferences.
    localStorage.setItem("hotclip-render-prefs", JSON.stringify({
      translate: true, publishCopy: true, preciseAlign: true, vertical: false,
      bgmPath: "missing.mp3", variants: 3, captionStyle: "none", outDir: output,
    }));
  }, exportsDir);
  await page.context().setOffline(true);
  await page.reload();
  page.setDefaultTimeout(20_000);
  const button = name => page.getByRole("button", { name, exact: true });
  const shot = name => page.screenshot({ path: join(work, name + ".png") });
  await button("Try the 60s video demo").click();
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return v?.videoWidth === 540 && v.videoHeight === 960 && v.duration === 60;
  });
  await page.locator("video").first().evaluate(async v => { v.currentTime = 17; v.muted = true; await v.play(); });
  await page.waitForFunction(() => document.querySelector("video")?.currentTime > 17.25);
  await page.locator("video").first().evaluate(v => v.pause());
  await shot("workbench");
  await button("Title style").click();
  for (const name of ["Hook Banner", "Editorial Lower-Third", "Podcast Speaker Tag", "Promo Highlight Pill"]) {
    await button(name).click();
    assert.equal(await button(name).getAttribute("aria-pressed"), "true");
  }
  const input = page.locator("input[type=file][accept*=json]").last();
  await input.setInputFiles({ name: "broken.brand-style.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await page.getByRole("alert").filter({ hasText: "Check the style file" }).waitFor();
  const peerFile = resolve("docs/brand-style/clipforge.brand-style.json");
  await input.setInputFiles(peerFile);
  await page.getByLabel("Title text", { exact: true }).waitFor();
  await page.waitForFunction(() => document.querySelector('input[aria-label="Title text"]')?.value === "今夜播客 · EP09");
  const imported = await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("hotclip-brand"));
    return store.presets.find(p => p.id === store.activeId).style.titleDesign;
  });
  assert.deepEqual(imported, JSON.parse(await readFile(peerFile, "utf8")));
  await shot("clipforge");
  await input.setInputFiles(resolve("resources/brand-styles/hook-banner.brand-style.json"));
  await page.waitForFunction(() => document.querySelector('input[aria-label="Title text"]')?.value === "");
  await page.getByLabel("Title text", { exact: true }).fill("The first three seconds");
  await button("Subtitle").click();
  await page.getByLabel("Title text", { exact: true }).fill("STUDIO 02");
  await page.getByLabel("Radius", { exact: true }).press("ArrowRight");
  await shot("brand");
  const stylePath = join(work, "test.brand-style.json");
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, stylePath);
  await button("Export style").click();
  await page.waitForFunction(() => !document.querySelector('[role="alert"]'));
  await button("Done").click();
  const style = JSON.parse(await readFile(stylePath, "utf8"));
  assert.equal(style.schema, "brand-style.v1");
  assert.equal(style.subtitle.radius, 11);
  assert.equal(style.subtitle.text, "STUDIO 02");
  assert.equal(style.title.text, "The first three seconds");
  console.log("PASS offline video, all four presets, invalid import, customization and export", stylePath);
  await button("Export 1 offline").click();
  await button("Show review folder").waitFor({ timeout: 240_000 });
  await shot("export");
  await button("Back to highlights").click();
  await button("Fix “editting” and export with cuts locked").click();
  await button("Show review folder").waitFor({ timeout: 240_000 });
  await shot("correction");
  const folder = join(exportsDir, "hotclip-demo-60s");
  const runs = (await readdir(folder)).sort();
  assert.equal(runs.length, 2);
  const receipts = [];
  for (const name of runs) {
    const path = join(folder, name);
    const receipt = JSON.parse(await readFile(join(path, "clips.json"), "utf8"));
    assert.deepEqual(receipt.options.brand.titleDesign, style);
    const row = receipt.clips[0];
    assert.equal(row.cutLock.frameCount, 581);
    const srt = await readFile(join(path, row.subtitleFile), "utf8");
    assert.match(srt, name.startsWith("captions-") ? /\bediting\b/ : /\beditting\b/);
    assert((await readdir(path)).some(entry => entry.startsWith("review-")));
    receipts.push(row);
  }
  assert.deepEqual(receipts[0].cutLock, receipts[1].cutLock);
  assert.deepEqual(errors, []);
  console.log("PASS desktop offline MP4, SRT, review, locked spelling fix", receipts[0].cutLock);
} catch (error) {
  if (page && !page.isClosed()) {
    console.error((await page.locator("body").innerText()).slice(-1500));
    await page.screenshot({ path: join(work, "error.png") });
  }
  throw error;
} finally {
  await app.close();
  await rm(profile, { recursive: true, force: true });
}
