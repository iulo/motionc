// Run in the tagged release job, after verifying SHA256SUMS.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";

const ref = process.env.GITHUB_REF_NAME;
const cliOnly = ref?.startsWith("cli-");
const tag = ref?.replace(/^cli-/, "");
if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw Error("Expected a release tag");
const version = tag.slice(1);
const pending = [];
const stage = Boolean(process.env.NODE_AUTH_TOKEN);
const summary = (line) =>
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + "\n");
let first = false;
for (const pkg of ["runtime", "core", "figma", "phaser", "cli"]) {
  const name = "@motionc/" + pkg;
  if (cliOnly && pkg !== "cli") {
    const response = await fetch(
      "https://registry.npmjs.org/" + name.replace("/", "%2f") + "/" + version,
    );
    if (!response.ok || (await response.json()).version !== version)
      throw Error("Missing published sibling " + name + "@" + version);
    continue;
  }
  const file =
    "./dist/release/" +
    name.replace(/^@/, "").replace("/", "-") +
    "-" +
    version +
    ".tgz";
  const response = await fetch(
    "https://registry.npmjs.org/" + name.replace("/", "%2f"),
  );
  if (response.status === 404) first = true;
  else {
    if (!response.ok) throw Error("Registry lookup failed for " + name);
    const existing = (await response.json()).versions?.[version];
    if (existing) {
      const digest =
        "sha512-" +
        createHash("sha512").update(readFileSync(file)).digest("base64");
      if (digest !== existing.dist.integrity)
        throw Error("Conflicting published bytes for " + name);
      summary(name + " already matches the release.");
      continue;
    }
  }
  pending.push([name, file]);
}
if (first && !stage) {
  summary(
    "npm pending. Configure NPM_STAGE_TOKEN for the first submission and rerun this tag. No packages submitted.",
  );
  console.warn(
    "::warning::npm not configured for first publication. See job summary.",
  );
} else {
  for (const [name, file] of pending) {
    const args = stage ? ["stage", "publish"] : ["publish"];
    execFileSync(
      "npm",
      [
        ...args,
        file,
        "--ignore-scripts",
        "--access",
        "public",
        "--registry=https://registry.npmjs.org/",
      ],
      { stdio: "inherit" },
    );
    summary(
      name + (stage ? " staged for maintainer approval." : " published."),
    );
  }
}
