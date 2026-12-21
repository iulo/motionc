import type { Request, Reply } from "./messages.ts";
import { captureMotion } from "@motionc/figma/capture";

const send = (message: Reply) => figma.ui.postMessage(message);

figma.showUI(__html__, { width: 356, height: 460, themeColors: true });
let last: string | undefined;
function refresh() {
  last = undefined;
  try {
    const selection = figma.currentPage.selection;
    if (selection.length !== 1)
      throw Error("Select one animated frame or layer.");
    const root = selection[0];
    const capture = captureMotion(root);
    last = JSON.stringify(capture);
    const video = root.type === "FRAME" && root.parent?.type === "PAGE";
    send({ capture, video });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : String(error) });
  }
}
figma.on("selectionchange", refresh);
figma.ui.onmessage = async ({ action }: Request) => {
  if (action === "read") refresh();
  if (action !== "video") return;
  try {
    const [root] = figma.currentPage.selection;
    if (
      !last ||
      !root ||
      root.type !== "FRAME" ||
      root.parent?.type !== "PAGE" ||
      JSON.stringify(captureMotion(root)) !== last
    )
      throw Error("Selection changed. Refresh the capture.");
    const saved = last;
    const bytes = await root.exportAsync({
      format: "MP4",
      fps: 60,
      quality: "HIGH",
    });
    if (last === saved) send({ bytes });
  } catch (error) {
    send({
      videoError: error instanceof Error ? error.message : String(error),
    });
  }
};
