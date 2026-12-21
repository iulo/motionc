import type { IR } from "@motionc/compiler";
import type { RuntimeClip } from "@motionc/runtime";
import { importFigma } from "@motionc/figma";
import { importCSS, parseIR } from "@motionc/compiler";

export interface LabCase {
  id: string;
  name: string;
  kind: string;
  group: "Figma" | "Primer" | "Material";
  ir: IR;
  input?: unknown;
}
export interface CompiledCase extends LabCase {
  runtime: RuntimeClip;
  sizes: [number, number][];
}

// Expected tracks for the explicit parameters in figma.js. No native export.
function board(): LabCase {
  const nodes = [];
  for (let row = 0; row < 3; row++) {
    for (const [style, prop, from, to] of [
      ["Position", "TRANSLATION_X", -32, 0],
      ["Scale", "SCALE_XY", 0.4, 1],
      ["Rotation", "ROTATION", -90, 0],
      ["Opacity", "OPACITY", 0, 1],
    ] as const) {
      const id = style + "-" + row;
      const value = (x: number) =>
        prop === "SCALE_XY"
          ? { type: "VECTOR", value: { x, y: x } }
          : { type: "FLOAT", value: x };
      const keyframes = [from, to].map((n, i) => ({
        id: id + "-" + i,
        timelinePosition: row * 0.25 + i * 0.5,
        value: value(n),
        easing: { type: "LINEAR" },
      }));
      nodes.push({
        id,
        name: id,
        parentId: null,
        animations: {
          [prop]: {
            timelineDuration: 1,
            baseValue: value(to),
            tracks: [{ id, keyframeOperation: "SET", keyframes }],
          },
        },
      });
    }
  }
  const input = {
    snapshot: 2,
    duration: 1,
    loop: false,
    rotation: "clockwise",
    easingAt: "end",
    beforeFirst: "hold",
    nodes,
  };
  return {
    id: "board",
    group: "Figma",
    name: "Preset cascade",
    kind: "Preset model · Web Animations",
    input,
    ir: importFigma(input),
  };
}

// Compiler input only. The browser uses the independent primer.css fixture.
// motionc's single-keyframes profile expects timing on each outgoing key.
function primer(
  id: string,
  name: string,
  duration: number,
  curve: string,
  steps: [number, number, number?][],
): LabCase {
  const css =
    "@keyframes " +
    id +
    " {" +
    steps
      .map(
        ([at, opacity, scale]) =>
          at +
          "% { opacity:" +
          opacity +
          ";" +
          (scale === undefined ? "" : "transform:scale(" + scale + ");") +
          "}",
      )
      .join("") +
    "}";
  const normalized = css
    .replace(/opacity:/g, "animation-timing-function:" + curve + ";opacity:")
    .replaceAll(
      "transform:scale(",
      "transform:translate(0px,0px) rotate(0deg) scale(",
    );
  return {
    id,
    name,
    group: "Primer",
    kind: "GitHub Primer · CSS",
    ir: importCSS(normalized, duration, id === "pulse"),
  };
}

// Material transition providers consume already-eased progress. Use an
// explicit linear clock, independent of the Android theme.
function material(
  id: string,
  name: string,
  exitScale: number,
  entryScale: number,
): LabCase {
  const tracks: IR["tracks"] = [],
    layers = [];
  for (const [binding, alpha, scale] of [
    ["out", [1, 0, 0], [1, exitScale]],
    ["in", [0, 0, 1], [entryScale, 1]],
  ] as const) {
    const channels: IR["layers"][number]["channels"] = {
      opacity:
        tracks.push(alpha.map((n, i) => [[0, 140, 400][i], n, "linear"])) - 1,
    };
    if (scale[0] !== scale[1])
      channels.scaleX = channels.scaleY =
        tracks.push([
          [0, scale[0], "linear"],
          [400, scale[1], "linear"],
        ]) - 1;
    layers.push({ id: binding, binding, channels });
  }
  return {
    id,
    name,
    group: "Material",
    kind: "Google Material · Web adaptation",
    ir: parseIR({
      version: 1,
      duration: 400,
      loop: false,
      boundary: "hold",
      events: [],
      layers,
      tracks,
    }),
  };
}
export const cases = [
  board(),
  primer("pulse", "Pulse", 2000, "linear", [
    [0, 0.3],
    [10, 1],
    [100, 0.3],
  ]),
  primer("fade-in", "Fade in", 1000, "ease-in-out", [
    [0, 0],
    [100, 1],
  ]),
  primer("fade-out", "Fade out", 1000, "ease-out", [
    [0, 1],
    [100, 0],
  ]),
  primer("scale-in", "Scale in", 150, "cubic-bezier(0.2,0,0.13,1.5)", [
    [0, 0, 0.5],
    [100, 1, 1],
  ]),
  material("through", "Fade through", 1, 0.92),
  material("forward", "Shared axis Z · forward", 1.1, 0.8),
  material("back", "Shared axis Z · back", 0.8, 1.1),
];
