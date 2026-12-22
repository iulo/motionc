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
    -100,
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
    -400,
    [["icon", 1, 0]],
    [[0, 0, 0]],
    [[20, 120, 220, 320]],
    [[0, 90, 0, 90]],
    [[0, 1, 0, 1]],
    ["ease", "linear"],
    { p: "b" },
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
    { p: "b" },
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
    -100,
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
  for (const precision of [undefined, "b"] as const) {
    clip[8] = precision ? { p: precision } : undefined;
    const read = createColumnSampler(clip);
    const readers = clip[3].map((_, i) => createTrackReader(clip, i));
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
