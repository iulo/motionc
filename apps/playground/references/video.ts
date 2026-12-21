import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { PNG } from "pngjs";
import {
  buildRuntime,
  parseIR,
  expandRuntime,
  verifyExact,
} from "@motionc/compiler";
import { importDevMode } from "@motionc/figma";
import { cases } from "./cases.ts";
import assert from "node:assert/strict";

declare global {
  interface Window {
    render(t: number): void;
  }
}
// Optional comparison for one local 1x export of the preset board.
// Never infer provenance or a pass/fail verdict from a lossy recording.

const [, , video, payload] = process.argv;
if (!video) throw Error("Use node references/video.ts board.mp4 [motion.json]");
const board = cases.find((c) => c.id === "board")!;
let ir = board.ir;
if (payload) {
  const { ir: source, labels } = importDevMode(
    JSON.parse(readFileSync(payload, "utf8")),
  );
  const named = new Map(source.layers.map((l) => [labels.get(l.id)!.name, l]));
  assert.equal(source.duration, 1000);
  assert.equal(source.layers.length, 12);
  const layers = ir.layers.map(({ id }) => {
    const l = named.get(id);
    if (!l) throw Error("Missing motion layer: " + id);
    return { id, binding: id, channels: l.channels };
  });
  ir = parseIR({ ...source, layers });
}
const runtime = buildRuntime(ir, { precision: "exact" });
assert.ok(verifyExact(ir, expandRuntime(runtime)).ok);
const input = [
  "-v",
  "error",
  "-protocol_whitelist",
  "file",
  "-f",
  "mov",
  "-i",
  resolve(video),
];
const probe: {
  streams: { width: number; height: number; duration: string }[];
  frames: { best_effort_timestamp_time: string }[];
} = JSON.parse(
  execFileSync(
    "ffprobe",
    [
      ...input,
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height,duration:frame=best_effort_timestamp_time",
      "-of",
      "json",
    ],
    { encoding: "utf8" },
  ),
);
const [{ width, height, duration }] = probe.streams;
const times = probe.frames.map(
  (f) => Number(f.best_effort_timestamp_time) * 1000,
);
assert.ok(
  width === 320 && height === 192 && Math.abs(Number(duration) - 1) < 0.05,
  "Expected 320x192 and 1 second",
);
assert.ok(
  times.length >= 2 &&
    times.length <= 120 &&
    times[0] === 0 &&
    times.every((t, i) => t <= 1000 && (!i || t > times[i - 1])),
  "Invalid frame timestamps",
);
const stride = width * height * 3;
const pixels = execFileSync(
  "ffmpeg",
  [
    ...input,
    "-map",
    "0:v:0",
    "-fps_mode",
    "passthrough",
    "-pix_fmt",
    "rgb24",
    "-f",
    "rawvideo",
    "pipe:1",
  ],
  { maxBuffer: stride * 121 },
);
assert.equal(pixels.length, stride * times.length);
const browser = await chromium.launch(
  process.env.MOTIONC_BROWSER
    ? { executablePath: process.env.MOTIONC_BROWSER }
    : { channel: "chrome" },
);
try {
  const page = await browser.newPage({
    offline: true,
    viewport: { width, height },
  });
  await page.goto(pathToFileURL("dist/references.html").href);
  await page.evaluate((runtime) => {
    const board = window.lab.clips.find((c) => c.id === "board")!;
    board.runtime = runtime;
    const player = window.lab.create(board, false);
    document.body.replaceChildren(player.box);
    window.render = (t) => player.seek(t);
  }, runtime);
  const frames = [];
  for (const [i, time] of times.entries()) {
    await page.evaluate((t) => window.render(t), time);
    const { data } = PNG.sync.read(await page.screenshot());
    let total = 0,
      maxRGB = 0;
    for (let k = 0; k < stride; k++) {
      const delta = Math.abs(
        data[k + Math.floor(k / 3)] - pixels[i * stride + k],
      );
      total += delta;
      maxRGB = Math.max(maxRGB, delta);
    }
    frames.push({ time, meanAbsoluteRGB: total / stride, maxRGB });
  }
  const report = {
    source: payload ? "provided Dev Mode JSON" : "modeled presets",
    reference: "provided video",
    meanAbsoluteRGB:
      frames.reduce((n, f) => n + f.meanAbsoluteRGB, 0) / frames.length,
    frames,
  };
  writeFileSync("dist/references/video.json", JSON.stringify(report, null, 2));
  console.log(
    "Inspect dist/references/video.json for RGB differences at each video timestamp.",
  );
} finally {
  await browser.close();
}
