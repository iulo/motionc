import type { Capture, Request, Reply } from "./messages.ts";
import { compileCapture } from "@motionc/figma";
const byId = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const main = document.querySelector("main")!;
const send = (action: Request["action"]) =>
  parent.postMessage({ pluginMessage: { action } }, "*");
let capture: Capture | undefined,
  files: ReturnType<typeof compileCapture> | null = null,
  video = false;
function save(data: BlobPart, name: string, type = "application/json") {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([data], { type }));
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function showError(error: string) {
  main.hidden = true;
  files = null;
  byId("state").dataset.good = "false";
  byId("state").textContent = error;
}
function render() {
  try {
    if (!capture) return;
    capture.source.loop = byId<HTMLInputElement>("loop").checked;
    files = compileCapture(capture);
    const report = files.report;
    byId("layers").textContent = String(report.layers);
    byId("tracks").textContent = String(report.uniqueTracks);
    byId("time").textContent = report.durationMs + " ms";
    byId("runtime").textContent =
      "Export runtime JSON · " +
      new Blob([JSON.stringify(files.runtime)]).size +
      " B";
    byId("state").dataset.good = "true";
    byId("state").textContent =
      "Imported timeline verified · Visual check pending";
    byId<HTMLButtonElement>("video").hidden = !video;
    byId("note").textContent =
      "Copy for AI includes layer names and IDs. Save source for binding. Refresh after edits.";
    main.hidden = false;
  } catch (e) {
    showError(e instanceof Error ? e.message : String(e));
  }
}
window.onmessage = (e: MessageEvent<{ pluginMessage?: Reply }>) => {
  if (e.source !== parent) return;
  const msg = e.data?.pluginMessage;
  if (!msg) return;
  byId<HTMLButtonElement>("video").disabled = false;
  if ("videoError" in msg) {
    byId("note").textContent = msg.videoError;
    return;
  }
  if ("bytes" in msg) {
    save(new Uint8Array(msg.bytes), "reference.mp4", "video/mp4");
    byId("note").textContent = "Reference exported. Visual comparison pending.";
    return;
  }
  capture = "capture" in msg ? msg.capture : undefined;
  video = "video" in msg && msg.video;
  byId("title").textContent = capture?.rootName || "Selection";
  if ("error" in msg) showError(msg.error);
  else if (capture) render();
};
byId("loop").onchange = render;
byId("read").onclick = () => send("read");
byId("runtime").onclick = () =>
  files && save(JSON.stringify(files.runtime), "animation.runtime.json");
byId("source").onclick = () =>
  files && save(JSON.stringify(files.source), "source.json");
byId<HTMLButtonElement>("video").onclick = () => {
  byId<HTMLButtonElement>("video").disabled = true;
  byId("note").textContent = "Rendering reference…";
  send("video");
};
byId("copy").onclick = async () => {
  if (!files) return;
  const summary = JSON.stringify(files.summary);
  try {
    await navigator.clipboard.writeText(summary);
    byId("note").textContent =
      "Binding summary copied. Include source.json when handing off to AI.";
  } catch {
    save(summary, "summary.json");
    byId("note").textContent =
      "Clipboard unavailable. Saved summary.json instead.";
  }
};
send("read");
