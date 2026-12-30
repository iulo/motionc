import assert from "node:assert/strict";
import test from "node:test";
import { buildRuntime, packClips } from "@motionc/compiler";
import {
  unpackClips,
  createSampler,
  type RuntimeClip,
  type ClipCollection,
} from "@motionc/runtime";
import { gzipSync } from "node:zlib";
function fixture(n: number, seed: number): RuntimeClip {
  let state = seed + 1;
  const times = Array.from({ length: n }, (_, i) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return ((i * 3 + (state >>> 30)) * 1000) / 120;
  });
  const values = times.map(
    (_, i) => Math.fround((((i + seed * 721) * 17203) % 100003) / 100000) / 100,
  );
  return [
    "mc",
    10000,
    seed % 4,
    [["tag", 1, 0, "id"]],
    [[0, 0, 0]],
    [times],
    [values],
    [times.map(() => 0)],
    ["linear"],
    { m: { start: 0 }, e: [{ name: "go", time: 1 }] },
  ];
}
test("collection round trips exact and balanced clips after JSON transfer", () => {
  const clips = Array.from({ length: 24 }, (_, i) => fixture(240, i));
  clips[0][6][0][0] = Number.MIN_VALUE;
  clips[0][6][0][1] = Math.PI;
  clips[1][5][0][2] = clips[1][5][0][1];
  clips[2][8][0] = [0.42, 0, 1, 1];
  const json = JSON.stringify(clips);
  const packed = packClips(clips);
  assert.ok(!Array.isArray(packed));
  assert.ok(packed.times);
  assert.ok(packed.clips.some((c) => c[5].some((v) => !Array.isArray(v))));
  const wire = JSON.stringify(packed);
  assert.ok(wire.length < json.length);
  assert.ok(
    gzipSync(wire, { level: 9 }).length < gzipSync(json, { level: 9 }).length,
  );
  const decoded = unpackClips(JSON.parse(wire));
  assert.deepEqual(decoded, clips);
  assert.equal(JSON.stringify(clips), json);
  for (const [i, clip] of decoded.entries()) {
    const a = createSampler(clip),
      b = createSampler(clips[i]);
    for (const t of [0, 16, 100, 9999, -20, 20000, 0])
      assert.deepEqual(a(t), b(t));
  }
});
test("small inputs fall back and unsafe JSON numbers are rejected", () => {
  assert.deepEqual(packClips([]), []);
  const clip = fixture(2, 0);
  clip[6] = [[0, 1]];
  assert.deepEqual(packClips([clip]), [clip]);
  for (const v of [-0, Infinity, -Infinity, NaN]) {
    clip[6][0][0] = v;
    assert.throws(() => packClips([clip]), /round-trip/);
  }
});
test("invalid collection versions, dictionary indices and scaled rows fail", () => {
  const row = fixture(2, 0).slice(1);
  const bad = (v: unknown) =>
    assert.throws(() => unpackClips(v as ClipCollection));
  const data = { format: "mc-pack", version: 1, clips: [row] };
  bad({ ...data, version: 2 });
  bad({ ...data, times: [0] });
  bad({ ...data, times: [1, 0] });
  for (const q of [
    { q: [1, 2], u: 0, s: 1 },
    { q: [1, 2.5], u: 1, s: 1000 },
  ]) {
    row[5] = [q] as never;
    bad(data);
  }
});

test("a reader decodes only requested clips, caches successes and isolates clocks", async () => {
  const { createClipReader } = await import("@motionc/runtime");
  const plain = fixture(3, 1);
  const reader = createClipReader([plain]);
  assert.equal(reader.get(0), plain);
  for (const key of [-1, 1, 0.5, NaN])
    assert.throws(() => reader.get(key), RangeError);
  const input = Array.from({ length: 4 }, (_, i) => fixture(240, i));
  const packed = packClips(input);
  assert.ok(!Array.isArray(packed));
  packed.clips[2][5][0] = { q: [0], u: 0, s: 1 };
  const lazy = createClipReader(packed);
  assert.equal(lazy.length, 4);
  const clip = lazy.get(0);
  assert.deepEqual(clip, input[0]);
  assert.equal(lazy.get(0), clip);
  assert.throws(() => lazy.get(2), /scaled/);
  const a = createSampler(clip),
    b = createSampler(clip);
  const poses = a(0),
    initial = poses[0].values.x;
  b(100);
  assert.equal(poses[0].values.x, initial);
});

test("compiled clips are JSON-safe before collection packing in either mode", () => {
  for (const precision of ["exact", "balanced"] as const) {
    const clip = buildRuntime(
      {
        version: 1,
        duration: 1000,
        loop: false,
        boundary: "hold",
        events: [{ name: "enter", time: -0 }],
        markers: { start: -0 },
        layers: [{ id: "x", binding: "x", channels: { x: 0 } }],
        tracks: [
          [
            [-0, -0, [-0, -0, 1, 1]],
            [500, 1, "linear"],
          ],
        ],
      },
      { precision },
    );
    assert.deepEqual(clip, JSON.parse(JSON.stringify(clip)));
    assert.deepEqual(unpackClips(packClips([clip])), [clip]);
  }
});
