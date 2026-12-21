import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { type TestContext } from "node:test";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "motionc skills "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "project");
  const home = join(root, "home");
  mkdirSync(cwd);
  mkdirSync(home);
  const run = (status: number, ...args: string[]) => {
    const r = spawnSync(
      process.execPath,
      [resolve("packages/cli/dist/cli.js"), "skills", ...args],
      {
        cwd,
        encoding: "utf8",
        env: { ...process.env, HOME: home, USERPROFILE: home },
      },
    );
    assert.equal(r.status, status, r.stderr);
    return JSON.parse(status ? r.stderr : r.stdout);
  };
  return { cwd, home, run };
}

test("skills list, preview and repeat installation are offline and non-destructive", (t) => {
  const { cwd, home, run } = fixture(t);
  const { skills } = run(0, "list");
  assert.deepEqual(skills, [
    "motionc-capture",
    "motionc-bind",
    "motionc-optimize",
    "motionc-verify",
  ]);
  const plan = run(0, "install", "--dry-run");
  assert.equal(plan.dryRun, true);
  assert.equal(plan.files.length, 5);
  assert.ok(!existsSync(join(cwd, ".agents")));
  assert.deepEqual(run(0, "install").files, plan.files);
  assert.deepEqual(run(0, "install").files, []);
  assert.ok(!existsSync(join(home, ".agents")));
  assert.deepEqual(
    readFileSync(join(cwd, ".agents/skills/motionc-optimize/scripts/size.mjs")),
    readFileSync("skills/motionc-optimize/scripts/size.mjs"),
  );
});

test("skills resolve known targets and scope only selected names", (t) => {
  const { cwd, home, run } = fixture(t);
  assert.deepEqual(
    run(0, "install", "bind", "motionc-bind", "--global", "--agent", "claude")
      .skills,
    ["motionc-bind"],
  );
  assert.ok(existsSync(join(home, ".claude/skills/motionc-bind/SKILL.md")));
  assert.ok(!existsSync(join(cwd, ".claude")));
  run(0, "install", "motionc-verify", "--agent", "cursor");
  assert.ok(existsSync(join(cwd, ".cursor/skills/motionc-verify/SKILL.md")));
  run(0, "install", "capture", "--agent", "grok");
  assert.ok(existsSync(join(cwd, ".agents/skills/motionc-capture/SKILL.md")));
});

test("skills reject invalid input and preflight conflicts before creating files", (t) => {
  const { cwd, run } = fixture(t);
  for (const args of [
    ["../bind"],
    ["--agent", "../unknown"],
    ["--output", "somewhere"],
    ["--force"],
  ])
    run(2, "install", ...args);
  assert.ok(!existsSync(join(cwd, ".agents")));
  const dir = join(cwd, ".agents/skills/motionc-verify");
  mkdirSync(dir, { recursive: true });
  const local = join(dir, "SKILL.md");
  writeFileSync(local, "local edits");
  assert.match(run(1, "install").error, /Refusing/);
  assert.equal(readFileSync(local, "utf8"), "local edits");
  for (const name of ["capture", "bind", "optimize"])
    assert.ok(!existsSync(join(cwd, ".agents/skills/motionc-" + name)));
});

test(
  "skills never follow destination links",
  { skip: process.platform === "win32" },
  (t) => {
    const { cwd, home, run } = fixture(t);
    symlinkSync(home, join(cwd, ".agents"));
    run(1, "install");
    assert.ok(!existsSync(join(home, "skills")));
    const dir = join(cwd, ".claude/skills/motionc-bind");
    mkdirSync(dir, { recursive: true });
    symlinkSync(join(home, "new-file"), join(dir, "SKILL.md"));
    run(1, "install", "bind", "--agent", "claude");
    assert.ok(!existsSync(join(home, "new-file")));
  },
);
