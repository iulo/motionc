import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { createSampler } from "@motionc/cli/runtime";
import { createSampler as standalone } from "@motionc/runtime";

test("CLI entry reads the example and keeps the runtime subpath", () => {
  const json = execFileSync(
    process.execPath,
    ["bin/motionc.js", "import", "../../examples/figma/fade.json"],
    { encoding: "utf8" },
  );
  assert.equal(JSON.parse(json).layers.length, 1);
  assert.equal(createSampler, standalone);
});
