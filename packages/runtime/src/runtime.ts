// Runtime entry. Only imports arithmetic and constants, never the compiler.
import { clipTime, mix, props, type Prop } from "./timing.js";
import { prepare, type Prediction } from "./bezier.js";
import type { Curve } from "./timing.js";

export type ClipEvent = { name: string; time: number };

export type RuntimeLayer = [
  binding: string,
  mask: number,
  ...refsAndId: (number | string)[],
];

export type Precision = "exact" | "balanced";
export type RuntimeClip = [
  format: "mc",
  signedDuration: number,
  layers: RuntimeLayer[],
  tracks: [times: number, values: number, easings: number][],
  times: number[][],
  values: number[][],
  easings: number[][],
  curves: Curve[],
  events?: ClipEvent[],
  precision?: "b",
];

function checkFormat(clip: RuntimeClip) {
  if (clip[0] !== "mc" || (clip[9] !== undefined && clip[9] !== "b"))
    throw Error("unsupported runtime format");
}

export function clipPrecision(clip: RuntimeClip): Precision {
  checkFormat(clip);
  return clip[9] ? "balanced" : "exact";
}

// Resolve once at setup. Indices are local to a compiled clip.
export function trackIndex(clip: RuntimeClip, binding: string, prop: Prop) {
  checkFormat(clip);
  const row = clip[2].find((layer) => layer[0] === binding);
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

type Group = Prediction & {
  times: number[];
  easing: number[];
  columns: number[][];
  ids: number[];
  cursor: number;
};

function group(times: number[], easing: number[]): Group {
  return {
    times,
    easing,
    columns: [],
    ids: [],
    cursor: 0,
    u: 1,
    t: 0,
    slope: 0,
  };
}

// One interval lookup and eased fraction for all columns on this clock.
function evaluate(
  g: Group,
  curves: ReturnType<typeof prepare>[],
  t: number,
  out: Float64Array,
) {
  const times = g.times,
    last = times.length - 1;
  let left = g.cursor,
    right = last,
    progress = 0;
  if (t < times[0]) {
    left = right = 0;
    g.u = 1;
  } else if (t >= times[last]) {
    left = last;
    g.u = 1;
  } else {
    if (!(times[left] <= t && t < times[left + 1])) {
      // Try the next interval, then find the last key <= t, including ties.
      if (left + 2 <= last && times[left + 1] <= t && t < times[left + 2])
        left++;
      else {
        left = 0;
        while (right - left > 1) {
          const mid = left + ((right - left) >>> 1);
          if (times[mid] <= t) left = mid;
          else right = mid;
        }
      }
      g.cursor = left;
      g.u = 1;
    }
    right = left + 1;
    if (g.columns.length !== 1 || g.columns[0][left] !== g.columns[0][right]) {
      const u = (t - times[left]) / (times[right] - times[left]);
      const solve = curves[g.easing[left]];
      progress = solve ? solve(u, g) : u;
    }
  }
  for (let i = 0; i < g.columns.length; i++) {
    const values = g.columns[i],
      a = values[left],
      b = values[right];
    out[g.ids[i]] = a === b ? a : mix(a, b, progress);
  }
}

// Direct access for components that consume just one track.
export function createTrackReader(clip: RuntimeClip, index: number) {
  checkFormat(clip);
  const [, d, , tracks, ts, vs, es, cs] = clip;
  if (!Number.isInteger(index) || index < 0 || index >= tracks.length)
    throw new RangeError("invalid track index");
  const [a, b, c] = tracks[index];
  const times = ts[a],
    values = vs[b],
    easing = es[c];
  const g = group(times, easing),
    scratch = new Float64Array(1);
  g.columns.push(values);
  g.ids.push(0);
  const curves = cs.map((c) => prepare(c, clip[9] === "b"));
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
      evaluate(g, curves, clipTime(Math.abs(d), d < 0, time), scratch);
      return scratch[0];
    },
  };
}

type Pose = { binding: string; values: Partial<Record<Prop, number>> };

/** Sample trusted compiled data by track index. The returned buffer is
 * borrowed until the next call. Do not mutate it. */
export function createColumnSampler(clip: RuntimeClip) {
  checkFormat(clip);
  const [, d, , tracks, times, values, easings, cs] = clip;
  const curves = cs.map((c) => prepare(c, clip[9] === "b")),
    duration = Math.abs(d);
  const clocks = new Map<string, Group>(),
    groups: Group[] = [];
  for (let i = 0; i < tracks.length; i++) {
    const [a, b, c] = tracks[i],
      key = a + "/" + c;
    let g = clocks.get(key);
    if (!g) {
      g = group(times[a], easings[c]);
      clocks.set(key, g);
      groups.push(g);
    }
    g.columns.push(values[b]);
    g.ids.push(i);
  }
  const scratch = new Float64Array(tracks.length);
  return function sample(time: number) {
    const t = clipTime(duration, d < 0, time);
    for (let i = 0; i < groups.length; i++)
      evaluate(groups[i], curves, t, scratch);
    return scratch;
  };
}

// Each sampler overwrites the same pose objects on every call.
export function createSampler(clip: RuntimeClip) {
  const columns = createColumnSampler(clip);
  const layers = clip[2];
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
  const apply = clip[2].map(([key]) => {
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

// Read once during setup. Event delivery belongs to the application's clock.
export function clipInfo(clip: RuntimeClip) {
  checkFormat(clip);
  const events: readonly Readonly<ClipEvent>[] = clip[8] ?? [];
  return { durationMs: Math.abs(clip[1]), loop: clip[1] < 0, events };
}
