import { buildSync } from "esbuild";

// Resolve public workspace entries and their transitive imports into one
// self-contained ESM URL for file:// playback.
export function inlineModule(name) {
  const entry = {
    "sample.js": "@motionc/core/sample",
    "runtime.js": "@motionc/runtime",
  }[name];
  if (!entry) throw Error("Unknown inline module: " + name);
  const result = buildSync({
    entryPoints: [entry],
    platform: "browser",
    format: "esm",
    bundle: true,
    write: false,
  });
  return (
    "data:text/javascript;base64," +
    Buffer.from(result.outputFiles[0].contents).toString("base64")
  );
}
