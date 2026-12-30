import { PACKED, decodeClip, type RuntimeClip } from "@motionc/runtime";
import { deflateSync, strToU8 } from "fflate";

export function compact(row: number[]) {
  let best: number[] | { q: number[]; s: number; u: number } = row;
  let size = JSON.stringify(row).length;
  for (const u of [1, 100])
    for (const s of [1000, 100000, 1000000]) {
      const q = row.map((x) => Math.round(x * u * s));
      if (
        !q.every(
          (n, i) =>
            Number.isSafeInteger(n) &&
            Object.is(Math.fround(n / s) / u, row[i]),
        )
      )
        continue;
      const candidate = { q, s, u };
      const length = JSON.stringify(candidate).length;
      if (length < size) {
        size = length;
        best = candidate;
      }
    }
  return best;
}

export function timeIndex(clips: RuntimeClip[]) {
  const unique = new Set<number>();
  for (const c of clips)
    for (const row of c[5]) for (const t of row) unique.add(t);
  const times = [...unique].sort((a, b) => a - b);
  const ids = new Map(times.map((t, i) => [t, i]));
  const indexed = clips.map((c) =>
    c[5].map((row) => row.map((t) => ids.get(t)!)),
  );
  return { times, indexed };
}

// Reserve room for the shared decoder and avoid expanding many cells for
// a marginal saving. These are conservative build-time proxies, not timings.
const RAW_COST = 1536,
  DEFLATE_COST = 768;
function compressColumns(clip: RuntimeClip) {
  const json = JSON.stringify(clip);
  if (json.length < RAW_COST) return clip;
  const raw = strToU8(json);
  const score = (data: Uint8Array) => deflateSync(data, { level: 9 }).length;
  const { times, indexed } = timeIndex([clip]);
  // Difference dictionary indices, never fractional timestamps.
  for (const row of indexed[0])
    for (let j = row.length - 1; j > 0; j--) row[j] -= row[j - 1];
  const scales: [number, number, number][] = [];
  let cells = 0;
  const values = clip[6].map((row, i) => {
    const scaled = compact(row);
    if (Array.isArray(scaled)) return row;
    scales.push([i, scaled.s, scaled.u]);
    cells += row.length;
    return scaled.q;
  });
  const count = clip[5].reduce((n, row) => n + row.length, 0);
  let best = clip,
    bestScore = Infinity;
  let baseline: number | undefined;
  for (const mode of [1, 2, 3]) {
    const useTimes = !!(mode & 1),
      useValues = !!(mode & 2);
    if ((useTimes && times.length === count) || (useValues && !scales.length))
      continue;
    const next = clip.slice() as RuntimeClip;
    next[2] |= PACKED;
    const meta = (next[9] = { ...clip[9] });
    if (useTimes) {
      next[5] = indexed[0];
      meta.t = times;
    }
    if (useValues) {
      next[6] = values;
      meta.s = scales;
    }
    const wire = JSON.stringify(next),
      data = strToU8(wire);
    const expanded = (useTimes ? count : 0) + (useValues ? cells : 0);
    if (raw.length - data.length < Math.max(RAW_COST, expanded)) continue;
    baseline ??= score(raw);
    const n = score(data);
    if (n >= bestScore || baseline - n < Math.max(DEFLATE_COST, expanded / 4))
      continue;
    const restored = decodeClip(JSON.parse(wire));
    if (JSON.stringify(restored) !== json)
      throw Error("runtime compression round-trip failed");
    best = next;
    bestScore = n;
  }
  return best;
}

// An endpoint can refer to the concatenation of this layer's time columns.
// Most first matches are single-digit indices, even on a long timeline.
export function compressClip(clip: RuntimeClip) {
  const literal = compressColumns(clip);
  const activity = clip[9]?.a;
  if (!activity || JSON.stringify(activity).length < 32) return literal;
  const indices: (number[] | null)[] = [];
  for (const [i, row] of activity.entries()) {
    if (!row?.length) {
      indices.push(row);
      continue;
    }
    const layer = clip[3][i],
      lookup = new Map<number, number>();
    let index = 0;
    for (let k = 2; typeof layer[k] === "number"; k++) {
      const times = clip[5][clip[4][layer[k] as number][0]];
      for (const t of times) {
        if (!lookup.has(t)) lookup.set(t, index);
        index++;
      }
    }
    const refs: number[] = [];
    for (const t of row) {
      const ref = lookup.get(t);
      if (ref === undefined) return literal;
      refs.push(ref);
    }
    indices.push(refs);
  }
  const indexed = literal.slice() as RuntimeClip;
  const { a, ...rest } = literal[9]!;
  indexed[2] |= PACKED;
  indexed[9] = { ...rest, i: indices };
  const wire = JSON.stringify(indexed);
  const x = strToU8(JSON.stringify(literal)),
    y = strToU8(wire);
  if (
    y.length >= x.length ||
    deflateSync(y, { level: 9 }).length >= deflateSync(x, { level: 9 }).length
  )
    return literal;
  // Column compression and activity indexing must preserve the same
  // ordinary clip, including markers, ties and all activity endpoints.
  if (JSON.stringify(decodeClip(JSON.parse(wire))) !== JSON.stringify(clip))
    throw Error("activity compression round-trip failed");
  return indexed;
}
