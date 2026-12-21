import type { mountCart } from "./cart.ts";
import type { RuntimeClip } from "@motionc/runtime";
import { bindSampler, clipInfo } from "@motionc/runtime";

// Each mount owns a clock. Replaying the effect never adds another item.
export function attachMotion(
  cart: ReturnType<typeof mountCart>,
  clip: RuntimeClip,
  onTime: (ms: number) => void = () => {},
) {
  const { root, bagIcon, quantity, notice } = cart;
  const { durationMs: duration } = clipInfo(clip);
  const original = (
    [
      [bagIcon.style, "rotate"],
      [bagIcon.style, "scale"],
      [quantity.style, "scale"],
      [notice.style, "translate"],
      [notice.style, "opacity"],
    ] as const
  ).map(([style, key]) => [style, key, style[key]] as const);
  const draw = bindSampler(clip, {
    bagIcon(v) {
      bagIcon.style.rotate = v.rotation + "deg";
      bagIcon.style.scale = v.scaleX + " " + v.scaleY;
    },
    quantity(v) {
      quantity.style.scale = v.scaleX + " " + v.scaleY;
    },
    notice(v) {
      notice.style.translate = "0 " + v.y + "px";
      notice.style.opacity = String(v.opacity);
    },
  });
  let frame = 0;
  function seek(ms: number) {
    cancelAnimationFrame(frame);
    draw(ms);
    onTime(ms);
  }
  function play() {
    cancelAnimationFrame(frame);
    const start = performance.now();
    function tick(now: number) {
      const time = Math.max(0, Math.min(duration, now - start));
      draw(time);
      onTime(time);
      if (time < duration) frame = requestAnimationFrame(tick);
    }
    tick(start);
  }
  function added() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) seek(duration);
    else play();
  }
  root.addEventListener("added", added);
  return {
    play,
    seek,
    duration,
    destroy() {
      cancelAnimationFrame(frame);
      root.removeEventListener("added", added);
      for (const [style, key, value] of original) style[key] = value;
    },
  };
}
