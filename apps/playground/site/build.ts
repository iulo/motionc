import { buildSync } from "esbuild";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const out = "../../dist/site";
mkdirSync(out, { recursive: true });
for (const file of ["index.html", "style.css"])
  copyFileSync("site/" + file, out + "/" + file);
copyFileSync("dist/bindings.html", out + "/bindings.html");
const samples = Object.fromEntries(
  ["spin", "stat", "slide", "fade"].map((k) => [
    k,
    JSON.parse(readFileSync("../../examples/figma/" + k + ".json", "utf8")),
  ]),
);
const player = buildSync({
  stdin: {
    contents: 'export {createSampler} from "@motionc/runtime"',
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: "esm",
  minify: true,
  write: false,
  target: "es2022",
}).outputFiles[0].contents;
buildSync({
  entryPoints: ["site/app.ts", "site/compile.ts"],
  outdir: out,
  bundle: true,
  minify: true,
  target: "es2022",
  format: "esm",
  platform: "browser",
  define: {
    SAMPLES: JSON.stringify(samples),
    PLAYER_GZIP: String(gzipSync(player).length),
    VERSION: JSON.stringify(
      JSON.parse(readFileSync("package.json", "utf8")).version,
    ),
  },
});
