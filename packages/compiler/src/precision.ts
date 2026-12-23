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

function project(
  keys: Key[],
  digits: number,
  limit = 10 ** -digits,
): Key[] | null {
  const row: Key[] = [];
  for (const [j, key] of keys.entries()) {
    const [time, value, curve] = key;
    const rounded = Number(value.toFixed(digits));
    if (Math.abs(value - rounded) > limit) return null;
    if (
      j &&
      keys[j - 1][0] < time &&
      !safe(keys[j - 1], key, row[j - 1][1], rounded, limit)
    )
      return null;
    row.push([time, rounded, curve]);
  }
  return row;
}

// First require the original balanced solver budget. Only then consider
// shorter decimals. Never erase a transition preserved by the finer row.
export function* projections(ir: IR): Generator<IR> {
  const digits = ir.tracks.map(() => 2);
  const limits = ir.tracks.map(() => 0.1);
  for (const { channels } of ir.layers) {
    if (channels.rotation !== undefined)
      limits[channels.rotation] = Math.min(limits[channels.rotation], 0.05);
    for (const prop of ["opacity", "scaleX", "scaleY"] as const) {
      const i = channels[prop];
      if (i !== undefined) {
        digits[i] = 4;
        limits[i] = 0.001;
      }
    }
  }
  const fine: Key[][] = [];
  const compact: Key[][] = [];
  const changed = new Set<number>();
  for (const [i, keys] of ir.tracks.entries()) {
    const d = digits[i];
    // Validated integer frame indices survive both projections unchanged.
    const row = project(keys, d);
    if (!row) return;
    fine.push(row);
    const shorter = project(keys, d - 1, limits[i]);
    if (
      shorter &&
      shorter.some((k, j) => k[1] !== row[j][1]) &&
      !shorter.some(
        (k, j) =>
          j > 0 && k[1] === shorter[j - 1][1] && row[j][1] !== row[j - 1][1],
      )
    ) {
      changed.add(d);
      compact.push(shorter);
    } else compact.push(row);
  }
  yield { ...ir, tracks: fine };
  // At most four full clips, including mixed precision when both families
  // change. Ranking and column sharing can affect compression in either direction.
  if (changed.size === 2)
    for (const d of changed)
      yield {
        ...ir,
        tracks: fine.map((row, i) => (digits[i] === d ? compact[i] : row)),
      };
  if (changed.size) yield { ...ir, tracks: compact };
}
