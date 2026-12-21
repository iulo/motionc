// Pass a Map of binding IDs to Phaser sprites. Use elapsed milliseconds.
import { sample } from "@motionc/core";
export function applyPose(ir, elapsed, sprites) {
  for (const { binding, values } of sample(ir, elapsed)) {
    const sprite = sprites.get(binding);
    if (!sprite) throw Error("Missing sprite " + binding);
    for (const key of ["x", "y", "scaleX", "scaleY"])
      if (values[key] !== undefined) sprite[key] = values[key];
    if (values.rotation !== undefined) sprite.angle = values.rotation;
    if (values.opacity !== undefined)
      sprite.alpha = Math.max(0, Math.min(1, values.opacity));
    if (values.frame !== undefined) sprite.setFrame(values.frame);
  }
}
