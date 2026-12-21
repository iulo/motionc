import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const agents = new Map([
  ["codex", ".agents"],
  ["grok", ".agents"],
  ["cursor", ".cursor"],
  ["claude", ".claude"],
]);
const names = ["capture", "bind", "optimize", "verify"].map(
  (key) => "motionc-" + key,
);
export const skillsHelp = ` skills list
 skills install [NAME ...] [--agent codex|claude|cursor|grok] [--global] [--dry-run]
   Defaults to all four skills in .agents/skills under the current directory.
   Names: capture, bind, optimize, verify (also accepts motionc- prefixes).`;

function usage(reason: string): never {
  process.exitCode = 2;
  throw Error(reason + "\n" + skillsHelp);
}

// A source checkout may not have run prepack yet. Never look in the
// consuming project's skills directory for an installed package.
function sourceRoot() {
  const pkg = resolve(import.meta.dirname, "..");
  const root = resolve(pkg, "../..");
  return join(pkg === join(root, "packages", "cli") ? root : pkg, "skills");
}

export function skills(args: string[]) {
  const {
    positionals: [action, ...selected],
    values,
  } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      agent: { type: "string" },
      global: { type: "boolean" },
      "dry-run": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(skillsHelp);
  if (action === "list" && selected.length === 0 && !Object.keys(values).length)
    return console.log(JSON.stringify({ skills: names }));
  if (action !== "install") usage("Expected skills list or skills install.");
  const folder = agents.get(values.agent ?? "codex");
  if (!folder) usage("Unknown agent.");
  const requested = selected.map((key) =>
    key.startsWith("motionc-") ? key : "motionc-" + key,
  );
  if (requested.some((name) => !names.includes(name))) usage("Unknown skill.");
  const scope = values.global ? homedir() : process.cwd();
  const destination = join(scope, folder, "skills");
  const dryRun = values["dry-run"] ?? false;
  const dirs = new Set([join(scope, folder), destination]);
  const files = [];
  const selectedNames = new Set(requested.length ? requested : names);
  for (const name of selectedNames) {
    dirs.add(join(destination, name));
    const paths = ["SKILL.md"];
    if (name === "motionc-optimize") {
      dirs.add(join(destination, name, "scripts"));
      paths.push("scripts/size.mjs");
    }
    for (const file of paths) {
      const path = join(destination, name, file);
      const bytes = readFileSync(join(sourceRoot(), name, file));
      files.push({ path, bytes });
    }
  }

  // Preflight the whole selection, including dangling symlinks, before
  // creating anything. Repeating an identical install is safe.
  const missing: string[] = [];
  for (const path of dirs) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) missing.push(path);
    else if (!stat.isDirectory())
      throw Error("Expected a real directory: " + path);
  }
  const pending = files.filter(({ path, bytes }) => {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return true;
    if (!stat.isFile() || !readFileSync(path).equals(bytes))
      throw Error(
        "Refusing to replace " + path + ". Back up or move it first.",
      );
    return false;
  });
  if (!dryRun) {
    for (const path of missing) mkdirSync(path);
    for (const { path, bytes } of pending)
      writeFileSync(path, bytes, { flag: "wx" });
  }
  console.log(
    JSON.stringify({
      destination,
      skills: [...selectedNames],
      dryRun,
      files: pending.map((f) => f.path),
    }),
  );
}
