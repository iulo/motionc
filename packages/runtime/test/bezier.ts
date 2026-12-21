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

test("balanced shares x seeds without mixing y values or playback history", () => {
  const up = prepare("ease", true)!;
  const curve: [number, number, number, number] = [0.25, -2, 0.25, 3];
  const over = prepare(curve, true)!;
  const points = Array.from({ length: 64 }, (_, i) => i / 63);
  const expected = points.map(up);
  // Evict the shared seed table while both original solvers are live.
  for (let i = 0; i < 40; i++) prepare([i / 40, 0, 1, 1], true);
  const fresh = prepare("ease", true)!;
  for (let i = 63; i >= 0; i--) {
    const u = points[i];
    assert.ok(Math.abs(over(u) - ease(curve, u)) < 1e-7);
    assert.ok(Math.abs(up(u) - ease("ease", u)) < 1e-7);
    assert.equal(up(u), expected[i]);
    assert.equal(fresh(u), expected[i]);
  }
});

test("balanced applies the last correction before rendering the spin curve", () => {
  const curve: [number, number, number, number] = [0.5, 0, 0.5, 1];
  const solve = prepare(curve, true)!;
  for (let i = 0; i <= 120; i++) {
    const u = i / 120;
    assert.ok(Math.abs(solve(u) - ease(curve, u)) < 1e-12);
  }
});
