import { bindSampler, type RuntimeClip } from "@motionc/runtime";
import { bindPhaser, type PhaserTarget } from "@motionc/runtime/phaser";

// A structural target exercises the real adapter without shipping Phaser.
export function preview(
  clip: RuntimeClip,
  element: HTMLElement,
  info: HTMLElement,
) {
  const targets: Record<string, PhaserTarget> = Object.create(null);
  for (const [id] of clip[3])
    targets[id] = {
      x: 0,
      y: 0,
      angle: 0,
      scaleX: 1,
      scaleY: 1,
      alpha: 1,
      setFrame(n) {
        this.frame = n;
      },
    };
  const phaser = bindPhaser(clip, targets);
  const first = clip[3][0][0];
  const dom = bindSampler(
    clip,
    Object.fromEntries(
      clip[3].map(([id]) => [
        id,
        ({
          x = 0,
          y = 0,
          scaleX = 1,
          scaleY = 1,
          rotation = 0,
          opacity = 1,
        }) => {
          if (id !== first) return;
          element.style.transform = `translate(${x}px,${y}px) rotate(${rotation}deg) scale(${scaleX},${scaleY})`;
          element.style.opacity = String(opacity);
        },
      ]),
    ),
  );
  return (ms: number, mode: string) => {
    if (mode === "DOM") {
      dom(ms);
      info.textContent = first + " · " + element.style.transform;
    } else {
      phaser(ms);
      const t = targets[first];
      element.style.transform = `translate(${t.x}px,${t.y}px) rotate(${t.angle}deg) scale(${t.scaleX},${t.scaleY})`;
      element.style.opacity = String(t.alpha);
      info.textContent =
        first +
        " · " +
        JSON.stringify(t, (_, v) =>
          typeof v === "number" ? Number(v.toFixed(3)) : v,
        );
    }
  };
}
