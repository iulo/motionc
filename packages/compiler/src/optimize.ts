import { parseIR, props, type TimelineSource, type Key } from "./ir.js";
function trim(keys: Key[]) {
  let a = 0,
    b = keys.length - 1;
  // Never remove a member of a timestamp group.
  while (a < b && keys[a][1] === keys[a + 1][1] && keys[a][0] < keys[a + 1][0])
    a++;
  while (b > a && keys[b][1] === keys[b - 1][1] && keys[b][0] > keys[b - 1][0])
    b--;
  return keys.slice(a, b + 1);
}
/** Sample-equivalent trimming. For exact keys use shareTracks. */
export function optimize(input: TimelineSource) {
  return pool(input, true);
}
// Consumers that address raw keys need to keep even equal-value endpoints.
export function shareTracks(input: TimelineSource) {
  return pool(input, false);
}
function pool(input: TimelineSource, trimEnds: boolean) {
  const ir = parseIR(input);
  const tracks: Key[][] = [],
    seen = new Map<string, number>();
  const layers = ir.layers.map((l) => {
    const channels: typeof l.channels = {};
    for (const p of props) {
      const i = l.channels[p];
      if (i === undefined) continue;
      const keys =
        !trimEnds || p === "frame" ? ir.tracks[i] : trim(ir.tracks[i]);
      const hash = JSON.stringify(keys);
      if (!seen.has(hash)) seen.set(hash, tracks.push(keys) - 1);
      channels[p] = seen.get(hash)!;
    }
    return { ...l, channels };
  });
  return parseIR({ ...ir, tracks, layers });
}
