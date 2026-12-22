import { importFigma, importDevMode } from "@motionc/figma";
import { parseIR, buildRuntime, importCSS } from "@motionc/compiler";
import type { Precision } from "@motionc/runtime";

export function compile({
  text,
  precision,
  cssMs,
}: {
  text: string;
  precision: Precision;
  cssMs?: number;
}) {
  const input = cssMs === undefined ? JSON.parse(text) : null;
  const dev = input?.timelineCohorts ? importDevMode(input) : null;
  const ir =
    cssMs !== undefined
      ? importCSS(text, cssMs)
      : dev
        ? dev.ir
        : input?.snapshot !== undefined
          ? importFigma(input)
          : parseIR(input);
  if (
    ir.layers.length > 256 ||
    ir.tracks.reduce((n, t) => n + t.length, 0) > 30000
  )
    throw Error("Preview limit: 256 layers / 30,000 keys");
  const clip = buildRuntime(ir, { precision });
  return { ir, clip, diagnostics: dev?.diagnostics ?? [] };
}
self.onmessage = (event: MessageEvent) => {
  try {
    self.postMessage(compile(event.data));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    self.postMessage({ error: message.slice(0, 320) });
  }
};
