import {
  clipInfo,
  createColumnSampler,
  decodeClip,
  LOOP,
  WINDOW_MS,
  WINDOW_BASE,
  readPose,
  type MotionWriter,
  type RuntimeClip,
} from "./runtime.js";

import { clipTime } from "./timing.js";

export type BindingOptions = { write?: "always" | "skipStatic" };

/** Mutable bindings for targets that arrive or leave during playback.
 * As with bindSampler, callbacks must consume the borrowed pose synchronously. */
export function createBindings(clip: RuntimeClip) {
  return bindingSet(
    clip,
    createColumnSampler(clip),
    (_key, i, write: MotionWriter) => {
      if (typeof write !== "function") throw Error("invalid motion writer");
      const row = clip[3][i],
        values = {};
      return (columns) => {
        readPose(row, columns, values);
        write(values);
      };
    },
  );
}

// Both adapters use the same lifetime and ordering rules. Each adapter
// resolves its own target once, before entering the frame loop.
const indicesByLayer = new WeakMap<RuntimeClip[3], Map<string, number>>();
export function bindingSet<T, F>(
  clip: RuntimeClip,
  sample: (time: number) => F,
  connect: (key: string, index: number, target: T) => (frame: F) => void,
) {
  const rows = clip[3];
  let indices = indicesByLayer.get(rows);
  if (!indices) {
    indices = new Map();
    for (let i = 0; i < rows.length; i++) indices.set(rows[i][0], i);
    indicesByLayer.set(rows, indices);
  }
  type Slot = {
    write: (frame: F) => void;
    token: symbol;
    ranges?: number[];
    cursor: number;
    wake: number;
  };
  const activity = decodeClip(clip)[9]?.a,
    loop = !!(clip[2] & LOOP),
    duration = clip[1];
  const windows = clip[9]?.w;
  let dirty = false;
  // An always writer on a scheduled layer needs the full ordered scan.
  let always = 0;
  let last = NaN,
    previousMs = NaN;
  // Each successful write commits the pose until the next possible change.
  // A seek past one or more entire ranges must still write the destination.
  function schedule(slot: Slot, t: number, reset: boolean) {
    const ranges = slot.ranges!;
    let i = reset ? 0 : slot.cursor;
    while (i < ranges.length && t >= ranges[i + 1]) i += 2;
    slot.cursor = i;
    slot.wake = i === ranges.length ? Infinity : t < ranges[i] ? ranges[i] : 0;
  }
  const slots: (Slot | undefined)[] = new Array(clip[3].length);
  function replace(i: number, next?: Slot) {
    if (windows && activity?.[i]) {
      if (slots[i] && !slots[i]!.ranges) always--;
      if (next && !next.ranges) always++;
    }
    slots[i] = next;
  }
  let frame: F | undefined;
  let busy = false,
    disposed = false;
  function ready() {
    if (disposed) throw Error("bindings disposed");
    if (busy) throw Error("reentrant motion write");
  }
  function index(key: string) {
    const i = indices!.get(key);
    if (i === undefined) throw Error("unknown motion binding " + key);
    return i;
  }
  function bind(
    key: string,
    target: T,
    { write: policy = "always" }: BindingOptions = {},
  ) {
    ready();
    const i = index(key);
    if (policy !== "skipStatic" && policy !== "always")
      throw Error("invalid write policy");
    const ranges =
      policy === "skipStatic" ? (activity?.[i] ?? undefined) : undefined;
    const token = Symbol();
    busy = true;
    try {
      const write = connect(key, i, target);
      const slot: Slot = { write, token, ranges, cursor: 0, wake: 0 };
      if (disposed) return () => {};
      const previous = slots[i];
      // The first write may itself invalidate, unbind or dispose this target.
      replace(i, slot);
      try {
        if (Number.isFinite(last)) {
          // A late writer may need a column nobody sampled while asleep.
          frame ??= sample(previousMs);
          if (ranges) schedule(slot, last, true);
          write(frame);
        }
      } catch (error) {
        if (slots[i] === slot) {
          replace(i, previous);
          dirty = true;
          if (previous) previous.wake = 0;
        }
        throw error;
      }
    } finally {
      busy = false;
    }
    return () => {
      if (slots[i]?.token === token) replace(i);
    };
  }
  function invalidate(key?: string) {
    if (disposed) return;
    dirty = true;
    if (key === undefined) {
      for (const slot of slots) if (slot) slot.wake = 0;
    } else {
      const slot = slots[index(key)];
      if (slot) slot.wake = 0;
    }
  }
  function seek(ms: number) {
    ready();
    busy = true;
    try {
      // Clips without any schedule also never need the second time mapping.
      const t = activity ? clipTime(duration, loop, ms) : ms;
      if (!Number.isFinite(t)) throw Error("finite time required");
      const reset =
        !(t >= last) ||
        ms < previousMs ||
        (loop && ms - previousMs >= duration);
      const scheduled =
        windows &&
        !always &&
        !dirty &&
        !reset &&
        Math.floor(t / WINDOW_MS) === Math.floor(last / WINDOW_MS);
      dirty = false;
      last = NaN;
      frame = undefined;
      let from = 0;
      if (scheduled) {
        const row = windows[Math.floor(t / WINDOW_MS)];
        let index = 0;
        for (let j = 0; j < row.length; j++) {
          const code = row.charCodeAt(j) - WINDOW_BASE;
          index += code >> 1;
          const slot = slots[index];
          if (!slot) continue;
          // Bit zero means the whole window is active.
          if (!(code & 1) && slot.ranges) {
            if (t < slot.wake) continue;
            schedule(slot, t, false);
          }
          const write = slot.write;
          frame ??= sample(ms);
          write(frame);
          // A writer can invalidate a later, omitted layer. Resume just
          // after this writer, keeping one sample and the original order.
          if (dirty) {
            from = index + 1;
            break;
          }
        }
        if (!dirty) {
          last = t;
          previousMs = ms;
          return;
        }
      }
      // Defer the shared sample until the first writer actually needs it.
      for (let i = from; i < slots.length; i++) {
        const slot = slots[i];
        if (!slot) continue;
        if (slot.ranges) {
          if (!reset && t < slot.wake) continue;
          schedule(slot, t, reset);
        }
        const write = slot.write;
        frame ??= sample(ms);
        write(frame);
      }
      last = t;
      previousMs = ms;
    } finally {
      busy = false;
    }
  }
  function unbind(key: string) {
    if (!disposed) replace(index(key));
  }
  function dispose() {
    disposed = true;
    slots.fill(undefined);
    frame = undefined;
  }
  return { bind, unbind, seek, invalidate, dispose };
}

/** Map absolute time onto an intro followed by a half-open repeating range.
 * The caller owns scheduling, event delivery and any final stop. */
export function createLoopClock(
  clip: RuntimeClip,
  from: string | number,
  to: string | number = clip[1],
) {
  const { markers, durationMs } = clipInfo(clip);
  function resolve(key: string | number) {
    if (typeof key === "number") return key;
    const value = Object.prototype.hasOwnProperty.call(markers, key)
      ? markers[key]
      : undefined;
    if (typeof value !== "number") throw Error("unknown loop marker " + key);
    return value;
  }
  const start = resolve(from),
    end = resolve(to);
  if (!(start >= 0 && start < end && end <= durationMs))
    throw Error("invalid loop range");
  return (elapsedMs: number) => {
    if (!Number.isFinite(elapsedMs)) throw Error("finite time required");
    if (elapsedMs < end) return Math.max(0, elapsedMs);
    const time = start + ((elapsedMs - end) % (end - start));
    return time < end ? time : start;
  };
}
