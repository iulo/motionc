import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRuntime,
  expandRuntime,
  packClips,
  parseIR,
  type Key,
} from "@motionc/compiler";
import {
  createBindings,
  createColumnSampler,
  decodeClip,
  unpackClips,
  type RuntimeClip,
} from "@motionc/runtime";
import { createPhaserBindings } from "@motionc/runtime/phaser";

function source(count = 24, loop = false, duration = 2048) {
  const tracks: Key[][] = Array.from({ length: count }, (_, i) => [
    [0, i, "linear"],
    [256, i, "ease-in"],
    [256 + i, i + 1, "linear"],
    [512, i + 1, "linear"],
    [512, i + 3, "linear"],
    [1024, i + 3, ["steps", 2, "start"]],
    [1536, i + 4, "linear"],
    [duration, i + 4, "linear"],
  ]);
  // The second member changes during a hold of the first shared column.
  tracks.push(tracks[0].map(([t, v, c], j) => [t, j === 3 ? 55 : v + 10, c]));
  tracks.push([
    [0, 0, "linear"],
    [duration, 100, "linear"],
  ]);
  return parseIR({
    version: 1,
    duration,
    loop,
    boundary: "hold",
    events: [{ time: 256, name: "jump" }],
    markers: { end: 512 },
    tracks,
    layers: tracks.map((_, i) => ({
      id: String(i),
      binding: "layer" + i,
      channels: { x: i },
    })),
  });
}
function withoutWindows(clip: RuntimeClip) {
  const plain = structuredClone(clip);
  delete plain[9]!.p;
  delete plain[9]!.w;
  return plain;
}
test("window selection counts shared clocks once and skips long clips", () => {
  assert.equal(buildRuntime(source(22))[9]?.p, undefined);
  assert.ok(buildRuntime(source(23))[9]?.p);
  assert.equal(buildRuntime(source(23, false, 60001))[9]?.p, undefined);
});

test("delta windows preserve shared clocks, jumps and terminal values in either direction", () => {
  for (const precision of ["exact", "balanced"] as const)
    for (const loop of [true, false]) {
      const clip: RuntimeClip = JSON.parse(
        JSON.stringify(buildRuntime(source(120, loop), { precision })),
      );
      assert.equal(clip[9]?.p?.length, 9);
      assert.equal(clip[9]?.w?.length, 9);
      const ref = withoutWindows(clip);
      assert.deepEqual(expandRuntime(clip), expandRuntime(ref));
      const [restored] = unpackClips(
        JSON.parse(JSON.stringify(packClips([clip]))),
      );
      assert.deepEqual(restored, decodeClip(clip));
      const sample = createColumnSampler(restored),
        expected = createColumnSampler(ref);
      const other = createColumnSampler(restored);
      const times = [
        -1, 0, 0.1, 1, 255.99, 256, 257, 500, 511.999, 512, 512.001, 600, 1024,
        1024.01, 1280, 1536, 1799, 2048, 4096, 257,
      ];
      for (const time of [...times, ...times.reverse()]) {
        other(2048 - time);
        assert.deepEqual(sample(time), expected(time));
      }
    }
});

test("scheduled writers preserve order on invalidation, retry and policy changes", () => {
  // Put the continuous writer first. It may invalidate a later sleeping layer.
  const ir = source();
  const clip = buildRuntime({
    ...ir,
    layers: [ir.layers[25], ...ir.layers.slice(0, 25)],
  });
  const run = (c: RuntimeClip) => {
    const b = createBindings(c),
      log: string[] = [];
    let invalidate = false,
      fail = false;
    const skip = { write: "skipStatic" } as const;
    b.bind(
      "layer25",
      (v) => {
        log.push("a" + v.x);
        if (invalidate) b.invalidate("layer1");
        if (fail) throw Error("retry");
      },
      skip,
    );
    b.bind("layer1", (v) => log.push("b" + v.x), skip);
    b.seek(600);
    const detach = b.bind("layer1", (v) => log.push("always" + v.x));
    b.seek(601);
    detach();
    b.bind("layer1", (v) => log.push("b" + v.x), skip);
    b.seek(602);
    b.seek(603);
    b.seek(1025);
    invalidate = true;
    b.seek(1026);
    assert.match(log.at(-1)!, /^b/);
    invalidate = false;
    fail = true;
    assert.throws(() => b.seek(1027), /retry/);
    fail = false;
    b.seek(1027);
    b.invalidate();
    b.seek(1028);
    b.seek(1536);
    b.seek(1900);
    return log;
  };
  assert.deepEqual(run(clip), run(withoutWindows(clip)));
  const target = { x: 0, y: 0, angle: 0, alpha: 1, scaleX: 1, scaleY: 1 };
  const phaser = createPhaserBindings(clip);
  phaser.bind("layer1", target, { write: "skipStatic" });
  phaser.seek(1600);
  target.x = -1;
  phaser.seek(1601);
  assert.equal(target.x, -1);
  phaser.invalidate("layer1");
  phaser.seek(1602);
  assert.equal(target.x, 5);
});

test("malformed indices fail at setup and omitted work fails offline even after caching", () => {
  const c = buildRuntime(source());
  for (const mutate of [
    (m: NonNullable<RuntimeClip[9]>) => delete m.p,
    (m: NonNullable<RuntimeClip[9]>) => m.w!.pop(),
    (m: NonNullable<RuntimeClip[9]>) => (m.p![0] = ""),
    (m: NonNullable<RuntimeClip[9]>) => (m.w![1] = "##"),
    (m: NonNullable<RuntimeClip[9]>) => (m.p![1] = "$\uffff"),
    (m: NonNullable<RuntimeClip[9]>) => (m.p![1] = "%#"),
  ]) {
    const bad = structuredClone(c);
    mutate(bad[9]!);
    assert.throws(() => createColumnSampler(bad));
    assert.throws(() => expandRuntime(bad));
  }
  for (const column of ["p", "w"] as const) {
    const bad = structuredClone(c);
    createColumnSampler(bad);
    bad[9]![column]![1] = column === "p" ? "#" : "";
    assert.throws(() => expandRuntime(bad), /window plan/);
  }
});

test("invalidate inside a writer preserves one ordered pass and wakes earlier layers on the next seek", () => {
  const ir = source();
  const clip = buildRuntime({
    ...ir,
    layers: [ir.layers[0], ir.layers[25], ...ir.layers.slice(1, 25)],
  });
  assert.ok(clip[9]?.w);
  for (const c of [clip, withoutWindows(clip)]) {
    const player = createBindings(c),
      calls: string[] = [];
    let action = 0;
    const skip = { write: "skipStatic" } as const;
    player.bind("layer0", () => calls.push("first"), skip);
    // This layer has null activity and must always be called.
    player.bind("layer25", () => {
      calls.push("middle");
      if (action === 1) player.invalidate();
      if (action === 2) player.invalidate("layer0");
    });
    player.bind("layer1", () => calls.push("last"), skip);
    const check = (t: number, expected: string[]) => {
      player.seek(t);
      assert.deepEqual(calls.splice(0), expected);
    };
    check(600, ["first", "middle", "last"]);
    check(601, ["middle"]);
    action = 1;
    check(602, ["middle", "last"]);
    action = 0;
    check(603, ["first", "middle"]);
    action = 2;
    check(604, ["middle"]);
    action = 0;
    check(605, ["first", "middle"]);
    check(606, ["middle"]);
  }
});
