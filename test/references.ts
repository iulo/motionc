import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { sample, buildRuntime, createSampler } from "@motionc/cli";
import { cases } from "../apps/playground/references/cases.ts";
import { playbackTime } from "../apps/playground/references/player.ts";
import { expected, verdict } from "../apps/playground/references/validation.ts";
const get = (id: string) => cases.find((c) => c.id === id)!.ir;

test("Primer timing includes the pulse peak and overshooting scale", () => {
  assert.equal(sample(get("pulse"), 200)[0].values.opacity, 1);
  assert.equal(sample(get("pulse"), 2000)[0].values.opacity, 0.3);
  assert.ok(sample(get("scale-in"), 90)[0].values.scaleX! > 1);
  assert.equal(sample(get("fade-in"), 0)[0].values.opacity, 0);
  assert.equal(sample(get("fade-out"), 1000)[0].values.opacity, 0);
});
test("Material opacity switches at 35% and forward/back scales reverse", () => {
  for (const [id, exit, entry] of [
    ["through", 1, 0.92],
    ["forward", 1.1, 0.8],
    ["back", 0.8, 1.1],
  ] as const) {
    const read = createSampler(buildRuntime(get(id)));
    assert.deepEqual(
      read(140).map((l) => l.values.opacity),
      [0, 0],
    );
    assert.equal(read(70)[0].values.opacity, 0.5);
    assert.equal(read(270)[1].values.opacity, 0.5);
    assert.equal(read(0)[1].values.scaleX, entry);
    assert.equal(read(400)[0].values.scaleX ?? 1, exit);
  }
});
test("Figma board uses three staggered rows and holds boundary values", () => {
  const read = createSampler(buildRuntime(get("board")));
  assert.equal(read(0).length, 12);
  assert.deepEqual(
    read(500)
      .filter((l) => l.binding.startsWith("Position"))
      .map((l) => l.values.x),
    [0, -16, -32],
  );
  assert.equal(read(500)[6].values.rotation, -45);
  assert.equal(read(500)[5].values.scaleX, 0.7);
  assert.equal(read(1000)[11].values.opacity, 1);
});
test("preset script refuses occupied files and requests the modeled styles in a stub", () => {
  const code = readFileSync("apps/playground/references/figma.js", "utf8");
  const page = { children: [{}] };
  const root = { children: [page] };
  const run = (figma: object) => runInNewContext(code, { figma });
  assert.throws(() => run({ currentPage: page, root }), /fresh empty/);
  page.children = [];
  const styles = ["Position", "Scale", "Rotation", "Opacity"];
  const calls: unknown[][] = [];
  const figma = {
    root,
    currentPage: page,
    util: { solidPaint: (x: string) => x },
    viewport: { scrollAndZoomIntoView() {} },
    motion: {
      figmaAnimationStyles: () => styles.map((styleId) => ({ styleId })),
    },
    createEllipse: () => ({ resize() {} }),
    createFrame: () => ({
      resize() {},
      appendChild() {},
      timelines: [{ id: "time" }],
      setTimelineDuration(k: string, duration: number) {
        assert.equal(duration, 1);
      },
      name: "",
      animationStyles: [] as { id: string; styleId: string }[],
      applyAnimationStyle(
        styleId: string,
        {
          duration,
          timelineOffset,
          props,
        }: {
          duration: number;
          timelineOffset: number;
          props: {
            type: string;
            distance?: number;
            amount?: number;
            easing: { type: string };
          };
        },
      ) {
        this.animationStyles.push({ id: "fixture", styleId });
        calls.push([
          this.name,
          styleId,
          duration,
          timelineOffset,
          props.type,
          props.distance ?? props.amount,
          props.easing.type,
        ]);
        return "fixture";
      },
    }),
  };
  run(figma);
  assert.deepEqual(
    calls,
    get("board").layers.map(({ id }, i) => [
      id,
      styles[i % 4],
      0.5,
      Math.floor(i / 4) / 4,
      ["slide_in", "scaleIn", "rotateIn", "fadeIn"][i % 4],
      [32, 40, 90, 0][i % 4],
      "LINEAR",
    ]),
  );
});

test("reference clocks are independent of the compiler input", () => {
  assert.deepEqual(cases.map((c) => c.id).sort(), Object.keys(expected).sort());
  for (const { id, ir } of cases) {
    assert.equal(ir.duration, expected[id].duration, id);
    assert.equal(ir.loop, !!expected[id].loop, id);
  }
});
test("looping pulse wraps without a pause and one-shot examples hold", () => {
  const pulse = get("pulse");
  for (const t of [0, 1, 200, 1999, 2000, 2200, 4200])
    assert.equal(playbackTime(pulse, t), t % 2000);
  assert.equal(playbackTime(pulse, -1), 0);
  const fade = get("fade-in");
  assert.equal(playbackTime(fade, 1200), 1000);
  assert.equal(playbackTime(fade, 1500), 0);
});
test("an exact round trip cannot mask a frozen, mistimed or shifted view", () => {
  const baseline = {
    timelineExact: true,
    sampleParity: true,
    timingMatches: true,
    seekMatches: true,
    maxDelta: 0,
    anchorDelta: 0,
    referenceMoved: true,
    runtimeMoved: true,
    maxRGB: 0,
    changedPixelFraction: 0,
  };
  assert.equal(verdict(baseline).passed, true);
  assert.equal(
    verdict({ ...baseline, id: "pulse", playbackClock: false }).checks.timing,
    false,
  );
  for (const [field, change] of Object.entries({
    timing: { timingMatches: false },
    activity: { referenceMoved: false, runtimeMoved: false },
    properties: { anchorDelta: 0.5 },
    pixels: { maxRGB: 5 },
    timeline: { sampleParity: false },
  })) {
    const result = verdict({ ...baseline, ...change });
    assert.equal(result.passed, false, field);
    assert.equal(
      result.checks[field as keyof typeof result.checks],
      false,
      field,
    );
  }
});
