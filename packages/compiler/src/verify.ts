import { parseIR, props, type IR } from "./ir.js";
import { sample } from "./sample.js";
import { optimize } from "./optimize.js";
export function verify(source: IR, candidate: IR) {
  const a = parseIR(source),
    b = parseIR(candidate),
    times = new Set<number>();
  for (const ir of [a, b]) {
    const d = ir.duration;
    for (const t of [
      0,
      d,
      -d,
      2 * d,
      ...ir.events.map((e) => e.time),
      ...ir.tracks.flatMap((k) => k.map((f) => f[0])),
    ]) {
      const eps = Math.max(
        Number.EPSILON * Math.abs(t) * 2,
        Math.min(0.0001, d / 1e6),
      );
      times.add(t);
      times.add(t - eps);
      times.add(t + eps);
    }
    for (let i = 0; i <= 2048; i++) times.add((i / 2048) * d);
    let seed = 42;
    for (let i = 0; i < 512; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      times.add(((seed / 2 ** 32) * 4 - 2) * d);
    }
  }
  // Canonical structure additionally guards events, ties and sub-sample changes.
  const canonical = JSON.stringify(optimize(a)) === JSON.stringify(optimize(b));
  let mismatch: number | null = null;
  for (const t of times)
    if (JSON.stringify(sample(a, t)) !== JSON.stringify(sample(b, t))) {
      mismatch = t;
      break;
    }
  return {
    ok: canonical && mismatch === null,
    canonical,
    mismatch,
    plannedSamples: times.size,
    mode: "numeric",
  };
}

// Compare the resolved timeline directly. Sharing and pool indices are storage
// details. Do not optimize either side or infer equality from sample points.
export function verifyExact(source: unknown, candidate: unknown) {
  const a = parseIR(source),
    b = parseIR(candidate);
  const mismatch = firstDifference(a, b);
  return { mode: "exact" as const, ok: mismatch === null, mismatch };
}

function firstDifference(a: IR, b: IR): string | null {
  for (const field of ["version", "duration", "loop", "boundary"] as const)
    if (a[field] !== b[field]) return field;
  if (JSON.stringify(a.markers) !== JSON.stringify(b.markers)) return "markers";
  if (a.events.length !== b.events.length) return "events.length";
  for (const [i, e] of a.events.entries()) {
    if (e.time !== b.events[i].time || e.name !== b.events[i].name)
      return `events[${i}]`;
  }
  if (a.layers.length !== b.layers.length) return "layers.length";
  for (const [i, l] of a.layers.entries()) {
    const r = b.layers[i];
    const path = `layers[${i}]`;
    if (l.id !== r.id) return path + ".id";
    if (l.binding !== r.binding) return path + ".binding";
    for (const p of props) {
      const x = l.channels[p],
        y = r.channels[p];
      const channel = path + ".channels." + p;
      if (x === undefined || y === undefined) {
        if (x !== y) return channel;
        continue;
      }
      const left = a.tracks[x],
        right = b.tracks[y];
      if (left.length !== right.length) return channel + ".length";
      for (let j = 0; j < left.length; j++) {
        const [t, v, c] = left[j],
          [time, value, curve] = right[j];
        const key = channel + "[" + j + "]";
        if (t !== time) return key + ".time";
        if (v !== value) return key + ".value";
        if (JSON.stringify(c) !== JSON.stringify(curve)) return key + ".curve";
      }
    }
  }
  return null;
}
