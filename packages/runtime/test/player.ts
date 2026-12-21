import assert from "node:assert/strict";
import test from "node:test";
import {
  bindSampler,
  clipInfo,
  createSampler,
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
  assert.deepEqual(clipInfo(clip), { durationMs: 100, loop: true, events: [] });
  let opacity;
  bindSampler(clip, { tag: (values) => (opacity = values.opacity) })(-25);
  assert.equal(opacity, 0.75);
});

test("balanced clocks reset across holds, linear segments, seeks and wraps", () => {
  const clip: import("@motionc/runtime").RuntimeClip = [
    "mc",
    -400,
    [["icon", 1, 0]],
    [[0, 0, 0]],
    [[20, 120, 220, 320]],
    [[0, 90, 0, 90]],
    [[0, 1, 0, 1]],
    ["ease", "linear"],
    [],
    "b",
  ];
  const sample = createSampler(clip);
  const at = (ms: number) => sample(ms)[0].values.x!;
  const cold = (ms: number) => createSampler(clip)(ms)[0].values.x!;
  // Each re-entry is close enough to reuse a stale prediction if not reset.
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
    [],
    "b",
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
