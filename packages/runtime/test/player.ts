import assert from "node:assert/strict";
import test from "node:test";
import { bindSampler, clipInfo, createSampler } from "@motionc/runtime";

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
