import test from "node:test";
import assert from "node:assert/strict";
import { sampleIndexed, indexedKey, prepareBezier12 } from "@motionc/runtime";
import { bisect, cubic } from "@motionc/runtime/timing";

test("indexed reads hold endpoints, select the final tie and let steps jump at zero", () => {
  const track = {
    d: [4, 1, 4, 2, 8, 3],
    e: [null, "jump", null],
    start: 4,
    end: 8,
    first: 1,
    last: 3,
  };
  const blend = (a: number, b: number, c: string | null, u: number) =>
    c === "jump" ? b : a + (b - a) * u;
  for (const [t, v] of [
    [10, 3],
    [-2, 1],
    [4, 3],
    [5, 3],
    [3.999, 1],
    [8, 3],
  ])
    assert.equal(sampleIndexed(track, t, blend), v);
  assert.deepEqual(indexedKey(track, 1), [4, 2, "jump"]);
  assert.deepEqual(indexedKey(track, 0), [4, 1]);
  for (const i of [NaN, 1.1, -1, 3])
    assert.throws(() => indexedKey(track, i), RangeError);
  assert.throws(() => sampleIndexed(track, Infinity, blend), /finite/);
});

test("twelve-split solver matches every grid boundary, including flat tangents", () => {
  for (const [a, b, c, d] of [
    [0.42, 0, 1, 1],
    [0, 0, 0.58, 1],
    [0.42, 0, 0.58, 1],
    [0, -1, 0, 2],
    [1, 0.5, 0, 1],
    [1, 1, 1, 1],
    [0.2, -0.4, 0.8, 1.45],
  ]) {
    const solve = prepareBezier12(a, b, c, d);
    for (let i = 0; i <= 4096; i++) {
      const x = cubic(i / 4096, a, c);
      for (const u of [x - Number.EPSILON, x, x + Number.EPSILON, i / 4096]) {
        const ref =
          u <= 0 || u >= 1 ? u : cubic(bisect(u, a, c, 0, 1, 12), b, d);
        assert.equal(solve(u), ref);
      }
    }
  }
  for (const args of [
    [NaN, 0, 0.5, 1],
    [1, 0, -1, 1],
    [0.5, Infinity, 0.5, 1],
    [2, 0, 1, 1],
  ] as const)
    assert.throws(
      () => prepareBezier12(args[0], args[1], args[2], args[3]),
      /invalid/,
    );
});
