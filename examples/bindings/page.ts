import { mountCart } from "./cart.ts";
import { attachMotion } from "./motion.ts";
const {
  clip,
  report,
}: import("../../apps/playground/bindings.ts").BindingDemo = JSON.parse(
  document.getElementById("payload")!.textContent!,
);
const el = <T extends HTMLElement = HTMLElement>(s: string) =>
  document.querySelector<T>(s)!;
const cart = mountCart(el("#shop"));
const slider = el<HTMLInputElement>("#time"),
  toggle = el("#toggle"),
  replay = el<HTMLButtonElement>("#replay");
for (const { name, source, target, channels, via } of report.layers) {
  const row = document.createElement("div");
  row.className = "row";
  const parts: [string, string | null][] = [
    ["b", name || source],
    ["span", "→"],
    ["code", target],
    [
      "small",
      (via === "from" ? "Explicit ID" : "Name match") +
        " · " +
        channels.join(" / "),
    ],
  ];
  for (const [tag, value] of parts) {
    const part = document.createElement(tag);
    part.textContent = value;
    row.append(part);
  }
  el("#rows").append(row);
}
let motion: ReturnType<typeof attachMotion> | null = null;
function connect(on: boolean) {
  motion?.destroy();
  motion = on
    ? attachMotion(cart, clip, (ms) => {
        slider.value = String(Math.round(ms));
        el("output").textContent = slider.value + " / " + slider.max + " ms";
      })
    : null;
  slider.disabled = replay.disabled = !on;
  toggle.textContent = on ? "Disconnect" : "Reconnect";
  el("#state").textContent = on
    ? report.layers.length + " connected"
    : "Disconnected";
  el("#state").classList.toggle("off", !on);
  el("#hint").textContent = on
    ? "Scrub to inspect the effect, or disconnect motion and try the same button again."
    : "The cart is still live. Add a print, then reconnect to restore the animation.";
  if (motion) {
    slider.max = String(motion.duration);
    motion.seek(0);
  } else {
    slider.value = "0";
    el("output").textContent = "Off";
  }
}
connect(true);
toggle.onclick = () => connect(!motion);
replay.onclick = () => motion?.play();
slider.oninput = () => motion?.seek(Number(slider.value));
