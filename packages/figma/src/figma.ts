import { z } from "zod";
import {
  presets,
  parseIR,
  type Curve,
  type Key,
  type TimelineSource,
  type Prop,
} from "@motionc/compiler";
const mapping = {
  TRANSLATION_X: "x",
  TRANSLATION_Y: "y",
  SCALE_X: "scaleX",
  SCALE_Y: "scaleY",
  ROTATION: "rotation",
  OPACITY: "opacity",
} as const;
const float = z.strictObject({ type: z.literal("FLOAT"), value: z.number() });
const id = z.string().min(1);
const bezier = z.strictObject({
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
});
const easing = z.union([
  z.strictObject({
    type: z.enum(["LINEAR", "HOLD", "EASE_IN", "EASE_OUT", "EASE_IN_AND_OUT"]),
  }),
  z.strictObject({
    type: z.literal("CUSTOM_CUBIC_BEZIER"),
    easingFunctionCubicBezier: bezier,
  }),
]);
const vector = z.strictObject({
  type: z.literal("VECTOR"),
  value: z.strictObject({ x: z.number(), y: z.number() }),
});
const nativeEase = z.union([
  easing,
  z.strictObject({
    type: z.enum(["LINEAR", "EASE_IN", "EASE_OUT", "EASE_IN_AND_OUT"]),
    easingFunctionCubicBezier: bezier,
  }),
]);
function binding<V extends z.ZodType, E extends z.ZodType>(value: V, ease: E) {
  return z.strictObject({
    baseValue: value,
    timelineDuration: z.number(),
    tracks: z.tuple([
      z.strictObject({
        id,
        keyframeOperation: z.literal("SET"),
        keyframes: z
          .array(
            z.strictObject({
              id,
              timelinePosition: z.number(),
              mark: id.optional(),
              take: z.enum(["time", "value", "x", "y"]).optional(),
              value,
              easing: ease,
            }),
          )
          .min(1),
      }),
    ]),
  });
}
const names = Object.keys(mapping) as (keyof typeof mapping)[];
const snapshot = z.strictObject({
  snapshot: z.literal(1),
  requiredMarkers: z.array(id).optional(),
  duration: z.number().positive(),
  loop: z.boolean(),
  easingAt: z.enum(["start", "end"]),
  nodes: z.array(
    z.strictObject({
      id,
      animations: z.partialRecord(z.enum(names), binding(float, easing)),
    }),
  ),
});
const native = snapshot.extend({
  snapshot: z.literal(2),
  beforeFirst: z.literal("hold"),
  rotation: z.enum(["clockwise", "counterclockwise"]),
  nodes: z.array(
    z.strictObject({
      id,
      name: z.string(),
      parentId: id.nullable(),
      animations: z.partialRecord(
        z.enum([...names, "SCALE_XY"] as const),
        binding(z.union([float, vector]), nativeEase),
      ),
    }),
  ),
});
const format = z.discriminatedUnion("snapshot", [snapshot, native]);
function convert(e: z.infer<typeof nativeEase>): Curve {
  if (e.type === "CUSTOM_CUBIC_BEZIER") {
    const { x1, y1, x2, y2 } = e.easingFunctionCubicBezier;
    return [x1, y1, x2, y2];
  }
  if (e.type === "HOLD") return ["steps", 1, "end"];
  const preset = (
    {
      LINEAR: "linear",
      EASE_IN: "ease-in",
      EASE_OUT: "ease-out",
      EASE_IN_AND_OUT: "ease-in-out",
    } as const
  )[e.type];
  if ("easingFunctionCubicBezier" in e) {
    const { x1, y1, x2, y2 } = e.easingFunctionCubicBezier;
    const expected = preset === "linear" ? [0, 0, 1, 1] : presets[preset];
    if ([x1, y1, x2, y2].some((v, i) => v !== expected[i]))
      throw Error("conflicting preset curve");
  }
  return preset;
}
export function importFigma(input: unknown) {
  return readFigma(input).ir;
}
export function readFigma(input: unknown) {
  const data = format.parse(input),
    tracks: TimelineSource["tracks"] = [];
  const labels = new Map<string, { name: string; parentId: string | null }>();
  if (data.snapshot === 2) {
    for (const { id, name, parentId } of data.nodes)
      labels.set(id, { name, parentId });
    const checked = new Set<string>();
    for (const id of labels.keys()) {
      const path = new Set<string>();
      let current: string | null = id;
      while (current !== null && !checked.has(current)) {
        if (path.has(current) || !labels.has(current))
          throw Error("invalid animated parent " + current);
        path.add(current);
        current = labels.get(current)!.parentId;
      }
      path.forEach((v) => checked.add(v));
    }
  }
  const layers = data.nodes.map((node) => {
    const channels: Partial<Record<Prop, number>> = {};
    for (const [name, b] of Object.entries(node.animations)) {
      const keys = b.tracks[0].keyframes;
      if (
        b.timelineDuration !== data.duration ||
        (data.snapshot === 1 && keys[0].timelinePosition !== 0)
      )
        throw Error("requires matching timeline and v1 must start at zero");
      const xy = name === "SCALE_XY";
      if ((b.baseValue.type === "VECTOR") !== xy)
        throw Error("invalid base for " + name);
      function emit(p: Prop, axis?: "x" | "y") {
        if (channels[p] !== undefined) throw Error("overlapping channel " + p);
        const frames = keys.map(
          (k, i): TimelineSource["tracks"][number][number] => {
            const owner = data.easingAt === "start" ? k : keys[i + 1];
            const v = k.value;
            if ((v.type === "VECTOR") !== xy)
              throw Error("invalid value for " + name);
            const scalar = v.type === "VECTOR" ? v.value[axis!] : v.value;
            const reverse =
              p === "rotation" &&
              data.snapshot === 2 &&
              data.rotation === "counterclockwise";
            const key: Key = [
              k.timelinePosition * 1000,
              reverse && scalar !== 0 ? -scalar : scalar,
              owner ? convert(owner.easing) : "linear",
            ];
            if (k.mark === undefined) {
              if (k.take !== undefined) throw Error("take requires mark");
              return key;
            }
            const take = k.take ?? "time";
            if (take === "time")
              return axis === "y" ? key : { mark: k.mark, key };
            if (xy ? take === "value" : take !== "value")
              throw Error("invalid marker component for " + name);
            return !xy || axis === take
              ? { mark: k.mark, take: "value", key }
              : key;
          },
        );
        channels[p] = tracks.push(frames) - 1;
      }
      if (xy) {
        emit("scaleX", "x");
        emit("scaleY", "y");
      } else emit(mapping[name as keyof typeof mapping]);
    }
    return { id: node.id, binding: node.id, channels };
  });
  const ir = parseIR({
    version: 1,
    requiredMarkers: data.requiredMarkers,
    duration: data.duration * 1000,
    loop: data.loop,
    boundary: "hold",
    events: [],
    tracks,
    layers,
  });
  return {
    ir,
    labels,
    source: {
      snapshot: data.snapshot,
      easingAt: data.easingAt,
      rotation: data.snapshot === 2 ? data.rotation : "clockwise",
      beforeFirst: "hold",
    },
  };
}
