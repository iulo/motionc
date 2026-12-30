import { bindingSet } from "./bindings.js";
import {
  clipInfo,
  decodeClip,
  createColumnSampler,
  type RuntimeClip,
  type RuntimeLayer,
} from "./index.js";

type Frame = string | number;
type Dispose = () => void;
type Events = {
  on(event: string, fn: (...args: any[]) => void): unknown;
  off(event: string, fn: (...args: any[]) => void): unknown;
};

// Structural types keep Phaser in the host application's dependency graph.
export type PhaserTarget = {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  angle: number;
  alpha: number;
  frame?: unknown;
  texture?: { get(name: Frame): unknown; has?(name: Frame): boolean };
  setFrame?(name: Frame): unknown;
} & Partial<Events>;

export type PhaserTargets = Readonly<Record<string, PhaserTarget>>;
export type RelativeTransform = {
  /** Local pixel offset from the object's origin before scale and rotation. */
  pivot?: readonly [number, number];
  /** Multiplier for x/y offsets in parent coordinates. */
  unit?: number;
  /** Use scaleX as a reveal fraction of this source rectangle. */
  crop?: readonly [number, number, number, number];
};

export type PhaserOptions = {
  transforms?: Readonly<Record<string, TransformWriter>>;
  /** Numeric frame index to atlas name, keyed by motion binding. */
  frames?: Readonly<Record<string, readonly Frame[]>>;
};

type Write = (columns: Float64Array) => void;
const alpha = (v: number) => Math.max(0, Math.min(1, v));

type TransformWriter = (
  target: PhaserTarget,
  channels: {
    key: string;
    x: number;
    y: number;
    sx: number;
    sy: number;
    angle: number;
    opacity: number;
    setFrame?: Write;
  },
) => Write;

/** Capture the base transform at bind time. No allocation on seek. */
export function relativeTransform(
  options: RelativeTransform = {},
): TransformWriter {
  return (o, { key, x, y, sx, sy, angle, opacity, setFrame }) => {
    const { unit = 1, pivot = [0, 0], crop } = options;
    const [px, py] = pivot;
    const image = o as PhaserTarget & {
      setCrop?(x: number, y: number, width: number, height: number): unknown;
    };
    if (![px, py, unit].every(Number.isFinite))
      throw Error("invalid relative transform for " + key);
    if (
      crop &&
      (sx < 0 ||
        typeof image.setCrop !== "function" ||
        !crop.every(Number.isFinite) ||
        crop[2] <= 0 ||
        crop[3] <= 0)
    )
      throw Error("invalid crop binding for " + key);
    const { x: x0, y: y0, scaleX, scaleY, angle: degrees } = o;
    const radians = Math.PI / 180;
    const cos = Math.cos(degrees * radians),
      sin = Math.sin(degrees * radians);
    const pivotX = px * scaleX * cos - py * scaleY * sin;
    const pivotY = px * scaleX * sin + py * scaleY * cos;
    const anchored =
      (px !== 0 || py !== 0) && (angle >= 0 || (sx >= 0 && !crop) || sy >= 0);
    return (v) => {
      const a = degrees + (angle < 0 ? 0 : v[angle]);
      const w = sx < 0 || crop ? scaleX : scaleX * v[sx];
      const h = sy < 0 ? scaleY : scaleY * v[sy];
      const dx = x < 0 ? 0 : unit * v[x];
      const dy = y < 0 ? 0 : unit * v[y];
      if (anchored) {
        const c = Math.cos(a * radians),
          s = Math.sin(a * radians);
        o.x = x0 + dx + (pivotX - (px * w * c - py * h * s));
        o.y = y0 + dy + (pivotY - (px * w * s + py * h * c));
      } else {
        if (x >= 0) o.x = x0 + dx;
        if (y >= 0) o.y = y0 + dy;
      }
      if (sx >= 0 && !crop) o.scaleX = w;
      if (sy >= 0) o.scaleY = h;
      if (angle >= 0) o.angle = a;
      if (opacity >= 0) o.alpha = alpha(v[opacity]);
      setFrame?.(v);
      if (crop)
        image.setCrop!(crop[0], crop[1], crop[2] * alpha(v[sx]), crop[3]);
    };
  };
}

function frameWriter(
  clip: RuntimeClip,
  key: string,
  target: PhaserTarget,
  index: number,
  options: PhaserOptions,
): Write {
  if (typeof target.setFrame !== "function")
    throw Error("missing setFrame for " + key);
  const names =
    options.frames && Object.prototype.hasOwnProperty.call(options.frames, key)
      ? options.frames[key]
      : undefined;
  for (const id of decodeClip(clip)[6][clip[4][index][1]]) {
    const name = names ? names[id] : id;
    if (
      (typeof name !== "string" && typeof name !== "number") ||
      target.texture?.has?.(name) === false
    )
      throw Error("missing frame " + id + " for " + key);
  }
  return (v) => {
    const name = names ? names[v[index]] : v[index];
    // Compare real frame identity so an external frame change is repaired.
    if (!target.frame || target.frame !== target.texture?.get(name))
      target.setFrame!(name);
  };
}

function writer(
  clip: RuntimeClip,
  row: RuntimeLayer,
  o: PhaserTarget,
  options: PhaserOptions,
): Write {
  const [key, mask] = row;
  // Only set bits have track references. A trailing source ID is never a track.
  let j = 2;
  const next = (bit: number) => (mask & bit ? (row[j++] as number) : -1);
  const x = next(1),
    y = next(2),
    sx = next(4),
    sy = next(8),
    angle = next(16),
    opacity = next(32),
    frame = next(64);
  const setFrame =
    frame < 0 ? undefined : frameWriter(clip, key, o, frame, options);
  if (
    options.transforms &&
    Object.prototype.hasOwnProperty.call(options.transforms, key)
  )
    return options.transforms[key](o, {
      key,
      x,
      y,
      sx,
      sy,
      angle,
      opacity,
      setFrame,
    });
  switch (mask) {
    case 1:
      return (v) => {
        o.x = v[x];
      };
    case 2:
      return (v) => {
        o.y = v[y];
      };
    case 3:
      return (v) => {
        o.x = v[x];
        o.y = v[y];
      };
    case 12:
      return (v) => {
        o.scaleX = v[sx];
        o.scaleY = v[sy];
      };
    case 16:
      return (v) => {
        o.angle = v[angle];
      };
    case 32:
      return (v) => {
        o.alpha = alpha(v[opacity]);
      };
    case 35:
      return (v) => {
        o.x = v[x];
        o.y = v[y];
        o.alpha = alpha(v[opacity]);
      };
    case 63:
    case 127:
      return (v) => {
        o.x = v[x];
        o.y = v[y];
        o.scaleX = v[sx];
        o.scaleY = v[sy];
        o.angle = v[angle];
        o.alpha = alpha(v[opacity]);
        setFrame?.(v);
      };
    case 64:
      return setFrame!;
    default:
      return (v) => {
        if (x >= 0) o.x = v[x];
        if (y >= 0) o.y = v[y];
        if (sx >= 0) o.scaleX = v[sx];
        if (sy >= 0) o.scaleY = v[sy];
        if (angle >= 0) o.angle = v[angle];
        if (opacity >= 0) o.alpha = alpha(v[opacity]);
        setFrame?.(v);
      };
  }
}

/** Bind or replace individual targets without resetting the playhead. */
export function createPhaserBindings(
  clip: RuntimeClip,
  options: PhaserOptions = {},
) {
  return bindingSet(
    clip,
    createColumnSampler(clip),
    (key, i, target: PhaserTarget) => {
      if (!target) throw Error("missing Phaser target for " + key);
      return writer(clip, clip[3][i], target, options);
    },
  );
}

/** Bind once, then supply absolute elapsed milliseconds from your own clock. */
export function bindPhaser(
  clip: RuntimeClip,
  targets: PhaserTargets,
  options: PhaserOptions = {},
) {
  const sample = createColumnSampler(clip);
  const writes = clip[3].map((row) => {
    const key = row[0];
    if (!Object.prototype.hasOwnProperty.call(targets, key) || !targets[key])
      throw Error("missing Phaser target for " + key);
    return writer(clip, row, targets[key], options);
  });
  return (elapsedMs: number) => {
    const columns = sample(elapsedMs);
    for (let i = 0; i < writes.length; i++) writes[i](columns);
  };
}

export type PhaserPlayer = {
  pause(): void;
  resume(): void;
  seek(elapsedMs: number): void;
  destroy(): void;
};

/** Apply time zero immediately. One-shot clips detach after their final pose. */
export function play(
  scene: { events: Events },
  clip: RuntimeClip,
  targets: PhaserTargets,
  options?: PhaserOptions,
): PhaserPlayer {
  const apply = bindPhaser(clip, targets, options);
  const { durationMs, loop } = clipInfo(clip);
  let elapsed = 0,
    paused = false,
    stopped = false;
  const cleanup: Dispose[] = [];
  function destroy() {
    if (stopped) return;
    stopped = true;
    for (const remove of cleanup) remove();
    cleanup.length = 0;
  }
  function seek(ms: number) {
    if (stopped) return;
    elapsed = Math.max(0, ms);
    apply(elapsed);
    if (!loop && elapsed >= durationMs) destroy();
  }
  function update(_time: number, delta: number) {
    if (!paused) seek(elapsed + delta);
  }
  function watch(emitter: Events, event: string, fn: typeof update | Dispose) {
    emitter.on(event, fn);
    cleanup.push(() => emitter.off(event, fn));
  }
  watch(scene.events, "update", update);
  watch(scene.events, "shutdown", destroy);
  watch(scene.events, "destroy", destroy);
  for (const o of new Set(clip[3].map(([key]) => targets[key]))) {
    if (o.on && o.off) watch(o as Events, "destroy", destroy);
  }
  try {
    seek(0);
  } catch (error) {
    destroy();
    throw error;
  }
  return {
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
    seek,
    destroy,
  };
}

export * from "./tracks.js";
