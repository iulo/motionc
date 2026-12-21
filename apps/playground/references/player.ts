import type { LabCase } from "./cases.ts";
type Reader = ReturnType<typeof import("@motionc/runtime").createSampler>;
const colors = ["#67e8c9", "#9cb4ff", "#ffbc74", "#fe91bc"];
export function createPlayer(c: LabCase, read: Reader | null) {
  const ref = !read;
  const box = document.createElement("div");
  box.className = "stage";
  // The reference layout and track order are independent of the imported IR.
  const bindings =
    c.group === "Figma"
      ? [0, 1, 2].flatMap((row) =>
          ["Position", "Scale", "Rotation", "Opacity"].map(
            (style) => style + "-" + row,
          ),
        )
      : c.group === "Primer"
        ? [c.id]
        : ["out", "in"];
  const els = bindings.map((binding, i) => {
    const e = document.createElement("div");
    box.append(e);
    if (c.group === "Figma") {
      const col = i % 4,
        row = Math.floor(i / 4);
      e.className = "tile";
      Object.assign(e.style, {
        background: colors[col],
        left: 48 + 66 * col + "px",
        top: 26 + 52 * row + "px",
      });
      if (ref) {
        const keys = [
          { transform: ["translateX(-32px)", "translateX(0px)"] },
          { transform: ["scale(0.4)", "scale(1)"] },
          { transform: ["rotate(-90deg)", "rotate(0deg)"] },
          { opacity: [0, 1] },
        ][col];
        e.animate(keys, {
          duration: 500,
          delay: row * 250,
          fill: "both",
        }).pause();
      }
    } else if (c.group === "Primer") {
      e.className = "chip";
      e.textContent = c.id === "pulse" ? "●  Live preview" : "✓  Changes saved";
      if (ref) e.classList.add("ref-" + c.id);
    } else {
      const incoming = binding === "in";
      e.className = "panel " + binding;
      e.textContent = incoming ? "02   ·   Activity" : "01   ·   Overview";
      if (ref) {
        const opt: KeyframeAnimationOptions = { duration: 400, fill: "both" };
        const scales: Record<string, [number, number]> = {
          through: [1, 0.92],
          forward: [1.1, 0.8],
          back: [0.8, 1.1],
        };
        const [a, b] = scales[c.id];
        e.animate(
          {
            opacity: incoming ? [0, 0, 1] : [1, 0, 0],
            offset: [0, 0.35, 1],
          },
          opt,
        ).pause();
        e.animate(
          {
            transform: incoming
              ? ["scale(" + b + ")", "scale(1)"]
              : ["scale(1)", "scale(" + a + ")"],
          },
          opt,
        ).pause();
      }
    }
    return e;
  });
  const elements = new Map(bindings.map((name, i) => [name, els[i]]));
  return {
    box,
    els,
    seek(t: number) {
      if (ref) {
        for (const a of box.getAnimations({ subtree: true })) a.currentTime = t;
        return;
      }
      const poses = read(t);
      if (poses.length !== bindings.length)
        throw Error("Unexpected layer count for " + c.id);
      for (const { binding, values: v } of poses) {
        const e = elements.get(binding);
        if (!e) throw Error("Unknown binding: " + binding);
        if (v.opacity !== undefined) e.style.opacity = String(v.opacity);
        const transform = [];
        if (v.x !== undefined || v.y !== undefined)
          transform.push(
            "translate(" + (v.x ?? 0) + "px," + (v.y ?? 0) + "px)",
          );
        if (v.rotation !== undefined)
          transform.push("rotate(" + v.rotation + "deg)");
        if (v.scaleX !== undefined || v.scaleY !== undefined)
          transform.push(
            "scale(" + (v.scaleX ?? 1) + "," + (v.scaleY ?? 1) + ")",
          );
        e.style.transform = transform.join(" ");
      }
    },
  };
}

export function playbackTime(
  { duration, loop }: Pick<LabCase["ir"], "duration" | "loop">,
  elapsed: number,
) {
  const t = Math.max(0, elapsed);
  return loop ? t % duration : Math.min(duration, t % (duration + 500));
}
export function benchmark(c: LabCase, readIR: Reader, read: Reader) {
  let checksum: number | undefined;
  const run = (fn: Reader) => {
    let n = 0;
    const start = performance.now();
    for (let i = 0; i < 12000; i++) {
      const pose = fn(((i % 121) * c.ir.duration) / 120);
      for (const { values: v } of pose)
        n +=
          (v.x ?? 0) +
          (v.y ?? 0) +
          (v.rotation ?? 0) +
          (v.scaleX ?? 1) +
          (v.scaleY ?? 1) +
          (v.opacity ?? 1);
    }
    const elapsed = performance.now() - start;
    checksum ??= n;
    if (!Number.isFinite(n) || n !== checksum)
      throw Error("Sampling checksum mismatch");
    return elapsed / 12;
  };
  run(read);
  run(readIR);
  const a = [],
    b = [];
  for (let i = 0; i < 7; i++) {
    if (i % 2) b.push(run(read));
    a.push(run(readIR));
    if (!(i % 2)) b.push(run(read));
  }
  return [a, b].map((l) => l.sort((a, b) => a - b)[3]);
}
