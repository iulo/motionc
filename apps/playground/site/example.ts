export function snippet(
  target: string,
  file: string,
  layerCount: number,
  frame: boolean,
) {
  if (target === "AI Skills") return "npx @motionc/cli@latest skills install";
  const fetchClip =
    'const clip = await (await fetch("./' + file + '")).json();';
  if (target === "Phaser")
    return `// npm install @motionc/runtime
import { play } from "@motionc/runtime/phaser";

${fetchClip}
// Supply ${layerCount} existing Phaser objects in clip order.
export function start(scene, sprites) {
  const targets = Object.fromEntries(clip[2].map(([id], i) => [id, sprites[i]]));
  return play(scene, clip, targets);
}`;
  return `// npm install @motionc/runtime
import { bindSampler, clipInfo } from "@motionc/runtime";

${fetchClip}
// Supply ${layerCount} elements in clip order. Use wrappers for existing transforms.
export function start(elements) {
  const writers = Object.fromEntries(clip[2].map(([id], i) => {
    const el = elements[i];
    return [id, ({ x = 0, y = 0, rotation = 0, scaleX = 1, scaleY = 1, opacity${frame ? ", frame" : ""} }) => {
      el.style.transform = \`translate(\${x}px,\${y}px) rotate(\${rotation}deg) scale(\${scaleX},\${scaleY})\`;
      if (opacity != null) el.style.opacity = String(opacity);${frame ? "\n      if (frame != null) el.dataset.frame = String(frame); // Bind to your atlas." : ""}
    }];
  }));
  const apply = bindSampler(clip, writers);
  const { loop, durationMs } = clipInfo(clip);
  const startTime = performance.now();
  let id;
  function tick(now) {
    const ms = Math.max(0, now - startTime);
    apply(ms);
    if (loop || ms < durationMs) id = requestAnimationFrame(tick);
  }
  tick(startTime);
  return () => cancelAnimationFrame(id);
}`;
}
