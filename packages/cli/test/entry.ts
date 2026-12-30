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

test("pack-clips and unpack-clips preserve runtime data and refuse overwrites", async () => {
  const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import(
    "node:fs"
  );
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "clip-list-"));
  try {
    const file = join(dir, "list.json"),
      output = join(dir, "encoded.json");
    const row = Array.from({ length: 240 }, (_, i) =>
      Math.fround(((i * 7817) % 100000) / 100000),
    );
    const data = [
      [
        "mc",
        300,
        0,
        [["dot", 1, 0]],
        [[0, 0, 0]],
        [row.map((_, i) => i)],
        [row],
        [row.map(() => 0)],
        ["linear"],
      ],
    ];
    writeFileSync(file, JSON.stringify(data));
    const run = (...args: string[]) =>
      execFileSync(process.execPath, ["bin/motionc.js", ...args], {
        encoding: "utf8",
        stdio: "pipe",
      });
    run("pack-clips", file, "-o", output);
    assert.equal(JSON.parse(readFileSync(output, "utf8")).format, "mc-pack");
    assert.deepEqual(JSON.parse(run("unpack-clips", output)), data);
    assert.throws(() => run("pack-clips", file, "-o", output));
    assert.throws(() => run("pack-clips", file, "--precision", "balanced"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
