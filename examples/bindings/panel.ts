import type { RuntimeClip } from "@motionc/runtime";
type Icon = { sx: number; sy: number; rotation: number };
type Badge = { sx: number; sy: number; text: string };
type Toast = { dy: number; alpha: number };
type Panel = {
  now(): number;
  bagIcon?: Icon;
  itemCount?: Badge;
  confirmation?: Toast;
  on(event: "tick" | "add", listener: (time: number) => void): void;
  off(event: "tick" | "add", listener: (time: number) => void): void;
};
// Scene graph example. The panel supplies an event clock and existing handles.
// The icon rotates clockwise in radians. dy is a local offset in pixels.
import { bindSampler, clipInfo } from "@motionc/runtime";

export function mountPanel(
  panel: Panel,
  clip: RuntimeClip,
  { reducedMotion = false } = {},
) {
  const cartGlyph = panel.bagIcon,
    badge = panel.itemCount,
    toast = panel.confirmation;
  if (!badge) throw new Error("Missing panel.itemCount");

  let total = 0;
  const motion = reducedMotion
    ? null
    : mountMotion(panel, clip, cartGlyph, badge, toast);
  const onAdd = () => {
    badge.text = String(++total);
    motion?.play();
  };
  panel.on("add", onAdd);
  return () => {
    panel.off("add", onAdd);
    motion?.dispose();
  };
}

function mountMotion(
  panel: Panel,
  clip: RuntimeClip,
  icon: Icon | undefined,
  badge: Badge,
  toast: Toast | undefined,
) {
  const { durationMs, loop } = clipInfo(clip);
  if (loop) throw Error("Expected a one-shot add animation");
  if (!icon || !toast)
    throw new Error("Add motion requires panel.bagIcon and panel.confirmation");

  const iconBase = { rotation: icon.rotation, sx: icon.sx, sy: icon.sy };
  const badgeBase = { sx: badge.sx, sy: badge.sy };
  const toastBase = { dy: toast.dy, alpha: toast.alpha };
  // A hidden confirmation starts at zero, otherwise preserve its opacity cap.
  const peakAlpha = toastBase.alpha || 1;
  const sample = bindSampler(clip, {
    bagIcon(v) {
      icon.rotation = (iconBase.rotation ?? 0) + (v.rotation! * Math.PI) / 180;
      icon.sx = (iconBase.sx ?? 1) * v.scaleX!;
      icon.sy = (iconBase.sy ?? 1) * v.scaleY!;
    },
    itemCount(v) {
      badge.sx = (badgeBase.sx ?? 1) * v.scaleX!;
      badge.sy = (badgeBase.sy ?? 1) * v.scaleY!;
    },
    confirmation(v) {
      toast.dy = (toastBase.dy ?? 0) + v.y!;
      toast.alpha = peakAlpha * v.opacity!;
    },
  });

  let start: number;
  function tick(now: number) {
    const elapsed = now - start;
    sample(Math.min(elapsed, durationMs));
    if (elapsed >= durationMs) panel.off("tick", tick);
  }

  sample(0);
  return {
    play() {
      panel.off("tick", tick);
      start = panel.now();
      sample(0);
      panel.on("tick", tick);
    },
    dispose() {
      panel.off("tick", tick);
      Object.assign(icon, iconBase);
      Object.assign(badge, badgeBase);
      Object.assign(toast, toastBase);
    },
  };
}
