import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { importFigma } from "@motionc/figma";
import { buildRuntime } from "@motionc/core";

import { inlineModule } from "./inline-module.mjs";

mkdirSync("dist/figma", { recursive: true });
const clips = {};
for (const name of ["spin", "stat", "slide", "fade"]) {
  const input = JSON.parse(
    readFileSync("../../examples/figma/" + name + ".json", "utf8"),
  );
  const source = importFigma(input);
  const runtime = buildRuntime(source);
  const sizes = [];
  for (const [kind, data] of Object.entries({ source, runtime })) {
    const text = JSON.stringify(data);
    writeFileSync("dist/figma/" + name + "." + kind + ".json", text);
    sizes.push([Buffer.byteLength(text), gzipSync(text, { level: 9 }).length]);
  }
  clips[name] = { source, runtime, sizes };
}
const page = readFileSync("demo.html", "utf8")
  .replace('"./sample.js"', () => JSON.stringify(inlineModule("sample.js")))
  .replace('"./runtime.js"', () => JSON.stringify(inlineModule("runtime.js")))
  .replace('"__CLIPS__"', () =>
    JSON.stringify(clips).replaceAll("<", "\\u003c"),
  );
writeFileSync("dist/demo.html", page);
console.log("Open dist/demo.html in a browser.");
