import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
function cli(code: number, ...args: string[]) {
  const r = spawnSync(process.execPath, ["packages/cli/dist/cli.js", ...args], {
    encoding: "utf8",
  });
  assert.equal(r.status, code, r.stderr);
  return r.stdout;
}
for (const file of ["dot.css", "pulse.json"])
  test("pipeline " + file, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "motionc-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const src = join(dir, "source.json"),
      opt = join(dir, "opt.json");
    function build() {
      cli(
        0,
        "import",
        "examples/" + file,
        ...(file.endsWith("css") ? ["--duration", "1000", "--loop"] : []),
        "-o",
        src,
      );
      const before = JSON.parse(cli(0, "analyze", src));
      cli(0, "optimize", src, "--lossless", "-o", opt);
      const after = JSON.parse(cli(0, "analyze", opt));
      assert.ok(after.rawBytes > 0 && before.gzipBytes > 0);
      assert.equal(JSON.parse(cli(0, "verify", src, opt)).ok, true);
      return cli(0, "build", opt, "--target", "json");
    }
    assert.equal(build(), build());
    const bad = JSON.parse(readFileSync(opt, "utf8"));
    bad.tracks[0][0][1] += 0.1;
    writeFileSync(opt, JSON.stringify(bad));
    assert.equal(JSON.parse(cli(3, "verify", src, opt)).ok, false);
    cli(2, "optimize", src);
    cli(1, "import", src);
    assert.match(cli(0, "--help"), /lossless/);
  });

test("build emits importable modules from either IR or compact JSON", async () => {
  const dir = mkdtempSync(join(tmpdir(), "motionc-module-"));
  try {
    const src = join(dir, "ir.json"),
      clip = join(dir, "clip.json");
    cli(0, "import", "examples/dot.css", "--duration", "1000", "-o", src);
    cli(0, "build", src, "--target", "runtime", "-o", clip);
    for (const kind of ["indexed", "module"]) {
      const out = join(dir, kind + ".mjs");
      cli(0, "build", clip, "--target", kind, "-o", out);
      const mod = await import(pathToFileURL(out).href);
      assert.equal(mod.timeline.duration, 1000);
      assert.deepEqual(
        (
          await import(
            "data:text/javascript;base64," +
              Buffer.from(cli(0, "build", src, "--target", kind)).toString(
                "base64",
              )
          )
        ).default,
        mod.default,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("precision is scoped to runtime builds and strict verification detects rounding", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "motionc-precision-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const src = join(dir, "ir.json"),
    out = join(dir, "out.json");
  const ir = JSON.parse(cli(0, "import", "examples/pulse.json"));
  ir.tracks[0][0][1] = 0.123456789;
  writeFileSync(src, JSON.stringify(ir));
  const args = ["build", src, "--target", "runtime"];
  cli(0, ...args, "-o", out);
  assert.equal(JSON.parse(cli(0, "verify", src, out)).mode, "balanced");
  cli(3, "verify", src, out, "--exact");
  const bad = JSON.parse(readFileSync(out, "utf8"));
  bad[5][0][0] += 0.001;
  writeFileSync(out, JSON.stringify(bad));
  cli(3, "verify", src, out);
  cli(0, ...args, "--precision", "exact", "-o", out);
  cli(0, "verify", src, out, "--exact");
  cli(2, ...args, "--precision", "fast");
  cli(2, "build", src, "--target", "json", "--precision", "exact");
});
