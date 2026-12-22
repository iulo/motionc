import { markerMap } from "./marker-map.js";
import { markerCollector } from "./marker-collector.js";
import { z } from "zod";
import { props } from "@motionc/runtime/timing";
export { props, presets, type Prop } from "@motionc/runtime/timing";
const unit = z.number().min(0).max(1);
export const curve = z.union([
  z.enum(["linear", "ease", "ease-in", "ease-out", "ease-in-out"]),
  z.tuple([unit, z.number(), unit, z.number()]),
  z.tuple([z.literal("steps"), z.int().positive(), z.enum(["start", "end"])]),
]);
export type Curve = z.infer<typeof curve>;
const time = z.number().nonnegative();
const key = z.tuple([time, z.number(), curve]);
export type Key = z.infer<typeof key>;
const id = z.string().min(1);
const tagged = z.strictObject({
  mark: id,
  key,
  take: z.enum(["time", "value"]).optional(),
});
const schema = z.strictObject({
  requiredMarkers: z.array(id).optional(),
  markers: markerMap.optional(),
  version: z.literal(1),
  duration: time.positive(),
  loop: z.boolean(),
  boundary: z.literal("hold"),
  events: z.array(z.strictObject({ time, name: id })),
  layers: z
    .array(
      z.strictObject({
        id,
        binding: id,
        channels: z.partialRecord(z.enum(props), z.int().nonnegative()),
      }),
    )
    .min(1),
  tracks: z.array(z.array(z.union([key, tagged])).min(1)).min(1),
});
export type TimelineSource = z.output<typeof schema>;
export type IR = Omit<TimelineSource, "requiredMarkers" | "tracks"> & {
  tracks: Key[][];
};
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
export function parseIR(input: unknown): IR {
  const { requiredMarkers, markers, tracks, ...base } = schema.parse(input);
  const collector = requiredMarkers && markerCollector(requiredMarkers);
  if (markers && collector)
    throw Error("cannot mix resolved markers and requiredMarkers");
  const ir: IR = {
    ...base,
    tracks: tracks.map((row) =>
      row.map((frame) => {
        if (Array.isArray(frame)) return frame;
        if (!collector) throw Error("tagged frames require requiredMarkers");
        collector.add(frame);
        return frame.key;
      }),
    ),
  };
  const values = collector?.finish() ?? markers;
  if (values && Object.keys(values).length)
    ir.markers = Object.fromEntries(
      Object.keys(values)
        .sort()
        .map((name) => [name, values[name]]),
    );
  const used = new Set<number>();
  for (const field of ["id", "binding"] as const)
    if (new Set(ir.layers.map((l) => l[field])).size !== ir.layers.length)
      throw Error("duplicate " + field);
  for (const l of ir.layers) {
    if (!Object.keys(l.channels).length) throw Error("empty layer");
    for (const [p, i] of Object.entries(l.channels)) {
      const track = ir.tracks[i];
      if (!track) throw Error("missing track " + i);
      used.add(i);
      let last = -1;
      for (const [t, v, c] of track) {
        if (t < last || t > ir.duration)
          throw Error("invalid time order or duration");
        if (
          p === "frame" &&
          (!Number.isSafeInteger(v) ||
            v < 0 ||
            JSON.stringify(c) !== '["steps",1,"end"]')
        )
          throw Error("frame requires unsigned index and hold");
        last = t;
      }
    }
  }
  if (
    used.size !== ir.tracks.length ||
    ir.events.some((e) => e.time > ir.duration)
  )
    throw Error("unused track or event out of range");
  return freeze(ir);
}
export function build(input: TimelineSource) {
  return JSON.stringify(parseIR(input));
}
