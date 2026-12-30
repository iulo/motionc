import assert from "node:assert/strict";
import test from "node:test";
import {
  bindSampler,
  clipInfo,
  createSampler,
  createColumnSampler,
  createTrackReader,
} from "@motionc/runtime";

test("standalone player samples a sparse opacity track and wraps", () => {
  const clip: import("@motionc/runtime").RuntimeClip = [
    "mc",
    100,
    1,
    [["tag", 32, 0]],
    [[0, 0, 0]],
    [[0, 100]],
    [[0, 1]],
    [[0, 0]],
    ["linear"],
  ];
  const at = createSampler(clip);
  assert.equal(at(150)[0].values.opacity, 0.5);
  assert.deepEqual(clipInfo(clip), {
    durationMs: 100,
    loop: true,
    events: [],
    precision: "exact",
    markers: {},
  });
  let opacity;
  bindSampler(clip, { tag: (values) => (opacity = values.opacity) })(-25);
  assert.equal(opacity, 0.75);
});

test("balanced samples stay consistent across holds, linear segments, seeks and wraps", () => {
  const clip: import("@motionc/runtime").RuntimeClip = [
    "mc",
    400,
    3,
    [["icon", 1, 0]],
    [[0, 0, 0]],
    [[20, 120, 220, 320]],
    [[0, 90, 0, 90]],
    [[0, 1, 0, 1]],
    ["ease", "linear"],
  ];
  const sample = createSampler(clip);
  const at = (ms: number) => sample(ms)[0].values.x!;
  const cold = (ms: number) => createSampler(clip)(ms)[0].values.x!;
  for (const stop of [0, 20, 160, 320, 390, 400]) {
    at(50);
    at(stop);
    assert.equal(at(51), cold(51));
  }
  at(50);
  assert.equal(at(251), cold(251));
  assert.equal(at(250), cold(250));
  assert.equal(at(290), cold(290));
  assert.equal(at(451), cold(451));
});

test("balanced samplers and track readers isolate clocks sharing a curve", () => {
  const clip: import("@motionc/runtime").RuntimeClip = [
    "mc",
    200,
    2,
    [["icon", 3, 0, 1]],
    [
      [0, 0, 0],
      [1, 0, 0],
    ],
    [
      [0, 200],
      [0, 195],
    ],
    [[0, 1]],
    [[0, 0]],
    ["ease"],
  ];
  const sample = createSampler(clip),
    other = createSampler(clip);
  const x = createTrackReader(clip, 0),
    y = createTrackReader(clip, 1);
  for (let t = 1; t < 195; t++) {
    other(200 - t);
    const pose = sample(t)[0].values;
    assert.equal(pose.x, x.sample(t));
    assert.equal(pose.y, y.sample(t));
  }
});

test("held columns update across skipped intervals, ties, wraps and reverse seeks", () => {
  const clip: import("@motionc/runtime").RuntimeClip = [
    "mc",
    100,
    1,
    [],
    [
      [0, 0, 0],
      [1, 1, 1],
      [0, 2, 0],
      [2, 3, 2],
    ],
    [[40, 50, 50, 60], [10, 30], [75]],
    [[2, 2, 4, 4], [1, 3], [0, 10, 20, 30], [-0]],
    [[0, 0, 0, 0], [0, 0], [0]],
    ["linear"],
  ];
  for (const flags of [1, 3]) {
    clip[2] = flags;
    const read = createColumnSampler(clip);
    const readers = clip[4].map((_, i) => createTrackReader(clip, i));
    for (const t of [
      95, 96, 0, 1, 10, 20, 30, 31, 40, 45, 50, 55, 60, 61, 75, 99, 100, -1,
      150, 5, 95, 5,
    ]) {
      assert.deepEqual(
        [...read(t)],
        readers.map((r) => r.sample(t)),
      );
    }
    assert.deepEqual([...read(50)], [4, 3, 20, -0]);
    assert.deepEqual([...read(45)], [2, 3, 5, -0]);
  }
});

test("a failed sample cannot leave partially updated held values", () => {
  const clip: import("@motionc/runtime").RuntimeClip = [
    "mc",
    100,
    0,
    [],
    [
      [0, 0, 0],
      [1, 1, 1],
    ],
    [
      [0, 10],
      [20, 80],
    ],
    [
      [1, 2],
      [0, Number.MAX_VALUE],
    ],
    [
      [0, 0],
      [1, 1],
    ],
    ["linear", [0.5, 3, 0.5, 3]],
  ];
  const read = createColumnSampler(clip);
  assert.equal(read(0)[0], 1);
  assert.throws(() => read(50), /sample overflow/);
  assert.equal(read(0)[0], 1);
});

test("shared clock edges use the union of column changes without editing keys", () => {
  const clip: import("@motionc/runtime").RuntimeClip = [
    "mc",
    100,
    0,
    [],
    [
      [0, 0, 0],
      [0, 1, 0],
      [0, 2, 0],
      [0, 3, 0],
    ],
    [[0, 10, 20, 40, 50, 60, 70, 100]],
    [
      [1, 1, 1, 2, 2, 2, 2, 2],
      [0, 0, 1, 1, 1, 1, 1, 1],
      [3, 3, 3, 3, 3, 4, 4, 4],
      [9, 9, 9, 9, 9, 9, 9, 9],
    ],
    [[0, 0, 0, 0, 0, 0, 0, 0]],
    ["linear"],
  ];
  const sample = createColumnSampler(clip);
  const readers = clip[4].map((_, i) => createTrackReader(clip, i));
  for (const t of [
    2, 3, 10, 15, 20, 39, 42, 58, 60, 62, 98, 100, 3, 80, 10, 0,
  ]) {
    assert.deepEqual(
      [...sample(t)],
      readers.map((r) => r.sample(t)),
    );
  }
  assert.equal(readers[0].length, 8);
});

test("reused sampler plans isolate cursors, output buffers and precision", () => {
  const clip: import("@motionc/runtime").RuntimeClip = [
    "mc",
    100,
    4,
    [["x", 3, 0, 1]],
    [
      [0, 0, 0],
      [0, 1, 0],
    ],
    [[0, 20, 20, 45, 70, 100]],
    [
      [1, 1, 2, 5, 7, 7],
      [6, 6, 5, 10, 11, 11],
    ],
    [[0, 0, 0, 0, 0, 0]],
    ["ease-in"],
    { i: [[1, 4]] },
  ];
  const first = createColumnSampler(clip),
    other = createColumnSampler(clip);
  const borrowed = first(26.53);
  const original = Array.from(borrowed);
  for (const t of [0, 40, 70, 100, 69, 200, -1]) other(t);
  assert.deepEqual([...borrowed], original);
  clip[2] |= 2;
  const balanced = createColumnSampler(clip);
  const fresh = createColumnSampler(structuredClone(clip));
  for (const t of [100, 20, 32.333, 44, 62, 1])
    assert.deepEqual([...balanced(t)], [...fresh(t)]);
  assert.deepEqual([...first(26.53)], original);
});

test("full-length linear columns preserve ties, endpoints and independent seeks", () => {
  for (const flags of [0, 1, 2, 3]) {
    const clip: import("@motionc/runtime").RuntimeClip = [
      "mc",
      100,
      flags,
      [["dot", 3, 0, 1]],
      [
        [0, 0, 0],
        [1, 1, 0],
      ],
      [
        [0, 0, 25, 25, 50, 100, 100],
        [0, 5, 13, 13, 13, 50, 100],
      ],
      [
        [5, 7, 8, 1, 1, 4, 3],
        [0, 0, 1, 2, 3, 1, 0],
      ],
      [[0, 0, 0, 0, 0, 0, 0]],
      ["linear"],
      { m: { jump: 25 } },
    ];
    const sample = createColumnSampler(clip),
      second = createColumnSampler(clip);
    const readers = clip[4].map((_, i) => createTrackReader(clip, i));
    for (const t of [
      0,
      0.00001,
      25,
      13,
      13.1,
      30,
      50,
      99.9999,
      100,
      120,
      -1,
      -100,
      -Number.MIN_VALUE,
      0,
    ]) {
      const v = sample(t);
      second(100 - t);
      assert.deepEqual(
        [...v],
        readers.map((r) => r.sample(t)),
      );
    }
    assert.throws(() => sample(NaN), /finite/);
    assert.throws(() => sample(Infinity), /finite/);
  }
});

test("packed full-length linear tracks decode before selecting a sampler", () => {
  const clip: import("@motionc/runtime").RuntimeClip = [
    "mc",
    30,
    4,
    [["dot", 3, 0, 1]],
    [
      [0, 0, 0],
      [1, 1, 0],
    ],
    [
      [0, 1, 2],
      [0, 2, 1],
    ],
    [
      [0, 100, 200],
      [1, 2, 3],
    ],
    [[0, 0, 0]],
    ["linear"],
    { t: [0, 10, 20, 30], s: [[0, 100, 1]] },
  ];
  const f = createSampler(clip);
  assert.deepEqual(f(10)[0].values, { x: 1, y: 1.5 });
  assert.deepEqual(f(30)[0].values, { x: 2, y: 3 });
  assert.deepEqual(f(0)[0].values, { x: 0, y: 1 });
});
