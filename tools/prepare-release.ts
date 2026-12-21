// Runs only in a disposable, read-only checkout. The write job receives
// a single verified commit and tag, never the checkout or its credentials.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8" }).trim();
const version = () =>
  JSON.parse(readFileSync("packages/runtime/package.json", "utf8")).version;
const { GITHUB_SHA, GITHUB_OUTPUT, GITHUB_REF, RUNNER_TEMP } = process.env;
assert(
  GITHUB_SHA &&
    GITHUB_OUTPUT &&
    RUNNER_TEMP &&
    GITHUB_REF === "refs/heads/main",
);
assert.equal(git("rev-parse", "HEAD"), GITHUB_SHA);
assert.equal(git("rev-parse", "--is-shallow-repository"), "false");
const previous = "v" + version();
assert.match(previous, /^v\d+\.\d+\.\d+$/);

// The original v0.1.2 predates the author rewrite. Use its tree-identical
// counterpart only in this runner, without retargeting the published tag.
const base = "2c4fa98a9265f8f9ea92580016e607bbcaaf9c57";
const original = git("rev-parse", "refs/tags/" + previous);
if (previous === "v0.1.2") {
  assert.equal(
    git("rev-parse", previous + "^{tree}"),
    git("rev-parse", base + "^{tree}"),
  );
  git("merge-base", "--is-ancestor", base, "HEAD");
  git("tag", "-f", previous, base);
}
try {
  assert.equal(
    git("describe", "--tags", "--match", "v[0-9]*", "--abbrev=0"),
    previous,
  );
  execFileSync("pnpm", ["exec", "release-it", "--ci", "--quiet"], {
    stdio: "inherit",
  });
} finally {
  if (previous === "v0.1.2")
    git("update-ref", "refs/tags/" + previous, original, base);
}
assert.equal(git("status", "--porcelain"), "");
if (git("rev-parse", "HEAD") === GITHUB_SHA) {
  console.log("No release required since " + previous);
} else {
  const tag = "v" + version();
  assert.match(tag, /^v\d+\.\d+\.\d+$/);
  assert.notEqual(tag, previous);
  assert.equal(git("rev-parse", "HEAD^"), GITHUB_SHA);
  assert.equal(git("rev-parse", tag + "^{commit}"), git("rev-parse", "HEAD"));
  git(
    "bundle",
    "create",
    join(RUNNER_TEMP, "release.bundle"),
    "refs/tags/" + tag,
    "^" + GITHUB_SHA,
  );
  appendFileSync(GITHUB_OUTPUT, "tag=" + tag + "\n");
  console.log("Prepared " + tag);
}
