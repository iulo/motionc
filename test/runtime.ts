import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildRuntime,
  expandRuntime,
  sample,
  verifyExact,
  parseIR,
} from "@motionc/cli";
import { createSampler, createTrackReader, trackIndex } from "@motionc/runtime";

const source = parseIR({
  version: 1,
  duration: 100,
  loop: true,
  boundary: "hold",
  events: [
    { name: "first", time: 25 },
    { name: "next", time: 25 },
    { name: "end", time: 100 },
  ],
  layers: [
    {
      id: "one",
      binding: "sprite",
      channels: { x: 0, y: 1, opacity: 2, frame: 3 },
    },
    {
      id: "two",
      binding: "two",
      channels: { scaleX: 4, rotation: 5, scaleY: 6 },
    },
  ],
  tracks: [
    [
      [5, 0, "linear"],
      [10.25, 0, "ease-in"],
      [25, 4, "linear"],
      [25, 6, "ease-out"],
      [75, 3, "ease"],
      [100, 3, "linear"],
    ],
    [
      [5, 7, "linear"],
      [10.25, 3, "ease-in"],
      [25, 4, "linear"],
      [25, 5, "ease-out"],
      [75, 9, "ease"],
      [100, 0, "linear"],
    ],
    [
      [0, 0, ["steps", 3, "start"]],
      [100, 1, "linear"],
    ],
    [
      [0, 0, ["steps", 1, "end"]],
      [50, 1, ["steps", 1, "end"]],
    ],
    [[25, 1, "linear"]],
    [
      [0, 0, [0.28, -1, 0.37, 2]],
      [87.5, 1, "linear"],
    ],
    [[25, 1, "linear"]],
  ],
});

test("runtime shares columns independently and keeps every cue, key, alias and channel", () => {
  const clip = JSON.parse(
    JSON.stringify(buildRuntime(source, { precision: "exact" })),
  );
  assert.ok(verifyExact(source, expandRuntime(clip)).ok);
  assert.deepEqual(
    buildRuntime(expandRuntime(clip), { precision: "exact" }),
    clip,
  );
  assert.equal(clip[4].length, 6);
  assert.equal(clip[4][0][0], clip[4][1][0]);
  assert.equal(clip[4][0][2], clip[4][1][2]);
  assert.equal(clip[4][2][1], clip[4][3][1]);
  assert.equal(clip[4][2][1], clip[4][5][1]);
  assert.deepEqual(clip[9].e, source.events);
});

test("direct samples match IR for negative seeks, wraps, ties, holds, steps and Bézier overshoot", () => {
  for (const loop of [true, false]) {
    const ir = parseIR({ ...source, loop });
    const clip = JSON.parse(
      JSON.stringify(buildRuntime(ir, { precision: "exact" })),
    );
    const runtime = createSampler(clip);
    const independent = createSampler(clip);
    const first = runtime(25);
    assert.equal(first[0].values.x, 6);
    assert.equal(first, runtime(75));
    assert.equal(first[0].values.x, 3);
    const separate = independent(25);
    for (const time of [
      0,
      -101,
      100,
      200,
      99.9999,
      25,
      24.99999,
      10.25,
      50,
      -1,
      ...Array.from({ length: 513 }, (_, i) => (i * 100) / 512),
    ]) {
      assert.deepEqual(runtime(time), sample(ir, time));
    }
    assert.equal(separate[0].values.x, 6);
    assert.throws(() => runtime(NaN));
  }
});

test("exact easing survives repeated progress, nearby seeks and many curves", () => {
  const curves = [
    ["steps", 4, "start"],
    ...Array.from({ length: 260 }, (_, i) => [0.3, i / 100, 0.7, -0.5]),
  ];
  const ir = parseIR({
    ...source,
    loop: false,
    layers: curves.map((_, i) => ({
      id: String(i),
      binding: String(i),
      channels: { x: i * 2, y: i * 2 + 1 },
    })),
    tracks: curves.flatMap((curve) => [
      [
        [10, 1, curve],
        [90, 2, "linear"],
      ],
      [
        [10, 80, curve],
        [90, -40, "linear"],
      ],
    ]),
  });
  const read = createSampler(buildRuntime(ir, { precision: "exact" }));
  for (const t of [
    0, 10, 50, 50, 50.000000001, 70, 50, 89.99999, 90, 100, 10,
  ]) {
    assert.deepEqual(read(t), sample(ir, t));
  }
});

test("Bézier predictions preserve flat slopes, endpoints and adjacent floats", () => {
  const curves = [
    "ease",
    "ease-in",
    "ease-out",
    "ease-in-out",
    [0, -2, 0, 3],
    [1, -2, 1, 3],
    [1, 0, 0, 1],
    [0, 1, 1, 0],
    [1 - Number.EPSILON, -5, Number.EPSILON, 6],
  ];
  const ir = parseIR({
    ...source,
    duration: 1,
    loop: false,
    events: [],
    layers: curves.map((_, i) => ({
      id: String(i),
      binding: String(i),
      channels: { rotation: i },
    })),
    tracks: curves.map((curve) => [
      [0, 0, curve],
      [1, 1, "linear"],
    ]),
  });
  const read = createSampler(buildRuntime(ir, { precision: "exact" }));
  const times = new Set([0, Number.MIN_VALUE, 1]);
  for (let i = 0; i <= 64; i++) {
    const u = i / 64;
    for (const offset of [-Number.EPSILON, 0, Number.EPSILON])
      times.add(u + offset);
  }
  let seed = 42;
  for (let i = 0; i < 512; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    times.add(seed / 2 ** 32);
  }
  for (const t of times) assert.deepEqual(read(t), sample(ir, t));
});

test("offline verification rejects invalid runtime references and mismatched columns", () => {
  for (const corrupt of [
    (x) => (x[3][0][2] = 999),
    (x) => x[5][0].pop(),
    (x) => (x[4][0][2] = -1),
    (x) => (x[7][0][0] = 999),
    (x) => x[6][0].pop(),
    (x) => Reflect.set(x, 0, "unknown"),
    (x) => (x[1] = 0),
    (x) => (x[1] = Infinity),
    (x) => (x[3][0][1] = 0),
    (x) => (x[3][0][1] = 128),
    (x) => (x[3][0][1] = 1.5),
    (x) => (x[3][0][2] = "bad"),
    (x) => x[3][1].pop(),
    (x) => x[3][1].push(0),
    (x) => x[3][0].push("extra"),
    (x) => x[9]!.e!.push({ name: "past", time: 101 }),
    (x) => Reflect.set(x, x.length, []),
  ] satisfies ((x: import("@motionc/runtime").RuntimeClip) => void)[]) {
    const clip = structuredClone(buildRuntime(source, { precision: "exact" }));
    corrupt(clip);
    assert.throws(() => expandRuntime(clip));
  }
  // @ts-expect-error Reject uncompiled IR at runtime.
  assert.throws(() => createSampler(source), /unsupported runtime format/);
  assert.throws(
    // @ts-expect-error Reject uncompiled IR at runtime.
    () => createTrackReader(source, 0),
    /unsupported runtime format/,
  );
  assert.throws(
    // @ts-expect-error Reject uncompiled IR at runtime.
    () => trackIndex(source, "sprite", "x"),
    /unsupported runtime format/,
  );
});

test("CLI builds, analyzes, verifies and inspects a standalone JSON asset", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "motionc-runtime-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = (...args: string[]) =>
    execFileSync(process.execPath, ["packages/cli/dist/cli.js", ...args], {
      encoding: "utf8",
    });
  const ir = join(dir, "tracks.json"),
    asset = join(dir, "runtime.json");
  cli("import", "examples/pulse.json", "-o", ir);
  cli("build", ir, "--target", "runtime", "--precision", "exact", "-o", asset);
  const content = readFileSync(asset);
  assert.equal(JSON.parse(cli("analyze", asset)).rawBytes, content.length);
  assert.equal(JSON.parse(cli("verify", ir, asset, "--exact")).ok, true);
  assert.equal(
    cli("inspect", ir, "--binding", "pulse"),
    cli("inspect", asset, "--binding", "pulse"),
  );
  const clip = JSON.parse(content.toString());
  assert.equal(clip[0], "mc");
  const expanded = join(dir, "expanded.json");
  cli("build", asset, "--target", "json", "-o", expanded);
  assert.equal(JSON.parse(cli("verify", ir, expanded, "--exact")).ok, true);
  assert.deepEqual(
    createSampler(clip)(500),
    sample(JSON.parse(readFileSync(ir, "utf8")), 500),
  );
});

test("mc stores only present channels for every mask and resolves them by binding", () => {
  const props: import("@motionc/runtime").Prop[] = [
    "x",
    "y",
    "scaleX",
    "scaleY",
    "rotation",
    "opacity",
    "frame",
  ];
  const layers = Array.from({ length: 127 }, (_, i) => ({
    binding: "tile-" + i,
    id: i % 2 ? "tile-" + i : String(i),
    channels: Object.fromEntries(
      props.flatMap((prop, j) => ((i + 1) & (1 << j) ? [[prop, j]] : [])),
    ),
  }));
  const tracks = props.map((_, j) => [
    [0, j, ["steps", 1, "end"]],
    [50, j + 1, ["steps", 1, "end"]],
  ]);
  for (const loop of [true, false]) {
    const ir = parseIR({ ...source, loop, layers, tracks, events: [] });
    const clip = JSON.parse(
      JSON.stringify(buildRuntime(ir, { precision: "exact" })),
    );
    assert.equal(clip.length, 9);
    assert.equal(clip[1], 100);
    assert.equal(clip[2], Number(loop));
    assert.ok(verifyExact(ir, expandRuntime(clip)).ok);
    assert.equal(trackIndex(clip, "unknown", "x"), -1);
    const play = createSampler(clip);
    for (const t of [0, 49.99, 50, -1, 100, 200])
      assert.deepEqual(play(t), sample(ir, t));
    layers.forEach(({ binding, id, channels }, i) => {
      const row = clip[3][i];
      assert.equal(row[1], i + 1);
      assert.equal(
        row.length,
        2 + Object.keys(channels).length + Number(id !== binding),
      );
      for (const prop of props) {
        const index = trackIndex(clip, binding, prop);
        if (!(prop in channels)) assert.equal(index, -1);
        else {
          assert.ok(index >= 0);
          assert.equal(
            createTrackReader(clip, index).sample(50),
            channels[prop] + 1,
          );
        }
      }
    });
  }
});
