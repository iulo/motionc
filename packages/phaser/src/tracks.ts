import { prepareBezier12 } from "@motionc/runtime";

export type TrackEase =
  | "in"
  | "out"
  | "inOut"
  | "hold"
  | readonly [number, number, number, number];
export type NumericTrack = readonly (readonly [
  time: number,
  value: number,
  outgoing?: TrackEase,
])[];
export type TransformTracks = Partial<
  Record<
    "x" | "y" | "scale" | "scaleX" | "scaleY" | "rotation" | "alpha",
    NumericTrack
  >
>;

const easing = {
  in: /* @__PURE__ */ prepareBezier12(0.42, 0, 1, 1),
  out: /* @__PURE__ */ prepareBezier12(0, 0, 0.58, 1),
  inOut: /* @__PURE__ */ prepareBezier12(0.42, 0, 0.58, 1),
};

function component(t: number, a: number, b: number) {
  const k = 1 - t;
  return 3 * k * k * t * a + 3 * k * t * t * b + t * t * t;
}

/** Match twelve midpoint bisections without allocating a table per custom curve. */
export function trackEase(p: number, e?: TrackEase) {
  if (!e || p <= 0 || p >= 1) return p;
  if (e === "hold") return 0;
  if (typeof e === "string") return easing[e](p);
  let a = 0,
    b = 1;
  for (let i = 0; i < 12; i++) {
    const t = (a + b) / 2;
    if (component(t, e[0], e[2]) < p) a = t;
    else b = t;
  }
  return component((a + b) / 2, e[1], e[3]);
}

/** Sorted keys, with the last key at a repeated timestamp winning on a seek. */
export function sampleTrack(
  keys: NumericTrack | undefined,
  time: number,
  fallback = 0,
) {
  if (!keys?.length) return fallback;
  let right = keys.length - 1;
  if (time < keys[0][0]) return keys[0][1];
  if (!(time < keys[right][0])) return keys[right][1];
  let left = 1;
  while (left < right) {
    const index = (left + right) >>> 1;
    if (keys[index][0] <= time) left = index + 1;
    else right = index;
  }
  const from = keys[right - 1],
    to = keys[right];
  if (time === from[0] || from[1] === to[1]) return from[1];
  return (
    from[1] +
    (to[1] - from[1]) * trackEase((time - from[0]) / (to[0] - from[0]), from[2])
  );
}

interface PoseTarget {
  setPosition(x: number, y: number): unknown;
  setAlpha(a: number): unknown;
  setRotation(radians: number): unknown;
  setScale(x: number, y: number): unknown;
}
interface Visibility {
  visible: boolean;
  setVisible(on: boolean): unknown;
}

/** Apply a host-composed pose without a temporary transform object. */
export function applyPose(
  target: PoseTarget,
  x: number,
  y: number,
  sx: number,
  sy: number,
  rotation: number,
  alpha: number,
) {
  target.setPosition(x, y);
  target.setScale(sx, sy);
  target.setRotation(rotation);
  target.setAlpha(Math.max(0, Math.min(1, alpha)));
}

/** Translation is relative to the supplied position. A zero unit skips it. */
export function applyTracks(
  target: PoseTarget & Visibility,
  tracks: TransformTracks,
  time: number,
  x: number,
  y: number,
  unit = 1,
  opacity = 1,
  baseScale?: readonly [number, number],
) {
  const alpha = sampleTrack(tracks.alpha, time, 1) * opacity;
  if (target.visible !== alpha > 0) target.setVisible(alpha > 0);
  if (alpha <= 0) return;
  const scale = sampleTrack(tracks.scale, time, 1);
  if (unit !== 0) {
    x += unit * sampleTrack(tracks.x, time);
    y += unit * sampleTrack(tracks.y, time);
  }
  applyPose(
    target,
    x,
    y,
    sampleTrack(tracks.scaleX, time, scale) * (baseScale?.[0] ?? 1),
    sampleTrack(tracks.scaleY, time, scale) * (baseScale?.[1] ?? 1),
    sampleTrack(tracks.rotation, time),
    alpha,
  );
}

interface ImageTarget
  extends Omit<PoseTarget, "setScale">,
    Pick<Visibility, "setVisible"> {
  x: number;
  y: number;
  width: number;
  height: number;
  displayWidth: number;
  displayHeight: number;
  setDisplaySize(width: number, height: number): unknown;
  setCrop(x: number, y: number, width: number, height: number): unknown;
}
export interface ImageTrackOptions {
  unit?: number;
  baseAngle?: number;
  /** Axis-aligned reveal in parent coordinates, evaluated before rotation. */
  clip?: { x: number; y: number; width: number; height: number };
}

/** Keep a top-left origin and rotate around the translated display center. */
export function bindImageTracks(
  image: ImageTarget,
  tracks: TransformTracks,
  { unit = 1, baseAngle = 0, clip }: ImageTrackOptions = {},
) {
  const { x, y, displayWidth: width, displayHeight: height } = image;
  return (time: number | undefined, restAlpha = 0) => {
    const rest = time === undefined;
    const alpha = rest ? restAlpha : sampleTrack(tracks.alpha, time, 1);
    image.setVisible(alpha > 0);
    if (alpha <= 0) return;
    const size = rest ? 1 : sampleTrack(tracks.scale, time, 1);
    const w = rest ? width : width * sampleTrack(tracks.scaleX, time, size);
    const h = rest ? height : height * sampleTrack(tracks.scaleY, time, size);
    const angle = rest
      ? baseAngle
      : baseAngle + sampleTrack(tracks.rotation, time);
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const left =
      x +
      (rest ? 0 : unit * sampleTrack(tracks.x, time)) +
      (width - w * c + h * s) / 2;
    const top =
      y +
      (rest ? 0 : unit * sampleTrack(tracks.y, time)) +
      (height - w * s - h * c) / 2;
    image.setAlpha(Math.max(0, Math.min(1, alpha)));
    image.setPosition(left, top);
    image.setDisplaySize(w, h);
    image.setRotation(angle);
    if (!clip) return;
    const u = Math.max(0, clip.x - left),
      v = Math.max(0, clip.y - top);
    const cw = Math.min(left + w, clip.x + clip.width) - Math.max(left, clip.x);
    const ch = Math.min(top + h, clip.y + clip.height) - Math.max(top, clip.y);
    if (cw <= 0 || ch <= 0) {
      image.setVisible(false);
      return;
    }
    image.setCrop(
      (u * image.width) / w,
      (v * image.height) / h,
      (cw * image.width) / w,
      (ch * image.height) / h,
    );
  };
}
