import { parseIR, props, type IR, type Key, type Prop } from "./ir.js";
import { verifyExact } from "./verify.js";
import { shareTracks } from "./optimize.js";

// Bounds of unequal adjacent keys, not visibility, extrema or event times.
function span(keys: Key[]) {
  let start: number | null = null,
    end: number | null = null;
  for (let i = 1; i < keys.length; i++) {
    if (keys[i - 1][1] !== keys[i][1]) {
      start ??= keys[i - 1][0];
      end = keys[i][0];
    }
  }
  return start === null ? null : ([start, end!] as const);
}

export function inspectBinding(input: IR, binding: string) {
  const ir = parseIR(input);
  const layer = ir.layers.find((l) => l.binding === binding);
  if (!layer) throw Error("unknown binding " + binding);
  const channels = Object.entries(layer.channels).map(([property, track]) => {
    const keys = ir.tracks[track];
    let min = Infinity,
      max = -Infinity,
      ties = 0;
    for (let i = 0; i < keys.length; i++) {
      min = Math.min(min, keys[i][1]);
      max = Math.max(max, keys[i][1]);
      if (i && keys[i - 1][0] === keys[i][0]) ties++;
    }
    return {
      property,
      track,
      count: keys.length,
      outgoingCurves: [
        ...new Set(keys.slice(0, -1).map((k) => JSON.stringify(k[2]))),
      ].map((c) => JSON.parse(c) as Key[2]),
      firstKey: keys[0].slice(0, 2),
      lastKey: keys.at(-1)!.slice(0, 2),
      keyValueRange: [min, max],
      changeSpanMs: span(keys),
      ties,
    };
  });
  return {
    id: layer.id,
    binding,
    durationMs: ir.duration,
    ...(ir.markers && { markers: ir.markers }),
    loop: ir.loop,
    channels,
  };
}

export interface TimelineInput<T = unknown> {
  ir: IR;
  labels: ReadonlyMap<string, { name: string; parentId?: string | null }>;
  source: T;
  diagnostics: string[];
}

export function packTimeline<T>(capture: TimelineInput<T>) {
  const tracks = shareTracks(capture.ir);
  const report = verifyExact(capture.ir, tracks);
  if (!report.ok) throw Error("lossless check failed at " + report.mismatch);
  return { tracks, summary: summarize(capture) };
}

export function verifyTimelinePack(
  capture: TimelineInput,
  files: { tracks: unknown; summary: unknown },
) {
  const report = verifyExact(capture.ir, files.tracks);
  if (!report.ok) return report;
  if (JSON.stringify(files.summary) !== JSON.stringify(summarize(capture)))
    return { ...report, ok: false, mismatch: "summary" };
  return report;
}

function summarize<T>({ ir, labels, source, diagnostics }: TimelineInput<T>) {
  const layers = ir.layers.map(({ id, binding, channels }) => {
    const label: { name: string; parentId?: string | null } | undefined =
      labels.get(id);
    const changing: Prop[] = [],
      constant: Prop[] = [];
    let from = Infinity,
      to = -Infinity;
    for (const p of props) {
      const index = channels[p];
      if (index === undefined) continue;
      const keys = ir.tracks[index];
      const range = span(keys);
      if (range) {
        changing.push(p);
        from = Math.min(from, range[0]);
        to = Math.max(to, range[1]);
      } else constant.push(p);
    }
    return [
      binding,
      label?.name ?? null,
      label?.parentId ?? null,
      changing.length ? from : null,
      changing.length ? to : null,
      changing,
      constant,
    ] as const;
  });
  return {
    version: 1,
    source,
    diagnostics,
    durationMs: ir.duration,
    ...(ir.markers && { markers: ir.markers }),
    loop: ir.loop,
    events: ir.events,
    units: {
      translation: "local px",
      rotation: "clockwise degrees",
      scale: "multiplier",
    },
    columns: [
      "binding",
      "name",
      "animatedParentId",
      "changeFromMs",
      "changeToMs",
      "changing",
      "constant",
    ],
    layers,
  };
}

// Resolve once per clip. Reuse frozen arrays across bindings.
export function tracksByBinding(input: IR) {
  const ir = parseIR(input);
  const result = new Map<
    string,
    Readonly<Partial<Record<Prop, readonly Key[]>>>
  >();
  for (const layer of ir.layers) {
    const channels: Partial<Record<Prop, readonly Key[]>> = {};
    for (const [p, i] of Object.entries(layer.channels)) {
      channels[p as Prop] = ir.tracks[i];
    }
    result.set(layer.binding, Object.freeze(channels));
  }
  return result;
}
