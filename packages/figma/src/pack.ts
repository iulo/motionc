import {
  bindTimeline,
  type RuntimeOptions,
  packTimeline,
  verifyTimelinePack,
  parseIR,
} from "@motionc/compiler";
import { readFigma } from "./figma.js";
import { importDevMode } from "./dev-mode.js";

export type Format = "figma" | "figma-dev" | "ir";
function read(input: unknown, format: Format) {
  switch (format) {
    case "figma":
      return {
        ...readFigma(input),
        diagnostics: [
          "First key held before track start. Base values, layout and pivots excluded.",
        ],
      };
    case "figma-dev":
      return { ...importDevMode(input), source: { format } };
    case "ir":
      return {
        ir: parseIR(input),
        labels: new Map<string, { name: string }>(),
        source: { format },
        diagnostics: [],
      };
    default:
      throw Error("unknown format");
  }
}

export function pack(input: unknown, format: Format) {
  return packTimeline<ReturnType<typeof read>["source"]>(read(input, format));
}

export function verifyPack(
  input: unknown,
  format: Format,
  files: { tracks: unknown; summary: unknown },
) {
  return verifyTimelinePack(read(input, format), files);
}

export function bindUI(
  input: unknown,
  format: Format,
  manifest: unknown,
  options?: RuntimeOptions,
) {
  return bindTimeline(read(input, format), manifest, options);
}
