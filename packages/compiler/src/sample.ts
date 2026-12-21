import type { IR, Key, Prop } from "./ir.js";
import { props, interpolate, clipTime } from "@motionc/runtime/timing";
function at(keys: Key[], t: number) {
  let lo = 0,
    hi = keys.length;
  while (lo < hi) {
    const m = Math.floor((lo + hi) / 2);
    if (keys[m][0] <= t) lo = m + 1;
    else hi = m;
  }
  if (!lo) return keys[0][1];
  const [start, v, c] = keys[lo - 1];
  if (lo === keys.length || v === keys[lo][1]) return v;
  const [end, w] = keys[lo];
  return interpolate(v, w, c, (t - start) / (end - start));
}
export function sample(ir: IR, time: number) {
  const t = clipTime(ir.duration, ir.loop, time);
  const cache = new Map<number, number>();
  return ir.layers.map(({ binding, channels }) => {
    const values: Partial<Record<Prop, number>> = {};
    for (const p of props) {
      const i = channels[p];
      if (i === undefined) continue;
      if (!cache.has(i)) cache.set(i, at(ir.tracks[i], t));
      values[p] = cache.get(i)!;
    }
    return { binding, values };
  });
}
