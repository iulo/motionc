import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { bindUI } from "@motionc/figma";
import { inlineModule } from "./inline-module.mjs";

mkdirSync("dist", { recursive: true });
const read = (file) =>
  readFileSync(
    new URL("../../examples/bindings/" + file, import.meta.url),
    "utf8",
  );
const { clip, report } = bindUI(
  JSON.parse(read("add.json")),
  "figma",
  JSON.parse(read("targets.json")),
);
if (!clip) throw Error(JSON.stringify(report.issues));
const moduleURL = (text) =>
  JSON.stringify(
    "data:text/javascript;base64," + Buffer.from(text).toString("base64"),
  );
const motion = read("motion.mjs").replace('"@motionc/runtime"', () =>
  JSON.stringify(inlineModule("runtime.js")),
);
const page = read("index.html")
  .replace('"./cart.mjs"', () => moduleURL(read("cart.mjs")))
  .replace('"./motion.mjs"', () => moduleURL(motion))
  .replace('"__DATA__"', () =>
    JSON.stringify({ clip, report }).replaceAll("<", "\\u003c"),
  );
writeFileSync("dist/bindings.html", page);
writeFileSync("dist/bindings.runtime.json", JSON.stringify(clip));
writeFileSync("dist/bindings.report.json", JSON.stringify(report, null, 2));
console.log("Open dist/bindings.html in a browser.");
