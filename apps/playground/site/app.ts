import { preview } from "./preview.ts";
import { sample } from "@motionc/compiler/sample";
import { createSampler, type Precision } from "@motionc/runtime";
import type { compile } from "./compile.ts";
import { renderer } from "./paint.ts";
import { compare, benchmark, gzip } from "./measure.ts";
import { snippet } from "./example.ts";

declare const SAMPLES: Record<string, unknown>,
  PLAYER_GZIP: number,
  VERSION: string;
type Data = ReturnType<typeof compile>;
type Input = { text: string; name: string; file: string; cssMs?: number };
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const button = (id: string) => el<HTMLButtonElement>(id);
const select = (id: string) => el<HTMLSelectElement>(id);
const text = (id: string, value: string) => (el(id).textContent = value);
const time = el<HTMLInputElement>("time"),
  examples = select("sample"),
  file = el<HTMLInputElement>("file");
const [a, b] = ["a", "b"].map(
  (id) => el<HTMLCanvasElement>(id).getContext("2d")!,
);
const bytes = (n: number) =>
  n < 1024 ? n + " B" : (n / 1024).toFixed(2) + " KiB";
const lang = new URLSearchParams(location.search).get("lang");
let zh = lang ? lang === "zh" : navigator.language.startsWith("zh");
const tr = (en: string, cn: string) => (zh ? cn : en);
const english = new Map(
  [...document.querySelectorAll<HTMLElement>("[data-zh]")].map((node) => [
    node,
    node.textContent!,
  ]),
);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
let active: Input,
  data: Data | undefined,
  precision: Precision = "balanced",
  reader: ReturnType<typeof createSampler>,
  draw: ReturnType<typeof renderer>;
let ms = 0,
  last = 0,
  playing = !reduced,
  job: Worker | undefined,
  run = new AbortController();
const filename = () =>
  active.file.replace(/\.(css|json)$/i, "").replace(/[^a-z0-9_-]/gi, "_") +
  ".runtime.json";
const example = (name: string) => ({
  name,
  text: JSON.stringify(SAMPLES[name], null, 2),
  file: name + ".json",
});
function message(value = "") {
  el("feedback").hidden = !value;
  text("feedback", value);
}
let updateTarget: ReturnType<typeof preview>;
function bind() {
  const mode = select("target").value;
  if (!data || el("code").hidden || mode === "AI Skills") return;
  updateTarget(ms, mode);
}
function code() {
  const mode = select("target").value;
  el("binding").hidden = mode === "AI Skills";
  text(
    "adapter",
    mode === "DOM"
      ? tr("Live DOM element · first layer", "实时 DOM 元素 · 首个图层")
      : tr(
          "Phaser adapter · first layer, mock target",
          "Phaser 适配器 · 首个图层，模拟精灵",
        ),
  );
  bind();
  if (!data) return;
  text(
    "snippet",
    snippet(
      select("target").value,
      filename(),
      data.ir.layers.length,
      data.ir.layers.some((l) => l.channels.frame !== undefined),
    ),
  );
}
function labels() {
  document.documentElement.lang = zh ? "zh-CN" : "en";
  for (const [node, en] of english)
    node.textContent = zh ? node.dataset.zh! : en;
  for (const link of document.querySelectorAll<HTMLAnchorElement>(".docs"))
    link.href =
      "https://github.com/iulo/motionc/" +
      (zh ? "blob/main/README.zh-CN.md" : "#readme");
  text("lang", tr("中文", "EN"));
  text("ver", "v" + VERSION);
  for (const hint of document.querySelectorAll<HTMLElement>(
    "#hint [data-mode]",
  ))
    hint.setAttribute("aria-hidden", String(hint.dataset.mode !== precision));
  for (const p of ["exact", "balanced"])
    el(p).setAttribute("aria-pressed", String(p === precision));
  text(
    "overhead",
    tr("Shared createSampler module · ", "共享 createSampler 模块 · ") +
      bytes(PLAYER_GZIP) +
      tr(
        " gzip, minified ESM, once per app.",
        " gzip，压缩后的 ESM，每个应用只需一份。",
      ),
  );
  if (!data) return;
  const n = data.ir.layers.length;
  text(
    "count",
    n +
      tr(n === 1 ? " layer" : " layers", " 图层") +
      " · " +
      data.ir.tracks.length +
      tr(" tracks", " 轨道"),
  );
  el("credit").hidden = active.name === "custom";
  text(
    "origin",
    (active.name === "custom"
      ? tr("Numbered shapes preview motion only. ", "编号图形仅展示运动。")
      : tr(
          "Motion based on Figma’s public guides. ",
          "示例依据 Figma 公开指南编写。",
        )) +
      tr(
        "Sizes compare minified IR and runtime JSON, excluding the player.",
        "体积比较去掉空白的 IR 和运行时 JSON，不含播放器。",
      ),
  );
}
button("lang").onclick = () => {
  zh = !zh;
  const url = new URL(location.href);
  url.searchParams.set("lang", zh ? "zh" : "en");
  history.replaceState(null, "", url);
  labels();
  resetTests();
  code();
  setPlaying(playing);
};
function setPlaying(on: boolean) {
  playing = on;
  last = performance.now();
  button("play").innerHTML =
    '<svg viewBox="0 0 24 24"><path d="' +
    (on ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M7 4v16l13-8Z") +
    '"/></svg>';
  button("play").setAttribute(
    "aria-label",
    on ? tr("Pause", "暂停") : tr("Play", "播放"),
  );
}
function render() {
  if (!data) return;
  bind();
  draw(a, sample(data.ir, ms));
  draw(b, reader(ms));
  time.value = String(ms);
  time.style.setProperty("--t", (100 * ms) / data.ir.duration + "%");
  text(
    "position",
    (ms / 1000).toFixed(2) + " / " + (data.ir.duration / 1000).toFixed(2) + "s",
  );
}
function tick(now: number) {
  if (playing && data) {
    ms =
      (ms + Math.max(0, now - last) * Number(select("speed").value)) %
      data.ir.duration;
    render();
  }
  last = now;
  requestAnimationFrame(tick);
}
function seek(t: number) {
  if (!data) return;
  setPlaying(false);
  ms = Math.min(data.ir.duration, Math.max(0, t));
  render();
}
time.oninput = () => seek(time.valueAsNumber);
button("play").onclick = () => setPlaying(!playing);
button("next").onclick = () => seek(ms + 1000 / 60);
button("back").onclick = () => seek(ms - 1000 / 60);
document.onvisibilitychange = () => (last = performance.now());
function resetTests() {
  run.abort();
  run = new AbortController();
  for (const id of ["report", "result"]) text(id, "");
  button("scan").disabled = button("bench").disabled = !data || !!job;
}
function display(input: Input, next: Data, p: Precision) {
  const changed = input !== active;
  data = next;
  active = input;
  precision = p;
  const { ir, clip } = next;
  examples.querySelector('option[value="custom"]')?.remove();
  if (input.name === "custom") examples.add(new Option(input.file, "custom"));
  examples.value = input.name;
  draw = renderer(ir, input.name);
  reader = createSampler(clip);
  if (changed) ms = 0;
  time.max = String(ir.duration);
  updateTarget = preview(clip, el("object"), el("properties"));
  labels();
  resetTests();
  code();
  render();
  const source = new Blob([JSON.stringify(ir)]),
    output = new Blob([JSON.stringify(clip)]);
  text("irSize", bytes(source.size));
  text("outSize", bytes(output.size));
  if (changed) text("gzip", "…");
  const diff = 100 * (output.size / source.size - 1);
  text("saving", (diff > 0 ? "+" : "") + diff.toFixed(1) + "%");
  el("saving").style.color = diff > 0 ? "#ffc083" : "";
  const largest = Math.max(source.size, output.size);
  el("irBar").style.width = (100 * source.size) / largest + "%";
  el("outBar").style.width = (100 * output.size) / largest + "%";
  void Promise.all([gzip(source), gzip(output)])
    .then(([s, o]) => {
      if (data === next)
        text("gzip", s && o ? bytes(s) + " → " + bytes(o) : "—");
    })
    .catch(() => {
      if (data === next) text("gzip", "—");
    });
  text("output", JSON.stringify(clip, null, 2));
  message(next.diagnostics.join(" · ").slice(0, 320));
}
let idle: Worker | undefined;
let busyTimer: ReturnType<typeof setTimeout> | undefined;
function setBusy(pending: boolean) {
  clearTimeout(busyTimer);
  if (pending) {
    busyTimer = setTimeout(() => {
      el("local").hidden = true;
      el("busy").hidden = false;
    }, 250);
  } else {
    el("busy").hidden = true;
    el("local").hidden = false;
  }
}
function load(input: Input, p: Precision) {
  job?.terminate();
  const worker = (job =
    idle ??
    new Worker("./compile.js" + new URL(import.meta.url).search, {
      type: "module",
    }));
  idle = undefined;
  resetTests();
  setBusy(true);
  button("source").disabled = button("download").disabled = true;
  function end(reason?: string) {
    clearTimeout(timer);
    if (worker !== job) return false;
    job = undefined;
    setBusy(false);
    if (reason) message(reason);
    button("source").disabled = button("download").disabled = !data && !!reason;
    if (reason) {
      examples.value = active?.name ?? "spin";
      resetTests();
    }
    return true;
  }
  const timer = setTimeout(() => {
    worker.terminate();
    end(
      tr(
        "Compilation timed out. Try a smaller clip.",
        "编译超时，请尝试更小的动画。",
      ),
    );
  }, 15000);
  worker.onerror = () =>
    end(
      tr(
        "Compiler failed to load. Reload this page.",
        "无法加载编译器，请刷新页面。",
      ),
    );
  worker.onmessage = ({ data: result }) => {
    if (job !== worker) return;
    idle = worker;
    if (result.error !== undefined) {
      end(tr("Import failed. ", "导入失败。") + result.error);
      return;
    }
    if (end()) display(input, result, p);
  };
  worker.postMessage({ ...input, precision: p });
}
for (const mode of ["exact", "balanced"] as const)
  button(mode).onclick = () => {
    if (!job && data && precision === mode) return;
    load(active ?? example("spin"), mode);
  };
examples.onchange = () => {
  if (examples.value !== "custom") load(example(examples.value), precision);
};
async function openFile(f?: File) {
  if (!f) return;
  if (f.size > 2 * 1024 * 1024 || !/\.(css|json)$/i.test(f.name)) {
    message(
      tr(
        "Choose one JSON or CSS file up to 2 MiB.",
        "请选择不超过 2 MiB 的 JSON 或 CSS 文件。",
      ),
    );
    return;
  }
  let cssMs: number | undefined;
  if (/\.css$/i.test(f.name)) {
    const value = prompt(
      tr("CSS duration in milliseconds", "CSS 动画时长（毫秒）"),
      "1000",
    );
    if (value === null) return;
    cssMs = Number(value);
    if (!Number.isFinite(cssMs) || cssMs <= 0) {
      message(tr("Enter a positive duration.", "请输入正数时长。"));
      return;
    }
  }
  try {
    load(
      { file: f.name, name: "custom", text: await f.text(), cssMs },
      precision,
    );
  } catch {
    message(tr("Cannot read file.", "无法读取文件。"));
  }
}
file.onchange = () => {
  void openFile(file.files?.[0]);
  file.value = "";
};
button("import").onclick = () => file.click();
document.ondragover = (e) => {
  e.preventDefault();
  document.body.classList.add("drag");
};
document.ondragleave = (e) => {
  if (!e.relatedTarget) document.body.classList.remove("drag");
};
document.ondrop = (e) => {
  e.preventDefault();
  document.body.classList.remove("drag");
  void openFile(e.dataTransfer?.files[0]);
};
function save(name: string, value: string) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(
    new Blob([value], { type: "application/octet-stream" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
button("source").onclick = () => {
  if (data) save(active.file, active.text);
};
button("download").onclick = () => {
  if (data) save(filename(), JSON.stringify(data.clip));
};
for (const tab of document.querySelectorAll<HTMLButtonElement>("[data-view]")) {
  tab.onclick = () => {
    for (const other of document.querySelectorAll("[data-view]"))
      other.setAttribute("aria-pressed", String(tab === other));
    for (const section of document.querySelectorAll<HTMLElement>(".view"))
      section.hidden = section.id !== tab.dataset.view;
    code();
  };
}
select("target").onchange = code;
button("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(el("snippet").textContent!);
    text("copy", tr("Copied", "已复制"));
    setTimeout(() => text("copy", tr("Copy", "复制")), 1400);
  } catch {
    window.getSelection()?.selectAllChildren(el("snippet"));
    message(
      tr("Select and copy the highlighted code.", "请手动复制选中的代码。"),
    );
  }
};
button("scan").onclick = async () => {
  if (!data) return;
  const signal = run.signal;
  button("scan").disabled = true;
  const r = await compare(data.ir, data.clip, active.name, signal, (i, n) =>
    text("report", i + " / " + n),
  );
  if (!r) return;
  text(
    "report",
    tr("Frames changed ", "有差异的帧 ") +
      r.frames +
      " / " +
      r.total +
      tr(" · Peak pixels ", " · 单帧最多差异像素 ") +
      r.peak +
      (r.peak ? " @ " + r.peakTime.toFixed(1) + " ms" : "") +
      " · ΔRGBA ≤ " +
      r.delta,
  );
  button("scan").disabled = false;
};
button("bench").onclick = async () => {
  if (!data) return;
  const signal = run.signal;
  setPlaying(false);
  button("bench").disabled = true;
  text("result", tr("Measuring…", "测量中…"));
  try {
    const r = await benchmark(data.ir, data.clip, signal);
    if (r)
      text(
        "result",
        "IR " + r[0].toFixed(3) + " µs  →  Runtime " + r[1].toFixed(3) + " µs",
      );
  } catch {
    if (!signal.aborted) text("result", tr("Measurement failed", "测量失败"));
  } finally {
    if (!signal.aborted) button("bench").disabled = false;
  }
};
document.querySelector<HTMLButtonElement>("[data-view]")!.click();
labels();
setPlaying(playing);
load(example("spin"), precision);
requestAnimationFrame(tick);
