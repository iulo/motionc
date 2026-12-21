import type { Curve } from "./timing.js";
import { bisect, cubic, stepProgress, presets, Search } from "./timing.js";

const enum Grid {
  Fine = 46,
  Coarse = 43,
  AfterFine = 1 + Search.Total - Fine,
  AfterCoarse = 1 + Search.Total - Coarse,
}

// Only x determines the inverse. Share seeds across clips, with at most
// 8 KiB of table data retained by the cache. Live solvers keep their table.
const seeds = new Map<string, Float32Array>();
function inverseSeeds(x1: number, x2: number) {
  const key = x1 + "," + x2;
  let table = seeds.get(key);
  if (!table) {
    table = new Float32Array(64);
    table[63] = 1;
    for (let i = 1; i < 63; i++) table[i] = bisect(i / 63, x1, x2, 0, 1, 12);
    if (seeds.size === 32) seeds.delete(seeds.keys().next().value!);
    seeds.set(key, table);
  }
  return table;
}

export function prepare(curve: Curve, balanced = false) {
  if (curve === "linear") return null;
  if (typeof curve !== "string" && curve[0] === "steps") {
    const count = curve[1],
      carry = Number(curve[2] === "start");
    return (u: number) => stepProgress(u, count, carry);
  }
  const [x1, y1, x2, y2] = typeof curve === "string" ? presets[curve] : curve;
  const table = balanced ? inverseSeeds(x1, x2) : undefined;
  // Horner coefficients only predict t. Keep the reference operation order
  // for the final y and every comparison that decides an exact interval.
  const a = 1 + 3 * (x1 - x2),
    b = 3 * x2 - 6 * x1,
    c = 3 * x1;
  return (u: number) => {
    if (u === 0 || u === 1) return u;
    let t: number;
    if (table) {
      // Interpolate only the starting guess. Newton still solves x(t) = u.
      const x = u * 63,
        i = x | 0;
      t = table[i] + (table[i + 1] - table[i]) * (x - i);
    } else t = u + (u - ((a * u + b) * u + c) * u) * 0.5;
    for (let i = 0; i < 6; i++) {
      const slope = (3 * a * t + 2 * b) * t + c;
      // |x''| <= 12. With this slope floor a correction below 1e-8
      // leaves room for roundoff inside the compiler's 1e-7 budget.
      if (slope < 1e-3) break;
      const delta = (((a * t + b) * t + c) * t - u) / slope;
      if (Math.abs(delta) < 1e-8) {
        t -= delta;
        if (balanced) return cubic(t, y1, y2);

        // Center two adjacent dyadic cells on the corrected prediction.
        // Every earlier split except the center is outside or on the bounds.
        // The first bisection replays the center comparison (including ties),
        // leaving one depth-D cell and exactly Total - D splits.
        const fine = slope > 0.6;
        const grid = fine ? 2 ** Grid.Fine : 2 ** Grid.Coarse;
        const mid = Math.round(t * grid) / grid;
        const lo = mid - 1 / grid,
          hi = mid + 1 / grid;
        // Each nonnegative Bernstein term uses at most eight rounded
        // operations. Guard both sides against rounding at earlier splits.
        const margin = 16 * Number.EPSILON;
        if (
          lo >= 0 &&
          hi <= 1 &&
          cubic(lo, x1, x2) < u - margin &&
          cubic(hi, x1, x2) > u + margin
        )
          return cubic(
            bisect(u, x1, x2, lo, hi, fine ? Grid.AfterFine : Grid.AfterCoarse),
            y1,
            y2,
          );
        break;
      }
      t -= delta;
      if (!(t >= 0 && t <= 1)) break;
    }
    return cubic(bisect(u, x1, x2, 0, 1, balanced ? 28 : Search.Total), y1, y2);
  };
}
