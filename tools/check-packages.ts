import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { packAll } from "./pack.ts";

// pnpm exposes its own settings to lifecycle scripts. npm rejects some
// of them (including allow-scripts) when run in an unrelated project.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !/^npm_config_/i.test(key)),
);
const temp = mkdtempSync(join(tmpdir(), "motionc-pack-"));
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const example = resolve("examples/bindings/add.json");
const targets = resolve("examples/bindings/targets.json");
const tsc = resolve("node_modules/typescript/bin/tsc");
function consumer(name: string, packages: string[], code: string) {
  const cwd = join(temp, name);
  mkdirSync(cwd);
  writeFileSync(join(cwd, "package.json"), '{"private":true,"type":"module"}');
  const run = (cmd: string, args: string[]) =>
    execFileSync(cmd, args, { cwd, env, encoding: "utf8", stdio: "inherit" });
  run("npm", [
    "install",
    "--no-audit",
    "--no-fund",
    "--ignore-scripts",
    name !== "full" ? "--offline" : "--prefer-offline",
    ...packages,
  ]);
  writeFileSync(join(cwd, "check.ts"), code);
  run(process.execPath, [
    tsc,
    "--strict",
    "--module",
    "nodenext",
    "--target",
    "es2022",
    "check.ts",
  ]);
  run(process.execPath, ["check.js"]);
  return { cwd, run };
}
try {
  const archives = process.argv[2]
    ? ["runtime", "compiler", "figma", "cli"].map((dir) => {
        const { name, version } = read(
          resolve("packages", dir, "package.json"),
        );
        return resolve(
          process.argv[2],
          name.replace(/^@/, "").replace("/", "-") + "-" + version + ".tgz",
        );
      })
    : packAll(join(temp, "tarballs"));
  const { cwd } = consumer(
    "player",
    [archives[0]],
    `
  import {createSampler, clipInfo, type RuntimeClip} from "@motionc/runtime";
  const clip: RuntimeClip = ${JSON.stringify((await import("@motionc/cli")).compileCapture(read(example)).runtime)};
  const at=createSampler(clip);
  const first=JSON.stringify(at(0));
  if(!clipInfo(clip).durationMs || first===JSON.stringify(at(300))) throw Error("frozen");
 `,
  );
  const lock = read(join(cwd, "package-lock.json"));
  assert.deepEqual(Object.keys(lock.packages).sort(), [
    "",
    "node_modules/@motionc/runtime",
  ]);
  const adapter = consumer(
    "phaser",
    [archives[0]],
    `
  import { bindPhaser, createPhaserBindings } from "@motionc/runtime/phaser";
  const dot = { x: 0, y: 0, scaleX: 1, scaleY: 1, angle: 0, alpha: 1 };
  const clip: Parameters<typeof bindPhaser>[0] = ["mc",100,0,[["dot",1,0]],[[0,0,0]],[[0,100]],[[0,10]],[[0,0]],["linear"]];
  const player=createPhaserBindings(clip);
  player.seek(100);
  player.bind("dot",dot,{write:"skipStatic"});
  if(dot.x!==10) throw Error("late target");
  player.dispose();
  const apply = bindPhaser(clip,{dot});
  apply(50);
  if(Number(dot.x)!==5) throw Error("Phaser binding");
 `,
  );
  assert.deepEqual(
    Object.keys(read(join(adapter.cwd, "package-lock.json")).packages).sort(),
    ["", "node_modules/@motionc/runtime"],
  );
  const full = consumer(
    "full",
    archives,
    `
  import { createSampler, indexedKey, sampleIndexed, type IndexedTrack } from "@motionc/runtime";
  import { createSampler as original, unpackClips, createBindings, createLoopClock } from "@motionc/cli/runtime";
  import {packClips, emitTrackList, buildRuntime, importCSS} from "@motionc/compiler";
  import {motionc} from "@motionc/compiler/vite";
  import {captureMotion} from "@motionc/figma";
  const source=emitTrackList([[[0,0],[10,2]]], "indexed");
  const [t]: IndexedTrack[]=(await import("data:text/javascript,"+encodeURIComponent(source))).default;
  const ease=(u:number)=>u*u;
  if(indexedKey(t,1)[1]!==2 || sampleIndexed(t,5,(a,b,_,u)=>a+(b-a)*ease(u))!==2*ease(.5)) throw Error("indexed");
  if(createSampler!==original || !captureMotion) throw Error("exports");
  const ir=importCSS("@keyframes a {from {opacity:0} to {opacity:1}}",1000);
  const output=motionc().transform(JSON.stringify(ir),"clip.motion.json")!;
  if(output.code!==JSON.stringify(buildRuntime(ir))) throw Error("Vite");
  const [clip]=unpackClips(packClips([buildRuntime(ir)]));
  const player=createBindings(clip);
  player.seek(createLoopClock(clip, 0)(125));
  player.dispose();
  if(createSampler(buildRuntime(ir))(0)[0].values.opacity!==0) throw Error("compile");
 `,
  );
  for (const name of [
    "@motionc/cli",
    "@motionc/figma",
    "@motionc/runtime",
    "@motionc/compiler",
  ]) {
    const path = join(full.cwd, "node_modules", name);
    const pkg = read(join(path, "package.json"));
    for (const [dep, version] of Object.entries(pkg.dependencies ?? {})) {
      if (dep.startsWith("@motionc/"))
        assert.equal(
          version,
          read(join(full.cwd, "node_modules", dep, "package.json")).version,
        );
    }
    if (name === "@motionc/cli")
      for (const skill of [
        "motionc-capture",
        "motionc-bind",
        "motionc-optimize",
        "motionc-verify",
      ])
        assert.ok(
          readFileSync(
            join(path, "skills", skill, "SKILL.md"),
            "utf8",
          ).includes(skill),
        );
  }
  const cli = read(join(full.cwd, "node_modules/@motionc/cli/package.json"));
  assert.equal(cli.name, "@motionc/cli");
  assert.deepEqual(cli.bin, { motionc: "bin/motionc.js" });
  assert.ok(
    !read(join(full.cwd, "package-lock.json")).packages["node_modules/motionc"],
  );
  const mc = join(full.cwd, "node_modules/.bin/motionc");
  // Exercise the actual npm bin from outside the source tree.
  full.run(mc, ["skills", "install"]);
  const installed = join(full.cwd, ".agents/skills");
  for (const key of ["capture", "bind", "optimize", "verify"]) {
    const entry = "motionc-" + key + "/SKILL.md";
    assert.deepEqual(
      readFileSync(join(installed, entry)),
      readFileSync(join("skills", entry)),
    );
  }
  const size = join(installed, "motionc-optimize/scripts/size.mjs");
  const roots = ["base", "candidate"].map((id, i) => {
    const dir = join(full.cwd, id);
    mkdirSync(dir);
    writeFileSync(join(dir, "app.js"), "x".repeat(12 - i * 4));
    writeFileSync(join(dir, "data.json"), "{}");
    writeFileSync(join(dir, "art.png"), "x".repeat(500 * i));
    return dir;
  });
  const measured = JSON.parse(
    execFileSync(process.execPath, [size, ...roots], { encoding: "utf8" }),
  );
  assert.equal(measured.savedBytes, 4);
  assert.equal(measured.before.bytes, 14);
  assert.notEqual(
    spawnSync(process.execPath, [size, roots[0], roots[0]]).status,
    0,
  );
  full.run(mc, ["capture", example, "-o", "clip"]);
  assert.equal(read(join(full.cwd, "clip/report.json")).timelineExact, true);
  full.run(mc, [
    "bind",
    "clip/source.json",
    targets,
    "--format",
    "figma",
    "-o",
    "bound.json",
  ]);
  assert.equal(read(join(full.cwd, "bound.json"))[0], "mc");
  full.run(mc, ["import", "clip/source.json", "-o", "ir.json"]);
  full.run(mc, ["optimize", "ir.json", "--lossless", "-o", "shared.json"]);
  full.run(mc, [
    "build",
    "shared.json",
    "--target",
    "runtime",
    "-o",
    "candidate.json",
  ]);
  const verify = () =>
    spawnSync(mc, ["verify", "ir.json", "candidate.json", "--exact"], {
      cwd: full.cwd,
      encoding: "utf8",
    });
  const ok = verify();
  assert.equal(ok.status, 0);
  assert.equal(JSON.parse(ok.stdout).ok, true);
  const file = join(full.cwd, "candidate.json");
  const bad = read(file);
  bad[1] += 1;
  writeFileSync(file, JSON.stringify(bad));
  const rejected = verify();
  assert.equal(rejected.status, 3);
  assert.equal(JSON.parse(rejected.stdout).ok, false);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
