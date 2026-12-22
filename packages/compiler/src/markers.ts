import { markerCollector } from "./marker-collector.js";
import type { NumericTrack } from "@motionc/runtime/phaser";

type Key = NumericTrack[number];
type MarkedKey<M extends string> = {
  readonly mark: M;
  readonly key: Key;
  readonly take?: "time" | "value";
};

type Frames<M extends string> = readonly (Key | MarkedKey<NoInfer<M>>)[];

/** Validate all channels in a group together, before any object spread. */
export function markedTracks<const C extends string, const M extends string>(
  channels: Record<C, Frames<M>>,
  required: readonly M[],
): Record<C, NumericTrack> & Record<M, number> {
  const names = Object.keys(channels) as C[];
  if (!names.length) throw Error("empty channel group");
  const collector = markerCollector(required, names);
  const rows = names.map((channel) => {
    const frames = channels[channel];
    let previous = 0;
    const keys = frames.map((frame) => {
      const key = "mark" in frame ? frame.key : frame;
      if (
        !Array.isArray(key) ||
        (key.length !== 2 && key.length !== 3) ||
        !Number.isFinite(key[0]) ||
        key[0] < previous ||
        !Number.isFinite(key[1])
      )
        throw Error("invalid key in " + channel);
      previous = key[0];
      if ("mark" in frame) collector.add(frame);
      return key;
    });
    if (!keys.length) throw Error("empty track: " + channel);
    return [channel, keys] as const;
  });
  return { ...Object.fromEntries(rows), ...collector.finish() } as Record<
    C,
    NumericTrack
  > &
    Record<M, number>;
}
