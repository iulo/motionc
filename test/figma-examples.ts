import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildRuntime,
  expandRuntime,
  importFigma,
  sample,
  verifyExact,
} from "@motionc/cli";
import { createSampler } from "@motionc/runtime";

const cubic = [0.5, 0, 0.5, 1];
const spinScale = [
  [0, 1, cubic],
  [10000, 2, "linear"],
];
const statScale = [
  [0, 1, "ease-out"],
  [350, 1.18, "ease-in-out"],
  [750, 1, "linear"],
  [2000, 1, "linear"],
];
const cases: Record<string, [number, Record<string, unknown>]> = {
  spin: [
    10000,
    {
      rotation: [
        [0, 0, cubic],
        [10000, 360, "linear"],
      ],
      scaleX: spinScale,
      scaleY: spinScale,
    },
  ],
  stat: [2000, { scaleX: statScale, scaleY: statScale }],
  slide: [
    1000,
    {
      x: [
        [0, 0, "ease-out"],
        [1000, 120, "linear"],
      ],
    },
  ],
  fade: [
    3000,
    {
      opacity: [
        [2000, 0, "ease-out"],
        [2500, 1, "linear"],
      ],
    },
  ],
};

for (const [name, [duration, expected]] of Object.entries(cases)) {
  test("Figma guide timing and runtime parity: " + name, () => {
    const ir = importFigma(
      JSON.parse(readFileSync("examples/figma/" + name + ".json", "utf8")),
    );
    assert.equal(ir.duration, duration);
    assert.equal(ir.loop, true);
    assert.equal(ir.layers.length, 1);
    const channels = Object.entries(ir.layers[0].channels);
    assert.deepEqual(
      Object.fromEntries(channels.map(([p, index]) => [p, ir.tracks[index]])),
      expected,
    );
    const clip = JSON.parse(
      JSON.stringify(buildRuntime(ir, { precision: "exact" })),
    );
    assert.ok(verifyExact(ir, expandRuntime(clip)).ok);
    const play = createSampler(clip);
    for (let i = 240; i >= -1; i--) {
      const time = (duration * i) / 120;
      assert.deepEqual(play(time), sample(ir, time));
    }
    for (const keys of ir.tracks) {
      for (const [at] of keys)
        for (const t of [at - 1e-8, at, at + 1e-8])
          assert.deepEqual(play(t), sample(ir, t));
    }
    if (name === "fade") {
      assert.equal(play(1999)[0].values.opacity, 0);
      assert.equal(play(2500)[0].values.opacity, 1);
      assert.equal(play(2999)[0].values.opacity, 1);
      assert.equal(play(3000)[0].values.opacity, 0);
    }
  });
}
