import { z } from "zod";
import { number, easing } from "@motionc/compiler/css";
import {
  parseIR,
  type Key,
  type Curve,
  type Prop,
  type IR,
} from "@motionc/compiler";

const id = z.string().min(1);
const payload = z.strictObject({
  nodes: z
    .array(
      z.strictObject({
        nodeId: id,
        nodeName: z.string().optional(),
        nodeType: id.optional(),
        fallbackNodeId: id.optional(),
        codeSnippets: z.strictObject({
          css: id,
          motionDev: z.string().optional(),
        }),
      }),
    )
    .min(1),
  timelineCohorts: z.tuple([
    z.strictObject({
      rootNodeId: id,
      durationMs: z.number().positive(),
      loopMode: z.enum(["loop", "once"]),
      memberNodeIds: z.array(id),
    }),
  ]),
});
type Values = Partial<Record<Prop, number>>;
function decode(name: string, v: string): Values {
  switch (name) {
    case "opacity":
      return { opacity: number(v) };
    case "--motion-rotate":
      return { rotation: (number(v) * 180) / Math.PI };
    case "--rotate-transform":
      return { rotation: (number(v, "rad") * 180) / Math.PI };
    case "--scale-transform":
      return { scaleX: number(v), scaleY: number(v) };
    case "--motion-scale-x":
      return { scaleX: number(v) };
    case "--motion-scale-y":
      return { scaleY: number(v) };
    case "--motion-translate-x":
      return { x: number(v) };
    case "--motion-translate-y":
      return { y: number(v) };
    case "--translateX-transform":
      return { x: number(v, "px") };
    case "--translateY-transform":
      return { y: number(v, "px") };
    case "translate": {
      const xy = v.split(/\s+/);
      if (xy.length !== 2) throw Error("expected two translation components");
      return { x: number(xy[0], "px"), y: number(xy[1], "px") };
    }
    default:
      throw Error("unsupported channel " + name);
  }
}
function declarations(s: string) {
  const result = new Map<string, string>();
  for (const part of s.split(";")) {
    if (!part.trim()) continue;
    const [name, value, ...extra] = part.split(":").map((x) => x.trim());
    if (!name || !value || extra.length || result.has(name))
      throw Error("invalid or duplicate declaration " + name);
    result.set(name, value);
  }
  return result;
}
function header(source: string, duration: number, loop: boolean) {
  const plain = source.replace(
    /@property\s+([\w-]+)\s*\{([^{}]*)\}/g,
    (_, name: string, body: string) => {
      const d = declarations(body);
      const expected =
        name === "--rotate-transform"
          ? "angle"
          : /^--translate[XY]-transform$/.test(name)
            ? "length"
            : "number";
      if (
        d.size !== 3 ||
        d.get("inherits") !== "false" ||
        d.get("syntax") !== "'<" + expected + ">'"
      )
        throw Error("unsupported @property " + name);
      decode(name, d.get("initial-value") ?? "");
      return "";
    },
  );
  const d = declarations(plain);
  const count = d.get("animation-iteration-count") ?? "1";
  if (count !== (loop ? "infinite" : "1"))
    throw Error("iteration count disagrees with timeline");
  const names = new Set<string>();
  for (const entry of (d.get("animation") ?? "").split(",")) {
    const [name, time, mode, ...rest] = entry.trim().split(/\s+/);
    if (!name || !time || mode !== "linear" || rest.length || names.has(name))
      throw Error("expected unique animation NAME TIME linear");
    const ms = time.endsWith("ms")
      ? number(time, "ms")
      : number(time, "s") * 1000;
    if (Math.abs(ms - duration) > Number.EPSILON * duration * 2)
      throw Error("duration disagrees with timeline");
    names.add(name);
  }
  for (const [name, value] of d) {
    if (
      [
        "animation",
        "animation-iteration-count",
        "transform",
        "transform-origin",
        "--motion-origin-x",
        "--motion-origin-y",
      ].includes(name)
    )
      continue;
    decode(name, value);
  }
  return names;
}
function block(body: string, duration: number) {
  const keys: Partial<Record<Prop, Key[]>> = {};
  let last = -1,
    property = "";
  let remaining = body.trim();
  while (remaining) {
    const m = /^([\d.]+)%\s*\{([^{}]*)\}/.exec(remaining);
    if (!m) throw Error("invalid percentage block");
    remaining = remaining.slice(m[0].length).trim();
    const pct = number(m[1]);
    if (pct <= last || pct > 100 || (last === -1 && pct !== 0))
      throw Error("expected strictly increasing offsets starting at zero");
    const d = declarations(m[2]);
    const c: Curve = easing(d.get("animation-timing-function") ?? "linear");
    d.delete("animation-timing-function");
    if (d.size !== 1) throw Error("expected one animated property per block");
    const [[name, value]] = [...d];
    if (property && property !== name)
      throw Error("property changed within track");
    property = name;
    for (const [p, v] of Object.entries(decode(name, value))) {
      (keys[p as Prop] ??= []).push([(pct / 100) * duration, v, c]);
    }
    last = pct;
  }
  if (last !== 100) throw Error("missing 100% endpoint");
  return keys;
}
function channelsFor(
  css: string,
  duration: number,
  loop: boolean,
  tracks: Key[][],
) {
  const channels: Values = {};
  const [prefix, ...blocks] = css.split(/@keyframes\s+/);
  const names = header(prefix, duration, loop);
  for (const part of blocks) {
    const m = /^([\w-]+)\s*\{([\s\S]*)\}\s*$/.exec(part);
    if (!m || !names.delete(m[1]))
      throw Error("invalid or unreferenced @keyframes");
    for (const [p, keys] of Object.entries(block(m[2], duration))) {
      if (p in channels) throw Error("overlapping channel " + p);
      channels[p as Prop] = tracks.push(keys) - 1;
    }
  }
  if (names.size) throw Error("missing @keyframes " + [...names].join(","));
  return channels;
}
/** Extract numeric animation channels only. Static styling is never evaluated. */
export function importDevMode(input: unknown): {
  ir: IR;
  diagnostics: string[];
  labels: Map<string, { name: string }>;
} {
  const {
    nodes,
    timelineCohorts: [timeline],
  } = payload.parse(input);
  const members = new Set(timeline.memberNodeIds);
  if (
    members.size !== timeline.memberNodeIds.length ||
    members.size !== nodes.length
  )
    throw Error("incomplete or duplicate timeline membership");
  const duration = timeline.durationMs,
    loop = timeline.loopMode === "loop",
    tracks: Key[][] = [];
  const layers = nodes.map(({ nodeId, codeSnippets }) => {
    if (!members.delete(nodeId)) throw Error("unexpected node " + nodeId);
    try {
      return {
        id: nodeId,
        binding: nodeId,
        channels: channelsFor(codeSnippets.css, duration, loop, tracks),
      };
    } catch (e) {
      throw Error(nodeId + ": " + (e as Error).message);
    }
  });
  const ir = parseIR({
    version: 1,
    duration,
    loop,
    boundary: "hold",
    events: [],
    layers,
    tracks,
  });
  return {
    ir,
    labels: new Map(nodes.map((n) => [n.nodeId, { name: n.nodeName ?? "" }])),
    diagnostics: [
      "Numeric CSS tracks only. Exported offsets may be rounded. Static styles, layout, transform expressions, pivots, matrices and motionDev code are excluded.",
    ],
  };
}
