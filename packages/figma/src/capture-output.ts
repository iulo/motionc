import { clipInfo } from "@motionc/runtime";
import { z } from "zod";
import { pack } from "./pack.js";
import {
  type RuntimeOptions,
  buildRuntime,
  expandRuntime,
  verifyExact,
} from "@motionc/compiler";

const id = z.string().min(1);
const envelope = z.strictObject({
  rootId: id,
  rootName: z.string(),
  timelineId: id,
  styles: z.array(z.strictObject({ nodeId: id, name: z.string(), type: id })),
  fileKey: id.nullable().optional(),
  source: z.object({ snapshot: z.literal(2) }).passthrough(),
});
function unwrap(input: unknown) {
  if (
    !input ||
    typeof input !== "object" ||
    !("content" in input || "structuredContent" in input)
  )
    return input;
  const result = z
    .object({
      isError: z.boolean().optional(),
      structuredContent: z.unknown().optional(),
      content: z.unknown().optional(),
    })
    .parse(input);
  if (result.isError) throw Error("Figma MCP returned an error");
  if (result.structuredContent !== undefined) return result.structuredContent;
  const [block] = z
    .tuple([z.object({ type: z.literal("text"), text: z.string() })])
    .parse(result.content);
  return JSON.parse(block.text) as unknown;
}
export function compileCapture(
  input: unknown,
  expected?: { fileKey: string; nodeId: string },
  options?: RuntimeOptions,
) {
  let data = unwrap(input);
  if (
    data &&
    typeof data === "object" &&
    "_mcp" in data &&
    data._mcp === "figma-console-mcp"
  ) {
    const bridge = z
      .object({
        success: z.literal(true),
        result: envelope,
        fileContext: z.object({ fileKey: id }).optional(),
      })
      .parse(data);
    const fileKey = bridge.fileContext?.fileKey;
    if (fileKey && bridge.result.fileKey && bridge.result.fileKey !== fileKey)
      throw Error("Conflicting Figma file keys");
    data = { ...bridge.result, fileKey: fileKey ?? bridge.result.fileKey };
  }
  const native =
    data && typeof data === "object" && "source" in data
      ? envelope.parse(data)
      : null;
  const source = native ? native.source : data;
  const format =
    source && typeof source === "object" && "snapshot" in source
      ? "figma"
      : "figma-dev";
  const { tracks, summary } = pack(source, format);
  const rootId =
    native?.rootId ??
    (format === "figma-dev"
      ? (source as { timelineCohorts: [{ rootNodeId: string }] })
          .timelineCohorts[0].rootNodeId
      : null);
  if (expected && rootId !== expected.nodeId)
    throw Error("Capture root does not match the requested node");
  if (expected && native?.fileKey && native.fileKey !== expected.fileKey)
    throw Error("Wrong Figma file");
  const runtime = buildRuntime(tracks, options);
  const exact = verifyExact(
    tracks,
    expandRuntime(JSON.parse(JSON.stringify(runtime))),
  );

  const report = {
    format,
    rootId,
    fileKey: native?.fileKey ?? null,
    rootName: native?.rootName ?? null,
    timelineId: native?.timelineId ?? null,
    styles: native?.styles ?? [],
    durationMs: tracks.duration,
    loop: tracks.loop,
    layers: tracks.layers.length,
    uniqueTracks: tracks.tracks.length,
    ...(tracks.markers && { markers: tracks.markers }),
    precision: clipInfo(runtime).precision,
    timelineExact: exact.ok,
    nativeVisual: "untested",
    diagnostics: summary.diagnostics,
  };
  return { source, summary, runtime, report };
}
