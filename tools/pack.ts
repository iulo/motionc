import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function packAll(out: string) {
  mkdirSync(out, { recursive: true });
  const tarballs = [];
  for (const name of ["runtime", "core", "figma", "cli", "phaser"]) {
    const cwd = resolve("packages", name);
    const pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
    execFileSync("pnpm", ["pack", "--pack-destination", out], {
      cwd,
      stdio: "inherit",
    });
    tarballs.push(
      join(
        out,
        pkg.name.replace(/^@/, "").replace("/", "-") +
          "-" +
          pkg.version +
          ".tgz",
      ),
    );
  }
  return tarballs;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
  packAll(resolve("dist/packages"));
