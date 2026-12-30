import test from "node:test";
import assert from "node:assert/strict";
import {
  bindSampler,
  createBindings,
  createLoopClock,
  type RuntimeClip,
} from "@motionc/runtime";

const clip: RuntimeClip = [
  "mc",
  2000,
  0,
  [
    ["a", 1, 0],
    ["b", 1, 0],
  ],
  [[0, 0, 0]],
  [[0, 2000]],
  [[0, 2000]],
  [[0, 0]],
  ["linear"],
  { m: { loop: 1000, exit: 1500 } },
];

test("late binding applies the current pose and stale cleanup cannot detach its replacement", () => {
  const player = createBindings(clip),
    other = createBindings(clip);
  const seen: number[] = [];
  const writer = ({ x }: { x?: number }) => {
    seen.push(x!);
  };
  player.seek(1000);
  const remove = player.bind("a", writer);
  const detach = player.bind("a", writer);
  remove();
  other.seek(2000);
  player.seek(500);
  assert.deepEqual(seen, [1000, 1000, 500]);
  assert.throws(
    () =>
      player.bind("a", () => {
        throw Error("failed");
      }),
    /failed/,
  );
  player.seek(0);
  assert.equal(seen.at(-1), 0);
  detach();
  player.seek(2000);
  assert.equal(seen.length, 4);
  player.bind("b", writer);
  player.unbind("b");
  player.seek(100);
  assert.equal(seen.at(-1), 2000);
  assert.throws(() => player.bind("typo", writer), /unknown/);
  player.dispose();
  player.dispose();
  remove();
  assert.throws(() => player.seek(1), /disposed/);
  assert.throws(() => player.bind("a", writer), /disposed/);
});

test("callbacks follow source order, reject recursive seeks and stop on dispose", () => {
  const player = createBindings(clip);
  let n = 0;
  player.bind("b", () => assert.fail("late write"));
  player.bind("a", () => {
    n++;
    assert.throws(() => player.seek(1), /reentrant/);
    player.dispose();
  });
  player.seek(100);
  assert.equal(n, 1);
});

test("named loop preserves elapsed remainder, including skips and backwards seeks", () => {
  const time = createLoopClock(clip, "loop");
  assert.deepEqual(
    [-1, 0, 900, 2000, 2030, 5030, 900].map(time),
    [0, 0, 900, 1000, 1030, 1030, 900],
  );
  assert.equal(createLoopClock(clip, "loop", "exit")(2530), 1030);
  assert.equal(createLoopClock(clip, 0, 1500)(1500), 0);
  assert.throws(() => time(Infinity), /finite/);
  assert.throws(() => createLoopClock(clip, "constructor"), /unknown/);
  for (const pair of [
    [10, 0],
    [2, 2],
    [-1, 1],
    [3, 2020],
    [NaN, 1],
  ])
    assert.throws(() => createLoopClock(clip, pair[0], pair[1]), /range/);
});

test("only own writers are accepted without Object.hasOwn", () => {
  const original = Object.hasOwn;
  try {
    Reflect.deleteProperty(Object, "hasOwn");
    const writers = Object.create({ b: () => {} });
    writers.a = () => {};
    assert.throws(() => bindSampler(clip, writers), /missing/);
    writers.b = () => {};
    bindSampler(clip, writers)(5);
  } finally {
    Object.defineProperty(Object, "hasOwn", {
      value: original,
      writable: true,
      configurable: true,
    });
  }
});

test("a sleeping binding still supplies current columns to a late writer", () => {
  const c = structuredClone(clip);
  c[4].push([0, 1, 0]);
  c[6].push([7, 7]);
  c[3][0][2] = 1;
  c[9]!.a = [[], null];
  const p = createBindings(c);
  let writes = 0,
    x = NaN;
  p.bind("a", () => writes++, { write: "skipStatic" });
  p.seek(0);
  p.seek(125);
  p.seek(1000);
  assert.equal(writes, 1);
  const off = p.bind("b", (v) => (x = v.x!));
  assert.equal(x, 1000);
  p.seek(1500);
  assert.equal(x, 1500);
  off();
  p.seek(1750);
  p.invalidate("a");
  p.seek(1800);
  assert.equal(writes, 2);
  p.unbind("a");
  p.seek(2000);
  p.bind("b", (v) => (x = v.x!));
  assert.equal(x, 2000);
});

test("invalid wake ranges fail before invoking writers", () => {
  for (const row of [
    [1],
    [-1, 1],
    [1, Infinity],
    [1, NaN],
    [2, 1],
    [0, 2, 1, 3],
    [0, 2001],
  ]) {
    const c = structuredClone(clip);
    c[9]!.a = [row, null];
    assert.throws(() => createBindings(c), /activity/);
  }
});

test("fully sleeping bindings defer shared sampling until a write is due", async () => {
  const { bindingSet } = await import("../dist/bindings.js");
  const c = structuredClone(clip);
  c[9]!.a = [[500, 700], null];
  const samples: number[] = [];
  const calls: number[] = [];
  const p = bindingSet(
    c,
    (t) => {
      samples.push(t);
      return t;
    },
    (_key, _i, writer: (t: number) => void) => writer,
  );
  p.seek(30); // No target yet.
  assert.deepEqual(samples, []);
  p.bind("a", (v) => calls.push(v), { write: "skipStatic" });
  p.seek(40);
  p.seek(160);
  assert.deepEqual(samples, [30]);
  const detach = p.bind("b", (v) => calls.push(v));
  p.seek(170);
  detach();
  p.seek(180);
  assert.deepEqual(samples, [30, 160, 170]);
  p.seek(500);
  p.seek(700);
  p.seek(701);
  p.invalidate();
  p.seek(710);
  assert.deepEqual(samples, [30, 160, 170, 500, 700, 710]);
  assert.deepEqual(calls, samples);
});

test("disposing a player leaves shared lookup data available to other instances", () => {
  const a = createBindings(clip),
    b = createBindings(clip);
  let x = 0;
  a.bind("a", () => {});
  a.seek(1500);
  b.seek(500);
  a.dispose();
  b.bind("a", (v) => (x = v.x!));
  assert.equal(x, 500);
  b.seek(1000);
  assert.equal(x, 1000);
});

test("a late writer can invalidate or unbind itself during the initial write", () => {
  const c = structuredClone(clip);
  c[6][0] = [7, 7];
  c[9]!.a = [[], []];
  const player = createBindings(c);
  const options = { write: "skipStatic" } as const;
  player.seek(100);
  let a = 0,
    b = 0;
  player.bind(
    "a",
    () => {
      if (++a === 1) player.invalidate("a");
    },
    options,
  );
  player.bind(
    "b",
    () => {
      b++;
      player.unbind("b");
    },
    options,
  );
  player.seek(101);
  player.invalidate();
  player.seek(102);
  player.seek(103);
  assert.deepEqual([a, b], [3, 1]);
});

test("a failed late write restores the previous writer unless explicitly detached", () => {
  const c = structuredClone(clip);
  c[6][0] = [7, 7];
  c[9]!.a = [[], []];
  const p = createBindings(c);
  let calls = 0;
  p.bind("a", () => calls++, { write: "skipStatic" });
  p.seek(50);
  assert.throws(
    () =>
      p.bind("a", () => {
        throw Error("failed");
      }),
    /failed/,
  );
  p.seek(51);
  assert.equal(calls, 2);
  assert.throws(
    () =>
      p.bind("a", () => {
        p.unbind("a");
        throw Error("detached");
      }),
    /detached/,
  );
  p.invalidate();
  p.seek(52);
  assert.equal(calls, 2);
});

test("retrying a failed seek rewrites all targets at the same time", () => {
  const p = createBindings(clip);
  const applied: number[] = [];
  let fail = true;
  p.bind("a", (v) => applied.push(v.x!));
  p.bind("b", (v) => {
    if (fail) throw Error("later");
    applied.push(v.x!);
  });
  assert.throws(() => p.seek(500), /later/);
  assert.deepEqual(applied, [500]);
  fail = false;
  p.seek(500);
  assert.deepEqual(applied, [500, 500, 500]);
});
