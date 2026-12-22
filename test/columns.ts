import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRuntime,
  expandRuntime,
  parseIR,
  sample,
  verifyExact,
} from "@motionc/cli";
import { createSampler, createTrackReader, trackIndex } from "@motionc/runtime";
import { clipFor } from "./fixtures/spinkit/clips.ts";

for (const name of ["wave", "grid", "pulse"]) {
  test(name + " preserves every timing, easing and pose across seeks", () => {
    const ir = parseIR(clipFor(name));
    const clip = JSON.parse(
      JSON.stringify(buildRuntime(ir, { precision: "exact" })),
    );
    assert.ok(verifyExact(ir, expandRuntime(clip)).ok);
    const play = createSampler(clip);
    const times = ir.tracks.flatMap((keys) =>
      keys.flatMap(([t]) => [t - 1e-8, t, t + 1e-8]),
    );
    for (let i = 0; i <= 512; i++) times.push((ir.duration * i) / 512);
    for (const t of [
      ...times,
      ...times.reverse(),
      -ir.duration,
      ir.duration * 2,
    ])
      assert.deepEqual(play(t), sample(ir, t));
  });
}
test("direct keys are cached, read only and independent of the asset", () => {
  const ir = parseIR(clipFor("pulse"));
  const asset = buildRuntime(ir, { precision: "exact" });
  for (const clip of [asset, JSON.parse(JSON.stringify(asset))]) {
    const frozen = Object.isFrozen(clip[8][0]);
    const reader = createTrackReader(
      clip,
      trackIndex(clip, ir.layers[0].binding, "scaleX"),
    );
    assert.equal(reader.length, 2);
    assert.deepEqual(reader.key(0), ir.tracks[0][0]);
    assert.equal(reader.key(0), reader.key(0));
    // @ts-expect-error Exercise a JavaScript caller mutating a read-only key.
    assert.throws(() => (reader.key(0)[1] = 4), TypeError);
    // @ts-expect-error Exercise a JavaScript caller mutating a read-only key.
    assert.throws(() => (reader.key(0)[2][0] = 4), TypeError);
    assert.equal(Object.isFrozen(clip[8][0]), frozen);
    for (const t of [0, 1, -10, 340, 1199.6, 1200, 1250])
      assert.equal(reader.sample(t), sample(ir, t)[0].values.scaleX);
    for (const x of [-1, 0.2, NaN, Infinity, 2]) {
      assert.throws(() => createTrackReader(clip, x), RangeError);
      assert.throws(() => reader.key(x), RangeError);
    }
    assert.throws(() => reader.sample(NaN));
  }
});
test("frequent columns get short IDs while shared clocks handle ties and distinct easings", () => {
  const data = clipFor("grid");
  data.layers = [];
  data.tracks = [];
  for (let i = 0; i < 140; i++) {
    const t = i < 110 ? i : 109;
    const c: [number, number, number, number] = [0.1, t / 110, 0.9, 1];
    const v = i % 2 ? i : 0;
    const track: (typeof data.tracks)[number] = [
      [t, v, c],
      [500, v + 1, c],
      [500, v + 3, c],
      [1000, v + 12, c],
    ];
    data.layers.push({ id: "x" + i, binding: "x" + i, channels: { x: i } });
    data.tracks.push(track);
  }
  for (let i = 0; i < 40; i++)
    data.layers.push({
      id: "alias" + i,
      binding: "alias" + i,
      channels: { x: 139 },
    });
  const ir = parseIR(data),
    clip = buildRuntime(ir, { precision: "exact" }),
    play = createSampler(clip);
  const index = trackIndex(clip, ir.layers.at(-1)!.binding, "x");
  assert.ok(index >= 0 && index < 10);
  assert.ok(clip[4][index][0] < 10);
  assert.deepEqual(
    buildRuntime(expandRuntime(clip), { precision: "exact" }),
    clip,
  );
  for (const t of [
    10, 499, 500, 501, 109, 110, 1280, 111, 542, 523, 501, 0, -1,
  ]) {
    const ref = sample(ir, t);
    assert.deepEqual(play(t), ref);
    assert.equal(
      createTrackReader(clip, index).sample(t),
      ref.at(-1)!.values.x,
    );
  }
});
