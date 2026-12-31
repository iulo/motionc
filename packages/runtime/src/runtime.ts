// Runtime entry. Only imports arithmetic and constants, never the compiler.
import { clipTime, mix, props, type Prop } from "./timing.js";
import { prepare } from "./bezier.js";
import { checkTimes, restoreTimes, restoreValues } from "./columns.js";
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
export const PACKED = 4;
const KNOWN_FLAGS = LOOP | BALANCED | PACKED;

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
  metadata?: {
    p?: string[];
    w?: string[];
    a?: (number[] | null)[];
    i?: (number[] | null)[];
    e?: ClipEvent[];
    m?: Readonly<Record<string, number>>;
    t?: number[];
    s?: [number, number, number][];
  },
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
    !!(flags & PACKED) !==
      (meta?.t !== undefined ||
        meta?.s !== undefined ||
        meta?.i !== undefined) ||
    (meta !== undefined &&
      (!meta ||
        typeof meta !== "object" ||
        Array.isArray(meta) ||
        Object.keys(meta).some(
          (key) =>
            key !== "p" &&
            key !== "w" &&
            key !== "i" &&
            key !== "a" &&
            key !== "e" &&
            key !== "m" &&
            key !== "t" &&
            key !== "s",
        ) ||
        ((meta.p !== undefined || meta.w !== undefined) &&
          (!(meta.a || meta.i) ||
            !Array.isArray(meta.p) ||
            !Array.isArray(meta.w) ||
            meta.p.length !== Math.floor(clip[1] / WINDOW_MS) + 1 ||
            meta.w.length !== meta.p.length)) ||
        (meta.i !== undefined &&
          (meta.a !== undefined ||
            !Array.isArray(meta.i) ||
            meta.i.length !== clip[3].length)) ||
        (meta.a !== undefined &&
          (!Array.isArray(meta.a) || meta.a.length !== clip[3].length)) ||
        (meta.e !== undefined && !Array.isArray(meta.e)) ||
        (meta.m !== undefined &&
          (!meta.m || typeof meta.m !== "object" || Array.isArray(meta.m))) ||
        (meta.t !== undefined && (!Array.isArray(meta.t) || !meta.t.length)) ||
        (meta.s !== undefined && (!Array.isArray(meta.s) || !meta.s.length)) ||
        (!meta.a && !meta.e && !meta.m && !(flags & PACKED))))
  )
    throw Error("unsupported runtime format");
  return meta;
}

function validateActivity(clip: RuntimeClip) {
  const rows = clip[9]?.a;
  if (!rows) return;
  for (const row of rows) {
    if (row === null) continue;
    if (!Array.isArray(row) || row.length % 2)
      throw Error("invalid activity ranges");
    let last = 0;
    for (const t of row) {
      if (!Number.isFinite(t) || t < last || t > clip[1])
        throw Error("invalid activity range");
      last = t;
    }
  }
}

const decoded = new WeakMap<RuntimeClip, RuntimeClip>();

/** Return the ordinary columns of a trusted, immutable runtime clip. */
export function decodeClip(clip: RuntimeClip): RuntimeClip {
  const meta = metadata(clip);
  if (!(clip[2] & PACKED) && !meta?.a) return clip;
  const cached = decoded.get(clip);
  if (cached && ((cached[2] ^ clip[2]) & (LOOP | BALANCED)) === 0)
    return cached;
  if (!(clip[2] & PACKED)) {
    validateActivity(clip);
    decoded.set(clip, clip);
    return clip;
  }
  const { t, s, i: indices, ...rest } = meta!;
  const plain = clip.slice(0, 9) as RuntimeClip;
  plain[2] &= ~PACKED;
  if (t) {
    checkTimes(t);
    plain[5] = restoreTimes(clip[5], t, true);
  }
  if (s) {
    const rows = (plain[6] = clip[6].slice());
    let previous = -1;
    for (const item of s) {
      if (!Array.isArray(item) || item.length !== 3)
        throw Error("invalid scale entry");
      const [i, scale, unit] = item;
      if (!Number.isSafeInteger(i) || i <= previous || i >= rows.length)
        throw Error("invalid scale index");
      rows[i] = restoreValues(rows[i], scale, unit);
      previous = i;
    }
  }
  if (indices) {
    const activity = (rest.a = indices.slice());
    for (let i = 0; i < indices.length; i++) {
      const row = indices[i];
      if (row === null) continue;
      if (!Array.isArray(row)) throw Error("invalid activity indices");
      const layer = plain[3][i],
        times: number[] = (activity[i] = []);
      for (let j = 0; j < row.length; j++) {
        let index = row[j];
        if (!Number.isSafeInteger(index) || index < 0)
          throw Error("invalid activity index");
        for (let k = 2; ; k++) {
          const id = layer[k];
          if (typeof id !== "number") throw Error("invalid activity index");
          const column = plain[5][plain[4][id][0]];
          if (index < column.length) {
            times.push(column[index]);
            break;
          }
          index -= column.length;
        }
      }
    }
  }
  if (rest.a || rest.e || rest.m) plain[9] = rest;
  validateActivity(plain);
  decoded.set(clip, plain);
  return plain;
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

export const WINDOW_MS = 256;
export const WINDOW_BASE = 35;

// Each delta list starts at index zero. Only its first delta may be zero.
// The compiler separately verifies membership against the source columns.
function checkList(
  row: string,
  start: number,
  end: number,
  limit: number,
  shift: number,
) {
  let index = 0;
  for (let i = start; i < end; i++) {
    const delta = (row.charCodeAt(i) - WINDOW_BASE) >> shift;
    index += delta;
    if (delta < 0 || (i > start && delta === 0) || index >= limit)
      throw Error("invalid window index");
  }
}

function checkWindows(clip: RuntimeClip, singles: number, shared: number) {
  const meta = clip[9];
  if (!meta?.p) return;
  for (let k = 0; k < meta.p.length; k++) {
    const row = meta.p[k],
      writers = meta.w![k];
    if (typeof row !== "string" || !row || typeof writers !== "string")
      throw Error("invalid window row");
    const end = 1 + row.charCodeAt(0) - WINDOW_BASE;
    if (end < 1 || end > row.length) throw Error("invalid window split");
    checkList(row, 1, end, singles, 0);
    checkList(row, end, row.length, shared, 0);
    checkList(writers, 0, writers.length, clip[3].length, 1);
  }
}

export type Column = { id: number; values: number[] };
export type Group = Column & {
  times: number[];
  solvers: ReturnType<typeof prepare>[];
  start: number;
  end: number;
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
  };
}

// A shared clock only sleeps while every column it drives is held.
// Tighten the evaluation bounds without touching the authored key indices.
function heldEdges(g: Group) {
  const n = g.times.length - 1;
  let first = n,
    last = 0;
  const extra = g.extra;
  for (let j = -1; j < (extra?.length ?? 0); j++) {
    const v = j < 0 ? g.values : extra![j].values;
    let a = 0,
      b = n;
    while (a < first && Object.is(v[a], v[a + 1])) a++;
    while (b > last && Object.is(v[b], v[b - 1])) b--;
    first = a;
    last = b;
    if (!first && last === n) return;
  }
  g.start = g.times[first];
  g.end = g.times[last];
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

function evaluateShared(
  g: Group,
  t: number,
  out: Float64Array,
  cursors: Uint32Array,
) {
  const { times, values } = g;
  let left = cursors[g.id],
    right = times.length - 1,
    progress = 0;
  if (t < g.start) left = right = 0;
  else if (t >= g.end) left = right;
  else {
    if (!(times[left] <= t && t < times[left + 1]))
      cursors[g.id] = left = locate(times, left, t);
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
function single(g: Group, t: number, cursors: Uint32Array) {
  const v = g.values;
  if (t < g.start) return v[0];
  if (t >= g.end) return v[v.length - 1];
  const times = g.times;
  let i = cursors[g.id];
  if (!(times[i] <= t && t < times[i + 1]))
    cursors[g.id] = i = locate(times, i, t);
  const a = v[i],
    b = v[i + 1];
  if (a === b) return a;
  const u = (t - times[i]) / (times[i + 1] - times[i]),
    solve = g.solvers[i];
  return mix(a, b, solve ? solve(u) : u);
}

// Direct access for components that consume just one track.
export function createTrackReader(clip: RuntimeClip, index: number) {
  clip = decodeClip(clip);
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
  const cursors = new Uint32Array(1);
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
      return single(g, clipTime(d, loop, time), cursors);
    },
  };
}

type Pose = { binding: string; values: Partial<Record<Prop, number>> };

// Keep only immutable setup data on the clip. Cursor and output buffers
// are local to each player so simultaneous reverse seeks cannot interfere.
type LinearRow = { times: number[]; values: number[] };
type Plan = { balanced: boolean } & (
  | { linear: LinearRow[] }
  | { singles: Group[]; shared: Group[] }
);
const plans = new WeakMap<RuntimeClip, Plan>();
export function plan(clip: RuntimeClip) {
  const cached = plans.get(clip);
  const balanced = !!(clip[2] & BALANCED);
  if (cached?.balanced === balanced) return cached;
  const [, duration, , , tracks, times, values, easings, cs] = clip;
  // Full-length linear tracks with little clock sharing can be read directly.
  // Keep the grouped path for sparse clips and heavily reused time columns.
  if (
    !clip[9]?.a &&
    cs.length === 1 &&
    cs[0] === "linear" &&
    times.length * 10 >= tracks.length * 9 &&
    times.every((row) => row[0] === 0 && row[row.length - 1] === duration)
  ) {
    const linear = tracks.map(([t, v]) => ({
      times: times[t],
      values: values[v],
    }));
    const result = { balanced, linear };
    plans.set(clip, result);
    return result;
  }
  const curves = cs.map((c) => prepare(c, balanced ? "balanced" : "exact"));
  const solvers = easings.map((es) => es.map((i) => curves[i]));
  const clocks = new Map<number, Group>(),
    singles: Group[] = [],
    shared: Group[] = [];
  for (let i = 0; i < tracks.length; i++) {
    const [a, b, c] = tracks[i],
      key = a * easings.length + c;
    const g = clocks.get(key);
    if (g) (g.extra ??= []).push({ id: i, values: values[b] });
    else {
      const first = group(i, times[a], values[b], solvers[c]);
      clocks.set(key, first);
    }
  }
  for (const g of clocks.values()) {
    heldEdges(g);
    (g.extra ? shared : singles).push(g);
  }
  const byStart = (a: Group, b: Group) => a.start - b.start || a.id - b.id;
  singles.sort(byStart);
  shared.sort(byStart);
  checkWindows(clip, singles.length, shared.length);
  const result = { balanced, singles, shared };
  plans.set(clip, result);
  return result;
}

/** Sample trusted compiled data by track index. The returned buffer is
 * borrowed until the next call. Do not mutate it. */
export function createColumnSampler(clip: RuntimeClip) {
  clip = decodeClip(clip);
  const duration = clip[1],
    loop = !!(clip[2] & LOOP);
  const prepared = plan(clip);
  const scratch = new Float64Array(clip[4].length);
  const cursors = new Uint32Array(scratch.length);
  if ("linear" in prepared) {
    const rows = prepared.linear;
    return function sampleLinear(time: number) {
      const t = clipTime(duration, loop, time);
      for (let k = 0; k < rows.length; k++) {
        const { times, values } = rows[k];
        if (t === duration) {
          scratch[k] = values[values.length - 1];
          continue;
        }
        let i = cursors[k];
        if (!(times[i] <= t && t < times[i + 1]))
          cursors[k] = i = locate(times, i, t);
        const a = values[i],
          b = values[i + 1];
        scratch[k] =
          a === b ? a : mix(a, b, (t - times[i]) / (times[i + 1] - times[i]));
      }
      return scratch;
    };
  }
  const { singles, shared } = prepared;
  // NaN forces a full write on the first sample and after a failed mix.
  let previous = NaN;
  const bins = clip[9]?.p;
  return function sample(time: number) {
    const t = clipTime(duration, loop, time);
    // The previous scratch is usable only inside the same window. A failed
    // interpolation leaves previous as NaN so a retry fills every column.
    if (
      bins &&
      Math.floor(previous / WINDOW_MS) === Math.floor(t / WINDOW_MS)
    ) {
      previous = NaN;
      const row = bins[Math.floor(t / WINDOW_MS)];
      const cut = row.charCodeAt(0) - WINDOW_BASE;
      let index = 0;
      for (let i = 1; i <= cut; i++) {
        index += row.charCodeAt(i) - WINDOW_BASE;
        const g = singles[index];
        scratch[g.id] = single(g, t, cursors);
      }
      index = 0;
      for (let i = cut + 1; i < row.length; i++) {
        index += row.charCodeAt(i) - WINDOW_BASE;
        evaluateShared(shared[index], t, scratch, cursors);
      }
      previous = t;
      return scratch;
    }
    const lo = Math.min(previous, t),
      hi = Math.max(previous, t);
    previous = NaN;
    for (let i = 0; i < singles.length; i++) {
      const g = singles[i];
      // Keep a held value only if both samples are on the same side.
      if (hi < g.start) break;
      if (lo >= g.end) continue;
      scratch[g.id] = single(g, t, cursors);
    }
    for (let i = 0; i < shared.length; i++) {
      const g = shared[i];
      if (hi < g.start) break;
      if (lo >= g.end) continue;
      evaluateShared(g, t, scratch, cursors);
    }
    previous = t;
    return scratch;
  };
}

export function readPose(
  row: RuntimeLayer,
  scratch: Float64Array,
  p: Pose["values"],
) {
  const mask = row[1];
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

// Each sampler overwrites the same pose objects on every call.
export function createSampler(clip: RuntimeClip) {
  const columns = createColumnSampler(clip);
  const layers = clip[3];
  const poses: Pose[] = layers.map((row) => ({ binding: row[0], values: {} }));
  return function sample(time: number) {
    const scratch = columns(time);
    for (let i = 0; i < layers.length; i++) {
      readPose(layers[i], scratch, poses[i].values);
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
    const writer = Object.prototype.hasOwnProperty.call(writers, key)
      ? writers[key]
      : undefined;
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
