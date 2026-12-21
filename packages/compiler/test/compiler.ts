import assert from "node:assert/strict";
import test from "node:test";
import {
  bindTimeline,
  expandRuntime,
  importCSS,
  verifyExact,
} from "@motionc/compiler";

test("core can compile and bind a CSS timeline without the Figma importer", () => {
  const ir = importCSS("@keyframes a {from {opacity:0} to {opacity:1}}", 200);
  const key = ir.layers[0].binding;
  const { clip, report } = bindTimeline(
    { ir, labels: new Map(), diagnostics: [], source: "css" },
    [{ key, channels: ["opacity"] }],
  );
  assert.equal(report.ok, true);
  assert.equal(verifyExact(ir, expandRuntime(clip)).ok, true);
});
