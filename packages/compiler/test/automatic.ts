import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { motionc } from "@motionc/compiler/vite";
import {
  type Key,
  buildRuntime,
  expandRuntime,
  parseIR,
  packClips,
  verifyExact,
  verifyBalanced,
} from "@motionc/compiler";
import {
  decodeClip,
  clipInfo,
  createColumnSampler,
  createSampler,
  createTrackReader,
  createBindings,
  bindSampler,
  unpackClips,
  PACKED,
  type RuntimeClip,
} from "@motionc/runtime";
import { bindPhaser, createPhaserBindings } from "@motionc/runtime/phaser";

function timeline() {
  let state = 33;
  const random = () =>
    ((state = Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const tracks: Key[][] = Array.from({ length: 32 }, (_, id) =>
    Array.from({ length: 280 }, (_, i) => {
      const tick = i * 3 + Math.floor(random() * 4);
      return [
        (tick * 1000) / 120,
        Math.fround((Math.floor(random() * 99999) - 50000) / 100000) /
          (id % 2 ? 1 : 100),
        "linear",
      ];
    }),
  );
  tracks[0][0][1] = Math.PI;
  tracks[0][1][0] = tracks[0][0][0];
  tracks.push([
    [0, 1, ["steps", 1, "end"]],
    [4000, 2, ["steps", 1, "end"]],
  ]);
  return parseIR({
    version: 1,
    duration: 7000,
    loop: true,
    boundary: "hold",
    events: [{ name: "begin", time: 12 }],
    markers: { loop: 1500 },
    layers: tracks.map((_, i) => ({
      id: "n" + i,
      binding: "dot" + i,
      channels: i === 32 ? { frame: i } : { x: i },
    })),
    tracks,
  });
}

for (const precision of ["balanced", "exact"] as const)
  test(
    precision +
      " automatically packs profitable clips and preserves all player entry points",
    () => {
      const ir = timeline(),
        clip: RuntimeClip = JSON.parse(
          JSON.stringify(buildRuntime(ir, { precision })),
        );
      assert.ok(clip[2] & PACKED);
      assert.equal(clipInfo(clip).precision, precision);
      assert.ok(clip[9]?.t);
      if (precision === "exact") assert.ok(clip[9].s);
      const json = JSON.stringify(clip);
      assert.equal(
        motionc({ precision }).transform(
          JSON.stringify(ir),
          "example.motion.json",
        )!.code,
        json,
      );
      const plain = decodeClip(clip);
      assert.equal(decodeClip(clip), plain);
      assert.equal(decodeClip(plain), plain);
      assert.deepEqual(clipInfo(plain), clipInfo(clip));
      assert.equal(
        (precision === "exact" ? verifyExact : verifyBalanced)(
          ir,
          expandRuntime(clip),
        ).ok,
        true,
      );
      assert.deepEqual(unpackClips(packClips([clip])), [plain]);
      assert.ok(
        gzipSync(json, { level: 9 }).length <
          gzipSync(JSON.stringify(plain), { level: 9 }).length,
      );
      const a = createSampler(clip),
        b = createSampler(plain);
      const columns = createColumnSampler(clip),
        ref = createColumnSampler(plain);
      const track = createTrackReader(clip, 0),
        original = createTrackReader(plain, 0);
      for (let i = 0; i < track.length; i++)
        assert.deepEqual(track.key(i), original.key(i));
      const make = () => ({
        x: 0,
        y: 0,
        angle: 0,
        scaleX: 1,
        scaleY: 1,
        alpha: 1,
        frame: 0,
        setFrame(n: number | string) {
          this.frame = Number(n);
        },
      });
      const targets = Object.fromEntries(clip[3].map(([key]) => [key, make()]));
      const apply = bindPhaser(clip, targets, { frames: { dot32: [0, 1, 2] } });
      const sprite = make(),
        phaser = createPhaserBindings(clip);
      phaser.bind("dot0", sprite);
      let x = 0,
        y = 0;
      const dynamic = createBindings(clip);
      dynamic.bind("dot0", (v) => {
        x = v.x!;
      });
      const fixed = bindSampler(
        clip,
        Object.fromEntries(
          clip[3].map(([key]) => [
            key,
            (v: { x?: number }) => {
              if (key === "dot0") y = v.x!;
            },
          ]),
        ),
      );
      for (const t of [0, 1 / 3, 2030, 6900, 7000, -10, 25]) {
        assert.deepEqual(a(t), b(t));
        assert.deepEqual(columns(t), ref(t));
        const expected = b(t)[0].values.x;
        apply(t);
        phaser.seek(t);
        dynamic.seek(t);
        fixed(t);
        for (const value of [targets.dot0.x, sprite.x, x, y])
          assert.equal(value, expected);
        assert.equal(targets.dot32.frame, b(t)[32].values.frame);
      }
      assert.equal(JSON.stringify(clip), json);
      // Offline verification must not trust a cached decode after input mutation.
      clip[5][0][0] = -1;
      assert.throws(() => expandRuntime(clip), /time index/);
    },
  );

test("small clips remain plain and inconsistent compressed metadata fails closed", () => {
  const ir = parseIR({
    version: 1,
    duration: 1,
    loop: false,
    boundary: "hold",
    events: [],
    layers: [{ id: "n", binding: "n", channels: { x: 0 } }],
    tracks: [
      [
        [0, 0, "linear"],
        [1, 1, "linear"],
      ],
    ],
  });
  const plain = buildRuntime(ir);
  assert.equal(plain.length, 9);
  assert.equal(plain[2] & PACKED, 0);
  for (const meta of [
    { t: [1, 0] },
    { t: [0] },
    { s: [[0, 0, 1]] },
    { s: [[1, 1, 1]] },
    {
      s: [
        [0, 1, 1],
        [0, 1, 1],
      ],
    },
  ]) {
    const clip = structuredClone(plain);
    Reflect.set(clip, 9, meta);
    assert.throws(() => createSampler(clip));
    assert.throws(() => expandRuntime(clip));
    clip[2] |= PACKED;
    assert.throws(() => createSampler(clip));
    assert.throws(() => expandRuntime(clip));
  }
});
