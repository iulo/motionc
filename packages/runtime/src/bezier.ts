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

export type EasingMode = "balanced" | "exact";
export function prepare(
  curve: Curve,
  mode: EasingMode = "exact",
): ((u: number) => number) | null {
  const balanced = mode === "balanced";
  if (curve === "linear") return null;
  if (typeof curve !== "string" && curve[0] === "steps") {
    const count = curve[1],
      carry = Number(curve[2] === "start");
    return (u: number) => stepProgress(u, count, carry);
  }
  const [x1, y1, x2, y2] = typeof curve === "string" ? presets[curve] : curve;
  if (
    balanced &&
    y1 === 0 &&
    y2 === 1 &&
    ((x1 === 0.42 && (x2 === 1 || x2 === 0.58)) || (x1 === 0 && x2 === 0.58))
  )
    return presetSpline(x1, x2);
  const table = inverseSeeds(x1, x2);
  // Horner coefficients only predict t. Keep the reference operation order
  // for the final y and every comparison that decides an exact interval.
  const a = 1 + 3 * (x1 - x2),
    b = 3 * x2 - 6 * x1,
    c = 3 * x1;
  return (u: number) => {
    if (u === 0 || u === 1) return u;
    // A seed only predicts the root. Exact still validates the dyadic cell.
    const x = u * 63,
      index = x | 0;
    let t = table[index] + (table[index + 1] - table[index]) * (x - index);
    for (let i = 0; i < 6; i++) {
      const slope = (3 * a * t + 2 * b) * t + c;
      // With |x''| <= 12, the corrected residual is at most 6*delta².
      // Across the step plus 1e-7 the slope stays above 96% of its
      // initial value (s >= .001). This brackets the root within 1e-7.
      if (slope < 1e-3) break;
      const residual = ((a * t + b) * t + c) * t - u;
      const inverse = balanced ? 1 / slope : 0;
      const delta = balanced ? residual * inverse : residual / slope;
      if (balanced ? delta * delta < 1e-8 * slope : Math.abs(delta) < 1e-8) {
        t -= delta;
        if (balanced) {
          // Reuse the original inverse slope. At the corrected point
          // the cubic residual is delta² * (3*a*t + b + 2*a*delta).
          t -= delta * delta * (3 * a * t + b + 2 * a * delta) * inverse;
          if (t >= 0 && t <= 1) return cubic(t, y1, y2);
          break;
        }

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

// Only the three fixed 0-to-1 presets use these tables. Custom curves
// with identical controls take the same path as their named counterparts.
const splines = new Map<number, (u: number) => number>();
function presetSpline(x1: number, x2: number) {
  const key = x1 === 0 ? 0 : x2 === 1 ? 1 : 2;
  const cached = splines.get(key);
  if (cached) return cached;

  // Cubic Hermite coefficients in local coordinates, 2 KiB per preset.
  // dy/du = y'(t)/x'(t). Derivatives at singular ends are never used.
  const n = 64,
    a = new Float64Array(n * 4);
  // Near a flat x endpoint the fourth derivative grows rapidly. Solve
  // the three adjacent cells directly to keep progress error below 1e-7.
  const min = x1 === 0 ? 3 : 0,
    max = x2 === 1 ? n - 3 : n;
  const solve = (u: number) => {
    if (u === 0 || u === 1) return u;
    const t = presetRoot(u, x1, x2);
    return t * t * (3 - 2 * t);
  };
  let y = 0,
    d = 0;
  for (let i = 1; i <= n; i++) {
    const t = i === n ? 1 : presetRoot(i / n, x1, x2),
      s = 1 - t,
      // Anchor the joins to the same solver used outside the spline.
      v = i === min || i === max ? solve(i / n) : t * t * (3 - 2 * t),
      w =
        t === 1
          ? 0
          : (2 * t * s) /
            (s * s * x1 + 2 * s * t * (x2 - x1) + t * t * (1 - x2)) /
            n,
      j = (i - 1) * 4;
    a[j] = y;
    a[j + 1] = d;
    a[j + 2] = 3 * (v - y) - 2 * d - w;
    a[j + 3] = 2 * (y - v) + d + w;
    y = v;
    d = w;
  }
  const sample = (u: number) => {
    const z = u * n;
    if (z < min || z >= max) return solve(u);
    const k = z | 0,
      i = k * 4,
      h = z - k;
    return ((a[i + 3] * h + a[i + 2]) * h + a[i + 1]) * h + a[i];
  };
  splines.set(key, sample);
  return sample;
}

// Only for the three fixed presets and 0 < u < 1. At a flat endpoint
// x grows quadratically in t, so a square-root seed avoids a tiny slope.
// Arbitrary controls still need the guarded solver in prepare().
function presetRoot(u: number, x1: number, x2: number) {
  let t = x1 === 0 ? Math.sqrt(u) : x2 === 1 ? 1 - Math.sqrt(1 - u) : u;
  const a = 1 + 3 * (x1 - x2),
    b = 3 * x2 - 6 * x1,
    c = 3 * x1;
  for (let i = 0; i < 4; i++)
    t -= (((a * t + b) * t + c) * t - u) / ((3 * a * t + 2 * b) * t + c);
  return t;
}
