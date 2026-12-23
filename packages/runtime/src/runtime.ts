// Runtime entry. Only imports arithmetic and constants, never the compiler.
import { clipTime, mix, props, type Prop } from "./timing.js";
import { prepare } from "./bezier.js";
import type { Curve } from "./timing.js";

export type ClipEvent = { name: string; time: number };

export type RuntimeLayer = [
  binding: string,
  mask: number,
  ...refsAndId: (number | string)[],
];

export type Precision = "exact" | "balanced";
export const LOOP = 1;
export const BALANCED = 2;
const KNOWN_FLAGS = LOOP | BALANCED;

export function validRuntimeFlags(flags: number) {
  return (
    Number.isInteger(flags) &&
    flags >= 0 &&
    flags <= KNOWN_FLAGS &&
    (flags & ~KNOWN_FLAGS) === 0
  );
}

export type RuntimeClip = [
  format: "mc",
  durationMs: number,
  flags: number,
  layers: RuntimeLayer[],
  tracks: [times: number, values: number, easings: number][],
  times: number[][],
  values: number[][],
  easings: number[][],
  curves: Curve[],
  metadata?: { e?: ClipEvent[]; m?: Readonly<Record<string, number>> },
];

// Check only the envelope at setup. The compiler validates the payload offline.
function metadata(clip: RuntimeClip) {
  const flags = clip[2],
    meta = clip[9];
  if (
    clip[0] !== "mc" ||
    clip.length < 9 ||
    clip.length > 10 ||
    !Number.isFinite(clip[1]) ||
    clip[1] <= 0 ||
    !validRuntimeFlags(flags) ||
    (meta !== undefined &&
      (!meta ||
        typeof meta !== "object" ||
        Array.isArray(meta) ||
        Object.keys(meta).some((key) => key !== "e" && key !== "m") ||
        (meta.e !== undefined && !Array.isArray(meta.e)) ||
        (meta.m !== undefined &&
          (!meta.m || typeof meta.m !== "object" || Array.isArray(meta.m))) ||
        (!meta.e && !meta.m)))
  )
    throw Error("unsupported runtime format");
  return meta;
}

// Resolve once at setup. Indices are local to a compiled clip.
export function trackIndex(clip: RuntimeClip, binding: string, prop: Prop) {
  metadata(clip);
  const row = clip[3].find((layer) => layer[0] === binding);
  if (row) {
    let j = 2;
    for (let i = 0; i < props.length; i++) {
      if (!(row[1] & (1 << i))) continue;
      if (props[i] === prop) return row[j] as number;
      j++;
    }
  }
  return -1;
}

type Column = { id: number; values: number[] };
type Group = Column & {
  times: number[];
  solvers: ReturnType<typeof prepare>[];
  start: number;
  end: number;
  cursor: number;
  extra?: Column[];
};

function group(
  id: number,
  times: number[],
  values: number[],
  solvers: Group["solvers"],
): Group {
  return {
    id,
    times,
    values,
    solvers,
    start: times[0],
    end: times[times.length - 1],
    cursor: 0,
  };
}

// Called only when the cursor misses. At tied times the last key wins.
function locate(times: number[], left: number, t: number) {
  let right = times.length - 1;
  if (left + 2 <= right && times[left + 1] <= t && t < times[left + 2])
    return left + 1;
  left = 0;
  while (right - left > 1) {
    const mid = left + ((right - left) >>> 1);
    if (times[mid] <= t) left = mid;
    else right = mid;
  }
  return left;
}

function evaluateShared(g: Group, t: number, out: Float64Array) {
  const { times, values } = g;
  let left = g.cursor,
    right = times.length - 1,
    progress = 0;
  if (t < g.start) left = right = 0;
  else if (t >= g.end) left = right;
  else {
    if (!(times[left] <= t && t < times[left + 1]))
      g.cursor = left = locate(times, left, t);
    right = left + 1;
    const u = (t - times[left]) / (times[right] - times[left]),
      solve = g.solvers[left];
    progress = solve ? solve(u) : u;
  }
  const a = values[left],
    b = values[right];
  out[g.id] = a === b ? a : mix(a, b, progress);
  const extra = g.extra!;
  for (let i = 0; i < extra.length; i++) {
    const col = extra[i],
      v = col.values[left],
      w = col.values[right];
    out[col.id] = v === w ? v : mix(v, w, progress);
  }
}

// A single column can return immediately on held and constant segments.
function single(g: Group, t: number) {
  const v = g.values;
  if (t < g.start) return v[0];
  if (t >= g.end) return v[v.length - 1];
  const times = g.times;
  let i = g.cursor;
  if (!(times[i] <= t && t < times[i + 1])) g.cursor = i = locate(times, i, t);
  const a = v[i],
    b = v[i + 1];
  if (a === b) return a;
  const u = (t - times[i]) / (times[i + 1] - times[i]),
    solve = g.solvers[i];
  return mix(a, b, solve ? solve(u) : u);
}

// Direct access for components that consume just one track.
export function createTrackReader(clip: RuntimeClip, index: number) {
  metadata(clip);
  const balanced = !!(clip[2] & BALANCED),
    loop = !!(clip[2] & LOOP);
  const [, d, , , tracks, ts, vs, es, cs] = clip;
  if (!Number.isInteger(index) || index < 0 || index >= tracks.length)
    throw new RangeError("invalid track index");
  const [a, b, c] = tracks[index];
  const times = ts[a],
    values = vs[b],
    easing = es[c];
  const curves = cs.map((c) => prepare(c, balanced ? "balanced" : "exact"));
  const g = group(
    0,
    times,
    values,
    easing.map((i) => curves[i]),
  );
  type Entry = readonly [number, number, Readonly<Curve>];
  const keys = new Map<number, Entry>();
  return {
    length: times.length,
    key(i: number): Entry {
      if (!Number.isInteger(i) || i < 0 || i >= times.length)
        throw new RangeError("invalid key index");
      const cached = keys.get(i);
      if (cached) return cached;
      const curve = cs[easing[i]];
      const key: Entry = Object.freeze([
        times[i],
        values[i],
        typeof curve === "string" ? curve : Object.freeze([...curve] as Curve),
      ] as const);
      keys.set(i, key);
      return key;
    },
    sample(time: number) {
      return single(g, clipTime(d, loop, time));
    },
  };
}

type Pose = { binding: string; values: Partial<Record<Prop, number>> };

/** Sample trusted compiled data by track index. The returned buffer is
 * borrowed until the next call. Do not mutate it. */
export function createColumnSampler(clip: RuntimeClip) {
  metadata(clip);
  const balanced = !!(clip[2] & BALANCED),
    loop = !!(clip[2] & LOOP);
  const [, duration, , , tracks, times, values, easings, cs] = clip;
  const curves = cs.map((c) => prepare(c, balanced ? "balanced" : "exact"));
  const solvers = easings.map((es) => es.map((i) => curves[i]));
  const clocks = new Map<string, Group>(),
    singles: Group[] = [],
    shared: Group[] = [];
  for (let i = 0; i < tracks.length; i++) {
    const [a, b, c] = tracks[i],
      key = a + "/" + c;
    const g = clocks.get(key);
    if (g) (g.extra ??= []).push({ id: i, values: values[b] });
    else {
      const first = group(i, times[a], values[b], solvers[c]);
      clocks.set(key, first);
    }
  }
  for (const g of clocks.values()) (g.extra ? shared : singles).push(g);
  const byStart = (a: Group, b: Group) => a.start - b.start;
  singles.sort(byStart);
  shared.sort(byStart);
  const scratch = new Float64Array(tracks.length);
  // NaN forces a full write on the first sample and after a failed mix.
  let previous = NaN;
  return function sample(time: number) {
    const t = clipTime(duration, loop, time);
    const lo = Math.min(previous, t),
      hi = Math.max(previous, t);
    previous = NaN;
    for (let i = 0; i < singles.length; i++) {
      const g = singles[i];
      // Keep a held value only if both samples are on the same side.
      if (hi < g.start) break;
      if (lo >= g.end) continue;
      scratch[g.id] = single(g, t);
    }
    for (let i = 0; i < shared.length; i++) {
      const g = shared[i];
      if (hi < g.start) break;
      if (lo >= g.end) continue;
      evaluateShared(g, t, scratch);
    }
    previous = t;
    return scratch;
  };
}

// Each sampler overwrites the same pose objects on every call.
export function createSampler(clip: RuntimeClip) {
  const columns = createColumnSampler(clip);
  const layers = clip[3];
  const poses: Pose[] = layers.map((row) => ({ binding: row[0], values: {} }));
  return function sample(time: number) {
    const scratch = columns(time);
    for (let i = 0; i < layers.length; i++) {
      const row = layers[i],
        mask = row[1],
        p = poses[i].values;
      // Set bits select consecutive references, in timing.props order.
      let j = 2;
      if (mask & 1) p.x = scratch[row[j++] as number];
      if (mask & 2) p.y = scratch[row[j++] as number];
      if (mask & 4) p.scaleX = scratch[row[j++] as number];
      if (mask & 8) p.scaleY = scratch[row[j++] as number];
      if (mask & 16) p.rotation = scratch[row[j++] as number];
      if (mask & 32) p.opacity = scratch[row[j++] as number];
      if (mask & 64) p.frame = scratch[row[j++] as number];
    }
    return poses;
  };
}

// Resolve the application's writers once, before mutating any component.
// Writers consume borrowed values synchronously and own layout and lifecycle.
export type MotionWriter = (values: Readonly<Pose["values"]>) => void;

export function bindSampler(
  clip: RuntimeClip,
  writers: Record<string, MotionWriter>,
) {
  const sample = createSampler(clip);
  const apply = clip[3].map(([key]) => {
    const writer = Object.hasOwn(writers, key) ? writers[key] : undefined;
    if (typeof writer !== "function")
      throw Error("missing motion writer for " + key);
    return writer;
  });
  return (timeMs: number) => {
    const poses = sample(timeMs);
    for (let i = 0; i < poses.length; i++) {
      const write = apply[i];
      write(poses[i].values);
    }
  };
}

/** Resolve once at setup. The application clock owns event delivery. */
export function clipInfo(clip: RuntimeClip) {
  const meta = metadata(clip);
  const precision: Precision = clip[2] & BALANCED ? "balanced" : "exact";
  const events: readonly Readonly<ClipEvent>[] = meta?.e ?? [];
  const markers: Readonly<Partial<Record<string, number>>> = meta?.m ?? {};
  return {
    durationMs: clip[1],
    loop: !!(clip[2] & LOOP),
    precision,
    events,
    markers,
  };
}
