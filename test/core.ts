import test from "node:test";
import assert from "node:assert/strict";
import {
  sample,
  parseIR,
  optimize,
  verify,
  importCSS,
  importFigma,
} from "@motionc/cli";
import { readFileSync } from "node:fs";
const read = (name: string) => readFileSync("examples/" + name, "utf8");
const make = (frames: unknown, loop = false) =>
  parseIR({
    version: 1,
    duration: 100,
    loop,
    boundary: "hold",
    events: [{ time: 10, name: "cue" }],
    layers: [{ id: "a", binding: "A", channels: { x: 0 } }],
    tracks: [frames],
  });
const x = (ir: ReturnType<typeof parseIR>, t: number) =>
  sample(ir, t)[0].values.x!;
test("seek backwards, ties, exact endpoints and negative wrap", () => {
  const ir = make([
    [10, 1, "linear"],
    [50, 5, "linear"],
    [50, 7, "linear"],
    [90, 9, "linear"],
  ]);
  assert.deepEqual(
    [120, 90, 50, 30, 0, -1].map((t) => x(ir, t)),
    [9, 9, 7, 3, 1, 1],
  );
  const loop = parseIR({ ...ir, loop: true });
  assert.deepEqual(
    [100, -10, 150].map((t) => x(loop, t)),
    [1, 9, 7],
  );
});
test("Bezier inversion and step boundaries", () => {
  const track = (c: unknown) =>
    make([
      [0, 0, c],
      [100, 1, "linear"],
    ]);
  assert.ok(Math.abs(x(track([0.42, 0, 1, 1]), 50) - 0.3153568) < 1e-6);
  assert.deepEqual(
    [0, 49, 50, 100].map((t) => x(track(["steps", 2, "end"]), t)),
    [0, 0, 0.5, 1],
  );
  assert.equal(x(track(["steps", 2, "start"]), 0), 0.5);
});
test("lossless holds, event and mutation detection", () => {
  const a = make(
    [
      [0, 0, "linear"],
      [10, 0, "linear"],
      [80, 1, "linear"],
      [100, 1, "linear"],
    ],
    true,
  );
  const b = optimize(a);
  assert.equal(b.tracks[0].length, 2);
  assert.ok(verify(a, b).ok);
  assert.ok(!verify(a, { ...b, events: [] }).ok);
  const bad = structuredClone(b);
  bad.tracks[0][1][1] = 2;
  assert.ok(!verify(a, bad).ok);
});
test("CSS and native snapshots", () => {
  const a = importCSS(read("dot.css"), 1000);
  const b = importFigma(JSON.parse(read("pulse.json")));
  assert.equal(sample(a, 500)[0].values.opacity, 0.5);
  assert.equal(sample(b, 499)[0].values.opacity, 0);
  assert.equal(sample(b, 500)[0].values.opacity, 1);
  assert.ok(verify(b, optimize(b)).ok);
  assert.throws(() =>
    importCSS(read("dot.css").replace("opacity", "color"), 1000),
  );
  assert.throws(() => importFigma({ code: "alert()" }));
});
test("preserve sequence triggers, ties, share immutable tracks", () => {
  const a = make([
    [0, 2, "linear"],
    [10, 2, "linear"],
    [10, 3, "linear"],
    [40, 3, "linear"],
  ]);
  const frames = [0, 10, 20, 100].map((t) => [t, 1, ["steps", 1, "end"]]);
  const ir = parseIR({
    ...a,
    layers: [{ id: "a", binding: "A", channels: { x: 0, y: 1, frame: 2 } }],
    tracks: [...a.tracks, ...a.tracks, frames],
  });
  const o = optimize(ir);
  assert.deepEqual(o.tracks[1], frames);
  assert.equal(o.layers[0].channels.y, 0);
  assert.deepEqual(
    o.tracks[0].map((k) => k[1]),
    [2, 3],
  );
  assert.throws(() => (o.tracks[0][0][1] = 9));
  assert.deepEqual(o, optimize(o));
  assert.ok(verify(ir, o).ok);
});
test("reject expressions, extra fields, curves, ambiguous CSS", () => {
  for (const value of ["var(--x)", "calc(1)", "1+2"])
    assert.throws(() =>
      importCSS(
        read("dot.css").replace("opacity: 0", "opacity: " + value),
        1000,
      ),
    );
  for (const value of ["spring", "steps(0,end)", "cubic-bezier(2,0,0,1)"])
    assert.throws(() =>
      importCSS(read("dot.css").replace("linear", value), 1000),
    );
  for (const value of ["BOUNCY", "UNKNOWN"])
    assert.throws(() =>
      importFigma(JSON.parse(read("pulse.json").replace("HOLD", value))),
    );
  assert.throws(() =>
    importFigma({ ...JSON.parse(read("pulse.json")), extra: 1 }),
  );
});
test("Phaser adapter with sprite double", async () => {
  const { applyPose } = await import("../examples/phaser.ts");
  const sprite = {};
  applyPose(importCSS(read("dot.css"), 1000), 500, new Map([["dot", sprite]]));
  assert.deepEqual(sprite, {
    x: 40,
    y: 20,
    alpha: 0.5,
    angle: 45,
    scaleX: 1.5,
    scaleY: 1.5,
  });
});
test("native start easing and CSS custom curves", () => {
  const data = JSON.parse(read("pulse.json"));
  data.easingAt = "start";
  assert.equal(sample(importFigma(data), 250)[0].values.opacity, 0.5);
  const css = read("dot.css").replaceAll("linear", "cubic-bezier(0.42,0,1,1)");
  assert.ok(
    Math.abs(sample(importCSS(css, 1000), 500)[0].values.opacity! - 0.3153568) <
      1e-6,
  );
  assert.ok(verify(importCSS(css, 1000), optimize(importCSS(css, 1000))).ok);
});
