import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { buildRuntime, parseIR, importCSS } from "@motionc/compiler";
import { importDevMode, importFigma } from "@motionc/figma";

test("static playground compiles locally under a project subpath", async (t) => {
  const allowed = new Set([
    "index.html",
    "style.css",
    "app.js",
    "compile.js",
    "bindings.html",
  ]);
  const server = createServer(async (req, res) => {
    const file =
      req.url?.split("?")[0].slice("/motionc/".length) || "index.html";
    if (!allowed.has(file)) {
      res.writeHead(404).end();
      return;
    }
    const type = file.endsWith("js")
      ? "text/javascript"
      : file.endsWith("css")
        ? "text/css"
        : "text/html";
    res.setHeader("Content-Type", type + "; charset=utf-8");
    res.end(await readFile("../../dist/site/" + file));
  });
  t.after(() => {
    server.close();
  });
  await new Promise<void>((r) => server.listen(0, "::1", r));
  const addr = server.address();
  assert(addr && typeof addr !== "string");
  const url = "http://[::1]:" + addr.port + "/motionc/";
  const browser = await chromium.launch(
    process.env.MOTIONC_BROWSER
      ? { executablePath: process.env.MOTIONC_BROWSER }
      : { channel: "chrome" },
  );
  t.after(() => browser.close());
  const page = await browser.newPage({
    reducedMotion: "reduce",
    viewport: { width: 1280, height: 900 },
  });
  const errors: string[] = [],
    requests: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.context().on("request", (req) => requests.push(req.url()));
  await page.goto(url + "?lang=en");
  const ready = async () => page.waitForSelector("#download:enabled");
  await ready();
  assert.equal(await page.locator("#play").getAttribute("aria-label"), "Play");
  const requestCount = requests.length;
  await page.context().setOffline(true);
  // Read synchronously after the click too: a fast worker can finish before
  // the next animation frame, masking a one-frame layout jump in screenshots.
  await page.click("#next");
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const mode of ["exact", "balanced"]) {
      const states = await page.evaluate(async (mode) => {
        const state = () => ({
          tops: [".stage", "#exact", "#download"].map(
            (s) => document.querySelector(s)!.getBoundingClientRect().top,
          ),
          position: document.querySelector("#position")!.textContent,
          feedback: document.querySelector<HTMLElement>("#feedback")!.hidden,
        });
        const samples = [state()];
        document.getElementById(mode)!.click();
        samples.push(state());
        while (
          document.querySelector<HTMLButtonElement>("#download")!.disabled
        ) {
          await new Promise(requestAnimationFrame);
          samples.push(state());
        }
        return samples;
      }, mode);
      for (const state of states) assert.deepEqual(state, states[0]);
      assert.equal(await page.getAttribute("#" + mode, "aria-pressed"), "true");
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  const compare = async (expected: unknown) => {
    const [d] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#download"),
    ]);
    assert.equal(
      await readFile(await d.path(), "utf8"),
      JSON.stringify(expected),
    );
  };
  for (const name of ["spin", "slide", "fade", "stat"]) {
    await page.selectOption("#sample", name);
    await ready();
    const ir = importFigma(
      JSON.parse(
        await readFile("../../examples/figma/" + name + ".json", "utf8"),
      ),
    );
    await compare(buildRuntime(ir));
    await page.click("#next");
    assert.match(await page.innerText("#position"), /^0.02/);
    await page.click("#scan");
    await page.waitForFunction(() =>
      document.querySelector("#report")?.textContent?.includes("Peak pixels"),
    );
  }
  await page.click("#exact");
  await ready();
  await page.click('[data-view="perf"]');
  await page.click("#bench");
  await page.waitForFunction(() =>
    document.querySelector("#result")?.textContent?.includes("µs"),
  );
  await page.click('[data-view="code"]');
  await page.selectOption("#target", "Phaser");
  assert.match(await page.innerText("#snippet"), /play\(scene/);
  assert.match(await page.innerText("#properties"), /angle/);
  await page.selectOption("#target", "DOM");
  assert.match(await page.innerText("#properties"), /rotate/);
  await page.selectOption("#target", "AI Skills");
  assert.match(await page.innerText("#snippet"), /skills install/);
  const load = async (path: string) => {
    const blob = await readFile("../../examples/" + path, "utf8");
    await page.setInputFiles("#file", {
      name: path,
      mimeType: "application/octet-stream",
      buffer: Buffer.from(blob),
    });
    await page.waitForFunction(
      (name) =>
        document.querySelector("#sample option:checked")?.textContent === name,
      path,
    );
    return blob;
  };
  const ir = parseIR(JSON.parse(await load("markers.motion.json")));
  await compare(buildRuntime(ir, { precision: "exact" }));
  const dev = importDevMode(JSON.parse(await load("orbit.json")));
  await compare(buildRuntime(dev.ir, { precision: "exact" }));
  page.once("dialog", (d) => d.accept("2000"));
  const css = await load("dot.css");
  await compare(buildRuntime(importCSS(css, 2000), { precision: "exact" }));
  await page.setInputFiles("#file", {
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from('<img onerror="alert(1)">'),
  });
  await page.waitForFunction(() =>
    document.querySelector("#feedback")?.textContent?.includes("Import failed"),
  );
  assert.equal(await page.locator("#feedback img").count(), 0);
  assert.equal(requests.length, requestCount);
  await page.click("#lang");
  assert.equal(await page.innerText("h1"), "动画工作台");
  for (const width of [320, 390, 768, 820]) {
    await page.setViewportSize({ width, height: 850 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
  await page.context().setOffline(false);
  await page.click('a[href="bindings.html"]');
  await page.waitForSelector("text=Add to bag");
  assert.deepEqual(errors, []);
});
