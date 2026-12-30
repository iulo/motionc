import {
  unpackClips,
  type ClipCollection,
  type RuntimeClip,
} from "@motionc/runtime";
import { deflateSync, strToU8 } from "fflate";
import { compact, timeIndex } from "./lossless.js";
import { expandRuntime } from "./compile-runtime.js";

type Packed = Exclude<ClipCollection, RuntimeClip[]>;

function serialize(x: unknown) {
  return JSON.stringify(x, (_, v) => {
    if (typeof v === "number" && (!Number.isFinite(v) || Object.is(v, -0)))
      throw Error("clip number cannot round-trip through JSON");
    return v;
  });
}

/** Opt-in lossless transport. Preserve the original list unless both scores win. */
export function packClips(input: readonly RuntimeClip[]): ClipCollection {
  if (!Array.isArray(input)) throw Error("expected an array of runtime clips");
  const json = serialize(input);
  const original = strToU8(json);
  const clips: RuntimeClip[] = JSON.parse(json);
  for (const c of clips) expandRuntime(c);
  const plain = unpackClips(clips);
  const expected = serialize(plain);
  const { times, indexed } = timeIndex(plain);
  const scaled = plain.map((c) => c[6].map(compact));
  let best: ClipCollection = clips;
  let score = deflateSync(original, { level: 9 }).length;
  for (const mode of [1, 2, 3]) {
    const candidate: Packed = {
      format: "mc-pack",
      version: 1,
      ...(mode & 1 ? { times } : {}),
      clips: plain.map((c, i) => {
        const row: Packed["clips"][number] = [
          c[1],
          c[2],
          c[3],
          c[4],
          mode & 1 ? indexed[i] : c[5],
          mode & 2 ? scaled[i] : c[6],
          c[7],
          c[8],
        ];
        if (c[9]) row.push(c[9]);
        return row;
      }),
    };
    const data = strToU8(serialize(candidate));
    if (data.length >= original.length) continue;
    const n = deflateSync(data, { level: 9 }).length;
    if (n >= score) continue;
    score = n;
    best = candidate;
  }
  // Compare the final wire representation, including metadata and all indices.
  const parsed = JSON.parse(JSON.stringify(best));
  if (serialize(unpackClips(parsed)) !== expected)
    throw Error("collection round-trip failed");
  return parsed;
}
