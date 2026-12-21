import assert from "node:assert/strict";
import test from "node:test";
import { expandRuntime, importCSS, verifyExact } from "@motionc/compiler";
import { hostModules, motionc } from "@motionc/compiler/vite";

test("Vite compiles IR before JSON processing and ignores unrelated imports", () => {
  const ir = importCSS("@keyframes dot {from {opacity:0} to {opacity:1}}", 320);
  const plugin = motionc();
  const id = "dot.motion.json";
  for (const path of ["dot.json", id + "?raw", id + "?url", "\0" + id])
    assert.equal(plugin.transform("invalid", path), undefined);
  const output = plugin.transform("\uFEFF" + JSON.stringify(ir), id)!;
  assert.ok(verifyExact(ir, expandRuntime(JSON.parse(output.code))).ok);
  for (const invalid of ["{", "{}", "null"])
    assert.throws(() => plugin.transform(invalid, id), /dot\.motion\.json/);
});

test("build-only host modules keep JSON and script hooks separate", () => {
  const emit = () => "export default 1";
  const p = hostModules(
    new Map([
      ["a.ts", emit],
      ["b.json", emit],
    ]),
  );
  assert.equal(p.apply, "build");
  assert.equal(p.load("a.ts"), emit());
  assert.equal(p.load("b.json"), undefined);
  assert.equal(p.transform.handler("", "b.json"), emit());
  for (const id of ["a.ts", "other.json", "b.json?raw"])
    assert.equal(p.transform.handler("", id), undefined);
});
