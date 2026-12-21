import { presets, type IR, type Key } from "./ir.js";

// Bound the interpolation error over a whole interval, including overshoot.
// The Bezier lies in the hull of its controls. Its derivative is bounded
// by three times the largest adjacent control difference.
function safe(a: Key, b: Key, from: number, to: number, limit: number) {
  const c = a[2];
  let gain = 1,
    progressError = 0;
  if (c !== "linear" && (typeof c === "string" || c[0] !== "steps")) {
    const [, p, , q] = typeof c === "string" ? presets[c] : c;
    gain = Math.max(1, Math.abs(1 - 2 * p), Math.abs(1 - 2 * q));
    // Allow 1e-7 in the solver parameter, including bisection fallback.
    progressError =
      3e-7 * Math.max(Math.abs(p), Math.abs(q - p), Math.abs(1 - q));
  }
  const rounding = Math.max(Math.abs(a[1] - from), Math.abs(b[1] - to));
  const arithmetic =
    32 * Number.EPSILON * Math.max(1, Math.abs(from), Math.abs(to));
  return (
    gain * (rounding + arithmetic) + Math.abs(to - from) * progressError <=
    limit
  );
}

export function balance(ir: IR): IR | null {
  // Shared tracks must meet the strictest consumer's budget.
  const digits = ir.tracks.map(() => 2);
  for (const { channels } of ir.layers)
    for (const prop of ["opacity", "scaleX", "scaleY"] as const) {
      const i = channels[prop];
      if (i !== undefined) digits[i] = 4;
    }
  const tracks: Key[][] = [];
  for (const [i, keys] of ir.tracks.entries()) {
    const limit = 10 ** -digits[i];
    const row: Key[] = [];
    for (const [j, key] of keys.entries()) {
      const [time, value, curve] = key;
      // Frame values are validated safe integers and always held.
      const rounded = Number(value.toFixed(digits[i]));
      if (Math.abs(value - rounded) > limit) return null;
      if (
        j &&
        keys[j - 1][0] < time &&
        !safe(keys[j - 1], key, row[j - 1][1], rounded, limit)
      )
        return null;
      row.push([time, rounded, curve]);
    }
    tracks.push(row);
  }
  return { ...ir, tracks };
}
