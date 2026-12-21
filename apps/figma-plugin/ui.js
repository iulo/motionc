import { compileCapture } from "@motionc/figma";
const byId = (id) => document.getElementById(id);
const main = document.querySelector("main");
const send = (action) => parent.postMessage({ pluginMessage: { action } }, "*");
let capture, files, video;
function save(data, name, type = "application/json") {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([data], { type }));
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function showError(error) {
  main.hidden = true;
  files = null;
  byId("state").dataset.good = "false";
  byId("state").textContent = error;
}
function render() {
  try {
    capture.source.loop = byId("loop").checked;
    files = compileCapture(capture);
    const report = files.report;
    byId("layers").textContent = report.layers;
    byId("tracks").textContent = report.uniqueTracks;
    byId("time").textContent = report.durationMs + " ms";
    byId("runtime").textContent =
      "Export runtime JSON · " +
      new Blob([JSON.stringify(files.runtime)]).size +
      " B";
    byId("state").dataset.good = "true";
    byId("state").textContent =
      "Imported timeline verified · Visual check pending";
    byId("video").hidden = !video;
    byId("note").textContent =
      "Copy for AI includes layer names and IDs. Save source for binding. Refresh after edits.";
    main.hidden = false;
  } catch (e) {
    showError(e.message);
  }
}
window.onmessage = (e) => {
  if (e.source !== parent) return;
  const msg = e.data?.pluginMessage;
  if (!msg) return;
  byId("video").disabled = false;
  if (msg.videoError) {
    byId("note").textContent = msg.videoError;
    return;
  }
  if (msg.bytes) {
    save(msg.bytes, "reference.mp4", "video/mp4");
    byId("note").textContent = "Reference exported. Visual comparison pending.";
    return;
  }
  capture = msg.capture;
  video = msg.video;
  byId("title").textContent = capture?.rootName || "Selection";
  if (msg.error) showError(msg.error);
  else if (capture) render();
};
byId("loop").onchange = render;
byId("read").onclick = () => send("read");
byId("runtime").onclick = () =>
  save(JSON.stringify(files.runtime), "animation.runtime.json");
byId("source").onclick = () =>
  save(JSON.stringify(files.source), "source.json");
byId("video").onclick = () => {
  byId("video").disabled = true;
  byId("note").textContent = "Rendering reference…";
  send("video");
};
byId("copy").onclick = async () => {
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
