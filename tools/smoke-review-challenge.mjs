// node --import tsx tools/smoke-review-challenge.mjs [https://.../review-challenge.html]
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const { revisionMaterial, validateReviewFeedback, REVIEW_TAGS } = require("../src/core/review-feedback.ts");
const file = resolve("docs/review-challenge.html");
const html = await readFile(file, "utf8");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const output = resolve("release/review-challenge");
await mkdir(output, { recursive: true });
const dir = await mkdtemp(join(output, "chrome-"));
console.log(dir);
const errors = [];
const remote = process.argv[2];
const server = createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
});
let browser;
try {
  if (!remote) await new Promise((ok, fail) => server.once("error", fail).listen(4352, "127.0.0.1", ok));
  browser = await chromium.launch({ channel:"chrome", chromiumSandbox:true, args:["--use-mock-keychain","--disable-background-networking"] });
  console.log("Google Chrome", browser.version(), "HTML SHA-256", sha(html));
  const urls = remote ? [remote] : [pathToFileURL(file).href, "http://127.0.0.1:4352/review-challenge.html"];
  for (const url of urls) for (const width of [1440,390]) for (const lang of ["zh","en"]) {
    const mode = remote ? "pages" : url.startsWith("file:") ? "offline" : "http";
    const prefix = join(dir, [mode, width, lang].join("-"));
    const page = await browser.newPage({ offline:mode === "offline", viewport:{ width,height:width === 390 ? 844 : 900 }, acceptDownloads:true });
    page.setDefaultTimeout(10000);
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    page.on("request", req => { if (!req.isNavigationRequest() && /^https?:/.test(req.url())) errors.push(req.url()); });
    const target = new URL(url);
    target.searchParams.set("lang",lang);
    const response = await page.goto(target.href, { timeout:30000 });
    if (mode !== "offline") {
      assert.equal(response.status(), 200);
      assert.equal(sha(await response.body()), sha(html), "Deployment differs from the local file");
    }
    const state = value => page.waitForSelector('#result[data-state="' + value + '"]');
    const layout = async () => {
      const sizes = await page.evaluate(() => {
        const [a,b] = document.querySelectorAll("video");
        return [document.documentElement.scrollWidth, innerWidth, a.getBoundingClientRect().top === b.getBoundingClientRect().top,
          document.getElementById("fresh").getBoundingClientRect().bottom <= innerHeight];
      });
      assert.deepEqual(sizes, [width,width,true,true]);
    };
    const save = async (link, suffix) => {
      const pending = page.waitForEvent("download");
      await link.click();
      const download = await pending;
      const dest = prefix + "-" + suffix;
      await download.saveAs(dest);
      return dest;
    };
    await state("ready");
    await layout();
    assert.equal(await page.locator("html").getAttribute("lang"),lang === "zh" ? "zh-CN" : "en");
    const data = await page.evaluate(() => JSON.parse(document.getElementById("evidence").textContent));
    const embedded = await page.locator("#rules").textContent();
    assert(embedded.includes(validateReviewFeedback.toString()) && embedded.includes(revisionMaterial.toString()));
    assert(embedded.includes(JSON.stringify(REVIEW_TAGS)));
    await page.screenshot({ path:prefix+"-start.png",fullPage:true });
    await page.locator("#play").click();
    await page.waitForFunction(() => Array.from(document.querySelectorAll("video")).every(v => v.currentTime > 0.6 && !v.paused));
    await page.locator("#sound").click();
    assert.deepEqual(await page.locator("video").evaluateAll(vs => vs.map(v=>v.muted)), [false,true]);
    await page.locator("#play").click();
    const times = await page.locator("video").evaluateAll(vs => vs.map(v=>v.currentTime));
    assert(Math.abs(times[0]-times[1]) < 1/data.measurements.fps);
    await page.locator("#seek").fill("2.75");
    await page.waitForFunction(() => Array.from(document.querySelectorAll("video")).every(v => !v.seeking && Math.abs(v.currentTime-2.75) < 0.01));
    await page.locator("#old").click();
    await state("rejected");
    await layout();
    for (const key of ["deliveryId","mediaDigest","clipRevision"]) assert((await page.locator("#reason").innerText()).includes(key));
    for (const delivery of data.deliveries) {
      const receipt = await page.locator("#receipt").innerText();
      assert(receipt.includes(delivery.deliveryId) && receipt.includes(delivery.clips[0].mediaDigest));
    }
    await page.screenshot({ path:prefix+"-refused.png",fullPage:true });
    await page.locator("#fresh").click();
    await state("accepted");
    await layout();
    await page.screenshot({ path:prefix+"-accepted.png",fullPage:true });
    await page.locator("#language").click();
    await state("accepted");
    assert.equal(await page.locator("html").getAttribute("lang"), lang === "en" ? "zh-CN" : "en");
    await page.locator("#language").click();
    const input = page.locator("#feedback");
    async function submit(data, expected) {
      await input.setInputFiles({ name:"feedback.json", mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data)) });
      await state(expected);
    }
    for (const key of ["mediaDigest","clipRevision"]) {
      const modified = structuredClone(data.approvals[1]);
      modified.clips[0][key] = data.approvals[0].clips[0][key];
      await submit(modified, "rejected");
      assert((await page.locator("#reason").innerText()).startsWith(key));
      await submit(data.approvals[1], "accepted");
    }
    await submit({},"rejected");
    await page.locator("#fresh").click();
    await state("accepted");
    const proof = await save(page.locator("#proof"),"check.json");
    assert.deepEqual(JSON.parse(await readFile(proof,"utf8")),data);
    const recipe = await save(page.locator("#recipe"),"recipe.json");
    assert.deepEqual(JSON.parse(await readFile(recipe,"utf8")),data.recipe);
    await page.locator("summary").click();
    for (const i of [0,1]) {
      const links = page.locator(".identities article").nth(i).locator("a");
      const media = await save(links.first(),i+".mp4");
      assert.equal(sha(await readFile(media)),data.deliveries[i].clips[0].mediaDigest);
      const signed = await save(links.last(),i+".json");
      assert.deepEqual(JSON.parse(await readFile(signed,"utf8")),data.approvals[i]);
    }
    const offline = await save(page.locator("#offline"),"offline.html");
    await page.context().setOffline(true);
    await page.goto(pathToFileURL(offline).href);
    await state("ready");
    assert.equal(await page.locator("html").getAttribute("lang"),lang === "zh" ? "zh-CN" : "en");
    await page.locator("#fresh").click();
    await state("accepted");
    await page.locator("#old").click();
    await state("rejected");
    await layout();
    assert.deepEqual(errors,[]);
    console.log("PASS",mode,width,lang,"play/seek/sound, reject/accept, tamper, downloads, offline replay, no console errors or overflow");
    await page.close();
  }
  if (!remote) {
    // Corrupt one byte of the embedded MP4, or alter the review text only.
    for (const bad of [html.replace(/("movies"[^>]*>\[")A/, "$1B"), html.replace('"text":"Platform 04"', '"text":"Platform 07"')]) {
      assert.notEqual(bad,html);
      const page = await browser.newPage();
      await page.route("http://127.0.0.1:4352/corrupt", r => r.fulfill({ contentType:"text/html",body:bad }));
      await page.goto("http://127.0.0.1:4352/corrupt");
      await page.waitForSelector('#result[data-state="error"]');
      assert(await page.locator("#fresh").isDisabled());
      await page.close();
    }
    console.log("PASS changed MP4 or revision locks verification");
  }
} finally {
  await browser?.close();
  if (server.listening) await new Promise(ok => server.close(ok));
}
