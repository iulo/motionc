import type { Request, Reply } from "./messages.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { compileCapture } from "@motionc/figma";

const path = "dist/";
test("local plugin reads a selection, exports runtime and source and clears stale data", async (t) => {
  const node = JSON.parse(
    readFileSync("../../examples/figma/spin.json", "utf8"),
  ).nodes[0];
  Object.assign(node, {
    type: "FRAME",
    parent: { type: "PAGE" },
    timelines: [{ id: "test", duration: 10 }],
  });
  const messages: Reply[] = [];
  const latest = () => messages.at(-1)!;
  const figma = {
    currentPage: { selection: [node] },
    ui: {
      postMessage: (m: Reply) => messages.push(m),
      async onmessage(_req: Request) {
        throw Error("Missing plugin handler");
      },
    },
    on() {},
    showUI() {},
  };
  runInNewContext(readFileSync(path + "code.js", "utf8"), {
    figma,
    __html__: "",
  });
  await figma.ui.onmessage({ action: "read" });
  const captured = structuredClone(latest());
  assert.ok("capture" in captured);
  const browser = await chromium.launch(
    process.env.MOTIONC_BROWSER
      ? { executablePath: process.env.MOTIONC_BROWSER }
      : { channel: "chrome" },
  );
  t.after(() => browser.close());
  const page = await browser.newPage({
    offline: true,
    viewport: { width: 356, height: 460 },
  });
  page.setDefaultTimeout(3500);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  await page.goto(pathToFileURL(path + "ui.html").href);
  const send = (m: Reply) =>
    page.evaluate((msg) => window.postMessage({ pluginMessage: msg }, "*"), m);
  await send(captured);
  await page.locator("#loop").check();
  captured.capture.source.loop = true;
  async function download(id: string) {
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#" + id).click(),
    ]);
    return JSON.parse(readFileSync(await file.path(), "utf8"));
  }
  assert.deepEqual(
    await download("runtime"),
    compileCapture(captured.capture).runtime,
  );
  assert.deepEqual(await download("source"), captured.capture.source);
  assert.equal(await page.locator("#video").isVisible(), true);
  if (process.env.MOTIONC_PLUGIN_SCREEN)
    await page.screenshot({ path: process.env.MOTIONC_PLUGIN_SCREEN });
  node.animations.ROTATION.tracks[0].keyframeOperation = "OFFSET";
  await figma.ui.onmessage({ action: "video" });
  const message = latest();
  assert.ok("videoError" in message);
  assert.match(message.videoError, /Refresh/);
  await figma.ui.onmessage({ action: "read" });
  await send(latest());
  await page.locator("main").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#state").getAttribute("data-good"), "false");
  figma.currentPage.selection = [];
  await figma.ui.onmessage({ action: "read" });
  const failure = latest();
  assert.ok("error" in failure);
  assert.match(failure.error, /Select one/);
  assert.deepEqual(errors, []);
});
