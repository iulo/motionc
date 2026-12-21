import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { PNG } from "pngjs";
import { sample, verifyExact, expandRuntime } from "@motionc/compiler";
import { createSampler } from "@motionc/runtime";
import { cases } from "./cases.ts";

import { expected, limits, verdict } from "./validation.ts";

const width = 320,
  height = 192,
  steps = 120;
type Result = ReturnType<typeof verdict> & { id: string };
const results: Result[] = [];
const report = {
  passed: false,
  browser: "",
  error: undefined as string | undefined,
  pulsePlayback: [] as { elapsed: number; time: number; opacity: number[] }[],
  pulsePlaybackPassed: false,
  width,
  height,
  limits,
  nativeFigma: "untested",
  nativeAndroid: "untested",
  results,
};
const save = () =>
  writeFileSync("dist/references/report.json", JSON.stringify(report, null, 2));
save();
let browser;
try {
  browser = await chromium.launch(
    process.env.MOTIONC_BROWSER
      ? { executablePath: process.env.MOTIONC_BROWSER }
      : { channel: "chrome" },
  );
  report.browser = browser.version();
  const page = await browser.newPage({
    offline: true,
    deviceScaleFactor: 1,
    viewport: { width: 960, height: 820 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  await page.goto(pathToFileURL("dist/references.html").href);
  assert.deepEqual(cases.map((c) => c.id).sort(), Object.keys(expected).sort());
  // Exercise the real Play button on a deterministic clock across a loop.
  // Reload afterwards so the instrumentation cannot affect measurements.
  report.pulsePlayback = await page.evaluate(() => {
    const { lab } = window;
    lab.show("pulse");
    lab.seek(0);
    const clock: { next?: FrameRequestCallback } = {};
    window.requestAnimationFrame = (callback) => {
      clock.next = callback;
      return 1;
    };
    Object.defineProperty(performance, "now", { value: () => 100 });
    document.querySelector<HTMLButtonElement>("#play")!.click();
    const samples = [];
    for (const elapsed of [200, 1999, 2000, 2200, 4200]) {
      const tick = clock.next;
      if (!tick) throw Error("Animation did not request another frame");
      delete clock.next;
      tick(100 + elapsed);
      samples.push({
        elapsed,
        time: Number(document.querySelector<HTMLInputElement>("#time")!.value),
        opacity: lab.pair.map((p) =>
          Number(getComputedStyle(p.els[0]).opacity),
        ),
      });
    }
    return samples;
  });
  report.pulsePlaybackPassed = report.pulsePlayback.every(
    ({ elapsed, time, opacity }) => {
      const t = elapsed % 2000;
      const expectedOpacity =
        t <= 200 ? 0.3 + (0.7 * t) / 200 : 1 - (0.7 * (t - 200)) / 1800;
      return (
        time === t &&
        opacity.every((n) => Math.abs(n - expectedOpacity) <= limits.property)
      );
    },
  );
  await page.reload();
  for (const c of cases) {
    const file = (kind: "ir" | "runtime") =>
      JSON.parse(
        readFileSync("dist/references/" + c.id + "." + kind + ".json", "utf8"),
      );
    const ir: typeof c.ir = file("ir"),
      runtime: Parameters<typeof createSampler>[0] = file("runtime");
    const timelineExact =
      verifyExact(c.ir, ir).ok && verifyExact(ir, expandRuntime(runtime)).ok;
    const read = createSampler(runtime);
    let sampleParity = true;
    const target = expected[c.id];
    for (let i = 0; i <= steps; i++) {
      const t = (i * target.duration) / steps;
      if (!isDeepStrictEqual(read(t), sample(c.ir, t))) sampleParity = false;
    }
    const embedded = await page.evaluate(
      (id) => window.lab.clips.find((c) => c.id === id)!,
      c.id,
    );
    assert.deepEqual(embedded.ir, ir, "Stale IR in viewer: " + c.id);
    assert.deepEqual(
      embedded.runtime,
      runtime,
      "Stale runtime in viewer: " + c.id,
    );
    const metrics = await page.evaluate(
      ({ id, steps, target }) => {
        const { lab } = window;
        lab.show(id);
        const c = lab.clips.find((c) => c.id === id)!;
        const [before, after] = lab.measure();
        const grid = document.createElement("div");
        Object.assign(grid.style, {
          display: "grid",
          gridTemplateColumns: "repeat(4,320px)",
          width: "1280px",
        });
        document.body.replaceChildren(grid);
        const pairs = [];
        for (let i = 0; i <= steps; i++) {
          const a = lab.create(c, true),
            b = lab.create(c, false);
          // A different raster origin can change edge coverage even with
          // identical matrices. Keep both players live at the same coordinates.
          const area = Math.floor(i / 4) + 1 + " / " + ((i % 4) + 1);
          a.box.style.gridArea = b.box.style.gridArea = area;
          b.box.style.visibility = "hidden";
          grid.append(a.box, b.box);
          pairs.push([a, b]);
        }
        const vector = (e: Element) => {
          const s = getComputedStyle(e);
          const m =
            s.transform === "none"
              ? new DOMMatrix()
              : new DOMMatrix(s.transform);
          return {
            opacity: Number(s.opacity),
            a: m.a,
            b: m.b,
            c: m.c,
            d: m.d,
            e: m.e,
            f: m.f,
          };
        };
        let timingMatches =
          c.ir.duration === target.duration && c.ir.loop === !!target.loop;
        let seekMatches = true;
        for (const [i, [a, b]] of pairs.entries()) {
          const t = (i * target.duration) / steps;
          a.seek(t);
          b.seek(t);
          for (const e of a.els) {
            const animations = e.getAnimations();
            if (!animations.length) throw Error("Inactive reference: " + id);
            for (const animation of animations) {
              if (
                animation.currentTime === null ||
                Math.abs(Number(animation.currentTime) - t) > 1e-5
              )
                seekMatches = false;
              if (c.group === "Primer") {
                const timing = animation.effect!.getTiming();
                if (
                  timing.duration !== target.duration ||
                  timing.iterations !== (target.loop ? Infinity : 1)
                )
                  timingMatches = false;
              }
            }
          }
        }
        let maxDelta = 0,
          anchorDelta = 0;
        for (const [a, b] of pairs) {
          for (const [i, e] of a.els.entries()) {
            const ref = vector(e),
              observed = vector(b.els[i]);
            for (const key of Object.keys(ref) as (keyof typeof ref)[])
              maxDelta = Math.max(maxDelta, Math.abs(ref[key] - observed[key]));
          }
        }
        for (const [ms, index, prop, value] of target.points) {
          const frame = (ms * steps) / target.duration;
          if (!Number.isInteger(frame)) throw Error("Checkpoint not on grid");
          for (const player of pairs[frame]) {
            anchorDelta = Math.max(
              anchorDelta,
              Math.abs(vector(player.els[index])[prop] - value),
            );
          }
        }
        return {
          before,
          after,
          maxDelta,
          anchorDelta,
          timingMatches,
          seekMatches,
          sizes: c.sizes,
        };
      },
      { id: c.id, steps, target },
    );
    const image = PNG.sync.read(await page.screenshot({ fullPage: true }));
    await page.evaluate(() => {
      document.querySelectorAll<HTMLElement>(".stage").forEach((box, i) => {
        box.style.visibility = i % 2 ? "visible" : "hidden";
      });
    });
    const actual = PNG.sync.read(await page.screenshot({ fullPage: true }));
    assert.equal(image.width, width * 4);
    assert.equal(actual.width, image.width);
    assert.equal(actual.height, image.height);
    assert.ok(image.height >= Math.ceil((steps + 1) / 4) * height);
    const rgbChanged = (image: Pick<PNG, "data">, a: number, b: number) =>
      image.data[a] !== image.data[b] ||
      image.data[a + 1] !== image.data[b + 1] ||
      image.data[a + 2] !== image.data[b + 2];
    let referenceMoved = false,
      runtimeMoved = false;
    let maxRGB = 0,
      worstPixels = 0,
      sum = 0;
    for (let frame = 0; frame <= steps; frame++) {
      let pixels = 0;
      for (let y = 0; y < height; y++) {
        let off =
          ((Math.floor(frame / 4) * height + y) * image.width +
            (frame % 4) * width) *
          4;
        for (let x = 0; x < width; x++, off += 4) {
          const first = (y * image.width + x) * 4;
          referenceMoved ||= rgbChanged(image, off, first);
          runtimeMoved ||= rgbChanged(actual, off, first);
          const delta = Math.max(
            Math.abs(image.data[off] - actual.data[off]),
            Math.abs(image.data[off + 1] - actual.data[off + 1]),
            Math.abs(image.data[off + 2] - actual.data[off + 2]),
          );
          maxRGB = Math.max(maxRGB, delta);
          if (delta) pixels++;
        }
      }
      sum += pixels;
      worstPixels = Math.max(worstPixels, pixels);
    }
    const result = {
      id: c.id,
      playbackClock: c.id === "pulse" ? report.pulsePlaybackPassed : undefined,
      group: c.group,
      name: c.name,
      timelineExact,
      sampleParity,
      referenceMoved,
      runtimeMoved,
      samples: steps + 1,
      ...metrics,
      maxRGB,
      worstPixels,
      changedPixelFraction: sum / ((steps + 1) * width * height),
    };
    results.push(Object.assign(result, verdict(result)));
    console.log(JSON.stringify(result));
    await page.reload();
  }
  await page.setViewportSize({ width: 360, height: 810 });
  for (const group of ["Primer", "Material", "Figma"]) {
    await page.getByRole("button", { name: group, exact: true }).click();
    await page.locator("#time").fill("100");
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  assert.deepEqual(errors, []);
  report.passed = report.pulsePlaybackPassed && results.every((r) => r.passed);
  if (!report.passed) {
    const failures = results
      .filter((r) => !r.passed)
      .map(
        (r) =>
          r.id +
          " (" +
          (Object.keys(r.checks) as (keyof typeof r.checks)[])
            .filter((k) => !r.checks[k])
            .join(", ") +
          ")",
      );
    if (!report.pulsePlaybackPassed) failures.push("Pulse playback clock");
    throw Error("Failed playback checks: " + failures.join(", "));
  }
} catch (error) {
  report.passed = false;
  report.error = error instanceof Error ? error.message : String(error);
  throw error;
} finally {
  save();
  await browser?.close();
}
