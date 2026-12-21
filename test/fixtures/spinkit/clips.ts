import type { IR } from "@motionc/compiler";
import type { Curve } from "@motionc/runtime";
// Timing adapted from SpinKit, Copyright (c) 2020 Tobias Ahlin (MIT).
// See LICENSE and README.md in this directory. Values are in milliseconds.
export function clipFor(name: string): IR {
  const tracks: IR["tracks"] = [],
    layers: IR["layers"] = [];
  function add(
    binding: string,
    channels: Record<string, IR["tracks"][number]>,
  ) {
    const refs: Record<string, number> = {};
    for (const [prop, keys] of Object.entries(channels)) {
      refs[prop] = tracks.push(keys) - 1;
    }
    layers.push({ id: binding, binding, channels: refs });
  }
  let duration = 1200;
  const keys = (
    pairs: number[][],
    easing: Curve = "ease-in-out",
  ): IR["tracks"][number] => pairs.map(([t, v]) => [t, v, easing]);
  switch (name) {
    case "wave":
      for (let i = 0; i < 5; i++) {
        // Shift the cycle by 400 ms so every bar starts on a hold.
        const d = (4 - i) * 100;
        add("bar-" + i, {
          scaleY: keys([
            ...(d ? [[0, 0.4]] : []),
            [d, 0.4],
            [d + 240, 1],
            [d + 480, 0.4],
            [duration, 0.4],
          ]),
        });
      }
      break;
    case "grid":
      duration = 1300;
      for (const [i, phase] of [2, 3, 4, 1, 2, 3, 0, 1, 2].entries()) {
        // Reduce the stagger to keep the last return inside one clip.
        const d = phase * 95;
        const scale = keys([
          ...(d ? [[0, 1]] : []),
          [d, 1],
          [d + 455, 0],
          [d + 910, 1],
          [duration, 1],
        ]);
        add("tile-" + i, { scaleX: scale, scaleY: scale });
      }
      break;
    case "pulse": {
      const curve: Curve = [0.455, 0.03, 0.515, 0.955];
      const scale = keys(
        [
          [0, 0],
          [duration, 1],
        ],
        curve,
      );
      add("disc", {
        scaleX: scale,
        scaleY: scale,
        opacity: keys(
          [
            [0, 1],
            [duration, 0],
          ],
          curve,
        ),
      });
      break;
    }
    default:
      throw Error("unknown example");
  }
  return {
    version: 1,
    duration,
    loop: true,
    boundary: "hold",
    events: [],
    layers,
    tracks,
  };
}
