import test from "node:test";
import assert from "node:assert/strict";
import {
  bindUI,
  buildRuntime,
  expandRuntime,
  parseIR,
  sample,
  verifyBalanced,
  verifyExact,
  type IR,
} from "@motionc/cli";
import {
  clipPrecision,
  createTrackReader,
  createSampler,
  trackIndex,
  type Prop,
} from "@motionc/runtime";
import { cases } from "../apps/playground/references/cases.ts";

const ir = parseIR({
  version: 1,
  duration: 100,
  loop: true,
  boundary: "hold",
  events: [{ time: 42.123456, name: "go" }],
  layers: [
    {
      id: "layer",
      binding: "icon",
      channels: { x: 0, y: 1, scaleY: 1, frame: 2 },
    },
  ],
  tracks: [
    [
      [0, 1.234567, [1, -0.1, 0, 1.1]],
      [91.987654, 50.012345, "linear"],
    ],
    [
      [0, 0.123456, "ease"],
      [33.333333, 1, "linear"],
      [33.333333, 0.234567, ["steps", 4, "start"]],
      [100, 1, "linear"],
    ],
    [
      [0, 3, ["steps", 1, "end"]],
      [40, 8, ["steps", 1, "end"]],
    ],
  ],
});
test("balanced projects shared columns once and retains bindings, cues, ties and discrete frames", () => {
  const clip = buildRuntime(ir);
  assert.equal(clipPrecision(clip), "balanced");
  assert.deepEqual(clip, buildRuntime(ir, { precision: "balanced" }));
  const decoded = expandRuntime(JSON.parse(JSON.stringify(clip)));
  assert.deepEqual(decoded.events, ir.events);
  assert.deepEqual(decoded.tracks[2], ir.tracks[2]);
  assert.deepEqual(decoded.tracks[0][1], [91.987654, 50.01, "linear"]);
  assert.deepEqual(decoded.tracks[1][2], [
    33.333333,
    0.2346,
    ["steps", 4, "start"],
  ]);
  assert.ok(verifyBalanced(ir, decoded).ok);
  assert.ok(!verifyExact(ir, decoded).ok);
  const reader = createTrackReader(clip, trackIndex(clip, "icon", "x")),
    play = createSampler(clip);
  for (const t of [-10, 0, 45.993827, 33.333333, 40, 99, 100])
    assert.equal(reader.sample(t), play(t)[0].values.x);
  const targets = [
    {
      from: "icon",
      key: "badge",
      channels: Object.keys(ir.layers[0].channels),
    },
  ];
  const bound = bindUI(ir, "ir", targets).clip!;
  assert.equal(clipPrecision(bound), "balanced");
  assert.equal(createSampler(bound)(0)[0].binding, "badge");
  assert.deepEqual(expandRuntime(bound).tracks, decoded.tracks);
  const exact = buildRuntime(ir, { precision: "exact" });
  assert.equal(clipPrecision(exact), "exact");
  assert.ok(verifyExact(ir, expandRuntime(exact)).ok);
  assert.throws(() => buildRuntime(ir, { precision: "fast" as never }));
  Reflect.set(clip, 9, "?");
  assert.throws(() => expandRuntime(clip));
  assert.throws(() => createSampler(clip));
});
test("unsafe overshoot or span falls back to exact for the entire clip", () => {
  for (const [y, v] of [
    [100, 50],
    [1, 1e7],
  ]) {
    const input = structuredClone(ir);
    input.tracks[0][0][2] = [0, y, 1, 1];
    input.tracks[0][1][1] = v;
    assert.deepEqual(
      buildRuntime(input),
      buildRuntime(input, { precision: "exact" }),
    );
  }
});
function compare(source: IR) {
  const clip = buildRuntime(source);
  assert.equal(clipPrecision(clip), "balanced");
  const read = createSampler(clip);
  for (let i = -1; i <= 512; i++) {
    const t = (i / 512) * source.duration;
    const actual = read(t);
    for (const [j, { binding, values }] of sample(source, t).entries()) {
      assert.equal(actual[j].binding, binding);
      for (const prop of Object.keys(values) as Prop[]) {
        const limit =
          prop === "frame"
            ? 0
            : ["x", "y", "rotation"].includes(prop)
              ? 0.01
              : 0.0001;
        assert.ok(
          Math.abs(actual[j].values[prop]! - values[prop]!) <= limit,
          prop + " at " + t,
        );
      }
    }
  }
}
test("balanced samples stay within channel budgets on flat curves and public references", () => {
  compare(ir);
  for (const item of cases) compare(item.ir);
});
