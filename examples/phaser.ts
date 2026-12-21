import { sample } from "@motionc/compiler";

type Sprite = Partial<import("@motionc/runtime/phaser").PhaserTarget>;
// Pass a Map of binding IDs to Phaser sprites. Use elapsed milliseconds.
export function applyPose(
  ir: Parameters<typeof sample>[0],
  elapsed: number,
  sprites: ReadonlyMap<string, Sprite>,
) {
  for (const { binding, values } of sample(ir, elapsed)) {
    const sprite = sprites.get(binding);
    if (!sprite) throw Error("Missing sprite " + binding);
    for (const key of ["x", "y", "scaleX", "scaleY"] as const)
      if (values[key] !== undefined) sprite[key] = values[key];
    if (values.rotation !== undefined) sprite.angle = values.rotation;
    if (values.opacity !== undefined)
      sprite.alpha = Math.max(0, Math.min(1, values.opacity));
    if (values.frame !== undefined) {
      if (!sprite.setFrame) throw Error("Sprite needs setFrame");
      sprite.setFrame(values.frame);
    }
  }
}
