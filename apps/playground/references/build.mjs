import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { buildRuntime, expandRuntime, verifyExact } from "@motionc/core";
import { inlineModule } from "../inline-module.mjs";
import { cases } from "./cases.mjs";
mkdirSync("dist/references", { recursive: true });
rmSync("dist/references/report.json", { force: true });
for (const c of cases) {
  c.runtime = JSON.parse(JSON.stringify(buildRuntime(c.ir)));
  if (!verifyExact(c.ir, expandRuntime(c.runtime)).ok)
    throw Error("Roundtrip failed: " + c.id);
  c.sizes = [];
  for (const type of ["ir", "runtime", "input"]) {
    if (!c[type]) continue;
    const data = JSON.stringify(c[type]);
    writeFileSync("dist/references/" + c.id + "." + type + ".json", data);
    if (type !== "input")
      c.sizes.push([
        Buffer.byteLength(data),
        gzipSync(data, { level: 9 }).length,
      ]);
  }
}
const html = readFileSync("references/index.html", "utf8")
  .replace(
    "<!-- PRIMER_REFERENCE -->",
    () =>
      "<style>" +
      readFileSync("references/primer.css", "utf8") +
      "</style>",
  )
  .replace('"./player.mjs"', () =>
    JSON.stringify(
      "data:text/javascript;base64," +
        readFileSync("references/player.mjs").toString("base64"),
    ),
  )
  .replace('"./runtime.js"', () => JSON.stringify(inlineModule("runtime.js")))
  .replace('"./sample.js"', () => JSON.stringify(inlineModule("sample.js")))
  .replace('"__CASES__"', () =>
    JSON.stringify(cases).replaceAll("<", "\\u003c"),
  );
writeFileSync("dist/references.html", html);
