import { curve, parseIR, type Curve, type Key, type Prop } from "./ir.js";
export function number(raw: string, unit = "") {
  const s = raw.trim();
  if (!s.endsWith(unit)) throw Error("expected " + unit + " in " + raw);
  const n = s.slice(0, s.length - unit.length);
  if (!/^[+-]?(?:\d*\.)?\d+$/.test(n) || !Number.isFinite(+n))
    throw Error("unsupported number " + raw);
  return +n;
}
export function easing(s: string): Curve {
  const m = /^(steps|cubic-bezier)\(([^()]+)\)$/.exec(s);
  if (!m) return curve.parse(s);
  const args = m[2].split(",").map((x) => x.trim());
  return curve.parse(
    m[1] === "steps"
      ? ["steps", number(args[0]), ...args.slice(1)]
      : args.map((x) => number(x)),
  );
}
export function importCSS(source: string, duration: number, loop = false) {
  const m = /^\s*@keyframes\s+([a-zA-Z_][\w-]*)\s*\{([\s\S]*)\}\s*$/.exec(
    source.replace(/\/\*[\s\S]*?\*\//g, " "),
  );
  if (!m) throw Error("expected one @keyframes");
  const tracks: Key[][] = [],
    channels: Partial<Record<Prop, number>> = {};
  let rest = m[2].trim(),
    last = -1,
    signature = "";
  while (rest) {
    const block = /^([^{}]+)\{([^{}]*)\}/.exec(rest);
    if (!block) throw Error("invalid CSS block");
    rest = rest.slice(block[0].length).trim();
    const selector = block[1].trim();
    const pct =
      selector === "from" ? 0 : selector === "to" ? 100 : number(selector, "%");
    if (pct <= last || pct > 100 || (last === -1 && pct !== 0))
      throw Error("expected increasing offsets from 0%");
    last = pct;
    let c: Curve = "ease";
    const values: Partial<Record<Prop, number>> = {},
      seen = new Set();
    for (const decl of block[2].split(";")) {
      if (!decl.trim()) continue;
      const [name, v, ...extra] = decl.split(":").map((x) => x.trim());
      if (!v || extra.length || seen.has(name))
        throw Error("bad declaration " + decl);
      seen.add(name);
      if (name === "animation-timing-function") c = easing(v);
      else if (name === "opacity") {
        values.opacity = number(v);
        if (values.opacity < 0 || values.opacity > 1)
          throw Error("opacity outside 0..1");
      } else if (name === "transform") {
        const t =
          /^translate\(([^,()]+),([^,()]+)\)\s+rotate\(([^()]+)\)\s+scale\(([^,()]+)(?:,([^,()]+))?\)$/.exec(
            v,
          );
        if (!t)
          throw Error("expected translate(px,px) rotate(deg) scale(x[,y])");
        values.x = number(t[1], "px");
        values.y = number(t[2], "px");
        values.rotation = number(t[3], "deg");
        values.scaleX = number(t[4]);
        values.scaleY = number(t[5] ?? t[4]);
      } else throw Error("unknown CSS property " + name);
    }
    const sig = Object.keys(values).sort().join(",");
    if (!sig || (signature && signature !== sig))
      throw Error("all blocks must specify same properties");
    signature = sig;
    for (const [name, v] of Object.entries(values)) {
      const p = name as Prop;
      const i = (channels[p] ??= tracks.push([]) - 1);
      tracks[i].push([(pct / 100) * duration, v, c]);
    }
  }
  if (last !== 100) throw Error("100% required");
  return parseIR({
    version: 1,
    duration,
    loop,
    boundary: "hold",
    events: [],
    layers: [{ id: m[1], binding: m[1], channels }],
    tracks,
  });
}
