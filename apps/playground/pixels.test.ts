import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PNG } from "pngjs";
import { compare, render } from "./pixels.ts";
const fixture = (name: string) =>
  JSON.parse(readFileSync("../../examples/" + name + ".json", "utf8"));
const clip = fixture("orbit");
function temp(t: import("node:test").TestContext) {
  const path = mkdtempSync(join(tmpdir(), "motionc-pixel-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
test("exact RGBA and threshold are distinct", () => {
  const a = new PNG({ width: 2, height: 1 }),
    b = new PNG({ width: 2, height: 1 });
  a.data.fill(0);
  b.data.fill(0);
  b.data[0] = 2;
  b.data[7] = 3;
  assert.deepEqual(compare(a, b).metrics, {
    changed: 2,
    gt2: 1,
    max: 3,
    total: 5,
  });
  assert.throws(() => compare(a, new PNG({ width: 1, height: 1 })));
});
test("ellipse, translation, pivot, loop and deliberate reference mismatch", async (t) => {
  const scene = fixture("scene"),
    dir = temp(t);
  scene.layers[0].children[0].matrix[4] = 0;
  const bad = new PNG({ width: scene.width, height: scene.height });
  bad.data.fill(0);
  scene.references = [{ time: 0, png: PNG.sync.write(bad).toString("base64") }];
  const result = await render(clip, scene, dir);
  assert.equal(result.lossless, true);
  assert.equal(result.motionDetected, true);
  assert.equal(result.referenceExact, false);
  const read = (time: number) =>
    PNG.sync.read(readFileSync(join(dir, "compiled-" + time + ".png")));
  const start = read(0);
  assert.equal(compare(start, read(2000)).metrics.changed, 0);
  assert.ok(compare(start, read(1000)).metrics.changed > 500);
  const rgb = (img: Pick<PNG, "data" | "width">, x: number, y: number) =>
    img.data
      .subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 3)
      .toString("hex");
  assert.equal(rgb(start, 29, 42), "172135");
  assert.equal(rgb(start, 81, 52), "ffdb74");
  assert.equal(rgb(read(1000), 81, 52), "172135");
});
test("alpha mask clips a mirrored child on a translated parent", async (t) => {
  const scene = fixture("scene"),
    parent = scene.layers[0],
    dir = temp(t);
  const mask = new PNG({ width: 104, height: 84 });
  mask.data.fill(0);
  for (let i = 0; i < 104 * 84; i++)
    if (i % 104 < 52) mask.data[4 * i + 3] = 255;
  parent.mask = {
    type: "alpha",
    x: 0,
    y: 0,
    width: 104,
    height: 84,
    png: PNG.sync.write(mask).toString("base64"),
  };
  parent.children[0].matrix = [-1, 0, 0, 1, 86, 21];
  scene.times = [0, 1000];
  const result = await render(clip, scene, dir);
  assert.equal(result.lossless, true);
  const { data } = PNG.sync.read(readFileSync(join(dir, "compiled-0.png")));
  const color = (x: number) =>
    data.subarray((52 * 160 + x) * 4, (52 * 160 + x) * 4 + 3).toString("hex");
  assert.equal(color(60), "ffdb74");
  assert.equal(color(90), "172135");
});
test("reject missing bindings, unknown code and network CSS", async (t) => {
  const dir = temp(t),
    scene = fixture("scene");
  await assert.rejects(
    render(
      clip,
      { ...scene, layers: [{ id: "empty", width: 10, height: 10 }] },
      dir,
    ),
    /missing scene layer/,
  );
  const malicious = fixture("orbit");
  malicious.nodes[0].codeSnippets.css =
    malicious.nodes[0].codeSnippets.css.replace(
      "rotate(var(--rotate-transform))",
      "url(resource)",
    );
  await assert.rejects(render(malicious, scene, dir), /unsafe/);
});
