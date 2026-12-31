import { buildWindows } from "@motionc/runtime/windows";
import { activity } from "./activity.js";
import { markerMap } from "./marker-map.js";
import { z } from "zod";
import {
  parseIR,
  props,
  curve,
  type TimelineSource,
  type IR,
  type Key,
} from "./ir.js";
import { shareTracks } from "./optimize.js";
import { verifyExact } from "./verify.js";
import { deflateSync, strToU8 } from "fflate";
import { projections } from "./precision.js";
import { compressClip } from "./lossless.js";
import {
  LOOP,
  BALANCED,
  PACKED,
  decodeClip,
  validRuntimeFlags,
} from "@motionc/runtime";
import type { Precision, RuntimeClip, RuntimeLayer } from "@motionc/runtime";

function pool<T>() {
  const data: T[] = [],
    ids = new Map<string, number>();
  function add(value: T) {
    const key = JSON.stringify(value);
    const old = ids.get(key);
    if (old !== undefined) return old;
    const index = data.push(value) - 1;
    ids.set(key, index);
    return index;
  }
  return { data, add };
}

// Reserve short decimal indices for the most frequently referenced rows.
// Keep stable first-use order on ties and avoid churn unless it saves bytes.
function rank<T>(rows: T[], refs: number[][], column?: number) {
  if (rows.length <= 10) return;
  const counts = rows.map(() => 0);
  for (const ref of refs) {
    if (column !== undefined) counts[ref[column]]++;
    else for (const i of ref) counts[i]++;
  }
  const order = rows.map((_, i) => i).sort((a, b) => counts[b] - counts[a]);
  const saved = order.reduce(
    (sum, old, i) =>
      sum + counts[old] * (String(old).length - String(i).length),
    0,
  );
  if (saved <= 0) return;
  const previous = rows.slice(),
    ids: number[] = [];
  order.forEach((old, i) => {
    rows[i] = previous[old];
    ids[old] = i;
  });
  for (const ref of refs) {
    if (column !== undefined) ref[column] = ids[ref[column]];
    else for (let j = 0; j < ref.length; j++) ref[j] = ids[ref[j]];
  }
}

export type RuntimeOptions = { precision?: Precision };
export function buildRuntime(
  source: TimelineSource,
  { precision = "balanced" }: RuntimeOptions = {},
): RuntimeClip {
  if (precision !== "exact" && precision !== "balanced")
    throw Error("invalid precision");
  const normalized = parseIR(source);
  const original = shareTracks(normalized);
  const selected = precision === "balanced" ? selectBalanced(original) : null;
  const clip = selected?.clip ?? finish(original, false);
  // Return the verified wire data so timestamps, events, markers and curves
  // follow the same signed-zero convention as values when packed directly.
  const wire: RuntimeClip = JSON.parse(JSON.stringify(clip));
  const check = verifyExact(
    selected?.timeline ?? normalized,
    expandRuntime(wire),
  );
  if (!check.ok) throw Error("runtime mismatch at " + check.mismatch);
  return wire;
}

function finish(timeline: IR, balanced: boolean) {
  const encoded = encode(timeline, balanced);
  const ranges = activity(timeline);
  if (ranges) encoded[9] = { ...encoded[9], a: ranges };
  const clip = compressClip(encoded);
  const windows = buildWindows(encoded);
  if (!windows) return clip;
  const scheduled = clip.slice() as RuntimeClip;
  scheduled[9] = { ...clip[9], ...windows };
  return scheduled;
}

// The gzip wrapper is fixed length. Pin a portable DEFLATE implementation
// to keep compilation and verification deterministic across hosts.
function selectBalanced(original: IR) {
  let best: { timeline: IR; clip: RuntimeClip } | null = null;
  let baselineBytes = Infinity;
  let bestSize: number | undefined;
  for (const timeline of projections(original)) {
    const clip = finish(shareTracks(timeline), true);
    if (!best) {
      best = { timeline, clip };
      continue;
    }
    const size = (bytes: Uint8Array) => deflateSync(bytes, { level: 9 }).length;
    if (bestSize === undefined) {
      const first = strToU8(JSON.stringify(best.clip));
      baselineBytes = first.length;
      bestSize = size(first);
    }
    const bytes = strToU8(JSON.stringify(clip));
    if (bytes.length > baselineBytes) continue;
    const compressed = size(bytes);
    if (compressed < bestSize) {
      bestSize = compressed;
      best = { timeline, clip };
    }
  }
  return best;
}

function encode(ir: IR, balanced: boolean): RuntimeClip {
  const times = pool<number[]>(),
    values = pool<number[]>(),
    easings = pool<number[]>(),
    curves = pool<Key[2]>();
  const tracks: RuntimeClip[4] = ir.tracks.map((keys) => [
    times.add(keys.map((k) => k[0])),
    values.add(keys.map((k) => (k[1] === 0 ? 0 : k[1]))),
    easings.add(keys.map((k) => curves.add(k[2]))),
  ]);
  rank(times.data, tracks, 0);
  rank(values.data, tracks, 1);
  rank(easings.data, tracks, 2);
  rank(curves.data, easings.data);

  const rows = ir.layers.map(({ binding, id, channels }) => {
    let mask = 0;
    const refs: number[] = [];
    props.forEach((prop, i) => {
      const ref = channels[prop];
      if (ref !== undefined) {
        mask |= 1 << i;
        refs.push(ref);
      }
    });
    return { binding, id, mask, refs };
  });
  rank(
    tracks,
    rows.map((row) => row.refs),
  );
  const layers = rows.map(
    ({ binding, id, mask, refs }): RuntimeLayer =>
      id === binding ? [binding, mask, ...refs] : [binding, mask, ...refs, id],
  );
  const clip: RuntimeClip = [
    "mc",
    ir.duration,
    (ir.loop ? LOOP : 0) | (balanced ? BALANCED : 0),
    layers,
    tracks,
    times.data,
    values.data,
    easings.data,
    curves.data,
  ];
  if (ir.events.length || ir.markers) {
    clip[9] = {
      ...(ir.events.length && { e: ir.events }),
      ...(ir.markers && { m: ir.markers }),
    };
  }
  return clip;
}

const index = z.int().nonnegative();
const column = z.array(z.number()).min(1);
const schema = z.tuple([
  z.literal("mc"),
  z.number().positive(),
  index.refine(validRuntimeFlags),
  z.array(
    z.tuple(
      [
        z.string(),
        z
          .int()
          .min(1)
          .max((1 << props.length) - 1),
      ],
      z.union([index, z.string()]),
    ),
  ),
  z.array(z.tuple([index, index, index])),
  z.array(column),
  z.array(column),
  z.array(z.array(index).min(1)),
  z.array(curve),
  z
    .strictObject({
      e: z
        .array(z.strictObject({ name: z.string(), time: z.number() }))
        .min(1)
        .optional(),
      m: markerMap.optional(),
      p: z.array(z.string().min(1)).optional(),
      w: z.array(z.string()).optional(),
      a: z.array(z.array(z.number().nonnegative()).nullable()).optional(),
    })
    .refine((meta) => !!(meta.e || meta.m || meta.a))
    .optional(),
]);

// Offline only. Validate the wire format before checking timeline semantics.
export function expandRuntime(input: unknown): IR {
  // Validate the actual wire input even when the caller has sampled it before.
  if (Array.isArray(input) && typeof input[2] === "number" && input[2] & PACKED)
    input = decodeClip(input.slice() as RuntimeClip);
  const [, d, flags, rows, refs, times, values, easings, curves, metadata] =
    schema.parse(input);
  const { e: events = [], m: markers } = metadata ?? {};
  for (const row of easings)
    if (row.some((i) => i >= curves.length)) throw Error("invalid curve index");
  const tracks = refs.map(([a, b, c], i) => {
    const time = times[a],
      value = values[b],
      ease = easings[c];
    if (!time || time.length !== value?.length || time.length !== ease?.length)
      throw Error("invalid columns for track " + i);
    return time.map((t, j): Key => [t, value[j], curves[ease[j]]]);
  });
  const layers = rows.map((row) => {
    const [binding, mask] = row;
    const channels: IR["layers"][number]["channels"] = {};
    let j = 2;
    props.forEach((prop, i) => {
      if (!(mask & (1 << i))) return;
      const ref = row[j++];
      if (typeof ref !== "number") throw Error("missing track for " + prop);
      channels[prop] = ref;
    });
    const id = row[j] ?? binding;
    if (typeof id !== "string" || row.length > j + 1)
      throw Error("invalid layer tail");
    return { binding, id, channels };
  });
  const ir = parseIR({
    version: 1,
    duration: d,
    loop: !!(flags & LOOP),
    boundary: "hold",
    events,
    ...(markers && { markers }),
    layers,
    tracks,
  });
  if (
    metadata?.a &&
    JSON.stringify(activity(ir)) !== JSON.stringify(metadata.a)
  )
    throw Error("activity ranges do not match tracks");
  if (metadata?.p || metadata?.w) {
    // Use this wire layout (including its column order), not a re-encoding.
    const expected =
      metadata.a &&
      buildWindows([
        "mc",
        d,
        flags,
        rows,
        refs,
        times,
        values,
        easings,
        curves,
        { a: metadata.a },
      ]);
    if (
      !expected ||
      JSON.stringify(expected.p) !== JSON.stringify(metadata.p) ||
      JSON.stringify(expected.w) !== JSON.stringify(metadata.w)
    )
      throw Error("window plan does not match tracks");
  }
  return ir;
}

/** Compare decoded keys to the deterministic balanced projection. */
export function verifyBalanced(source: IR, candidate: IR) {
  const expected = selectBalanced(shareTracks(source))?.timeline;
  const result = expected
    ? verifyExact(expected, candidate)
    : { ok: false, mismatch: "precision" };
  return { ...result, mode: "balanced" as const };
}
