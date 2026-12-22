import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseIR,
  buildRuntime,
  expandRuntime,
  verifyExact,
  verifyBalanced,
  optimize,
  buildTrackModule,
} from "@motionc/compiler";
import { motionc } from "@motionc/compiler/vite";
import { clipInfo, createSampler } from "@motionc/runtime";
import { bindUI } from "@motionc/cli";
const path = "examples/markers.motion.json";
const source = readFileSync(path, "utf8");
const input = () => JSON.parse(source);
const expected = { originX: -20.123456, departAt: 120 };
const ir = parseIR(input());
test("JSON source resolves clip-wide markers before trimming, retiming and pooling", () => {
  assert.deepEqual(ir.markers, expected);
  assert.equal(optimize(ir).tracks[0].length, 2);
  assert.deepEqual(optimize(ir).markers, expected);
  const edited = input();
  edited.tracks[0].splice(1, 0, [20, 4, "linear"]);
  edited.tracks[0][3].key[0] = 180;
  assert.equal(parseIR(edited).markers?.departAt, 180);
  const tied = input();
  tied.tracks[0][0].key[0] = 50;
  assert.deepEqual(parseIR(tied).markers, expected);
  for (const layout of ["keys", "indexed"] as const)
    assert.ok(buildTrackModule(ir, layout).includes("departAt"));
});
test("invalid markers fail closed", () => {
  for (const change of [
    (x) => x.requiredMarkers.push("missing"),
    (x) => x.requiredMarkers.push("originX"),
    (x) => (x.tracks[0][0].mark = "departAt"),
    (x) => (x.tracks[0][0].take = "ease"),
    (x) => (x.tracks[0][0].mark = "  "),
    (x) => (x.tracks[0][0].mark = "__proto__"),
    (x) => (x.tracks[0][0].extra = 1),
    (x) => (x.markers = expected),
    (x) => (x.tracks[0][0].key[0] = 999),
  ] as ((x: ReturnType<typeof input>) => unknown)[]) {
    const bad = input();
    change(bad);
    assert.throws(() => parseIR(bad));
  }
  assert.throws(() =>
    parseIR({ ...ir, markers: JSON.parse('{"__proto__":7,"a":1}') }),
  );
});
for (const precision of ["exact", "balanced"] as const)
  test("marker roundtrip through Vite, binding and " + precision, () => {
    const clip = JSON.parse(
      JSON.stringify(buildRuntime(input(), { precision })),
    );
    assert.equal(clipInfo(clip).precision, precision);
    assert.deepEqual(clipInfo(clip).markers, expected);
    assert.deepEqual(clipInfo(clip).events, []);
    const decoded = expandRuntime(clip);
    assert.deepEqual(decoded.markers, expected);
    const verify =
      clipInfo(clip).precision === "balanced" ? verifyBalanced : verifyExact;
    assert.ok(verify(ir, decoded).ok);
    assert.equal(
      verify(ir, { ...decoded, markers: { ...expected, departAt: 121 } })
        .mismatch,
      "markers",
    );
    const result = motionc({ precision }).transform(source, path)!;
    assert.deepEqual(JSON.parse(result.code), clip);
    const { report, clip: bound } = bindUI(
      input(),
      "ir",
      [{ key: "other", from: "panel", channels: ["x"] }],
      { precision },
    );
    assert.ok(bound);
    assert.deepEqual(report.markers, expected);
    assert.deepEqual(clipInfo(bound).markers, expected);
    const noTags = input();
    delete noTags.requiredMarkers;
    noTags.tracks = ir.tracks;
    const plain = buildRuntime(noTags, { precision });
    assert.equal(plain[9]?.m, undefined);
    const a = createSampler(plain),
      b = createSampler(clip);
    for (const t of [0, 50, 120, 170, 390, 480, 0])
      assert.deepEqual(a(t), b(t));
    assert.throws(() =>
      expandRuntime([...clip.slice(0, 9), { m: { x: "wrong" } }]),
    );
  });
test("CLI supports markers throughout the IR pipeline", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "mc-markers-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function run(code: number, ...args: string[]) {
    const r = spawnSync(
      process.execPath,
      ["packages/cli/dist/cli.js", ...args],
      { encoding: "utf8" },
    );
    assert.equal(r.status, code, r.stderr);
    return r.stdout;
  }
  for (const target of ["module", "indexed"]) {
    const text = run(0, "build", path, "--target", target);
    const mod = await import(
      "data:text/javascript," + encodeURIComponent(text)
    );
    assert.deepEqual(mod.timeline.markers, expected);
  }
  const file = join(dir, "clip.json");
  run(0, "build", path, "--target", "runtime", "-o", file);
  assert.deepEqual(
    JSON.parse(run(0, "build", file, "--target", "markers")),
    expected,
  );
  assert.deepEqual(
    JSON.parse(run(0, "inspect", file, "--binding", "panel")).markers,
    expected,
  );
  assert.ok(JSON.parse(run(0, "verify", path, file)).ok);
  const clip = JSON.parse(readFileSync(file, "utf8"));
  clip[9].m.originX++;
  writeFileSync(file, JSON.stringify(clip));
  assert.equal(JSON.parse(run(3, "verify", path, file)).mismatch, "markers");
  const pack = join(dir, "pack");
  run(0, "pack", path, "--format", "ir", "-o", pack);
  run(0, "verify-pack", path, pack, "--format", "ir");
  for (const f of ["tracks", "summary"])
    assert.deepEqual(
      JSON.parse(readFileSync(join(pack, f + ".json"), "utf8")).markers,
      expected,
    );
  const broken = input();
  broken.tracks[0].shift();
  writeFileSync(file, JSON.stringify(broken));
  run(1, "build", file, "--target", "runtime");
});

import { compileCapture, importFigma } from "@motionc/figma";
test("snapshot markers follow converted time, rotation and the chosen vector component", () => {
  const data = JSON.parse(readFileSync("examples/pulse.json", "utf8"));
  const keys = data.nodes[0].animations.OPACITY.tracks[0].keyframes;
  keys[1].mark = "ready";
  data.requiredMarkers = ["ready"];
  assert.equal(
    importFigma(data).markers?.ready,
    keys[1].timelinePosition * 1000,
  );
  const capture = compileCapture(data, undefined, { precision: "exact" });
  assert.equal(capture.report.precision, "exact");
  assert.equal(capture.report.markers?.ready, keys[1].timelinePosition * 1000);
  delete data.requiredMarkers;
  assert.throws(() => importFigma(data), /requiredMarkers/);
  const vector = { type: "VECTOR", value: { x: 1.2, y: 1.6 } };
  const scale = structuredClone(data.nodes[0].animations.OPACITY);
  scale.baseValue = vector;
  const frames = scale.tracks[0].keyframes;
  for (const k of frames) k.value = vector;
  Object.assign(frames[0], { mark: "size", take: "y" });
  Object.assign(keys[0], {
    mark: "angle",
    take: "value",
    value: { type: "FLOAT", value: 45 },
  });
  delete keys[1].mark;
  const snapshot = {
    ...data,
    snapshot: 2,
    beforeFirst: "hold",
    rotation: "counterclockwise",
    requiredMarkers: ["angle", "ready", "size"],
    nodes: [
      {
        id: "shape",
        name: "shape",
        parentId: null,
        animations: {
          SCALE_XY: scale,
          ROTATION: data.nodes[0].animations.OPACITY,
        },
      },
    ],
  };
  assert.deepEqual(importFigma(snapshot).markers, {
    angle: -45,
    size: 1.6,
    ready: frames[1].timelinePosition * 1000,
  });
  frames[0].take = "value";
  assert.throws(() => importFigma(snapshot), /component/);
});

test("runtime and offline reader reject incomplete marker layouts", () => {
  const clip = JSON.parse(
    JSON.stringify(buildRuntime(input(), { precision: "exact" })),
  );
  for (const value of [
    null,
    [],
    {},
    { p: "?" },
    { m: null },
    { m: [] },
    { e: 7 },
    { e: [], p: "?" },
  ]) {
    const broken = structuredClone(clip);
    broken[9] = value;
    assert.throws(() => clipInfo(broken));
    assert.throws(() => expandRuntime(broken));
  }
});
