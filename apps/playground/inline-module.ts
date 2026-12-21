import { buildSync } from "esbuild";

// Keep browser code and untrusted JSON separate, including on file://.
export function inlinePage(template: string, entry: string, payload: unknown) {
  if (!template.includes("<!-- MOTIONC_PAGE -->"))
    throw Error("Missing page entry for " + entry);
  const bundle = buildSync({
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    platform: "browser",
    write: false,
    target: "es2022",
    supported: { "inline-script": true },
  });
  const json = JSON.stringify(payload).replaceAll("<", "\\u003c");
  return template.replace(
    "<!-- MOTIONC_PAGE -->",
    () => `<script id="payload" type="application/json">${json}</script>
<script type="module">${bundle.outputFiles[0].text}</script>`,
  );
}
