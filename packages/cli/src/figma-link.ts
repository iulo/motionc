import { URL } from "node:url";
import { captureMotion } from "@motionc/figma/capture";

export function figmaLink(link: string) {
  const url = new URL(link);
  const match = /^\/(?:design|file)\/([a-zA-Z0-9]+)(?:\/[^/]*)?\/?$/.exec(
    url.pathname,
  );
  const ids = url.searchParams.getAll("node-id");
  if (
    url.protocol !== "https:" ||
    !["www.figma.com", "figma.com"].includes(url.host) ||
    url.username ||
    url.password ||
    !match ||
    ids.length !== 1 ||
    !/^\d+[:-]\d+$/.test(ids[0])
  )
    throw Error("Expected an HTTPS Figma design link with one node-id");
  return { fileKey: match[1], nodeId: ids[0].replace("-", ":") };
}

// Print an async function body for use_figma / a compatible bridge.
// Only identifiers that have passed the allowlist enter the generated code.
export function captureScript(link: string, loop = false) {
  const target = figmaLink(link);
  return [
    "const target = " + JSON.stringify(target) + ";",
    "let fileKey = null;",
    "try { fileKey = figma.fileKey || null; } catch {}",
    'if (fileKey && fileKey !== target.fileKey) throw Error("Wrong Figma file");',
    "const node = await figma.getNodeByIdAsync(target.nodeId);",
    'if (!node || node.id !== target.nodeId) throw Error("Requested node unavailable");',
    "const read = " + captureMotion.toString() + ";",
    "const result = read(node, " +
      loop +
      "); result.fileKey = fileKey; return result;",
  ].join("\n");
}
