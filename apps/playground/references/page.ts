import type { CompiledCase } from "./cases.ts";
import { createSampler } from "@motionc/runtime";
import { sample } from "@motionc/compiler/sample";
import { createPlayer, playbackTime, benchmark } from "./player.ts";

type Player = ReturnType<typeof createPlayer>;
const clips: CompiledCase[] = JSON.parse(
  document.getElementById("payload")!.textContent!,
);
const $ = <T extends HTMLElement = HTMLElement>(s: string) =>
  document.querySelector<T>(s)!;
const info = {
  Figma: [
    "https://github.com/figma/mcp-server-guide/blob/main/skills/figma-use-motion/references/motion-patterns.md#animation-styles",
    "Twelve tiles use four modeled preset types with staggered starts. The left side uses browser keyframes. Figma-native rendering requires a separate video check.",
  ],
  Primer: [
    "https://github.com/primer/css/blob/116bef30a432d1f223e7b2951b87461ff91d49a2/src/utilities/animations.scss",
    "The browser uses a separate CSS fixture with Primer timing. The compiler input carries easing on outgoing keys and explicit identity transforms.",
  ],
  Material: [
    "https://github.com/material-components/material-components-android/tree/d925edbfdf673e5d4568e4754b831831b574e6cc/lib/java/com/google/android/material/transition",
    "Two panels use Material’s fade and scale parameters. This web adaptation uses linear progress over 400 ms. Android theme interpolation is excluded.",
  ],
};
function create(c: CompiledCase, ref: boolean) {
  return createPlayer(c, ref ? null : createSampler(c.runtime));
}
function measure() {
  return benchmark(
    current,
    (t) => sample(current.ir, t),
    createSampler(current.runtime),
  );
}
let current: CompiledCase,
  left: Player,
  right: Player,
  frame = 0,
  origin = 0;
function seek(t: number) {
  left.seek(t);
  right.seek(t);
  $<HTMLInputElement>("#time").value = String(t);
  $("output").textContent = Math.round(t) + " / " + current.ir.duration + " ms";
}
function pause() {
  cancelAnimationFrame(frame);
  frame = 0;
  $("#play").textContent = "Play";
}
function tick(t: number) {
  seek(playbackTime(current.ir, t - origin));
  frame = requestAnimationFrame(tick);
}
function play() {
  origin =
    performance.now() -
    (+$<HTMLInputElement>("#time").value === current.ir.duration
      ? 0
      : +$<HTMLInputElement>("#time").value);
  $("#play").textContent = "Pause";
  frame = requestAnimationFrame(tick);
}
function show(id: string) {
  pause();
  current = clips.find((c) => c.id === id)!;
  const { name, group, kind, sizes, ir } = current;
  left = create(current, true);
  right = create(current, false);
  $("#left").replaceChildren(left.box);
  $("#right").replaceChildren(right.box);
  $<HTMLInputElement>("#time").max = String(ir.duration);
  $("#kind").textContent = kind;
  $("#title").textContent = name;
  $<HTMLAnchorElement>("#credit").href = info[group][0];
  $("#note").textContent = info[group][1];
  $("#raw").textContent = sizes.map((s) => s[0]).join(" → ");
  $("#zip").textContent = sizes.map((s) => s[1]).join(" → ");
  const button = document.createElement("button");
  button.id = "bench";
  button.textContent = "Run benchmark";
  button.onclick = () => {
    pause();
    button.textContent = "Measuring…";
    const active = current;
    setTimeout(() => {
      if (active === current)
        button.textContent = measure()
          .map((t) => t.toFixed(2))
          .join(" → ");
    }, 20);
  };
  $("#timing").replaceChildren(button);
  for (const b of document.querySelectorAll("nav button"))
    b.setAttribute("aria-pressed", String(b.textContent === group));
  $("#choice").replaceChildren(
    ...clips
      .filter((c) => c.group === group)
      .map((c) => new Option(c.name, c.id, false, c.id === id)),
  );
  seek(ir.duration * 0.42);
}
for (const g of Object.keys(info)) {
  const b = document.createElement("button");
  b.textContent = g;
  b.onclick = () => show(clips.find((c) => c.group === g)!.id);
  $("nav").insertBefore(b, $("#choice"));
}
$("#choice").onchange = () => show($<HTMLSelectElement>("#choice").value);
$<HTMLInputElement>("#time").oninput = () => {
  pause();
  seek(+$<HTMLInputElement>("#time").value);
};
$("#play").onclick = () => (frame ? pause() : play());
show("board");
const lab = {
  show,
  seek,
  measure,
  create,
  clips,
  get pair() {
    return [left, right];
  },
};

declare global {
  interface Window {
    lab: typeof lab;
  }
}
window.lab = lab;
