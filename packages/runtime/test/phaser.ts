import type { RuntimeClip } from "../dist/index.js";
import type { PhaserTarget } from "../dist/phaser.js";
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createColumnSampler, createSampler } from "../dist/index.js";
import {
  bindPhaser,
  createPhaserBindings,
  play,
  relativeTransform,
} from "../dist/phaser.js";

function clip(mask: number, loop = false): RuntimeClip {
  const ids = Array.from({ length: 7 }, (_, i) => i).filter(
    (i) => mask & (1 << i),
  );
  return [
    "mc",
    100,
    loop ? 1 : 0,
    [["dot", mask, ...ids.map((_, i) => i), "source"]],
    ids.map((i, k) => [0, k, i === 6 ? 1 : 0]),
    [[0, 50, 100]],
    ids.map((i) =>
      i === 6 ? [0, 1, 0] : i === 5 ? [-1, 0.6, 2] : [1 + i, 4 + i, 10 + i],
    ),
    [
      [0, 0, 0],
      [1, 1, 1],
    ],
    ["ease", ["steps", 1, "end"]],
  ];
}
function sprite(): EventEmitter &
  PhaserTarget & { setCrop?: (...rect: number[]) => void; rect?: number[] } {
  return Object.assign(new EventEmitter(), {
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    angle: 0,
    alpha: 1,
    frame: null as unknown,
    setFrame(name: string | number) {
      this.frame = name;
    },
  });
}
test("every channel mask agrees with sampled poses, including reverse seeks and loops", () => {
  const keys = [
    "x",
    "y",
    "scaleX",
    "scaleY",
    "angle",
    "alpha",
    "frame",
  ] as const;
  for (let mask = 1; mask < 128; mask++) {
    const c = clip(mask, true),
      dot = sprite(),
      sample = createSampler(c);
    const apply = bindPhaser(c, { dot });
    for (const time of [0, 25, 50, 99, 100, 115, -1, 5]) {
      const v = sample(time)[0].values;
      apply(time);
      const expected = sprite();
      for (const [key, value] of Object.entries(v))
        if (key === "opacity") expected.alpha = Math.max(0, Math.min(1, value));
        else Reflect.set(expected, key === "rotation" ? "angle" : key, value);
      assert.deepEqual(
        keys.map((k) => dot[k]),
        keys.map((k) => expected[k]),
        String(mask),
      );
    }
  }
});
test("column buffers are borrowed, isolated and indexed by track", () => {
  const c = clip(3),
    a = createColumnSampler(c),
    b = createColumnSampler(c);
  const values = a(0);
  assert.notEqual(values, b(0));
  assert.equal(values, a(100));
  assert.deepEqual([...values], [10, 11]);
});
test("resolve frames up front and restore external frame changes", () => {
  const dot = sprite(),
    atlas: Record<string, object> = { start: {}, end: {} };
  dot.texture = {
    has: (id) => Object.hasOwn(atlas, id),
    get: (id) => atlas[id],
  };
  let calls = 0;
  dot.setFrame = (id) => {
    calls++;
    dot.frame = atlas[id];
  };
  const c = clip(64);
  assert.throws(
    () => bindPhaser(c, { dot }, { frames: { dot: ["start"] } }),
    /missing frame/,
  );
  assert.throws(
    () => bindPhaser(c, { dot }, { frames: { dot: ["start", "bad"] } }),
    /missing frame/,
  );
  const apply = bindPhaser(c, { dot }, { frames: { dot: ["start", "end"] } });
  apply(0);
  apply(49);
  apply(50);
  apply(99);
  assert.equal(dot.frame, atlas.end);
  assert.equal(calls, 2);
  dot.frame = atlas.start;
  apply(99);
  assert.equal(dot.frame, atlas.end);
  assert.equal(calls, 3);
});
test("validate all bindings before touching targets or installing listeners", () => {
  const dot = sprite(),
    scene = { events: new EventEmitter() },
    c = clip(1);
  c[3].push(["constructor", 1, 0]);
  assert.throws(() => play(scene, c, { dot }), /missing Phaser target/);
  assert.equal(dot.x, 0);
  assert.deepEqual(scene.events.eventNames(), []);
  assert.throws(
    () => bindPhaser(clip(64), { dot: { ...dot, setFrame: undefined } }),
    /setFrame/,
  );
});
test("one-shot clock, pause, seek and cleanup", () => {
  const dot = sprite(),
    events = new EventEmitter(),
    p = play({ events }, clip(1), { dot });
  assert.equal(dot.x, 1);
  events.emit("update", 6000, 50);
  assert.equal(dot.x, 4);
  p.pause();
  events.emit("update", 8000, 90);
  assert.equal(dot.x, 4);
  p.seek(0);
  assert.equal(dot.x, 1);
  p.resume();
  events.emit("update", 9000, 120);
  assert.equal(dot.x, 10);
  p.seek(0);
  p.destroy();
  assert.equal(dot.x, 10);
  assert.deepEqual(events.eventNames(), []);
  assert.deepEqual(dot.eventNames(), []);
});
test("loop and detach on scene, object or manual teardown", () => {
  for (const reason of ["shutdown", "destroy", "object", "manual"]) {
    const dot = sprite(),
      events = new EventEmitter(),
      p = play({ events }, clip(1, true), { dot });
    events.emit("update", 0, 250);
    assert.equal(dot.x, 4);
    if (reason === "object") dot.emit("destroy");
    else if (reason === "manual") p.destroy();
    else events.emit(reason);
    assert.deepEqual(events.eventNames(), []);
    assert.deepEqual(dot.eventNames(), []);
    p.destroy();
  }
});

test("relative pivot stays anchored with nonuniform scale and reverse seeks", () => {
  const c = clip(63);
  const dot = Object.assign(sprite(), {
    x: 40,
    y: 60,
    scaleX: 2,
    scaleY: 3,
    angle: 90,
  });
  const apply = bindPhaser(
    c,
    { dot },
    {
      transforms: { dot: relativeTransform({ pivot: [5, -4], unit: 2 }) },
    },
  );
  const sample = createSampler(c);
  for (const time of [100, 0, 50, 75, 0]) {
    apply(time);
    const v = sample(time)[0].values;
    assert.ok(
      v.x !== undefined &&
        v.y !== undefined &&
        v.rotation !== undefined &&
        v.scaleX !== undefined &&
        v.scaleY !== undefined,
    );
    const a = (dot.angle * Math.PI) / 180;
    assert.equal(dot.angle, 90 + v.rotation);
    assert.equal(dot.scaleX, 2 * v.scaleX);
    assert.equal(dot.scaleY, 3 * v.scaleY);
    const x =
      dot.x + 5 * dot.scaleX * Math.cos(a) + 4 * dot.scaleY * Math.sin(a);
    const y =
      dot.y + 5 * dot.scaleX * Math.sin(a) - 4 * dot.scaleY * Math.cos(a);
    assert.ok(Math.abs(x - (52 + v.x * 2)) < 1e-10);
    assert.ok(Math.abs(y - (70 + v.y * 2)) < 1e-10);
  }
});

test("a horizontal reveal crops source pixels without stretching", () => {
  const c = clip(4);
  c[6][0] = [-1, 0.5, 2];
  const dot = sprite();
  const options = {
    transforms: { dot: relativeTransform({ crop: [2, 3, 60, 8] }) },
  };
  assert.throws(() => bindPhaser(c, { dot }, options), /crop/);
  dot.setCrop = (...rect) => {
    dot.rect = rect;
  };
  const apply = bindPhaser(c, { dot }, options);
  for (const [t, width] of [
    [100, 60],
    [50, 30],
    [0, 0],
  ]) {
    apply(t);
    assert.deepEqual(dot.rect, [2, 3, width, 8]);
    assert.equal(dot.scaleX, 1);
  }
});

test("legacy engines resolve only own Phaser targets without Object.hasOwn", () => {
  const original = Object.hasOwn;
  try {
    Reflect.deleteProperty(Object, "hasOwn");
    const dot = sprite();
    assert.throws(() => bindPhaser(clip(1), Object.create({ dot })), /missing/);
    bindPhaser(clip(1), { dot }, { transforms: {} })(50);
    assert.equal(dot.x, 4);
  } finally {
    Object.defineProperty(Object, "hasOwn", {
      value: original,
      writable: true,
      configurable: true,
    });
  }
});

test("late Phaser targets capture separate base transforms and ignore stale cleanup", () => {
  const first = sprite(),
    second = sprite();
  first.x = 100;
  second.x = 200;
  const player = createPhaserBindings(clip(1), {
    transforms: { dot: relativeTransform() },
  });
  player.seek(50);
  const detach = player.bind("dot", first);
  assert.equal(first.x, 104);
  player.bind("dot", second);
  assert.equal(second.x, 204);
  detach();
  player.seek(0);
  assert.equal(first.x, 104);
  assert.equal(second.x, 201);
  player.unbind("dot");
  player.seek(100);
  assert.equal(second.x, 201);
  player.dispose();
});
