import type { Curve } from "./timing.js";

/** One trusted compiler-generated track. Times and values are interleaved.
 * Null marks a key with no explicit easing. Read only, including arrays.
 */
export interface IndexedTrack<E = Curve> {
  readonly d: readonly number[];
  readonly e: readonly (E | null)[];
  readonly start: number;
  readonly end: number;
  readonly first: number;
  readonly last: number;
}

/** Read a single key without expanding the rest of the timeline. */
export function indexedKey<E>(
  track: IndexedTrack<E>,
  i: number,
): readonly [number, number] | readonly [number, number, E] {
  if (!Number.isInteger(i) || i < 0 || i >= track.e.length)
    throw new RangeError("invalid key index");
  const t = track.d[i * 2],
    v = track.d[i * 2 + 1],
    e = track.e[i];
  return e === null ? [t, v] : [t, v, e];
}

/** Supply local time in ms, and the host's original interpolation function.
 * The last key at a tied time wins. Step-start can jump even at progress 0.
 */
export function sampleIndexed<E>(
  track: IndexedTrack<E>,
  time: number,
  interpolate: (
    from: number,
    to: number,
    easing: E | null,
    progress: number,
  ) => number,
) {
  if (!Number.isFinite(time)) throw Error("finite time required");
  if (time < track.start) return track.first;
  if (time >= track.end) return track.last;
  const { d, e } = track;
  let lo = 0,
    hi = e.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (d[mid * 2] <= time) lo = mid;
    else hi = mid;
  }
  const j = lo * 2,
    a = d[j + 1],
    b = d[j + 3];
  return a === b
    ? a
    : interpolate(a, b, e[lo], (time - d[j]) / (d[j + 2] - d[j]));
}
