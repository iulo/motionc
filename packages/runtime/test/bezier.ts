import assert from "node:assert/strict";
import test from "node:test";
import { prepare } from "../dist/bezier.js";
import { cubic, ease } from "../dist/timing.js";

test("exact preserves reference ties on both sides of dyadic cell centers", () => {
  // Include odd centers (adjacent siblings) and even centers (the midpoint
  // belongs to an earlier split). Choose slopes on both sides of the cutoff.
  for (const x of [0, 0.125, 0.5, 0.875, 1]) {
    const curve: [number, number, number, number] = [x, -1, 1 - x, 2];
    const solve = prepare(curve)!;
    for (const depth of [43, 46]) {
      const grid = 2 ** depth;
      for (const center of [0, 0.25, 0.5, 0.75, 1])
        for (let i = -3; i <= 3; i++) {
          const t = center + i / grid;
          if (t < 0 || t > 1) continue;
          const u = cubic(t, x, 1 - x);
          for (const v of [u - Number.EPSILON, u, u + Number.EPSILON])
            if (v >= 0 && v <= 1) assert.equal(solve(v), ease(curve, v));
        }
    }
  }
});

test("balanced keeps the parameter budget around flat slopes and endpoints", () => {
  // y(t) = t exposes inverse parameter error directly.
  for (const x1 of [0, 1e-8, 0.42, 1 - 1e-8, 1])
    for (const x2 of [0, 1e-8, 0.58, 1 - 1e-8, 1]) {
      const curve: [number, number, number, number] = [x1, 1 / 3, x2, 2 / 3];
      const solve = prepare(curve, true)!;
      assert.equal(solve(0), 0);
      assert.equal(solve(1), 1);
      for (let i = 1; i <= 54; i++) {
        const h = 2 ** -i;
        for (const u of [h, 1 - h, 0.5 - h, 0.5 + h])
          assert.ok(Math.abs(solve(u) - ease(curve, u)) <= 1e-7);
      }
    }
});
