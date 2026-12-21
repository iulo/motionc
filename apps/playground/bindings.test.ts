import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

test("offline bindings drive the existing cart and detach without changing its state", async (t) => {
  const browser = await chromium.launch(
    process.env.MOTIONC_BROWSER
      ? { executablePath: process.env.MOTIONC_BROWSER }
      : { channel: "chrome" },
  );
  t.after(() => browser.close());
  const page = await browser.newPage({
    offline: true,
    viewport: { width: 375, height: 812 },
    reducedMotion: "reduce",
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  await page.goto(pathToFileURL("dist/bindings.html").href);
  const get = (s: string) => page.locator(s);
  assert.equal(await get(".row").count(), 3);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await get("[data-add]").click();
  assert.equal(await get("[data-count]").textContent(), "1");
  assert.equal(await get("[data-unit]").textContent(), "item");
  assert.equal(await get("#time").inputValue(), "1200");
  const height = async () => (await get("[data-count]").boundingBox())!.height;
  const h = await height();
  await get("#time").fill("240");
  assert.ok((await height()) > h * 1.4);
  assert.equal(
    await get("[data-notice]").evaluate((e) => getComputedStyle(e).opacity),
    "1",
  );
  assert.notEqual(
    await get("[data-icon]").evaluate((e) => e.style.rotate),
    "0deg",
  );
  await get("#replay").click();
  assert.equal(await get("[data-count]").textContent(), "1");
  await get("#toggle").click();
  assert.ok(await get("#time").isDisabled());
  await get("[data-add]").click();
  assert.equal(await get("[data-count]").textContent(), "2");
  assert.equal(
    await get("[data-notice]").evaluate((e) => getComputedStyle(e).opacity),
    "0",
  );
  assert.equal(await get("[data-icon]").evaluate((e) => e.style.rotate), "");
  await get("#toggle").click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await get("[data-add]").dblclick();
  await page.waitForFunction(
    () =>
      Number(document.querySelector<HTMLInputElement>("#time")!.value) > 100,
  );
  assert.equal(await get("[data-count]").textContent(), "4");
  await get("#time").fill("200");
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  assert.equal(await get("#time").inputValue(), "200");
  assert.deepEqual(errors, []);
});
