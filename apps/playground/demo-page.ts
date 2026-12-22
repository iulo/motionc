import type { DemoClips } from "./demo.ts";
import type { Prop } from "@motionc/runtime";
import type { IR } from "@motionc/compiler";
import { sample } from "@motionc/compiler/sample";
import { createSampler, clipInfo } from "@motionc/runtime";

type Reader = ReturnType<typeof createSampler>;
const clips: DemoClips = JSON.parse(
  document.getElementById("payload")!.textContent!,
);
const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const a = byId<HTMLCanvasElement>("before").getContext("2d", {
    willReadFrequently: true,
  })!,
  b = byId<HTMLCanvasElement>("after").getContext("2d", {
    willReadFrequently: true,
  })!;
const slider = byId<HTMLInputElement>("time"),
  timeLabel = byId("position");
let name: string,
  source: IR,
  read: Reader,
  t = 0,
  last = performance.now(),
  playing = !matchMedia("(prefers-reduced-motion: reduce)").matches;
function rounded(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}
function paint(ctx: CanvasRenderingContext2D, pose: ReturnType<Reader>) {
  ctx.clearRect(0, 0, 480, 266);
  const v = {
    x: 0,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    opacity: 1,
    ...pose[0].values,
  };
  ctx.save();
  ctx.translate(240, 140);
  if (name === "slide") {
    rounded(ctx, -102, -42, 204, 84, 42, "#243e59");
    rounded(ctx, -96, -36, 192, 72, 36, "#102236");
    for (let i = -60; i <= 60; i += 15)
      rounded(ctx, i - 2, -2, 4, 4, 2, "#567594");
    ctx.translate(-60 + v.x, 0);
    ctx.beginPath();
    ctx.arc(0, 0, 30, 0, Math.PI * 2);
    ctx.fillStyle = "#68ebcb";
    ctx.fill();
    ctx.strokeStyle = "#0a514d";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(10, 0);
    ctx.moveTo(3, -7);
    ctx.lineTo(10, 0);
    ctx.lineTo(3, 7);
    ctx.stroke();
  } else if (name === "spin") {
    ctx.rotate((v.rotation * Math.PI) / 180);
    ctx.scale(v.scaleX, v.scaleY);
    for (let i = 0; i < 10; i++) {
      ctx.rotate(Math.PI / 5);
      ctx.fillStyle = [
        "#54f6cd",
        "#62e2d8",
        "#6fc8f9",
        "#8db6ff",
        "#a09aff",
        "#c1a0ff",
        "#9fa5ef",
        "#859ddd",
        "#72b9e0",
        "#58dbde",
      ][i];
      ctx.beginPath();
      ctx.moveTo(-2, -9);
      ctx.bezierCurveTo(-20, -36, -7, -62, 1, -49);
      ctx.bezierCurveTo(10, -35, 8, -20, -2, -9);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#e7fff6";
    ctx.fill();
  } else if (name === "stat") {
    rounded(ctx, -158, -83, 316, 166, 24, "#182e45");
    ctx.font = "500 16px system-ui";
    ctx.fillStyle = "#afc5db";
    ctx.fillText("Engagement", -132, -45);
    ctx.font = "bold 39px system-ui";
    ctx.fillStyle = "#f8fbff";
    ctx.fillText("18,420", -134, 2);
    ctx.strokeStyle = "#62e8ca";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(18, -8);
    for (const [x, y] of [
      [38, -24],
      [55, -15],
      [78, -45],
      [99, -33],
      [130, -58],
    ])
      ctx.lineTo(x, y);
    ctx.stroke();
    ctx.translate(-36, 41);
    ctx.scale(v.scaleX, v.scaleY);
    ctx.font = "bold 19px system-ui";
    ctx.fillStyle = "#62e8ca";
    ctx.fillText("+4.3%", -92, 6);
    ctx.font = "500 17px system-ui";
    ctx.fillStyle = "#d2e6fa";
    ctx.fillText("vs last week", -24, 6);
  } else {
    ctx.globalAlpha = v.opacity;
    rounded(ctx, -145, -42, 290, 84, 19, "#e9f6fd");
    rounded(ctx, -125, -22, 44, 44, 15, "#0d846f");
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-113, 0);
    ctx.lineTo(-106, 7);
    ctx.lineTo(-93, -8);
    ctx.stroke();
    ctx.font = "bold 20px system-ui";
    ctx.fillStyle = "#102b41";
    ctx.fillText("Changes saved", -63, -2);
    ctx.font = "14px system-ui";
    ctx.fillStyle = "#4e6279";
    ctx.fillText("All layers are up to date", -63, 20);
  }
  ctx.restore();
  return new Uint32Array(ctx.getImageData(0, 0, 480, 266).data.buffer);
}
function compare(ms: number) {
  const u = paint(a, sample(source, ms)),
    v = paint(b, read(ms));
  let n = 0;
  for (let j = 0; j < u.length; j++) if (u[j] !== v[j]) n++;
  return n;
}
function showDiff(n: number, caption: string) {
  byId("diff").textContent = String(n);
  byId("diff").classList.toggle("bad", n !== 0);
  byId("status").textContent = caption;
}
function draw() {
  const ms = Math.round(t);
  slider.value = String(ms);
  timeLabel.textContent = ms + " / " + source.duration + " ms";
  showDiff(compare(ms), "Current frame");
}
function play(on: boolean) {
  playing = on;
  last = performance.now();
  byId("pause").textContent = on ? "Pause" : "Play";
}
const clipsGuide =
  "figma-implement-motion/references/examples-and-anti-examples.md#";
const tracksGuide = "figma-use-motion/references/motion-patterns.md#";
const examples: Record<string, [string, string, Prop, number]> = {
  spin: [
    "Rotate 360° and scale from 1× to 2× in 10 seconds.",
    clipsGuide + "simple-example",
    "rotation",
    0.52,
  ],
  stat: [
    "Scale the text to 118% at 350 ms, return by 750 ms, then hold.",
    clipsGuide + "plain-text-element-example",
    "scaleX",
    0.175,
  ],
  slide: [
    "Travel 120 px in one second with ease-out.",
    tracksGuide + "add-a-translation-track",
    "x",
    0.48,
  ],
  fade: [
    "Hold opacity at zero for 2 seconds, then fade in over 500 ms.",
    tracksGuide + "pre-first-and-post-last-keyframe-behaviour",
    "opacity",
    0.8,
  ],
};
function select(n: string) {
  byId("detail").textContent =
    examples[n][0] +
    " Precision: " +
    clipInfo(clips[n].runtime).precision +
    ".";
  byId<HTMLAnchorElement>("credit").href =
    "https://github.com/figma/mcp-server-guide/blob/e72fb1f3551281c6e044c1fc6fcdb7e70317ff1e/skills/" +
    examples[n][1];
  name = n;
  const c = clips[n];
  source = c.source;
  read = createSampler(c.runtime);
  const [[raw, gz], [packed, pgz]] = c.sizes;
  byId("size").textContent = raw + " → " + packed;
  byId("gzip").textContent = gz + " → " + pgz;
  byId("delta").textContent =
    Math.abs((1 - packed / raw) * 100).toFixed(1) +
    "% " +
    (packed <= raw ? "smaller" : "larger");
  byId("timing").textContent = "Sampling excludes drawing and setup.";
  document
    .querySelectorAll<HTMLElement>("[data-name]")
    .forEach((el) =>
      el.setAttribute("aria-pressed", String(el.dataset.name === name)),
    );
  t = source.duration * examples[n][3];
  slider.max = String(source.duration);
  draw();
}
for (const el of document.querySelectorAll<HTMLElement>("[data-name]"))
  el.onclick = () => select(el.dataset.name!);
byId("pause").onclick = () => play(!playing);
slider.oninput = () => {
  play(false);
  t = Number(slider.value);
  draw();
};
byId("verify").onclick = () => {
  play(false);
  let max = 0;
  const times = new Set(
    Array.from({ length: 121 }, (_, i) => (source.duration * i) / 120),
  );
  for (const track of source.tracks)
    for (const [time] of track) times.add(time);
  for (const time of times) max = Math.max(max, compare(time));
  draw();
  showDiff(max, "Maximum over " + times.size + " samples");
};
byId("measure").onclick = () => {
  play(false);
  const reps = 4000;
  const prop = examples[name][2];
  const limit =
    clipInfo(clips[name].runtime).precision === "exact"
      ? 0
      : ["x", "y", "rotation"].includes(prop)
        ? 0.1
        : 0.001;
  // Check each value before timing so errors cannot cancel in a checksum.
  for (let i = 0; i < reps; i++) {
    const ms = (i * 1000) / 60;
    const delta = Math.abs(
      sample(source, ms)[0].values[prop]! - read(ms)[0].values[prop]!,
    );
    if (!(delta <= limit)) throw Error("sample mismatch at " + ms);
  }
  function time(fn: Reader) {
    let sum = 0;
    const start = performance.now();
    for (let i = 0; i < reps; i++)
      sum += fn((i * 1000) / 60)[0].values[examples[name][2]]!;
    return [((performance.now() - start) * 1000) / reps, sum];
  }
  const runs: number[][] = [[], []],
    fs = [(ms: number) => sample(source, ms), read];
  for (let i = 0; i < 9; i++) {
    const order = i % 2 ? [1, 0] : [0, 1],
      sums = [];
    for (const k of order) {
      const [us, sum] = time(fs[k]);
      sums.push(sum);
      if (i >= 2) runs[k].push(us);
    }
    if (!sums.every(Number.isFinite)) throw Error("nonfinite sample sum");
  }
  byId("timing").textContent =
    runs.map((xs) => xs.sort((a, b) => a - b)[3].toFixed(2)).join(" → ") +
    " µs per sample · median of 7 runs";
};
function update(now: number) {
  if (playing) {
    t =
      (t +
        Math.max(0, now - last) *
          Number(byId<HTMLSelectElement>("speed").value)) %
      source.duration;
    draw();
  }
  last = now;
  requestAnimationFrame(update);
}
select("spin");
play(playing);
requestAnimationFrame(update);
