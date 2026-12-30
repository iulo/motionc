import { checkTimes, restoreTimes, restoreValues } from "./columns.js";
import { decodeClip, PACKED, clipInfo, type RuntimeClip } from "./runtime.js";

type ScaledRow = { q: number[]; s: number; u: number };
// The collection owns the format tag. An encoded row is never a playable clip.
type EncodedClip = [
  duration: number,
  flags: number,
  layers: RuntimeClip[3],
  tracks: RuntimeClip[4],
  times: number[][],
  values: (number[] | ScaledRow)[],
  easings: number[][],
  curves: RuntimeClip[8],
  metadata?: RuntimeClip[9],
];
export type ClipCollection =
  | RuntimeClip[]
  | {
      format: "mc-pack";
      version: 1;
      times?: number[];
      clips: EncodedClip[];
    };

function values(row: number[] | ScaledRow) {
  if (Array.isArray(row)) return row;
  if (!row) throw Error("invalid scaled row");
  return restoreValues(row.q, row.s, row.u);
}

function dictionary(input: Exclude<ClipCollection, RuntimeClip[]>) {
  if (
    !input ||
    input.format !== "mc-pack" ||
    input.version !== 1 ||
    !Array.isArray(input.clips)
  )
    throw Error("unsupported clip collection");
  const { times } = input;
  if (times !== undefined) checkTimes(times);
  return times;
}

function decode(row: EncodedClip, times?: number[]): RuntimeClip {
  if (!Array.isArray(row) || row.length < 8 || row.length > 9)
    throw Error("invalid collection entry");
  const clip: RuntimeClip = [
    "mc",
    row[0],
    row[1],
    row[2],
    row[3],
    times ? restoreTimes(row[4], times) : row[4],
    row[5].map(values),
    row[6],
    row[7],
  ];
  if (row.length === 9) clip.push(row[8]);
  clipInfo(clip);
  if (clip[2] & PACKED) throw Error("nested compression");
  return clip;
}

/** Decode trusted compiler output once. Unchanged columns can be shared
 * with the input. Treat the resulting clips as read-only. */
export function unpackClips(input: ClipCollection): RuntimeClip[] {
  if (Array.isArray(input)) {
    return input.map(decodeClip);
  }
  const times = dictionary(input);
  return input.clips.map((row) => decode(row, times));
}

/** Decode and cache only the requested clips. Drop the reader to release its cache. */
export function createClipReader(input: ClipCollection) {
  const times = Array.isArray(input) ? undefined : dictionary(input);
  const length = Array.isArray(input) ? input.length : input.clips.length;
  const cache = new Map<number, RuntimeClip>();
  function get(index: number) {
    if (!Number.isInteger(index) || index < 0 || index >= length)
      throw RangeError("invalid clip index");
    const cached = cache.get(index);
    if (cached) return cached;
    let clip: RuntimeClip;
    if (Array.isArray(input)) {
      clip = decodeClip(input[index]);
    } else clip = decode(input.clips[index], times);
    cache.set(index, clip);
    return clip;
  }
  return { length, get };
}
