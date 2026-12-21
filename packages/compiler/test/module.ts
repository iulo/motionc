import type { IR, HostCurve, HostTrack, TrackTable } from "@motionc/compiler";
import type { IndexedTrack, Prop } from "@motionc/runtime";
import test from "node:test";
import assert from "node:assert/strict";
import {
  emitTrackModule,
  emitTrackList,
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
