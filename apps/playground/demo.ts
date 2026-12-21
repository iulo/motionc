import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { importFigma } from "@motionc/figma";
import { buildRuntime } from "@motionc/compiler";

import { inlinePage } from "./inline-module.ts";

mkdirSync("dist/figma", { recursive: true });
export type DemoClips = Record<
  string,
  {
    source: ReturnType<typeof importFigma>;
    runtime: ReturnType<typeof buildRuntime>;
    sizes: [number, number][];
  }
>;
const clips: DemoClips = {};
for (const name of ["spin", "stat", "slide", "fade"]) {
  const input = JSON.parse(
    readFileSync("../../examples/figma/" + name + ".json", "utf8"),
  );
  const source = importFigma(input);
  const runtime = buildRuntime(source);
  const sizes: [number, number][] = [];
  for (const [kind, data] of Object.entries({ source, runtime })) {
    const text = JSON.stringify(data);
    writeFileSync("dist/figma/" + name + "." + kind + ".json", text);
    sizes.push([Buffer.byteLength(text), gzipSync(text, { level: 9 }).length]);
  }
  clips[name] = { source, runtime, sizes };
}
const page = inlinePage(
  readFileSync("demo.html", "utf8"),
  "demo-page.ts",
  clips,
);
writeFileSync("dist/demo.html", page);
console.log("Open dist/demo.html in a browser.");
