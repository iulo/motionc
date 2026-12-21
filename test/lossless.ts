import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseIR,
  shareTracks,
  optimize,
  verify,
  verifyExact,
  pack,
  verifyPack,
  sample,
  build,
} from "@motionc/cli";

function clip() {
  const x = [
    [0, 1, "linear"],
    [10.125, 1, "ease-in"],
    [50, 2, "linear"],
    [50, 3, "ease-out"],
    [90, 4, "linear"],
    [100, 4, "linear"],
  ];
  return parseIR({
    version: 1,
    duration: 100,
    loop: true,
    boundary: "hold",
    events: [
      { name: "A", time: 40 },
      { name: "B", time: 40 },
      { name: "C", time: 100 },
    ],
    layers: [
      { id: "a", binding: "one", channels: { y: 1, x: 0 } },
      { id: "b", binding: "two", channels: { x: 2 } },
    ],
    tracks: [x, [[50, 1, "linear"]], x],
  });
}
test("sample-equivalent endpoint removal fails exact verification", () => {
  const source = clip(),
    trim = optimize(source);
  assert.equal(verify(source, trim).ok, true);
  assert.equal(
    verifyExact(source, trim).mismatch,
    "layers[0].channels.x.length",
  );
  const compact = shareTracks(source);
  assert.equal(compact.tracks.length, 2);
  assert.ok(verifyExact(source, compact).ok);
  assert.ok(verifyExact(compact, source).ok);
});

test("exact verification locates changes even when samples hide them", () => {
  const source = clip();
  for (const [path, edit] of [
    ["duration", (x) => x.duration++],
    ["loop", (x) => (x.loop = false)],
    [
      "events[0]",
      (x) => ([x.events[0], x.events[1]] = [x.events[1], x.events[0]]),
    ],
    ["events.length", (x) => x.events.pop()],
    ["layers[0].binding", (x) => (x.layers[0].binding = "first")],
    ["layers[0].id", (x) => x.layers.reverse()],
    ["layers[0].channels.x", (x) => delete x.layers[0].channels.x],
    ["layers[0].channels.x[1].time", (x) => (x.tracks[0][1][0] += 1e-12)],
    ["layers[0].channels.x[5].curve", (x) => (x.tracks[0][5][2] = "ease")],
    ["layers[0].channels.x[2].value", (x) => (x.tracks[0][2][1] += 1e-12)],
  ] satisfies [string, (x: ReturnType<typeof clip>) => void][]) {
    const changed = structuredClone(shareTracks(source));
    edit(changed);
    assert.equal(verifyExact(source, changed).mismatch, path);
  }
});

test("generated clips round-trip every key and cue through JSON", () => {
  let seed = 42;
  const next = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  const curves = [
    "linear",
    "ease-out",
    [0.125, -2, 0.75, 1.125],
    ["steps", 3, "start"],
    ["steps", 1, "end"],
  ];
  for (let i = 0; i < 128; i++) {
    let time = 0;
    const keys = Array.from({ length: 1 + next(18) }, () => [
      (time += next(4) * 0.125),
      next(5) / 7,
      curves[next(curves.length)],
    ]);
    const source = parseIR({
      ...clip(),
      loop: !!next(2),
      tracks: [keys, keys.slice(0, 1), keys],
    });
    const files = JSON.parse(JSON.stringify(pack(source, "ir")));
    assert.ok(verifyPack(source, "ir", files).ok);
    assert.equal(
      build(shareTracks(files.tracks)),
      JSON.stringify(files.tracks),
    );
    for (const [j, layer] of source.layers.entries()) {
      for (const [p, track] of Object.entries(layer.channels)) {
        assert.deepEqual(
          files.tracks.tracks[files.tracks.layers[j].channels[p]],
          source.tracks[track],
        );
      }
    }
    for (const t of [-100, -1, 0, 100, 101, ...keys.map((k) => Number(k[0]))]) {
      assert.deepEqual(sample(files.tracks, t), sample(source, t));
    }
  }
});

test("CLI pack readback and recheck reject stale summaries and damaged keys", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "motionc-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const src = join(dir, "source.json"),
    out = join(dir, "out"),
    trim = join(dir, "trim.json");
  writeFileSync(src, build(clip()));
  function run(status: number, ...args: string[]) {
    const r = spawnSync(
      process.execPath,
      ["packages/cli/dist/cli.js", ...args],
      {
        encoding: "utf8",
      },
    );
    assert.equal(r.status, status, r.stderr);
    return r.stdout && JSON.parse(r.stdout);
  }
  const check = ["verify-pack", src, out, "--format", "ir"];
  run(0, "pack", src, "--format", "ir", "-o", out);
  assert.equal(run(0, ...check).ok, true);
  const tracks = join(out, "tracks.json"),
    summary = join(out, "summary.json");
  const full = run(0, "optimize", src, "--lossless");
  assert.deepEqual(full, JSON.parse(readFileSync(tracks, "utf8")));
  run(2, "optimize", src, "--trim-holds", "--lossless");
  run(0, "optimize", src, "--trim-holds", "-o", trim);
  assert.equal(run(3, "verify", src, trim, "--exact").ok, false);
  assert.equal(run(0, "verify", src, tracks, "--exact").ok, true);
  const stale = JSON.parse(readFileSync(summary, "utf8"));
  stale.layers[0][1] = "other";
  writeFileSync(summary, JSON.stringify(stale));
  assert.equal(run(3, ...check).mismatch, "summary");
  full.tracks[0][1][0] = 10.25;
  writeFileSync(tracks, JSON.stringify(full));
  assert.equal(run(3, ...check).mismatch, "layers[0].channels.x[1].time");
  writeFileSync(tracks, "{");
  run(1, ...check);
});
