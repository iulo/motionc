// Exercise the installed plugins against a local Git remote, with no credentials.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

test("release-it skips maintenance and versions the whole workspace atomically", (t) => {
  mkdirSync("dist", { recursive: true });
  const temp = mkdtempSync(resolve("dist/release-test-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const cwd = join(temp, "work");
  mkdirSync(cwd);
  const output = join(temp, "output");
  const env = {
    ...process.env,
    GIT_ALLOW_PROTOCOL: "file",
    GITHUB_REF: "refs/heads/main",
    RUNNER_TEMP: temp,
    GITHUB_OUTPUT: output,
  };
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture");
  git("config", "commit.gpgSign", "false");
  git("config", "tag.gpgSign", "false");
  git("init", "--bare", "-q", join(temp, "origin.git"));
  git("remote", "add", "origin", join(temp, "origin.git"));
  cpSync(".release-it.json", join(cwd, ".release-it.json"));
  writeFileSync(join(cwd, "package.json"), '{"name":"fixture","private":true}');
  writeFileSync(join(cwd, "CHANGELOG.md"), "# Changelog\n");
  const workspaces = [
    "packages/runtime",
    "packages/core",
    "packages/figma",
    "packages/phaser",
    "packages/cli",
    "apps/figma-plugin",
    "apps/playground",
  ];
  for (const path of workspaces) {
    mkdirSync(join(cwd, path), { recursive: true });
    writeFileSync(join(cwd, path, "package.json"), '{"version":"0.1.3"}');
  }
  for (const path of [
    "README.md",
    "README.zh-CN.md",
    "docs/workspace.md",
    "packages/phaser/README.md",
    "apps/playground/demo.html",
  ]) {
    mkdirSync(join(cwd, path, ".."), { recursive: true });
    writeFileSync(join(cwd, path), "0.1.3\n");
  }
  git("add", ".");
  git("commit", "-qm", "feat: already released");
  git("tag", "v0.1.3");
  const check = (messages: string[], expected?: string) => {
    for (const message of messages)
      git("commit", "-qm", message, "--allow-empty");
    const head = git("rev-parse", "HEAD");
    writeFileSync(output, "");
    execFileSync(process.execPath, [resolve("tools/prepare-release.ts")], {
      cwd,
      env: { ...env, GITHUB_SHA: head },
    });
    assert.equal(
      readFileSync(output, "utf8"),
      expected ? "tag=v" + expected + "\n" : "",
    );
    assert.equal(git("rev-parse", expected ? "HEAD^" : "HEAD"), head);
    if (!expected) return;
    assert.equal(
      git("rev-parse", "v" + expected + "^{commit}"),
      git("rev-parse", "HEAD"),
    );
    assert.ok(
      readFileSync(join(cwd, "CHANGELOG.md"), "utf8").includes(
        "[" + expected + "]",
      ),
    );
    for (const path of workspaces)
      assert.equal(
        JSON.parse(readFileSync(join(cwd, path, "package.json"), "utf8"))
          .version,
        expected,
      );
    git("bundle", "verify", join(temp, "release.bundle"));
  };
  check([
    "docs: guide",
    "test: fixtures",
    "refactor: rename",
    "chore: tools",
    "ci: config",
  ]);
  check(["fix: rounding"], "0.1.4");
  check(["perf(runtime): reduce allocations"], "0.1.5");
  check(["fix: rounding", "feat(phaser): support offsets"], "0.2.0");
  check(["feat!: remove entry"], "1.0.0");
  check(
    ["refactor: replace API\n\nBREAKING CHANGE: older interface removed"],
    "2.0.0",
  );
  check([]);
  assert.equal(git("ls-remote", "origin"), "");
});
