import { prepareBezier12 } from "./index.js";

export type TrackEase =
  | "in"
  | "out"
  | "inOut"
  | "hold"
  | readonly [number, number, number, number];
export type NumericTrack = readonly (readonly [
  time: number,
  value: number,
  outgoing?: TrackEase,
])[];
export type TrackReader = (time: number) => number;
export type TrackInput = NumericTrack | PreparedTrack | TrackReader;
export type TransformTracks<T extends TrackInput = NumericTrack> = Partial<
  Record<"x" | "y" | "scale" | "scaleX" | "scaleY" | "rotation" | "alpha", T>
>;

const easing = {
  in: /* @__PURE__ */ prepareBezier12(0.42, 0, 1, 1),
  out: /* @__PURE__ */ prepareBezier12(0, 0, 0.58, 1),
  inOut: /* @__PURE__ */ prepareBezier12(0.42, 0, 0.58, 1),
};

function component(t: number, a: number, b: number) {
  const k = 1 - t;
  return 3 * k * k * t * a + 3 * k * t * t * b + t * t * t;
}

/** Match twelve midpoint bisections without allocating a table per custom curve. */
export function trackEase(p: number, e?: TrackEase) {
  if (!e || p <= 0 || p >= 1) return p;
  if (e === "hold") return 0;
  if (e === "out") return easing.out(p);
  if (e === "inOut") return easing.inOut(p);
  if (e === "in") return easing.in(p);
  let a = 0,
    b = 1;
  for (let i = 0; i < 12; i++) {
    const t = (a + b) / 2;
    if (component(t, e[0], e[2]) < p) a = t;
    else b = t;
  }
  return component((a + b) / 2, e[1], e[3]);
}

/** Playback state owned by the sampler. Keep the original keys stable. */
interface Cursor {
  readonly keys: NumericTrack;
  readonly start: number;
  readonly end: number;
  readonly first: number;
  readonly last: number;
  index: number;
  a: number;
  b: number;
  v: number;
  w: number;
  ease: TrackEase | undefined;
}
export type PreparedTrack = Readonly<Cursor>;

/** Keep the keys stable and let the player update the cursor in place.
 * Empty input produces undefined so the caller's fallback stays dynamic.
 */
export function prepareTrack(keys: NumericTrack): PreparedTrack | undefined {
  if (!keys.length) return;
  let left = 0,
    right = keys.length - 1;
  const first = keys[left][1],
    last = keys[right][1];
  while (left < right && Object.is(keys[left + 1][1], first)) left++;
  while (right > left && Object.is(keys[right - 1][1], last)) right--;
  return {
    keys,
    start: keys[left][0],
    end: keys[right][0],
    first,
    last,
    index: -1,
    a: 0,
    b: 0,
    v: 0,
    w: 0,
    ease: undefined,
  };
}

/** Prepare the supplied transform channels once, outside the frame loop. */
export function prepareTracks(
  tracks: TransformTracks,
): TransformTracks<PreparedTrack> {
  const result: TransformTracks<PreparedTrack> = {};
  for (const key of [
    "alpha",
    "scale",
    "x",
    "y",
    "scaleX",
    "scaleY",
    "rotation",
  ] as const) {
    const keys = tracks[key];
    if (keys) result[key] = prepareTrack(keys);
  }
  return result;
}

/** Read a prepared track directly when the caller knows the input layout. */
export function samplePreparedTrack(
  track: PreparedTrack | undefined,
  time: number,
  fallback = 0,
) {
  if (!track) return fallback;
  const state: Cursor = track;
  if (!(time < state.end)) return state.last;
  if (time < state.start) return state.first;
  // A shared cursor is a hint. Always check the half-open interval.
  if (time < state.a || time >= state.b) {
    let i = state.index + 1;
    const row = state.keys;
    if (!(i + 1 < row.length && time >= row[i][0] && time < row[i + 1][0])) {
      let left = 0,
        right = row.length - 1;
      while (right - left > 1) {
        const mid = (left + right) >>> 1;
        if (row[mid][0] <= time) left = mid;
        else right = mid;
      }
      i = left;
    }
    const from = row[i],
      to = row[i + 1];
    state.index = i;
    state.a = from[0];
    state.b = to[0];
    state.v = from[1];
    state.w = to[1];
    state.ease = from[2];
  }
  if (state.v === state.w || time === state.a) return state.v;
  return (
    state.v +
    (state.w - state.v) *
      trackEase((time - state.a) / (state.b - state.a), state.ease)
  );
}

/** Trusted output of the compiler's batch emitters. */
export interface CompiledTrackBatch {
  readonly rows: readonly NumericTrack[];
  readonly order?: readonly number[];
}

/** Sample stable numeric tracks sharing one clock. Read the returned values
 * before the next call, which overwrites the same buffer in input order.
 * Empty tracks use the supplied fallback. */
export function createTrackBatch(
  input: readonly NumericTrack[] | CompiledTrackBatch,
  fallback = 0,
) {
  type Entry = PreparedTrack & { id: number };
  const compiled = "rows" in input;
  const rows = compiled ? input.rows : input;
  const order = compiled ? input.order : undefined;
  const values: number[] = [];
  const pending: Entry[] = [],
    active: Entry[] = [];
  for (let i = 0; i < rows.length; i++) {
    const id = order ? order[i] : i;
    const keys = rows[id];
    if (!keys.length) {
      values[id] = fallback;
      continue;
    }
    let left = 0,
      right = keys.length - 1;
    const first = keys[0][1],
      last = keys[right][1];
    values[id] = first;
    if (!compiled) {
      while (left < right && Object.is(keys[left + 1][1], first)) left++;
      while (right > left && Object.is(keys[right - 1][1], last)) right--;
    }
    if (left === right) continue;
    // Include the output index in the original allocation. Extending a
    // prepared cursor here costs an extra object and a shape transition.
    pending.push({
      keys,
      id,
      first,
      last,
      start: keys[left][0],
      end: keys[right][0],
      index: -1,
      a: 0,
      b: 0,
      v: 0,
      w: 0,
      ease: undefined,
    });
  }
  if (!compiled) pending.sort((a, b) => a.start - b.start);
  let next = 0,
    previous = -Infinity;
  return function sample(time: number): readonly number[] {
    // Match sampleTrack's last-key rule for NaN.
    if (Number.isNaN(time)) time = Infinity;
    if (time < previous) {
      // Restore rows that have not yet begun, then rebuild the active set.
      while (next > 0 && pending[next - 1].start > time) {
        const track = pending[--next];
        values[track.id] = track.first;
      }
      next = 0;
      active.length = 0;
    }
    previous = time;
    while (next < pending.length && pending[next].start <= time) {
      const track = pending[next++];
      if (time >= track.end) values[track.id] = track.last;
      else active.push(track);
    }
    // Iterate backwards so removing a completed row never shifts the rest.
    for (let j = active.length - 1; j >= 0; j--) {
      const track = active[j];
      if (time >= track.end) {
        values[track.id] = track.last;
        active[j] = active[active.length - 1];
        active.pop();
      } else if (time < track.a || time >= track.b) {
        values[track.id] = samplePreparedTrack(track, time);
      } else if (track.v === track.w || time === track.a) {
        values[track.id] = track.v;
      } else {
        const p = (time - track.a) / (track.b - track.a);
        values[track.id] =
          track.v +
          (track.w - track.v) * (track.ease ? trackEase(p, track.ease) : p);
      }
    }
    return values;
  };
}

/** Sorted keys, with the last key at a repeated timestamp winning on a seek. */
export function sampleTrack(
  input: TrackInput | undefined,
  time: number,
  fallback = 0,
) {
  if (typeof input === "function") return input(time);
  if (!input) return fallback;
  if (!Array.isArray(input))
    return samplePreparedTrack(input as PreparedTrack, time, fallback);
  const keys: NumericTrack = input;
  if (!keys.length) return fallback;
  let right = keys.length - 1;
  const last = keys[right];
  if (!(time < last[0])) return last[1];
  const first = keys[0];
  if (time < first[0]) return first[1];
  let left = 0,
    from = first,
    to = last;
  while (right - left > 1) {
    const mid = (left + right) >>> 1,
      key = keys[mid];
    if (key[0] <= time) {
      left = mid;
      from = key;
    } else {
      right = mid;
      to = key;
    }
  }
  const a = from[1],
    b = to[1];
  if (a === b || time === from[0]) return a;
  const p = (time - from[0]) / (to[0] - from[0]);
  return a + (b - a) * (from.length === 2 ? p : trackEase(p, from[2]));
}

/** Lazy, clock-local readers. Sibling properties share one sample per timestamp. */
export function bindTrackBatch(batch: CompiledTrackBatch): TrackReader[] {
  let sample: ReturnType<typeof createTrackBatch> | undefined;
  let previous = NaN;
  let values: readonly number[];
  return batch.rows.map((_, slot) => (time: number) => {
    if (time !== previous) {
      sample ??= createTrackBatch(batch);
      values = sample(time);
      previous = time;
    }
    return values[slot];
  });
}

interface PoseTarget {
  setPosition(x: number, y: number): unknown;
  setAlpha(a: number): unknown;
  setRotation(radians: number): unknown;
  setScale(x: number, y: number): unknown;
}
interface Visibility {
  visible: boolean;
  setVisible(on: boolean): unknown;
}

/** Apply a host-composed pose without a temporary transform object. */
export function applyPose(
  target: PoseTarget,
  x: number,
  y: number,
  sx: number,
  sy: number,
  rotation: number,
  alpha: number,
) {
  target.setPosition(x, y);
  target.setScale(sx, sy);
  target.setRotation(rotation);
  target.setAlpha(Math.max(0, Math.min(1, alpha)));
}

/** Translation is relative to the supplied position. A zero unit skips it. */
export function applyTracks(
  target: PoseTarget & Visibility,
  tracks: TransformTracks<TrackInput>,
  time: number,
  x: number,
  y: number,
  unit = 1,
  opacity = 1,
  baseScale?: readonly [number, number],
) {
  const alpha = sampleTrack(tracks.alpha, time, 1) * opacity;
  if (target.visible !== alpha > 0) target.setVisible(alpha > 0);
  if (alpha <= 0) return;
  const scale = sampleTrack(tracks.scale, time, 1);
  if (unit !== 0) {
    x += unit * sampleTrack(tracks.x, time);
    y += unit * sampleTrack(tracks.y, time);
  }
  applyPose(
    target,
    x,
    y,
    sampleTrack(tracks.scaleX, time, scale) * (baseScale?.[0] ?? 1),
    sampleTrack(tracks.scaleY, time, scale) * (baseScale?.[1] ?? 1),
    sampleTrack(tracks.rotation, time),
    alpha,
  );
}

interface ImageTarget
  extends Omit<PoseTarget, "setScale">,
    Pick<Visibility, "setVisible"> {
  x: number;
  y: number;
  width: number;
  height: number;
  displayWidth: number;
  displayHeight: number;
  setDisplaySize(width: number, height: number): unknown;
  setCrop(x: number, y: number, width: number, height: number): unknown;
}
export interface ImageTrackOptions {
  unit?: number;
  baseAngle?: number;
  /** Axis-aligned reveal in parent coordinates, evaluated before rotation. */
  clip?: { x: number; y: number; width: number; height: number };
}

/** Keep a top-left origin and rotate around the translated display center. */
export function bindImageTracks(
  image: ImageTarget,
  tracks: TransformTracks<TrackInput>,
  { unit = 1, baseAngle = 0, clip }: ImageTrackOptions = {},
) {
  const { x, y, displayWidth: width, displayHeight: height } = image;
  return (time: number | undefined, restAlpha = 0) => {
    const rest = time === undefined;
    const alpha = rest ? restAlpha : sampleTrack(tracks.alpha, time, 1);
    image.setVisible(alpha > 0);
    if (alpha <= 0) return;
    const size = rest ? 1 : sampleTrack(tracks.scale, time, 1);
    const w = rest ? width : width * sampleTrack(tracks.scaleX, time, size);
    const h = rest ? height : height * sampleTrack(tracks.scaleY, time, size);
    const angle = rest
      ? baseAngle
      : baseAngle + sampleTrack(tracks.rotation, time);
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const left =
      x +
      (rest ? 0 : unit * sampleTrack(tracks.x, time)) +
      (width - w * c + h * s) / 2;
    const top =
      y +
      (rest ? 0 : unit * sampleTrack(tracks.y, time)) +
      (height - w * s - h * c) / 2;
    image.setAlpha(Math.max(0, Math.min(1, alpha)));
    image.setPosition(left, top);
    image.setDisplaySize(w, h);
    image.setRotation(angle);
    if (!clip) return;
    const u = Math.max(0, clip.x - left),
      v = Math.max(0, clip.y - top);
    const cw = Math.min(left + w, clip.x + clip.width) - Math.max(left, clip.x);
    const ch = Math.min(top + h, clip.y + clip.height) - Math.max(top, clip.y);
    if (cw <= 0 || ch <= 0) {
      image.setVisible(false);
      return;
    }
    image.setCrop(
      (u * image.width) / w,
      (v * image.height) / h,
      (cw * image.width) / w,
      (ch * image.height) / h,
    );
  };
}
