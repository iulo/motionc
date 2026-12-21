import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { buildRuntime, expandRuntime, verifyExact } from "@motionc/compiler";
import { inlinePage } from "../inline-module.ts";
import { cases, type CompiledCase } from "./cases.ts";
mkdirSync("dist/references", { recursive: true });
rmSync("dist/references/report.json", { force: true });
const compiled = cases.map((item): CompiledCase => {
  const c: CompiledCase = {
    ...item,
    runtime: JSON.parse(
      JSON.stringify(buildRuntime(item.ir, { precision: "exact" })),
    ),
    sizes: [],
  };
  if (!verifyExact(c.ir, expandRuntime(c.runtime)).ok)
    throw Error("Roundtrip failed: " + c.id);

  for (const type of ["ir", "runtime", "input"] as const) {
    if (!c[type]) continue;
    const data = JSON.stringify(c[type]);
    writeFileSync("dist/references/" + c.id + "." + type + ".json", data);
    if (type !== "input")
      c.sizes.push([
        Buffer.byteLength(data),
        gzipSync(data, { level: 9 }).length,
      ]);
  }
  return c;
});
const html = readFileSync("references/index.html", "utf8").replace(
  "<!-- PRIMER_REFERENCE -->",
  () => "<style>" + readFileSync("references/primer.css", "utf8") + "</style>",
);
const page = inlinePage(html, "references/page.ts", compiled);
writeFileSync("dist/references.html", page);
