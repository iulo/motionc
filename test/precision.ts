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
  clipInfo,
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
  assert.equal(clipInfo(clip).precision, "balanced");
  assert.deepEqual(clip, buildRuntime(ir, { precision: "balanced" }));
  const decoded = expandRuntime(JSON.parse(JSON.stringify(clip)));
  assert.deepEqual(decoded.events, ir.events);
  assert.deepEqual(decoded.tracks[2], ir.tracks[2]);
  assert.deepEqual(decoded.tracks[0][1], [91.987654, 50, "linear"]);
  assert.deepEqual(decoded.tracks[1][2], [
    33.333333,
    0.235,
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
  assert.equal(clipInfo(bound).precision, "balanced");
  assert.equal(createSampler(bound)(0)[0].binding, "badge");
  assert.deepEqual(expandRuntime(bound).tracks, decoded.tracks);
  const exact = buildRuntime(ir, { precision: "exact" });
  assert.equal(clipInfo(exact).precision, "exact");
  assert.ok(verifyExact(ir, expandRuntime(exact)).ok);
  assert.throws(() => buildRuntime(ir, { precision: "fast" as never }));
  Reflect.set(clip, 2, { p: "?" });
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
  assert.equal(clipInfo(clip).precision, "balanced");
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
            : prop === "rotation"
              ? 0.05
              : ["x", "y"].includes(prop)
                ? 0.1
                : 0.001;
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

test("balanced preserves subtle transitions and rejects excessive overshoot", () => {
  const source = parseIR({
    ...ir,
    layers: [
      { id: "icon", binding: "icon", channels: { x: 0, y: 1, opacity: 2 } },
    ],
    tracks: [
      [
        [0, 0.01, "linear"],
        [100, 0.02, "linear"],
      ],
      [
        [0, 0.04, [0.5, 3, 0.5, -2]],
        [100, 1.04, "linear"],
      ],
      [
        [0, 0.0001, "linear"],
        [100, 0.0002, "linear"],
      ],
    ],
  });
  const clip = buildRuntime(source);
  assert.equal(clipInfo(clip).precision, "balanced");
  assert.ok(verifyExact(source, expandRuntime(clip)).ok);
  compare(source);
});

test("shortening a value cannot break a smaller shared column", () => {
  const source = parseIR({
    ...ir,
    layers: [{ id: "a", binding: "a", channels: { x: 0, scaleX: 1 } }],
    tracks: [
      [
        [0, 1.23, "linear"],
        [100, 2.34, "linear"],
      ],
      [
        [0, 1.23, "ease"],
        [100, 2.34, "linear"],
      ],
    ],
  });
  const clip = buildRuntime(source);
  assert.equal(clip[6].length, 1);
  assert.ok(verifyExact(source, expandRuntime(clip)).ok);
});

test("balanced selects smaller wire data and still detects altered values", () => {
  const source = parseIR({
    ...ir,
    layers: [{ id: "a", binding: "a", channels: { x: 0, opacity: 1 } }],
    tracks: [
      Array.from({ length: 100 }, (_, i) => [i, i + 0.1234, "linear"]),
      Array.from({ length: 100 }, (_, i) => [i, i / 100 + 0.004321, "linear"]),
    ],
  });
  const clip = buildRuntime(source);
  assert.equal(clipInfo(clip).precision, "balanced");
  const decoded = expandRuntime(clip);
  assert.ok(verifyBalanced(source, decoded).ok);
  assert.equal(decoded.tracks[0][0][1], 0.12);
  assert.equal(decoded.tracks[1][0][1], 0.004);
  const altered = structuredClone(decoded);
  altered.tracks[0][0][1] += 0.001;
  assert.equal(verifyBalanced(source, altered).ok, false);
  compare(source);
});

test("flags preserve fractional duration and equal-size precision tags", () => {
  for (const loop of [false, true]) {
    const source = parseIR({
      ...ir,
      duration: 100.125,
      loop,
      events: [],
      tracks: ir.tracks.map((keys) =>
        keys.map(([t, v, c]) => [t, Math.round(v), c]),
      ),
    });
    const sizes = [];
    for (const precision of ["exact", "balanced"] as const) {
      const clip = buildRuntime(source, { precision });
      assert.equal(clip.length, 9);
      assert.equal(clip[2], Number(loop) + (precision === "balanced" ? 2 : 0));
      assert.equal(clip[1], source.duration);
      assert.equal(clipInfo(clip).precision, precision);
      assert.equal(clipInfo(clip).loop, loop);
      assert.equal(expandRuntime(clip).loop, loop);
      sizes.push(JSON.stringify(clip).length);
    }
    assert.equal(sizes[0], sizes[1]);
  }
});

test("runtime and compiler reject legacy clips, invalid durations and unknown flags", () => {
  const clip = buildRuntime(ir);
  for (const [index, value] of [
    [1, -100],
    [1, 0],
    [1, Infinity],
    [2, 4],
    [2, 2 ** 32],
    [2, -1],
    [2, 1.25],
    [2, "1"],
    [2, undefined],
    [2, { p: "b" }],
    [9, { p: "b", e: ir.events }],
  ] as const) {
    const broken = structuredClone(clip);
    Reflect.set(broken, index, value);
    assert.throws(() => expandRuntime(broken));
    assert.throws(() => createSampler(broken));
    assert.throws(() => createTrackReader(broken, 0));
    assert.throws(() => clipInfo(broken));
  }
});

test("rotation shares its stricter budget with position even on overshoot", () => {
  const source = parseIR({
    ...ir,
    layers: [{ id: "a", binding: "a", channels: { x: 0, rotation: 0 } }],
    tracks: [
      Array.from({ length: 100 }, (_, i) => [i, i + 0.049, [0.5, 1.5, 0.5, 1]]),
    ],
  });
  const clip = buildRuntime(source);
  assert.equal(clipInfo(clip).precision, "balanced");
  assert.equal(expandRuntime(clip).tracks[0][0][1], 0.05);
  compare(source);
});
