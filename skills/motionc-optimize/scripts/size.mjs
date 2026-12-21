import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative, isAbsolute, sep } from "node:path";
import { gzipSync } from "node:zlib";

/** @param {string} root */

function measure(root) {
  const totals = { js: 0, json: 0, files: 0, bytes: 0, gzip: 0 };
  /** @param {string} dir */
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", ".git"].includes(entry.name)) continue;
      if (entry.isSymbolicLink())
        throw Error("Use a deployment tree without symlinks");
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      if (!entry.isFile() || !/\.(?:[cm]?js|json)$/i.test(entry.name)) continue;
      const bytes = readFileSync(path);
      totals[/\.json$/i.test(entry.name) ? "json" : "js"] += bytes.length;
      totals.files++;
      totals.bytes += bytes.length;
      totals.gzip += gzipSync(bytes, { level: 9 }).length;
    }
  }
  walk(root);
  if (!totals.files) throw Error("No JavaScript or JSON files found");
  return totals;
}

const roots = process.argv.slice(2).map((p) => realpathSync(p));
if (roots.length !== 2 || roots.some((p) => !statSync(p).isDirectory()))
  throw Error("Usage: node size.mjs BASELINE_DIR CANDIDATE_DIR");
for (const [a, b] of [roots, [...roots].reverse()]) {
  const path = relative(a, b);
  if (!isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep))
    throw Error("Use separate build directories");
}
const [before, after] = roots.map(measure);
console.log(
  JSON.stringify({
    before,
    after,
    savedBytes: before.bytes - after.bytes,
    savedGzip: before.gzip - after.gzip,
  }),
);
