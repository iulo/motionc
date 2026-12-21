import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

test("offline demo renders both players, seeks, compares full loops and measures samples", async (t) => {
  const browser = await chromium.launch(
    process.env.MOTIONC_BROWSER
      ? { executablePath: process.env.MOTIONC_BROWSER }
      : { channel: "chrome" },
  );
  t.after(() => browser.close());
  const page = await browser.newPage({
    offline: true,
    reducedMotion: "reduce",
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  await page.goto(pathToFileURL("dist/demo.html").href);
  assert.deepEqual(errors, []);
  assert.equal(await page.locator("#pause").textContent(), "Play");
  for (const [name, first, second] of [
    ["spin", 2400, 8100],
    ["stat", 350, 900],
    ["slide", 200, 800],
    ["fade", 2250, 2710],
  ]) {
    await page.locator('[data-name="' + name + '"]').click();
    await page.locator("#time").fill(String(first));
    const at = async () =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("canvas"), (c) => {
          const x = c
            .getContext("2d")!
            .getImageData(0, 0, c.width, c.height).data;
          return x.reduce((sum, value, index) => sum + value * (index + 1), 0);
        }),
      );
    const [a, b] = await at();
    assert.ok(a > 0);
    assert.equal(a, b);
    await page.locator("#time").fill(String(second));
    assert.notEqual((await at())[0], a);
    assert.match(
      (await page.locator("#credit").getAttribute("href")) ?? "",
      /^https:\/\/github\.com\/figma\/mcp-server-guide\/blob\//,
    );
    await page.locator("#verify").click();
    await page.waitForFunction(
      () =>
        document.querySelector("#status")!.textContent!.startsWith("Maximum"),
      null,
      { timeout: 6000 },
    );
    assert.equal(await page.locator("#diff").textContent(), "0");
    await page.locator("#measure").click();
    await page.waitForFunction(
      () => document.querySelector("#timing")!.textContent!.includes("µs"),
      null,
      { timeout: 6000 },
    );
    if (process.env.MOTIONC_DEMO_REPORT)
      console.log(
        JSON.stringify({
          name,
          report: await page.locator("article").innerText(),
        }),
      );
  }
  await page.locator("#pause").click();
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>("#time")!.value !== "2710",
    null,
    { timeout: 3000 },
  );
  assert.deepEqual(errors, []);
  await page.setViewportSize({ width: 360, height: 740 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
});
