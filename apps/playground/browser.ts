import type { Layout, Layer } from "./pixels.ts";
declare global {
  interface Window {
    seek(t: number): void;
    pose(poses: ReturnType<typeof import("@motionc/compiler").sample>): void;
    restore(): void;
  }
}
// Executed in an isolated, network-disabled page. No user code or HTML.
export async function mount({ scene, nodes }: Layout) {
  const elements = new Map<string, HTMLElement>(),
    slots = new Map<string, string[]>();
  const px = (n: number | undefined) => n + "px";
  const data = (png: string) => "data:image/png;base64," + png;
  function box(parent: HTMLElement, w: number, h: number) {
    const e = document.createElement("div");
    parent.append(e);
    Object.assign(e.style, {
      position: "absolute",
      left: "0",
      top: "0",
      width: px(w),
      height: px(h),
    });
    return e;
  }
  function add(n: Layer, parent: HTMLElement) {
    const wrapper = box(parent, n.width, n.height);
    wrapper.style.transformOrigin = "0 0";
    if (n.matrix)
      wrapper.style.transform = "matrix(" + n.matrix.join(",") + ")";
    if (n.hidden) wrapper.style.display = "none";
    const e = box(wrapper, n.width, n.height);
    elements.set(n.id, e);
    if (n.pivot) e.style.transformOrigin = n.pivot.map(px).join(" ");
    if (n.clip) e.style.overflow = "hidden";
    if (n.opacity !== undefined) e.style.opacity = String(n.opacity);
    if (n.fill) e.style.backgroundColor = n.fill;
    if (n.png) {
      const img = new Image();
      img.src = data(n.png);
      img.style.width = img.style.height = "100%";
      e.append(img);
    }
    if (n.mask) {
      const { x, y, width: w, height: h, type } = n.mask;
      if (type === "ellipse")
        e.style.clipPath =
          "ellipse(" +
          px(w / 2) +
          " " +
          px(h / 2) +
          " at " +
          px(x + w / 2) +
          " " +
          px(y + h / 2) +
          ")";
      else
        Object.assign(e.style, {
          maskImage: "url(" + data(n.mask.png) + ")",
          maskSize: px(w) + " " + px(h),
          maskPosition: px(x) + " " + px(y),
          maskRepeat: "no-repeat",
        });
    }
    for (const child of n.children ?? []) add(child, e);
  }
  document.body.style.margin = "0";
  document.body.style.backgroundColor = scene.background;
  for (const layer of scene.layers) add(layer, document.body);
  const original = new Map<HTMLElement, string>(
    [...elements.values()].map((e) => [e, e.style.cssText]),
  );
  let sheet = "";
  const properties = new Map();
  for (const [idx, n] of nodes.entries()) {
    const e = elements.get(n.nodeId)!;
    const css = n.codeSnippets.css;
    const split = css.indexOf("@keyframes");
    const header = css
      .slice(0, split)
      .replace(/@property\s+([\w-]+)\s*\{([^{}]*)\}/g, (all, name, body) => {
        if (properties.has(name) && properties.get(name) !== body)
          throw Error("conflicting @property " + name);
        properties.set(name, body);
        return "";
      });
    const animated = [];
    for (const entry of header.split(";")) {
      if (!entry.trim()) continue;
      const [key, value] = entry.split(":").map((x) => x.trim());
      if (key.startsWith("animation")) animated.push(entry);
      else {
        if (key === "transform-origin" && n.pivotOverride) continue;
        if (!CSS.supports(key, value))
          throw Error("unsupported declaration " + key);
        e.style.setProperty(key, value);
      }
    }
    e.className = "track" + idx;
    e.style.willChange = "transform, opacity, translate";
    sheet +=
      css.slice(split) +
      ".track" +
      idx +
      "{" +
      animated.join(";") +
      ";animation-play-state:paused;animation-fill-mode:both;}";
    const names = new Set(
      [...css.slice(split).matchAll(/([\w-]+)\s*:/g)]
        .map((m) => m[1])
        .filter((s) => s !== "animation-timing-function"),
    );
    slots.set(n.nodeId, [...names]);
  }
  const style = document.createElement("style");
  style.textContent =
    [...properties].map(([k, v]) => "@property " + k + "{" + v + "}").join("") +
    sheet;
  document.head.append(style);
  await Promise.all([...document.images].map((i) => i.decode()));
  const animations = document.getAnimations();
  const expected = nodes
    .filter((n) => elements.get(n.nodeId)!.getClientRects().length)
    .reduce((s, n) => s + n.codeSnippets.css.split("@keyframes").length - 1, 0);
  if (!expected || animations.length !== expected)
    throw Error("missing or hidden animations");
  window.seek = (t) => {
    for (const a of animations) a.currentTime = t;
  };
  window.pose = (poses) => {
    for (const { binding, values: v } of poses) {
      const e = elements.get(binding)!;
      e.style.animation = "none";
      const radians = (v.rotation! * Math.PI) / 180;
      const map: Record<string, number | string | undefined> = {
        opacity: v.opacity,
        "--rotate-transform": radians + "rad",
        "--motion-rotate": radians,
        "--scale-transform": v.scaleX,
        "--motion-scale-x": v.scaleX,
        "--motion-scale-y": v.scaleY,
        "--motion-translate-x": v.x,
        "--motion-translate-y": v.y,
        "--translateX-transform": px(v.x),
        "--translateY-transform": px(v.y),
        translate: px(v.x) + " " + px(v.y),
      };
      for (const k of slots.get(binding)!) {
        const value = String(map[k]);
        if (/undefined|NaN|Infinity/.test(value))
          throw Error("missing channel " + k);
        e.style.setProperty(k, value);
      }
    }
  };
  window.restore = () => {
    style.remove();
    for (const [e, css] of original) e.style.cssText = css;
  };
  return animations.length;
}
