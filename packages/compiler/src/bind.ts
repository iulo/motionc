import { z } from "zod";
import { parseIR, props, type Prop } from "./ir.js";
import { packTimeline, type TimelineInput } from "./pack.js";
import { buildRuntime, type RuntimeOptions } from "./compile-runtime.js";
import { verifyExact } from "./verify.js";

const nonblank = z.string().refine((s) => s.trim().length > 0);
const targetsSchema = z.array(
  z.strictObject({
    key: nonblank,
    from: nonblank.optional(),
    channels: z.array(z.enum(props)).min(1),
  }),
);
export type BindingTarget = z.infer<typeof targetsSchema>[number];

type Issue = {
  code:
    | "missing"
    | "ambiguous"
    | "unsupported"
    | "duplicate-target"
    | "unknown-source"
    | "reused-target";
  source?: string;
  target?: string;
  candidates?: string[];
  channels?: Prop[];
};

// Only human-readable labels use loose separators. Source IDs stay opaque.
function label(s: string) {
  return s.toLowerCase().replace(/[ _-]/g, "");
}

// Build from the original input so labels and tracks always come from the same capture.
export function bindTimeline(
  input: TimelineInput,
  manifest: unknown,
  options?: RuntimeOptions,
) {
  const targets = targetsSchema.parse(manifest);
  const { tracks, summary } = packTimeline(input);
  const issues: Issue[] = [];
  const sources = new Set(tracks.layers.map((l) => l.binding));
  const keys = new Map<string, BindingTarget>();
  const pins = new Map<string, BindingTarget[]>();
  const names = new Map<string, BindingTarget[]>();
  for (const target of targets) {
    const { key, from } = target;
    if (keys.has(key)) issues.push({ code: "duplicate-target", target: key });
    keys.set(key, target);
    const index = from === undefined ? names : pins;
    const lookup = from ?? label(key);
    if (lookup) {
      const entries = index.get(lookup) ?? [];
      entries.push(target);
      index.set(lookup, entries);
    }
    if (from !== undefined && !sources.has(from))
      issues.push({ code: "unknown-source", target: key, source: from });
  }
  const used = new Set<string>();
  const layers = tracks.layers.map(({ binding: source, channels }, i) => {
    const [, name, parent] = summary.layers[i];
    const required = props.filter((p) => channels[p] !== undefined);
    const row = { source, name, parent, channels: required };
    const exact = keys.get(source);
    const candidates = [...(pins.get(source) ?? [])];
    if (!candidates.length) {
      if (name) candidates.push(...(names.get(label(name)) ?? []));
      if (exact && exact.from === undefined && !candidates.includes(exact))
        candidates.push(exact);
    }
    if (candidates.length !== 1) {
      issues.push({
        code: candidates.length ? "ambiguous" : "missing",
        source,
        candidates: candidates.map((t) => t.key),
      });
      return { ...row, target: null, via: null };
    }
    const target = candidates[0];
    const missing = required.filter((p) => !target.channels.includes(p));
    if (missing.length)
      issues.push({
        code: "unsupported",
        source,
        target: target.key,
        channels: missing,
      });
    if (used.has(target.key))
      issues.push({ code: "reused-target", source, target: target.key });
    used.add(target.key);
    const via =
      target.from !== undefined
        ? "from"
        : target.key === source
          ? "binding"
          : "name";
    return { ...row, target: target.key, via };
  });
  const report = {
    layers,
    issues,
    unused: [...keys.keys()].filter((k) => !used.has(k)),
    diagnostics: summary.diagnostics,
    ...(tracks.markers && { markers: tracks.markers }),
  };
  if (issues.length)
    return { report: { ok: false, ...report }, clip: null } as const;
  const bound = parseIR({
    ...tracks,
    layers: tracks.layers.map((l, i) => ({ ...l, binding: layers[i].target })),
  });

  // Undo the deliberate binding substitution and compare to the source as well.
  const check = verifyExact(tracks, {
    ...bound,
    layers: bound.layers.map((l, i) => ({ ...l, binding: layers[i].source })),
  });
  if (!check.ok) throw Error("binding mismatch at " + check.mismatch);
  const clip = buildRuntime(bound, options);
  return { report: { ok: true, ...report }, clip } as const;
}
