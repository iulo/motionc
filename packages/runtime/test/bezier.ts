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
    const clock = { u: 1, t: 0, slope: 0 };
    for (const depth of [43, 46]) {
      const grid = 2 ** depth;
      for (const center of [0, 0.25, 0.5, 0.75, 1])
        for (let i = -3; i <= 3; i++) {
          const t = center + i / grid;
          if (t < 0 || t > 1) continue;
          const u = cubic(t, x, 1 - x);
          for (const v of [u - Number.EPSILON, u, u + Number.EPSILON])
            if (v >= 0 && v <= 1) assert.equal(solve(v, clock), ease(curve, v));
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
      const clock = { u: 1, t: 0, slope: 0 };
      assert.equal(solve(0, clock), 0);
      assert.equal(solve(1, clock), 1);
      for (let i = 1; i <= 54; i++) {
        const h = 2 ** -i;
        for (const u of [h, 1 - h, 0.5 - h, 0.5 + h])
          assert.ok(Math.abs(solve(u, clock) - ease(curve, u)) <= 1e-7);
      }
    }
});

test("only balanced predicts small forward steps and discards failed seeds", () => {
  const solve = prepare("ease", true)!;
  const exact = prepare("ease")!;
  const fresh = () => ({ u: 1, t: 0, slope: 0 });
  const g = fresh();
  solve(0.3, g);
  assert.equal(g.u, 0.3);
  assert.ok(g.slope > 0);
  assert.ok(Math.abs(solve(0.31, g) - ease("ease", 0.31)) < 1e-7);
  for (const u of [0.31, 0.28, 0.65, 0.05, 0.9, 1, 0]) {
    assert.equal(solve(u, g), solve(u, fresh()));
  }
  // A positive step can extrapolate past the end on nearly flat curves.
  const overshoot = { u: 0.2, t: 0.9, slope: 100 };
  assert.equal(solve(0.21, overshoot), solve(0.21, fresh()));
  const flat = prepare([1, 0, 0, 1], true)!;
  flat(0.5, g);
  assert.equal(g.u, 1);
  const state = fresh();
  for (let i = 1; i < 100; i++) {
    const u = i / 100;
    assert.equal(exact(u, state), ease("ease", u));
    assert.equal(state.u, 1);
  }
});

test("warm starts apply the last correction before rendering the spin curve", () => {
  const curve: [number, number, number, number] = [0.5, 0, 0.5, 1];
  const solve = prepare(curve, true)!;
  const clock = { u: 1, t: 0, slope: 0 };
  for (let i = 0; i <= 120; i++) {
    const u = i / 120;
    assert.ok(Math.abs(solve(u, clock) - ease(curve, u)) < 1e-12);
  }
});
