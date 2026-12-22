import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  bindUI,
  expandRuntime,
  importFigma,
  parseIR,
  sample,
  verifyExact,
} from "@motionc/cli";
import { bindSampler, clipInfo, createSampler } from "@motionc/runtime";
const source = "examples/bindings/add.json",
  config = "examples/bindings/targets.json";
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const input = read(source),
  targets: { key: string; channels: string[]; from?: string }[] = read(config);
const ir = importFigma(input);

test("bindings keep timeline, source IDs and channels while changing only the target", () => {
  const { report, clip } = bindUI(input, "figma", targets, {
    precision: "exact",
  });
  assert.equal(report.ok, true);
  assert.deepEqual(
    report.layers.map((x) => x.via),
    ["name", "name", "from"],
  );
  assert.deepEqual(report.unused, []);
  assert.ok(clip);
  assert.deepEqual(clipInfo(clip), {
    precision: "exact",
    markers: {},
    durationMs: 1200,
    loop: false,
    events: [],
  });
  const decoded = expandRuntime(JSON.parse(JSON.stringify(clip)));
  assert.deepEqual(
    decoded.layers.map((l) => l.binding),
    targets.map((t) => t.key),
  );
  const restored = {
    ...decoded,
    layers: decoded.layers.map((l, i) => ({
      ...l,
      binding: ir.layers[i].binding,
    })),
  };
  assert.ok(verifyExact(ir, restored).ok);
  assert.deepEqual(
    bindUI(input, "figma", [...targets].reverse(), { precision: "exact" }).clip,
    clip,
  );
  const writes = new Map();
  const seek = bindSampler(
    clip,
    Object.fromEntries(
      targets.map(({ key }) => [
        key,
        (
          v: Readonly<Partial<Record<import("@motionc/runtime").Prop, number>>>,
        ) => writes.set(key, { ...v }),
      ]),
    ),
  );
  for (const t of [0, 100, 240, 980, 1200, 20, -1]) {
    seek(t);
    assert.deepEqual(
      [...writes.values()],
      sample(ir, t).map((p) => p.values),
    );
  }
  assert.throws(() => seek(NaN));
});

test("partial, contradictory and stale mappings produce issues but no runtime", () => {
  function reject(config: unknown, code: string, design = input) {
    const result = bindUI(design, "figma", config);
    assert.equal(result.report.ok, false);
    assert.equal(result.clip, null);
    const issue = result.report.issues.find((x) => x.code === code);
    assert.ok(issue, JSON.stringify(result.report));
    return issue;
  }
  assert.equal(reject([], "missing").source, "10:1");
  assert.deepEqual(
    reject(
      [{ ...targets[0], channels: ["rotation"] }, ...targets.slice(1)],
      "unsupported",
    ).channels,
    ["scaleX", "scaleY"],
  );
  reject([...targets, targets[0]], "duplicate-target");
  reject(
    [...targets, { ...targets[2], from: "gone", key: "another" }],
    "unknown-source",
  );
  reject([...targets, { ...targets[0], key: "bag_icon" }], "ambiguous");
  reject([...targets, { ...targets[0], key: "10:1" }], "ambiguous");
  reject([...targets, { ...targets[2], key: "label" }], "ambiguous");
  const same = structuredClone(input);
  same.nodes[1].name = same.nodes[0].name;
  reject(targets, "reused-target", same);
  const explicit = targets.map((t, i) => ({ ...t, from: same.nodes[i].id }));
  assert.equal(bindUI(same, "figma", explicit).report.ok, true);
  for (const bad of [
    null,
    [{ key: " ", channels: ["x"] }],
    [{ ...targets[0], channels: ["alpha"] }],
    [{ ...targets[0], js: "run" }],
  ])
    assert.throws(() => bindUI(input, "figma", bad));
});

test("IR binding differs from id, preserves constant frame tracks, events and aliases", () => {
  const raw = parseIR({
    version: 1,
    boundary: "hold",
    loop: true,
    duration: 100,
    events: [{ name: "start", time: 0 }],
    layers: [{ id: "a", binding: "badge", channels: { frame: 0 } }],
    tracks: [[[0, 2, ["steps", 1, "end"]]]],
  });
  const config = [
    { key: "badge", channels: ["frame"] },
    { key: "spare", channels: ["x"] },
  ];
  const { report, clip } = bindUI(raw, "ir", config);
  assert.deepEqual(report.unused, ["spare"]);
  assert.ok(clip);
  assert.deepEqual(clipInfo(clip), {
    precision: "balanced",
    markers: {},
    durationMs: 100,
    loop: true,
    events: raw.events,
  });
  assert.equal(report.layers[0].via, "binding");
  assert.ok(verifyExact(raw, expandRuntime(clip)).ok);
  assert.equal(
    bindUI(raw, "ir", [{ key: "badge", channels: ["x"] }]).clip,
    null,
  );
  assert.equal(
    bindUI(raw, "ir", [{ key: "badge", channels: ["frame"], from: "a" }]).clip,
    null,
  );
  assert.equal(createSampler(clip)(150)[0].values.frame, 2);
  const dev = read("examples/orbit.json");
  const layers = bindUI(dev, "figma-dev", []).report.layers;
  assert.ok(
    bindUI(
      dev,
      "figma-dev",
      layers.map((l) => ({ key: l.source, channels: l.channels })),
    ).clip,
  );
});

test("writer registration is own-property only, complete before playback and instance-local", () => {
  const { clip } = bindUI(input, "figma", targets);
  assert.ok(clip);
  let writes = 0;
  const handlers = Object.create({ notice: () => {} });
  handlers.bagIcon = handlers.quantity = () => writes++;
  assert.throws(() => bindSampler(clip, handlers), /notice/);
  assert.equal(writes, 0);
  handlers.notice = () => writes++;
  const play = bindSampler(clip, handlers);
  handlers.notice = () => {
    throw Error("unexpected lookup");
  };
  play(100);
  assert.equal(writes, 3);
  const reserved = bindUI(
    input,
    "figma",
    targets.map((x, i) => (i === 2 ? { ...x, key: "toString" } : x)),
  );
  assert.throws(() => bindSampler(reserved.clip!, handlers), /toString/);
});

test("CLI previews, rejects incomplete bindings and writes only new usable runtime assets", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "motionc-bind-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, "bound.json"),
    bad = join(dir, "targets.json");
  writeFileSync(bad, "[]");
  const cli = (status: number, ...args: string[]) => {
    const r = spawnSync(
      process.execPath,
      ["packages/cli/dist/cli.js", "bind", source, ...args],
      { encoding: "utf8" },
    );
    assert.equal(r.status, status, r.stderr);
    return JSON.parse(r.stdout || r.stderr);
  };
  cli(2, config);
  cli(2, "--format", "figma");
  assert.equal(cli(3, bad, "--format", "figma", "-o", output).issues.length, 3);
  assert.equal(existsSync(output), false);
  const preview = cli(0, config, "--format", "figma");
  assert.equal(preview.ok, true);
  assert.deepEqual(cli(0, config, "--format", "figma", "-o", output), preview);
  const asset = read(output);
  assert.deepEqual(asset, bindUI(input, "figma", targets).clip);
  assert.ok(asset);
  assert.equal(asset[0], "mc");
  assert.match(
    cli(1, config, "--format", "figma", "-o", output).error,
    /EEXIST/,
  );
  assert.deepEqual(read(output), asset);
});
