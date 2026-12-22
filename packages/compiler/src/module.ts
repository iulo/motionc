import type { NumericTrack } from "@motionc/runtime/phaser";
import { deflateSync, strToU8 } from "fflate";
import { parseIR, type IR } from "./ir.js";

// Custom host easing labels stay opaque. A missing easing is distinct from
// "linear", including on the final key. Hosts own the interpolation rules.
export type HostCurve =
  | string
  | readonly [number, number, number, number]
  | readonly ["steps", number, "start" | "end"];
export type HostTrack = readonly (readonly [number, number, HostCurve?])[];
export type TrackTable = Readonly<
  Record<string, Readonly<Record<string, HostTrack>>>
>;

// Only emit data literals. Computed keys avoid the special object-literal
// meaning of "__proto__". Also allow embedding the result in a script tag.
function literal(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(literal).join(",") + "]";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw Error("expected a finite number");
    return Object.is(value, -0) ? "-0" : String(value);
  }
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function field(key: string) {
  return key === "__proto__" ? '["__proto__"]' : literal(key);
}

function checkKey(k: HostTrack[number], previous: number) {
  if (
    !Array.isArray(k) ||
    (k.length !== 2 && k.length !== 3) ||
    !Number.isFinite(k[0]) ||
    k[0] < previous ||
    !Number.isFinite(k[1])
  )
    throw Error("invalid host key or time order");
  if (k.length === 2) return;
  const e = k[2];
  if (typeof e === "string") return;
  if (
    Array.isArray(e) &&
    ((e.length === 3 &&
      e[0] === "steps" &&
      Number.isSafeInteger(e[1]) &&
      e[1] > 0 &&
      (e[2] === "start" || e[2] === "end")) ||
      (e.length === 4 && Array.from(e).every(Number.isFinite)))
  )
    return;
  throw Error("invalid host easing");
}

function isRecord(v: unknown) {
  return (
    !!v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    (Object.getPrototypeOf(v) === Object.prototype ||
      Object.getPrototypeOf(v) === null)
  );
}

export type TrackLayout = "keys" | "indexed";

/** Standalone ESM for a host player. Treat the default export as read-only.
 * Identical tracks and easing arrays may share storage.
 */
export function emitTrackModule(
  table: TrackTable,
  layout: TrackLayout = "keys",
): string {
  if (!isRecord(table)) throw Error("expected a track table");
  return emit(table, layout, false);
}

/** Positional variant for build plugins that bind tracks by ordinal. */
export function emitTrackList(
  tracks: readonly HostTrack[],
  layout: TrackLayout = "keys",
): string {
  if (!Array.isArray(tracks)) throw Error("expected a track list");
  return emit({ list: Object.fromEntries(tracks.entries()) }, layout, true);
}

/** Emit playback-only rows for createTrackBatch. Validate before trimming
 * so a malformed key in a constant run cannot disappear unnoticed. */
function planBatch(tracks: readonly NumericTrack[]) {
  if (!Array.isArray(tracks)) throw Error("expected a track list");
  const rows = Array.from(tracks, (keys: NumericTrack) => {
    if (!Array.isArray(keys) || !keys.length)
      throw Error("expected a nonempty track");
    let previous = 0;
    for (const key of keys) {
      checkKey(key, previous);
      const ease = key[2];
      if (
        ease !== undefined &&
        !(typeof ease === "string"
          ? ["hold", "in", "out", "inOut"].includes(ease)
          : ease.length === 4 &&
            ease[0] >= 0 &&
            ease[0] <= 1 &&
            ease[2] >= 0 &&
            ease[2] <= 1)
      )
        throw Error("invalid numeric track easing");
      previous = key[0];
    }
    let left = 0,
      right = keys.length - 1;
    const first = keys[0][1],
      last = keys[right][1];
    while (left < right && Object.is(keys[left + 1][1], first)) left++;
    while (right > left && Object.is(keys[right - 1][1], last)) right--;
    return keys.slice(left, right + 1);
  });
  const order = rows
    .map((_, id) => id)
    .sort((a, b) => rows[a][0][0] - rows[b][0][0]);
  return { rows, order };
}

function batchSource(rows: readonly HostTrack[], order?: readonly number[]) {
  return (
    emit(
      { list: Object.fromEntries(rows.entries()) },
      "keys",
      true,
      "const rows=",
    ) +
    (order
      ? "export default {rows,order:" + literal(order) + "};\n"
      : "export default {rows};\n")
  );
}

/** Preserve the caller's positional output order. */
export function emitTrackBatch(tracks: readonly NumericTrack[]): string {
  const { rows, order } = planBatch(tracks);
  return batchSource(rows, order);
}

/** For build plugins that can rewrite each output reference. Keep indices
 * in the build process and ship only the generated module and bound slots. */
export function compileTrackBatch(tracks: readonly NumericTrack[]) {
  const { rows, order } = planBatch(tracks);
  const sorted: HostTrack[] = [],
    indices: number[] = new Array(rows.length);
  const slots = new Map<string, number>();
  for (const id of order) {
    // literal preserves signed zero, unlike JSON.stringify.
    const key = literal(rows[id]);
    let slot = slots.get(key);
    if (slot === undefined) {
      slot = sorted.length;
      sorted.push(rows[id]);
      slots.set(key, slot);
    }
    indices[id] = slot;
  }
  return { source: batchSource(sorted), indices };
}

function emit(
  table: TrackTable,
  layout: TrackLayout,
  list: boolean,
  prefix = "export default ",
): string {
  if (layout !== "keys" && layout !== "indexed")
    throw Error("unknown track layout");
  const indexed = layout === "indexed";
  const pool: (HostCurve | null)[] = [null];
  const curves = new Map<string, number>();
  const ids = new Map<string, number>();
  const rows: { keys: HostTrack; raw: string; uses: number }[] = [];
  const layers = Object.entries(table).map(([binding, channels]) => {
    if (!isRecord(channels)) throw Error("expected channels");
    const entries = Object.entries(channels).map(([name, keys]) => {
      if (!Array.isArray(keys) || !keys.length)
        throw Error("expected a nonempty track");
      let prev = 0;
      for (const key of keys) {
        checkKey(key, prev);
        prev = key[0];
        if (key.length === 3) {
          const s = literal(key[2]);
          if (!curves.has(s)) curves.set(s, pool.push(key[2]!) - 1);
        }
      }
      const raw = literal(keys);
      let id = ids.get(raw);
      if (id === undefined) {
        id = rows.push({ keys, raw, uses: 0 }) - 1;
        ids.set(raw, id);
      }
      rows[id].uses++;
      return { name: field(name), id };
    });
    return { binding: field(binding), entries };
  });
  // A decimal suffix keeps common time deltas legible to text compressors.
  // Never round fractional times or depend on signed 32-bit arithmetic.
  let radix = 10;
  while (radix < pool.length) radix *= 10;
  const plainRows = rows.map(({ keys, raw }) => {
    if (!indexed) return raw;
    const d = keys.flatMap(([t, v]) => [t, v]);
    const e = keys.map((k) => k[2] ?? null);
    return `{d:${literal(d)},e:${literal(e)},start:${literal(d[0])},end:${literal(d.at(-2))},first:${literal(d[1])},last:${literal(d.at(-1))}}`;
  });
  // Keep the same time safety checks for both packed representations.
  const clocks: number[] = [];
  let canSplit = list && !indexed && rows.length > 0;
  const compact = rows.map(({ keys }, i) => {
    const raw = plainRows[i];
    const pairs: number[] = [];
    let previous = 0;
    for (const [time, value, ease] of keys) {
      const id = ease === undefined ? 0 : curves.get(literal(ease))!;
      const code = (time - previous) * radix + id;
      if (
        !Number.isSafeInteger(time) ||
        Object.is(time, -0) ||
        !Number.isSafeInteger(code) ||
        code % radix !== id ||
        previous + Math.floor(code / radix) !== time
      ) {
        canSplit = false;
        return raw;
      }
      if (canSplit) clocks.push(code);
      pairs.push(code, value);
      previous = time;
    }
    const encoded = "r(" + literal(pairs) + ")";
    return encoded.length < raw.length ? encoded : raw;
  });
  function render(packed: boolean) {
    const shared: string[] = [];
    const refs = rows.map(({ uses }, i) => {
      const value = packed ? compact[i] : plainRows[i];
      const id = "t" + i;
      const declaration = "const " + id + "=" + value + ";";
      if (
        uses === 1 ||
        declaration.length + uses * id.length >= uses * value.length
      )
        return value;
      shared.push(declaration);
      return id;
    });
    const body = list
      ? "[" + layers[0].entries.map(({ id }) => refs[id]).join(",") + "]"
      : "{" +
        layers
          .map(
            ({ binding, entries }) =>
              binding +
              ":{" +
              entries.map(({ name, id }) => name + ":" + refs[id]).join(",") +
              "}",
          )
          .join(",") +
        "}";
    return (
      (packed ? decoder(pool, radix, indexed) : "") +
      shared.join("") +
      prefix +
      body +
      ";\n"
    );
  }
  const plain = render(false),
    packed = render(true);
  const original = packed.length < plain.length ? packed : plain;
  if (!canSplit) return original;

  // A single clock stream, with each value row defining its track length.
  // Keep the import-time decoder local so generated host code can be embedded.
  const order = layers[0].entries.map(({ id }) => id);
  const values = rows.map(({ keys }) => keys.map((key) => key[1]));
  // A repeated row is just the position of its first appearance. Avoid
  // emitting a separate index for every row when repeats are sparse.
  const init = `${prefix}(()=>{const c=${literal(pool)},a=${literal(clocks)};let h=0;`;
  function columns(scaled: boolean) {
    const data = scaled ? values.map(integerRow) : values;
    const value = scaled ? "y[i]/y[0]" : "y[i]";
    const loop =
      `let t=0,b=[];for(let i=${scaled ? 1 : 0};i<y.length;i++){let n=a[h++],e=n%${radix},` +
      `k=[t+=Math.floor(n/${radix}),${value}];if(e)k.push(c[e]);b.push(k)}`;
    if (order.length === rows.length)
      return init + `return ${literal(data)}.map(y=>{${loop}return b})})();\n`;
    const first: number[] = [];
    const stream = order.map((id, i) => {
      if (first[id] === undefined) first[id] = i;
      return first[id] === i ? data[id] : first[id];
    });
    return (
      init +
      `const rows=[];for(const y of ${literal(stream)}){` +
      `if(typeof y==="number"){rows.push(rows[y]);continue}${loop}rows.push(b)}return rows})();\n`
    );
  }
  const baseline = strToU8(original);
  let best = original,
    score: number | undefined;
  for (const scaled of [false, true]) {
    const candidate = columns(scaled);
    const bytes = strToU8(candidate);
    if (bytes.length > baseline.length) continue;
    score ??= deflateSync(baseline, { level: 9 }).length;
    const size = deflateSync(bytes, { level: 9 }).length;
    if (size < score) {
      score = size;
      best = candidate;
    }
  }
  return best;
}

// Verify the actual division used at import, including the sign of zero.
// Rows without a short, exact decimal representation stay unscaled.
function integerRow(values: number[]) {
  for (let scale = 1; scale <= 1e6; scale *= 10) {
    const ints = values.map((v) => Math.round(v * scale));
    if (
      ints.every(
        (n, i) => Number.isSafeInteger(n) && Object.is(n / scale, values[i]),
      )
    )
      return [scale, ...ints];
  }
  return [1, ...values];
}

// Keep generated code free of dependencies. The indexed path converts
// deltas in place on a new module-local array, with one easing per key.
function decoder(pool: (HostCurve | null)[], radix: number, indexed: boolean) {
  const init = "const p=" + literal(pool) + ";\n";
  return (
    init +
    (indexed
      ? `function r(d){let t=0;const e=[];for(let i=0;i<d.length;i+=2){const n=d[i];d[i]=t+=Math.floor(n/${radix});e.push(p[n%${radix}])}return {d,e,start:d[0],first:d[1],end:t,last:d[d.length-1]}}\n`
      : `function r(a){const b=[];let t=0;for(let i=0;i<a.length;i+=2){const n=a[i],e=n%${radix},k=[t+=Math.floor(n/${radix}),a[i+1]];if(e)k.push(p[e]);b.push(k)}return b}\n`)
  );
}

/** Keep clip timing and events as data. The host controls time and sampling. */
export function buildTrackModule(
  input: IR,
  layout: TrackLayout = "keys",
): string {
  const ir = parseIR(input);
  const table = Object.fromEntries(
    ir.layers.map(({ binding, channels }) => [
      binding,
      Object.fromEntries(
        Object.entries(channels).map(([key, index]) => [key, ir.tracks[index]]),
      ),
    ]),
  );
  const meta = { duration: ir.duration, loop: ir.loop, events: ir.events };
  return (
    "export const timeline=" +
    literal(meta) +
    ";\n" +
    emitTrackModule(table, layout)
  );
}
