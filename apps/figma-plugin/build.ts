import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
const out = "dist";
mkdirSync(out, { recursive: true });
copyFileSync("manifest.json", out + "/manifest.json");
const options = { bundle: true, format: "iife", platform: "browser" } as const;
await build({
  ...options,
  entryPoints: ["main.ts"],
  target: "es2017",
  outfile: out + "/code.js",
});
const bundle = await build({
  ...options,
  entryPoints: ["ui.ts"],
  target: "es2022",
  minify: true,
  write: false,
});
const html = readFileSync("ui.html", "utf8");
writeFileSync(
  out + "/ui.html",
  html.replace("/* BUNDLE */", () => bundle.outputFiles[0].text),
);
