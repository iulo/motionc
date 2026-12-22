import assert from "node:assert/strict";
import test from "node:test";
import { captureMotion } from "@motionc/figma/capture";
import { compileCapture } from "@motionc/figma";
import spin from "../../../examples/figma/spin.json" with { type: "json" };

test("collector result compiles through the package entry", () => {
  const frame = {
    ...spin.nodes[0],
    timelines: [{ id: "demo", duration: spin.duration }],
  };
  const raw = captureMotion(frame, true);
  const { runtime, report } = compileCapture(raw);
  assert.equal(runtime[1], spin.duration * 1000);
  assert.equal(runtime[2] & 1, 1);
  assert.equal(report.rootId, frame.id);
  assert.equal(report.timelineExact, true);
});
