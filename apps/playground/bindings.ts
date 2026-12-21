import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { bindUI } from "@motionc/figma";
import { inlinePage } from "./inline-module.ts";

mkdirSync("dist", { recursive: true });
const read = (file: string) =>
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
const payload = { clip, report };
export type BindingDemo = typeof payload;
const page = inlinePage(
  read("index.html"),
  "../../examples/bindings/page.ts",
  payload,
);
writeFileSync("dist/bindings.html", page);
writeFileSync("dist/bindings.runtime.json", JSON.stringify(clip));
writeFileSync("dist/bindings.report.json", JSON.stringify(report, null, 2));
console.log("Open dist/bindings.html in a browser.");
