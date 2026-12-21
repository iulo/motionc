export type Curve =
  | "linear"
  | keyof typeof presets
  | [number, number, number, number]
  | ["steps", number, "start" | "end"];
export const props = [
  "x",
  "y",
  "scaleX",
  "scaleY",
  "rotation",
  "opacity",
  "frame",
] as const;
export type Prop = (typeof props)[number];
export const presets = {
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
} as const;

// Keep this operation order identical for the exact solver and the reference
// sampler. Evaluating the expanded polynomial can round differently.
export function cubic(t: number, x: number, y: number) {
  return 3 * (1 - t) * (1 - t) * t * x + 3 * (1 - t) * t * t * y + t * t * t;
}

// Each subdivision halves the parameter interval. Compile the derived
// budgets into the hot path so both solvers use the same total precision.
export const enum Search {
  Total = 56,
  // Published constants for callers that use the original table strategy.
  TableDepth = 5,
  Segments = 1 << TableDepth,
  PredictionDepth = 45,
  CoarseDepth = 38,
  AfterCoarse = Total - CoarseDepth,
  AfterTable = Total - TableDepth,
  AfterPrediction = Total - PredictionDepth,
}

export function bisect(
  u: number,
  x1: number,
  x2: number,
  lo: number,
  hi: number,
  remaining: number,
) {
  for (let i = 0; i < remaining; i++) {
    const mid = (lo + hi) / 2;
    if (cubic(mid, x1, x2) < u) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function stepProgress(u: number, count: number, carry: number) {
  return Math.min(1, (Math.floor(u * count) + carry) / count);
}

export function ease(c: Curve, u: number) {
  if (c === "linear") return u;
  if (typeof c !== "string" && c[0] === "steps")
    return stepProgress(u, c[1], Number(c[2] === "start"));
  const [a, b, d, e] = typeof c === "string" ? presets[c] : c;
  if (u === 0 || u === 1) return u;
  return cubic(bisect(u, a, d, 0, 1, Search.Total), b, e);
}

export function interpolate(v: number, w: number, c: Curve, u: number) {
  return mix(v, w, ease(c, u));
}

export function mix(v: number, w: number, f: number) {
  const value = (1 - f) * v + f * w;
  if (!Number.isFinite(value)) throw Error("sample overflow");
  return value;
}

export function clipTime(duration: number, loop: boolean, time: number) {
  if (!Number.isFinite(time)) throw Error("finite time required");
  if (!loop) return Math.max(0, Math.min(time, duration));
  if (time >= 0 && time < duration) return time;
  const r = time % duration;
  return r < 0 ? r + duration : r;
}
