import {
  clipInfo,
  createColumnSampler,
  type RuntimeClip,
  type RuntimeLayer,
} from "@motionc/runtime";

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
export type PhaserOptions = {
  /** Numeric frame index to atlas name, keyed by motion binding. */
  frames?: Readonly<Record<string, readonly Frame[]>>;
};

type Write = (columns: Float64Array) => void;
const alpha = (v: number) => Math.max(0, Math.min(1, v));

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
    options.frames && Object.hasOwn(options.frames, key)
      ? options.frames[key]
      : undefined;
  for (const id of clip[5][clip[3][index][1]]) {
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

/** Bind once, then supply absolute elapsed milliseconds from your own clock. */
export function bindPhaser(
  clip: RuntimeClip,
  targets: PhaserTargets,
  options: PhaserOptions = {},
) {
  const sample = createColumnSampler(clip);
  const writes = clip[2].map((row) => {
    const key = row[0];
    if (!Object.hasOwn(targets, key) || !targets[key])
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
  for (const o of new Set(clip[2].map(([key]) => targets[key]))) {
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
