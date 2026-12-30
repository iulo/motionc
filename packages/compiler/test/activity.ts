import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRuntime,
  expandRuntime,
  parseIR,
  packClips,
  verifyExact,
  type Key,
} from "@motionc/compiler";
import {
  clipInfo,
  decodeClip,
  createBindings,
  createSampler,
  createTrackReader,
  trackIndex,
  unpackClips,
} from "@motionc/runtime";
import { createPhaserBindings } from "@motionc/runtime/phaser";

function build(loop = false) {
  const tracks: Key[][] = [
    [
      [0, 0, "linear"],
      [100, 0, "linear"],
      [200, 0, "linear"],
      [300, 10, "linear"],
      [700, 10, "linear"],
      [700, 20, "linear"],
      [1000, 20, "linear"],
    ],
    [
      [250, 1, "ease-in"],
      [400, 3, "linear"],
    ],
    [
      [0, 7, [0.5, -1, 0.5, 2]],
      [1000, 7, "linear"],
    ],
    [
      [0, 0, "linear"],
      [1000, 1, "linear"],
    ],
  ];
  const ir = parseIR({
    version: 1,
    duration: 1000,
    loop,
    boundary: "hold",
    events: [{ name: "hit", time: 700 }],
    markers: { end: 700 },
    tracks,
    layers: [
      { id: "a", binding: "moving", channels: { x: 0, y: 1 } },
      { id: "b", binding: "fixed", channels: { x: 2 } },
      { id: "c", binding: "continuous", channels: { x: 3 } },
    ],
  });
  return { ir, clip: buildRuntime(ir, { precision: "exact" }) };
}

test("activity is a union of moving channels, never a change to the key list", () => {
  const { ir, clip } = build();
  assert.deepEqual(clip[9]?.a, [[200, 400, 700, 700], [], null]);
  const [restored] = unpackClips(JSON.parse(JSON.stringify(packClips([clip]))));
  assert.ok(verifyExact(ir, expandRuntime(restored)).ok);
  assert.deepEqual(clipInfo(restored).markers, { end: 700 });
  assert.deepEqual(clipInfo(restored).events, ir.events);
  const r = createTrackReader(restored, trackIndex(restored, "moving", "x"));
  assert.equal(r.length, ir.tracks[0].length);
  for (let i = 0; i < r.length; i++)
    assert.deepEqual(r.key(i), ir.tracks[0][i]);
  const corrupt = structuredClone(clip);
  corrupt[9]!.a![0] = [200, 300];
  assert.throws(() => expandRuntime(corrupt), /activity/);
});

test("skipStatic writers commit endpoints and jumps, retry failures and respect invalidation", () => {
  const { clip } = build(true);
  const p = createBindings(clip);
  const skipStatic = { write: "skipStatic" } as const;
  let count = 0,
    always = 0,
    x = 0;
  p.bind(
    "moving",
    (v) => {
      count++;
      x = v.x!;
    },
    skipStatic,
  );
  p.bind("fixed", () => always++);
  p.seek(0);
  p.seek(125);
  assert.equal(count, 1);
  p.seek(450);
  p.seek(690);
  assert.equal(count, 2);
  assert.equal(x, 10);
  p.seek(700);
  p.seek(701);
  assert.equal(count, 3);
  assert.equal(x, 20);
  x = 123;
  p.invalidate("moving");
  p.seek(800);
  assert.equal(x, 20);
  assert.equal(count, 4);
  p.seek(1800);
  assert.equal(count, 5);
  p.seek(40);
  p.seek(50);
  assert.equal(count, 6);
  assert.equal(x, 0);
  assert.equal(always, 10);
  let fixed = 0;
  const stale = p.bind("fixed", () => fixed++, skipStatic);
  p.bind("fixed", () => fixed++, skipStatic);
  stale();
  p.seek(60);
  assert.equal(fixed, 2);
  p.invalidate();
  p.seek(61);
  assert.equal(fixed, 3);
  let fail = false;
  p.bind(
    "fixed",
    () => {
      if (fail) throw Error("fail");
    },
    skipStatic,
  );
  fail = true;
  p.invalidate("fixed");
  assert.throws(() => p.seek(65), /fail/);
  assert.throws(() => p.seek(66), /fail/);
  fail = false;
  p.seek(67);
  assert.throws(
    () => p.bind("fixed", () => {}, { write: "bad" as never }),
    /policy/,
  );
});

test("generic and Phaser writers agree on seeks, ties, wrap and external reset", () => {
  const { clip } = build(true);
  const read = createSampler(clip),
    p = createBindings(clip),
    q = createPhaserBindings(clip);
  const dot = { x: 0, y: 0, alpha: 1, angle: 0, scaleX: 1, scaleY: 1 };
  const skipStatic = { write: "skipStatic" } as const;
  let current = {};
  p.bind(
    "moving",
    (v) => {
      current = { ...v };
    },
    skipStatic,
  );
  q.bind("moving", dot, skipStatic);
  for (const t of [
    0, 199.99, 200, 200.01, 250, 300, 399.99, 400, 400.01, 699.99, 700, 700.01,
    970, 1000, 1200, 1600, 3700, -100, 20, 221,
  ]) {
    p.seek(t);
    q.seek(t);
    const expected = read(t)[0].values;
    assert.deepEqual(current, expected);
    assert.deepEqual({ x: dot.x, y: dot.y }, expected);
  }
  q.seek(850);
  dot.x = 42;
  q.seek(851);
  assert.equal(dot.x, 42);
  q.invalidate("moving");
  q.seek(852);
  assert.equal(dot.x, 20);
});

test("dense motion has no metadata cost and skipStatic safely falls back to always", () => {
  const clip = buildRuntime(
    parseIR({
      version: 1,
      duration: 1000,
      loop: false,
      boundary: "hold",
      events: [],
      layers: [{ id: "a", binding: "a", channels: { x: 0 } }],
      tracks: [
        [
          [0, 0, "linear"],
          [950, 1, "linear"],
        ],
      ],
    }),
  );
  assert.equal(clip.length, 9);
  const p = createBindings(clip);
  let writes = 0;
  p.bind("a", () => writes++, { write: "skipStatic" });
  p.seek(960);
  p.seek(990);
  assert.equal(writes, 2);
});

test("a compressed clip keeps its ordered ranges and exact keys after collection transfer", () => {
  const keys: Key[] = Array.from({ length: 700 }, (_, i) => [
    i,
    Math.fround(((i * 1379) % 99999) / 100000),
    "linear",
  ]);
  const ir = parseIR({
    version: 1,
    duration: 2000,
    loop: false,
    boundary: "hold",
    events: [],
    tracks: [keys],
    layers: [{ id: "a", binding: "a", channels: { x: 0 } }],
  });
  const clip = buildRuntime(ir, { precision: "exact" });
  assert.ok(clip[9]?.s);
  assert.deepEqual(clip[9]?.a, [[0, 699]]);
  const [decoded] = unpackClips(JSON.parse(JSON.stringify(packClips([clip]))));
  assert.ok(verifyExact(ir, expandRuntime(decoded)).ok);
  for (const c of [clip, decoded]) {
    const player = createBindings(c);
    const seen: number[] = [];
    player.bind("a", (v) => seen.push(v.x!), { write: "skipStatic" });
    for (const t of [0, 200, 699, 700, 1999]) player.seek(t);
    assert.deepEqual(seen, [keys[0][1], keys[200][1], keys[699][1]]);
  }
});

test("indexed activity refers to local time columns without changing clip keys", () => {
  const ir = parseIR({
    version: 1,
    duration: 5000,
    boundary: "hold",
    loop: true,
    markers: { idle: 1700 },
    events: [{ time: 2, name: "test" }],
    layers: Array.from({ length: 24 }, (_, i) => ({
      id: "node" + i,
      binding: "tag" + i,
      channels: { x: 2 * i, y: 2 * i + 1 },
    })),
    tracks: Array.from({ length: 48 }, (_, i) => [
      [i * 42.875, 0, "linear"],
      [i * 42.875 + 333, 1, "linear"],
    ]),
  });
  const clip = JSON.parse(
    JSON.stringify(buildRuntime(ir, { precision: "exact" })),
  ) as import("@motionc/runtime").RuntimeClip;
  assert.ok(clip[9]?.i);
  assert.equal(clip[9].a, undefined);
  const plain = decodeClip(clip);
  assert.deepEqual(plain[9]?.a?.[0], [0, 375.875]);
  assert.deepEqual(clipInfo(clip), clipInfo(plain));
  assert.ok(verifyExact(ir, expandRuntime(clip)).ok);
  assert.deepEqual(unpackClips(JSON.parse(JSON.stringify(packClips([clip])))), [
    plain,
  ]);
  const player = createBindings(clip),
    expected = createSampler(plain);
  const states: unknown[] = [];
  clip[3].forEach(([key], i) =>
    player.bind(key, (v) => (states[i] = { ...v }), { write: "skipStatic" }),
  );
  for (const t of [
    0, 40, 100, 342, 375.875, 900, 2500, 3000, 5100, 120, 4800, -1,
  ]) {
    player.seek(t);
    assert.deepEqual(
      states,
      expected(t).map((p) => p.values),
    );
  }
  for (const invalid of [[1], [0, 9999], [3, 0], [0, 0.5], [-1, 0]]) {
    const bad = structuredClone(clip);
    bad[9]!.i![0] = invalid;
    assert.throws(() => createBindings(bad), /activity/);
    assert.throws(() => expandRuntime(bad), /activity/);
  }
});

for (const phase of ["start", "end"] as const)
  test(
    "sparse step plateaus use the actual floating-point transition: " + phase,
    () => {
      const a = 100.125,
        b = 2000.475;
      const clip = buildRuntime(
        parseIR({
          version: 1,
          duration: 3000,
          boundary: "hold",
          loop: false,
          events: [],
          layers: [{ id: "a", binding: "a", channels: { x: 0 } }],
          tracks: [
            [
              [a, 0, ["steps", 3, phase]],
              [b, 1, "linear"],
            ],
          ],
        }),
      );
      const ranges = decodeClip(clip)[9]!.a![0]!;
      assert.equal(ranges.length, 6);
      const write = createBindings(clip),
        sample = createSampler(clip);
      let x = NaN,
        count = 0;
      write.bind(
        "a",
        (v) => {
          x = v.x!;
          count++;
        },
        { write: "skipStatic" },
      );
      const points = [
        0,
        a,
        b,
        3000,
        ...ranges,
        ...[1, 2].map((i) => a + ((b - a) * i) / 3),
      ];
      for (const t of points.sort((x, y) => x - y)) {
        for (const u of [t - 1e-8, t, t + 1e-8]) {
          write.seek(u);
          assert.equal(x, sample(u)[0].values.x);
        }
      }
      assert.ok(count < points.length * 3);
      // Reject schedules produced by the superseded whole-segment rule.
      const original = structuredClone(decodeClip(clip));
      original[9]!.a = [[a, b]];
      assert.throws(() => expandRuntime(original), /activity/);
    },
  );

test("signed zero follows runtime JSON semantics even on a held track", () => {
  const c = buildRuntime(
    parseIR({
      version: 1,
      duration: 1000,
      boundary: "hold",
      loop: false,
      events: [],
      layers: [{ id: "a", binding: "a", channels: { x: 0 } }],
      tracks: [
        [
          [0, -0, "linear"],
          [500, 0, "linear"],
        ],
      ],
    }),
    { precision: "exact" },
  );
  assert.deepEqual(c[9]?.a, [[]]);
  const f = createSampler(c),
    g = createSampler(JSON.parse(JSON.stringify(c)));
  for (const t of [0, 400, 500, 999]) assert.deepEqual(f(t), g(t));
});
