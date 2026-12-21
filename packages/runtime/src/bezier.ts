import type { Curve } from "./timing.js";
import { bisect, cubic, stepProgress, presets, Search } from "./timing.js";

export function prepare(curve: Curve, balanced = false) {
  if (curve === "linear") return null;
  if (typeof curve !== "string" && curve[0] === "steps") {
    const count = curve[1],
      carry = Number(curve[2] === "start");
    return (u: number) => stepProgress(u, count, carry);
  }
  const [x1, y1, x2, y2] = typeof curve === "string" ? presets[curve] : curve;
  if (balanced)
    return (u: number) => {
      if (u === 0 || u === 1) return u;
      let t = u;
      for (let i = 0; i < 6; i++) {
        const q = 1 - t,
          slope = 3 * (q * q * x1 + 2 * q * t * (x2 - x1) + t * t * (1 - x2));
        // Keep a margin for floating point error near flat roots.
        // |x''| <= 12, so the slope stays positive within 1e-7 of t.
        if (slope < 1e-3) break;
        const delta = (cubic(t, x1, x2) - u) / slope;
        if (Math.abs(delta) < 1e-8) return cubic(t, y1, y2);
        t -= delta;
        if (!(t >= 0 && t <= 1)) break;
      }
      return cubic(bisect(u, x1, x2, 0, 1, 28), y1, y2);
    };
  const segments: number = Search.Segments;
  const xs = new Float64Array(segments + 1);
  for (let i = 0; i <= segments; i++) xs[i] = cubic(i / segments, x1, x2);

  // Coefficients of x(t) for the predictor only.
  const a = 1 + 3 * (x1 - x2),
    b = 3 * x2 - 6 * x1,
    c = 3 * x1;
  return function solve(u: number) {
    if (u === 0 || u === 1) return u;

    // The table visits the same dyadic midpoints as the first five splits.
    let i = 0,
      j = segments;
    while (j - i > 1) {
      const mid = (i + j) >>> 1;
      if (xs[mid] < u) i = mid;
      else j = mid;
    }
    let t = (i + (u - xs[i]) / (xs[j] - xs[i])) / segments;
    for (let n = 0; n < 3; n++) {
      t -= (((a * t + b) * t + c) * t - u) / ((3 * a * t + 2 * b) * t + c);
    }

    // x(t) is nondecreasing for valid Bézier controls. If both endpoints
    // safely bracket u, every earlier binary split must select this cell.
    // Ambiguous ties, flat slopes and nonfinite guesses use the table cell.
    // Each nonnegative term in cubic has at most eight rounded operations.
    // Allow for rounding on both sides of the comparison.
    const margin = 16 * Number.EPSILON;
    // Retry with a wider cell when the fine prediction is near a boundary.
    let grid = 2 ** Search.PredictionDepth;
    let lo = Math.floor(t * grid) / grid,
      hi = lo + 1 / grid;
    if (
      lo >= 0 &&
      hi <= 1 &&
      cubic(lo, x1, x2) < u - margin &&
      cubic(hi, x1, x2) > u + margin
    )
      return cubic(bisect(u, x1, x2, lo, hi, Search.AfterPrediction), y1, y2);
    grid = 2 ** Search.CoarseDepth;
    lo = Math.floor(t * grid) / grid;
    hi = lo + 1 / grid;
    if (
      lo >= 0 &&
      hi <= 1 &&
      cubic(lo, x1, x2) < u - margin &&
      cubic(hi, x1, x2) > u + margin
    )
      return cubic(bisect(u, x1, x2, lo, hi, Search.AfterCoarse), y1, y2);
    return cubic(
      bisect(u, x1, x2, i / segments, j / segments, Search.AfterTable),
      y1,
      y2,
    );
  };
}
