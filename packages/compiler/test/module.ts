import {
  createTrackBatch,
  sampleTrack,
  type NumericTrack,
} from "@motionc/runtime/phaser";
import type { IR, HostCurve, HostTrack, TrackTable } from "@motionc/compiler";
import type { IndexedTrack, Prop } from "@motionc/runtime";
import test from "node:test";
import assert from "node:assert/strict";
import {
  emitTrackModule,
  emitTrackList,
  emitTrackBatch,
  compileTrackBatch,
  buildTrackModule,
  sample,
} from "@motionc/compiler";
import { indexedKey, sampleIndexed } from "@motionc/runtime";
import { clipTime, interpolate } from "@motionc/runtime/timing";
const evaluate = (s: string) =>
  import("data:text/javascript;base64," + Buffer.from(s).toString("base64"));
const unpack = (t: IndexedTrack<HostCurve>) =>
  Array.from(t.e.keys(), (i) => indexedKey(t, i));
const easing: HostCurve[] = [
  "linear",
  ["steps", 1, "end"],
  [0.3, 1.7, 0.57, -1],
  "ease-in",
  "ease-out",
  "ease-in-out",
  "ease",
  ...Array.from({ length: 9 }, (_, i) => "label" + i),
];
const many: HostTrack = Array.from({ length: 300 }, (_, i) => [
  i * 12,
  Math.sin(i),
  easing[i % easing.length],
]);
test("standalone outputs preserve order, duplicate times, omissions, curves and large values", async () => {
  const rows: HostTrack[] = [
    many,
    [
      [1, 3],
      [1, 4, "hold"],
      [2, 1],
    ],
    [
      [0.1, -0],
      [0.2, 2],
    ],
    [
      [Number.MAX_SAFE_INTEGER, 10],
      [1e23, -1],
    ],
    [[-0, 1]],
    many,
  ];
  const before = JSON.stringify(rows);
  for (const layout of ["keys", "indexed"] as const) {
    const text = emitTrackList(rows, layout);
    assert.equal(text, emitTrackList(rows, layout));
    assert.ok(text.length < before.length);
    const { default: result } = await evaluate(text);
    assert.deepEqual(layout === "keys" ? result : result.map(unpack), rows);
    assert.equal(result.at(-1), result[0]);
    assert.equal(JSON.stringify(rows), before);
    assert.deepEqual((await evaluate(emitTrackList([], layout))).default, []);
  }
});
test("names are escaped as data in ESM, including prototype keys and inline script boundaries", async () => {
  const name = '</script>\n${bad} " ` /* ';
  const input: TrackTable = {
    ["__proto__"]: { ["__proto__"]: [[0, 123, name]] },
    [name]: { constructor: many },
  };
  for (const layout of ["keys", "indexed"] as const) {
    const text = emitTrackModule(input, layout);
    assert.ok(!text.includes("</script>"));
    const { default: t } = await evaluate(text);
    assert.ok(Object.hasOwn(t, "__proto__"));
    assert.equal(Object.getPrototypeOf(t), Object.prototype);
    for (const [key, layer] of Object.entries(input))
      for (const [p, keys] of Object.entries(layer))
        assert.deepEqual(
          layout === "keys" ? t[key][p] : unpack(t[key][p]),
          keys,
        );
  }
});
test("module metadata and indexed evaluation agree with IR for looping, reverse seeks and steps", async () => {
  const ir: IR = {
    version: 1,
    boundary: "hold",
    duration: 800,
    events: [{ time: 20, name: "go" }],
    loop: true,
    layers: [
      { id: "from", binding: "mark", channels: { x: 0, y: 0, frame: 1 } },
    ],
    tracks: [
      Array.from({ length: 80 }, (_, i) => [
        Math.floor(i / 2) * 20,
        i % 7,
        i % 4 === 0 ? "ease" : ["steps", 3, "start"],
      ]),
      [
        [0, 0, ["steps", 1, "end"]],
        [400, 1, ["steps", 1, "end"]],
      ],
    ],
  };
  const { timeline, default: t } = await evaluate(
    buildTrackModule(ir, "indexed"),
  );
  assert.deepEqual(timeline, {
    events: ir.events,
    duration: ir.duration,
    loop: true,
  });
  assert.deepEqual(t.mark.x, t.mark.y);
  const plain = await evaluate(buildTrackModule(ir));
  assert.deepEqual(plain.default.mark.x, ir.tracks[0]);
  for (let j = -500; j < 501; j++) {
    const time = j * 2.5,
      local = clipTime(timeline.duration, timeline.loop, time),
      expected = sample(ir, time)[0].values;
    for (const [key, track] of Object.entries<IndexedTrack>(t.mark))
      assert.equal(
        sampleIndexed(track, local, (a, b, c, u) =>
          interpolate(a, b, c ?? "linear", u),
        ),
        expected[key as Prop],
      );
  }
});
test("reject invalid tracks and unknown layouts before emission", () => {
  for (const row of [
    [],
    [[0, 1, undefined]],
    [
      [1, 1],
      [0, 2],
    ],
    [[-1, 0]],
    [[0, NaN]],
    [[0, 0, {}]],
    [[0, 0, [1, 2, 3]]],
    [[1, 1, ["steps", 0, "end"]]],
  ]) {
    // @ts-expect-error Invalid JavaScript input must also fail at runtime.
    assert.throws(() => emitTrackList([row]));
  }
  // @ts-expect-error Invalid JavaScript input must also fail at runtime.
  assert.throws(() => emitTrackModule({}, "missing"));
  // @ts-expect-error Invalid JavaScript input must also fail at runtime.
  assert.throws(() => emitTrackModule({ layer: null }));
  // @ts-expect-error Invalid JavaScript input must also fail at runtime.
  assert.throws(() => emitTrackModule(null));
});

test("split clocks preserve shared rows, wide easing indices and exact decimal values", async () => {
  for (const divisor of [1, 10]) {
    const rows: HostTrack[] = Array.from({ length: 96 }, (_, j) =>
      Array.from(
        { length: 32 },
        (_, i) =>
          [
            i * 16,
            ((j * 271 + i * 37) % 1709) / divisor,
            "ease" + (i % 12),
          ] as const,
      ),
    );
    if (divisor === 10) {
      rows.splice(3, 0, rows[0], rows[0]);
      rows.push(rows[2], [
        [0, -0],
        [0, 1.005],
        [32, Math.PI],
        [48, Number.MAX_VALUE],
      ]);
      rows.push(rows[7]);
    }
    const source = emitTrackList(rows);
    assert.match(source, /let h=0/);
    assert.equal(source.includes("y[i]/y[0]"), divisor === 10);
    const result = (await evaluate(source)).default;
    assert.deepEqual(result, rows);
    if (divisor === 10) {
      assert.equal(result[3], result[0]);
      assert.equal(result[4], result[0]);
      assert.equal(result.at(-3), result[2]);
      assert.equal(result.at(-1), result[7]);
    }
    assert.equal(emitTrackList(rows), source);
    for (const time of [-0, 0.5, Number.MAX_SAFE_INTEGER]) {
      const mixed: HostTrack[] = [...rows, [[time, 1]]];
      const fallback = emitTrackList(mixed);
      assert.doesNotMatch(fallback, /let h=0/);
      assert.deepEqual((await evaluate(fallback)).default, mixed);
    }
  }
});

test("compiled batches trim only constant edges and preserve playback order", async () => {
  const rows: NumericTrack[] = [
    [
      [0, 4],
      [10, 4, "out"],
      [15, 9],
      [20, 9],
    ],
    [
      [2, 1],
      [2, 3],
      [3, 5, "hold"],
      [5, 4],
    ],
    [
      [1, -0],
      [2, 0],
      [3, -0],
    ],
    [
      [1, 5],
      [2, 5],
      [4, 5],
    ],
    [
      [0, 2],
      [0, 2, [0.2, 1.4, 0.8, -1]],
      [1, 4],
    ],
    [
      [0.25, 2],
      [0.5, 4],
    ],
  ];
  rows.push(rows[0]);
  const source = emitTrackBatch(rows);
  const { default: plan } = await evaluate(source);
  assert.deepEqual(plan.rows[0], rows[0].slice(1, 3));
  assert.deepEqual(plan.order, [4, 5, 2, 1, 3, 0, 6]);
  const read = createTrackBatch(plan);
  for (const t of [
    0,
    1,
    2,
    3,
    4,
    9,
    10,
    12,
    15,
    21,
    0.3,
    Infinity,
    -Infinity,
    NaN,
    0,
    5,
  ]) {
    assert.deepEqual(
      [...read(t)],
      rows.map((keys) => sampleTrack(keys, t)),
    );
  }
  assert.deepEqual(
    createTrackBatch((await evaluate(emitTrackBatch([]))).default)(0),
    [],
  );
  assert.throws(() => emitTrackBatch([[]]));
  assert.throws(() =>
    emitTrackBatch([
      [
        [3, 1],
        [2, 1],
        [5, 1],
      ],
    ]),
  );
  assert.throws(() =>
    emitTrackBatch([
      [
        [0, 2, [2, 0, 0, 1]],
        [1, 2],
      ],
    ]),
  );
  assert.throws(() =>
    emitTrackBatch([
      [
        [0, 2, "unsupported" as never],
        [1, 2],
      ],
    ]),
  );
});

test("build-time indices map original bindings to sorted shared output slots", async () => {
  const tracks: NumericTrack[] = [
    [
      [0, 2],
      [8, 2, "out"],
      [12, 6],
      [14, 6],
    ],
    [
      [1, 0],
      [1, 4],
      [4, 9],
    ],
    [
      [8, 2, "out"],
      [12, 6],
    ],
    [[0, -0]],
    [[0, 0]],
    [
      [1, 0],
      [1, 4],
      [4, 9],
    ],
    [
      [8, 2, "in"],
      [12, 6],
    ],
  ];
  const { source, indices } = compileTrackBatch(tracks);
  const { default: batch } = await evaluate(source);
  assert.deepEqual(Object.keys(batch), ["rows"]);
  assert.deepEqual(indices, [3, 2, 3, 0, 1, 2, 4]);
  assert.equal(batch.rows.length, 5);
  assert.deepEqual(compileTrackBatch(tracks), { source, indices });
  const read = createTrackBatch(batch);
  for (const t of [-1, 0, 1, 1.5, 4, 8, 8.5, 10, 12, 15, 2, NaN]) {
    const values = read(t);
    assert.deepEqual(
      indices.map((i) => values[i]),
      tracks.map((row) => sampleTrack(row, t)),
    );
  }
  const empty = compileTrackBatch([]);
  assert.deepEqual(empty.indices, []);
  assert.deepEqual(
    createTrackBatch((await evaluate(empty.source)).default)(0),
    [],
  );
  assert.throws(() =>
    compileTrackBatch([
      [
        [1, 3],
        [0, 3],
      ],
    ]),
  );
});

test("static trees keep data, raw keys and separate clocks without leaking bindings", async () => {
  const { emitTrackTree } = await import("@motionc/compiler");
  const { sampleTrack } = await import("@motionc/runtime/phaser");
  const row = [
    [0, 1],
    [5, 1],
    [15, 3],
  ] as const;
  const input = {
    a: { x: row, y: row, at: 5, tag: "</script>" },
    b: [{ x: row }],
    raw: { x: row },
    value: -0,
  };
  const options = {
    channels: new Set(["x", "y"]),
    clock: (path: readonly string[]) =>
      path[0] === "raw" ? undefined : path[0],
  };
  const code = emitTrackTree(input, options);
  assert.doesNotMatch(code, /<\/script>/);
  const built = await evaluate(
    code.replace(
      '"@motionc/runtime/phaser"',
      JSON.stringify(import.meta.resolve("@motionc/runtime/phaser")),
    ),
  );
  assert.deepEqual(built.raw.x, row);
  assert.equal(built.a.x, built.a.y);
  assert.notEqual(built.a.x, built.b[0].x);
  assert.equal(built.a.tag, input.a.tag);
  assert.ok(Object.is(built.value, -0));
  for (const t of [100, 0, 5, 10, 7, 7, 15, NaN]) {
    assert.equal(sampleTrack(built.a.x, t), sampleTrack(row, t));
    assert.equal(sampleTrack(built.b[0].x, 10), 2);
    assert.equal(sampleTrack(built.a.y, t), sampleTrack(row, t));
  }
  assert.throws(() => emitTrackTree({ "x;bad": row }, options), /export name/);
  assert.throws(
    () => emitTrackTree({ a: { x: row }, fn: () => 1 }, options),
    /static data/,
  );
});
