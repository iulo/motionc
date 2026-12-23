import test from "node:test";
import assert from "node:assert/strict";
import { sampleIndexed, indexedKey } from "@motionc/runtime";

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
