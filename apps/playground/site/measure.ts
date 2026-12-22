import type { IR } from "@motionc/compiler";
import { sample } from "@motionc/compiler/sample";
import { createSampler, type RuntimeClip } from "@motionc/runtime";
import { renderer } from "./paint.ts";

export async function gzip(blob: Blob) {
  if (typeof CompressionStream === "undefined") return null;
  const stream = blob.stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}
const tick = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
export async function compare(
  ir: IR,
  clip: RuntimeClip,
  name: string,
  signal: AbortSignal,
  progress: (n: number, total: number) => void,
) {
  const contexts = [0, 1].map(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 400;
    return canvas.getContext("2d", { willReadFrequently: true })!;
  });
  const draw = renderer(ir, name),
    read = createSampler(clip);
  const steps = Math.min(120, Math.ceil(ir.duration * 0.06));
  let frames = 0,
    peak = 0,
    peakTime = 0,
    delta = 0;
  for (let i = 0; i <= steps; i++) {
    if (i % 6 === 0) {
      progress(i, steps + 1);
      await tick();
      if (signal.aborted) return;
    }
    const t = ir.duration * (i / steps);
    const [a, b] = [sample(ir, t), read(t)].map((pose, index) => {
      const c = contexts[index];
      draw(c, pose);
      return c.getImageData(0, 0, 480, 400).data;
    });
    let changed = 0;
    for (let j = 0; j < a.length; j += 4) {
      if (
        a[j] === b[j] &&
        a[j + 1] === b[j + 1] &&
        a[j + 2] === b[j + 2] &&
        a[j + 3] === b[j + 3]
      )
        continue;
      changed++;
      for (let k = j; k < j + 4; k++)
        delta = Math.max(delta, Math.abs(a[k] - b[k]));
    }
    if (changed) frames++;
    if (changed > peak) {
      peak = changed;
      peakTime = t;
    }
  }
  return { frames, total: steps + 1, peak, peakTime, delta };
}

export async function benchmark(
  ir: IR,
  clip: RuntimeClip,
  signal: AbortSignal,
) {
  const readers = [(t: number) => sample(ir, t), createSampler(clip)];
  const results: number[][] = [[], []];
  const n = Math.min(
    30000,
    Math.max(200, Math.floor(40000 / ir.layers.length)),
  );
  let checksum = 0;
  for (let pass = 0; pass < 9; pass++) {
    for (const k of pass % 2 ? [1, 0] : [0, 1]) {
      await tick();
      if (signal.aborted) return;
      const read = readers[k];
      const start = performance.now();
      for (let i = 0; i < n; i++) {
        const p = read(ir.duration * ((i % 240) / 240))[0].values;
        checksum +=
          p.x ??
          p.rotation ??
          p.scaleX ??
          p.y ??
          p.opacity ??
          p.scaleY ??
          p.frame ??
          0;
      }
      const elapsed = performance.now() - start;
      if (pass >= 2) results[k].push((elapsed * 1000) / n);
    }
  }
  if (!Number.isFinite(checksum)) throw Error("Invalid sample");
  return results.map((r) => r.sort((a, b) => a - b)[3]);
}
