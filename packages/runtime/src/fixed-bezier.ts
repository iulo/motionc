import { cubic } from "./timing.js";

/** Exact replacement for hosts using twelve midpoint bisections followed by
 * evaluation at the final midpoint. The mc solver retains its own precision.
 * Construct once per curve outside the update loop.
 */
export function prepareBezier12(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
) {
  if (
    !(
      Number.isFinite(x1) &&
      Number.isFinite(x2) &&
      x1 >= 0 &&
      x1 <= 1 &&
      x2 >= 0 &&
      x2 <= 1 &&
      Number.isFinite(y1) &&
      Number.isFinite(y2)
    )
  )
    throw Error("invalid cubic controls");
  const bounds = new Uint16Array(2049);
  // Each entry is the last interior grid point strictly below this bucket.
  for (let i = 0, j = 0; i <= 2048; i++) {
    while (j < 4095 && cubic((j + 1) / 4096, x1, x2) < i / 2048) j++;
    bounds[i] = j;
  }
  return (progress: number) => {
    if (!(progress > 0 && progress < 1)) return progress;
    const bucket = (progress * 2048) | 0;
    let lo = bounds[bucket];
    let end = bounds[bucket + 1];
    // A flat tangent can put hundreds of candidates into a single bucket.
    while (end - lo > 8) {
      const mid = (lo + end + 1) >>> 1;
      if (cubic(mid / 4096, x1, x2) < progress) lo = mid;
      else end = mid - 1;
    }
    while (lo < end && cubic((lo + 1) / 4096, x1, x2) < progress) lo++;
    return cubic((lo + 0.5) / 4096, y1, y2);
  };
}
