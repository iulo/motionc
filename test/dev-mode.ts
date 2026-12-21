import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { importDevMode, sample } from "@motionc/cli";
const source = readFileSync("examples/orbit.json", "utf8");
const data = () => JSON.parse(source);
test("Dev Mode clip with outgoing easing, radians, vector and loop", () => {
  const { ir, diagnostics } = importDevMode(data());
  assert.ok(diagnostics.length);
  assert.equal(ir.duration, 2000);
  const pose = sample(ir, 1000)[0].values;
  assert.equal(pose.rotation, 90);
  assert.ok(Math.abs(pose.x! - 12 * 0.3153568) < 1e-6);
  assert.equal(sample(ir, 2000)[0].values.y, 2);
  const cli = spawnSync(
    process.execPath,
    [
      "packages/cli/dist/cli.js",
      "import",
      "examples/orbit.json",
      "--format",
      "figma-dev",
    ],
    { encoding: "utf8" },
  );
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), ir);
  assert.ok(JSON.parse(cli.stderr).diagnostics.length);
});
test("reject incompatible timelines and unsupported CSS", () => {
  for (const [from, to] of [
    ["2s", "3s"],
    ["ease-in", "spring"],
    ["12px", "calc(5px)"],
    ["translate:", "width:"],
    ["turn 2s", "missing 2s"],
    ["100%", "90%"],
    ["linear", "linear alternate"],
    ["infinite", "2"],
    ["0rad; } 100%", "var(--x); } 100%"],
  ]) {
    assert.throws(
      () => importDevMode(JSON.parse(source.replace(from, to))),
      from,
    );
  }
  const a = data();
  a.timelineCohorts[0].memberNodeIds = [];
  assert.throws(() => importDevMode(a));
});
test("custom axes, explicit linear default and inert motionDev text", () => {
  const a = data();
  const snippets = a.nodes[0].codeSnippets;
  snippets.motionDev = "throw Error('not data')";
  const values = {
    "--motion-scale-x": 2,
    "--motion-scale-y": 3,
    "--motion-translate-x": 4,
    "--motion-translate-y": 5,
    "--motion-rotate": Math.PI,
    opacity: 1,
  };
  const entries = Object.entries(values);
  snippets.css =
    "animation: " +
    entries.map((_, i) => "ch" + i + " 2000ms linear").join(", ") +
    "; animation-iteration-count: infinite; " +
    entries
      .map(
        ([p, v], i) =>
          "@keyframes ch" +
          i +
          " { 0% { " +
          p +
          ": 0; } 100% { " +
          p +
          ": " +
          v +
          "; } }",
      )
      .join(" ");
  assert.deepEqual(sample(importDevMode(a).ir, 1000)[0].values, {
    scaleX: 1,
    scaleY: 1.5,
    x: 2,
    y: 2.5,
    rotation: 90,
    opacity: 0.5,
  });
});
test("single pass, shared scale and px translations", () => {
  const a = data();
  a.timelineCohorts[0].loopMode = "once";
  a.nodes[0].codeSnippets.css =
    "animation: grow 2s linear, move 2s linear; @keyframes grow {0% {--scale-transform: 1;} 100% {--scale-transform: 2;}} @keyframes move {0% {--translateX-transform: 0px;} 100% {--translateX-transform: -8px;}}";
  assert.deepEqual(sample(importDevMode(a).ir, 2100)[0].values, {
    scaleX: 2,
    scaleY: 2,
    x: -8,
  });
});
