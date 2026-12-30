import type { IR } from "./ir.js";

// Hints for writers, never a change to the key tables. Keep even a zero-width
// interval: two different keys at one timestamp can produce a jump.
export function activity(ir: IR) {
  const { duration } = ir;
  const minGap = 100;
  if (duration < minGap) return;
  const spans = ir.tracks.map((keys) => {
    const ranges: [number, number][] = [];
    function add(start: number, end: number) {
      const last = ranges[ranges.length - 1];
      if (last && start - last[1] < minGap) last[1] = end;
      else ranges.push([start, end]);
    }
    for (let i = 1; i < keys.length; i++) {
      const [start, a, curve] = keys[i - 1],
        [end, b] = keys[i];
      // Runtime JSON normalizes signed zeros. Match the sampler's equality.
      if (a === b) continue;
      if (
        typeof curve === "string" ||
        curve[0] !== "steps" ||
        curve[1] > 8 ||
        (end - start) / curve[1] < minGap
      ) {
        add(start, end);
        continue;
      }
      // Find the first representable time on the new plateau. Reproduce
      // stepProgress's floating-point operation order, even at fractional keys.
      const count = curve[1],
        carry = Number(curve[2] === "start");
      if (carry) add(start, start);
      for (let step = 1; step <= count - carry; step++) {
        let lo = start,
          hi = end;
        for (let j = 0; j < 60; j++) {
          const mid = lo + (hi - lo) / 2;
          if (mid === lo || mid === hi) {
            lo = hi;
            break;
          }
          if (((mid - start) / (end - start)) * count >= step) hi = mid;
          else lo = mid;
        }
        add(lo, hi);
      }
    }
    return ranges;
  });
  let savings = 0;
  const rows = ir.layers.map(({ channels }) => {
    const changes = Object.values(channels).flatMap((i) => spans[i]);
    changes.sort((a, b) => a[0] - b[0]);
    const ranges: number[] = [];
    for (const [start, end] of changes) {
      const n = ranges.length;
      if (n && start - ranges[n - 1] < minGap)
        ranges[n - 1] = Math.max(end, ranges[n - 1]);
      else ranges.push(start, end);
    }
    let held = 0,
      prev = 0;
    for (let i = 0; i < ranges.length; i += 2) {
      const gap = ranges[i] - prev;
      if (gap >= minGap) held += gap;
      prev = ranges[i + 1];
    }
    if (duration - prev >= minGap) held += duration - prev;
    if (held < duration / 4) return null;
    savings += held / duration;
    return ranges;
  });
  // Long-running motion rarely recovers the cost of dispatching a schedule.
  if (savings >= rows.length / 4) return rows;
}
