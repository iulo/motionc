// Run in the tagged release job, after verifying SHA256SUMS.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";

const ref = process.env.GITHUB_REF_NAME;
const cliOnly = ref?.startsWith("cli-");
const tag = ref?.replace(/^cli-/, "");
if (!tag || !/^v\d+\.\d+\.\d+$/.test(tag))
  throw Error("Expected a release tag");
const version = tag.slice(1);
const pending = [];
if (
  !process.env.ACTIONS_ID_TOKEN_REQUEST_URL ||
  !process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN ||
  process.env.NODE_AUTH_TOKEN ||
  process.env.NPM_TOKEN
)
  throw Error("Expected GitHub Actions OIDC without an npm token");
const output = process.env.GITHUB_STEP_SUMMARY;
if (!output) throw Error("Missing job summary path");
const summary = (line: string) => appendFileSync(output, line + "\n");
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
  if (!response.ok) throw Error("Expected an existing npm package " + name);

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
  pending.push([name, file]);
}
for (const [name, file] of pending) {
  execFileSync(
    "npm",
    [
      "publish",
      file,
      "--ignore-scripts",
      "--access",
      "public",
      "--registry=https://registry.npmjs.org/",
    ],
    { stdio: "inherit" },
  );
  summary(name + " published with OIDC.");
}
