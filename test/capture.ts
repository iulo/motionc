import test from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import {
  captureMotion,
  compileCapture,
  expandRuntime,
  bindUI,
  importFigma,
  verifyExact,
} from "@motionc/cli";
import { figmaLink } from "@motionc/cli/figma-link";

const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const url = "https://www.figma.com/design/abc/Frame?node-id=1-380&t=foo";
const dev = read("examples/orbit.json");
function tree() {
  const root = read("examples/figma/spin.json").nodes[0];
  root.timelines = [{ id: "t", duration: 10 }];
  root.animationStyles = [{ name: "Spin", type: "FIGMA" }];
  return root;
}
function cli(status: number, ...args: string[]) {
  const r = spawnSync(process.execPath, ["packages/cli/dist/cli.js", ...args], {
    encoding: "utf8",
  });
  assert.equal(r.status, status, r.stderr);
  return r.stdout;
}
test("links require an unambiguous design node", () => {
  assert.deepEqual(figmaLink(url), { fileKey: "abc", nodeId: "1:380" });
  assert.deepEqual(
    figmaLink("https://figma.com/file/abc?node-id=1%3A380"),
    figmaLink(url),
  );
  for (const bad of [
    url.replace(".com", ".com.fake"),
    url.replace("https:", "http:"),
    url.replace("design", "community"),
    url.split("?")[0],
    url + "&node-id=1-2",
    url.replace("380", "3%27"),
  ])
    assert.throws(() => figmaLink(bad));
});
test("generated body checks target, compiles root and converts native rotation", async () => {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const body = cli(0, "capture-script", url, "--loop");
  const run = new AsyncFunction("figma", body);
  await assert.rejects(run({ fileKey: "bad" }), /Wrong Figma/);
  await assert.rejects(
    run({ getNodeByIdAsync: async () => null }),
    /unavailable/,
  );
  const node = tree(),
    original = structuredClone(node);
  const result = await run({
    fileKey: "abc",
    getNodeByIdAsync: async (id: string) => {
      assert.equal(id, node.id);
      return node;
    },
  });
  assert.deepEqual(node, original);
  assert.equal(result.source.loop, true);
  assert.equal(result.source.easingAt, "end");
  assert.equal(result.styles[0].name, "Spin");
  const out = compileCapture(result, figmaLink(url));
  assert.equal(out.report.timelineExact, true);
  assert.equal(out.report.nativeVisual, "untested");
  const ir = expandRuntime(out.runtime);
  assert.equal(ir.tracks[ir.layers[0].channels.rotation!][1][1], -360);
  assert.throws(
    () => compileCapture(result, { fileKey: "x", nodeId: node.id }),
    /Wrong Figma/,
  );
  assert.throws(
    () => compileCapture(result, { fileKey: "abc", nodeId: "1:1" }),
    /root/,
  );
});
test("nearest animated ancestor is preserved through static groups", () => {
  const root = tree(),
    child = tree();
  child.id = "2:3";
  root.children = [{ id: "a", name: "static", children: [child] }];
  const capture = captureMotion(root);
  assert.deepEqual(
    capture.source.nodes.map((n) => n.parentId),
    [null, root.id],
  );
  assert.equal(compileCapture(capture).report.layers, 2);
  child.timelines[0].id = "another";
  assert.throws(() => captureMotion(root), /multiple timelines/);
});
test("missing Motion data, partial styles and unsupported channels stop capture", () => {
  assert.throws(() => captureMotion({ id: "a", name: "a" }), /unavailable/);
  assert.throws(
    () => captureMotion({ id: "a", name: "a", animations: {} }),
    /No animated/,
  );
  assert.throws(
    () => captureMotion({ ...tree(), animations: {} }),
    /no readable/,
  );
  assert.throws(
    () => captureMotion({ ...tree(), timelines: [] }),
    /one Motion/,
  );
  for (const change of [
    (n) => (n.animations.WIDTH = n.animations.ROTATION),
    (n) =>
      (n.animations.ROTATION.tracks[0].keyframes[1].easing = {
        type: "CUSTOM_SPRING",
      }),
    (n) => (n.animations.ROTATION.tracks[0].keyframeOperation = "OFFSET"),
    (n) => (n.timelines[0].duration = 12),
  ] satisfies ((n: ReturnType<typeof tree>) => void)[]) {
    const root = tree();
    change(root);
    assert.throws(() => compileCapture(captureMotion(root)));
  }
});
test("MCP and Figma Console envelopes decode only successful unambiguous results", () => {
  const content = [{ type: "text", text: JSON.stringify(dev) }];
  const out = compileCapture(dev);
  assert.equal(out.report.format, "figma-dev");
  assert.deepEqual(compileCapture({ content }), out);
  assert.deepEqual(compileCapture({ structuredContent: dev }), out);
  for (const input of [
    { isError: true, content },
    { content: [...content, ...content] },
    { content: [{ type: "text", text: "{} extra" }] },
  ])
    assert.throws(() => compileCapture(input));
  const response = {
    _mcp: "figma-console-mcp",
    success: true,
    result: captureMotion(tree()),
    fileContext: { fileKey: "abc" },
  };
  const encoded = {
    content: [{ type: "text", text: JSON.stringify(response) }],
  };
  assert.equal(compileCapture(encoded, figmaLink(url)).report.fileKey, "abc");
  assert.throws(() => compileCapture({ ...response, success: false }));
  assert.throws(
    () =>
      compileCapture({
        ...response,
        result: { ...response.result, fileKey: "other" },
      }),
    /Conflicting/,
  );
});
test("capture CLI writes verified assets for bind and refuses stale or invalid output", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "mc-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = "examples/bindings/add.json",
    output = join(dir, "new");
  cli(2, "capture", input);
  cli(1, "capture", input, "--url", url, "-o", output);
  assert.equal(existsSync(output), false);
  const report = JSON.parse(cli(0, "capture", input, "-o", output));
  const source = read(join(output, "source.json"));
  assert.deepEqual(report, read(join(output, "report.json")));
  assert.deepEqual(source, read(input));
  assert.equal(
    verifyExact(
      importFigma(source),
      expandRuntime(read(join(output, "runtime.json"))),
    ).ok,
    true,
  );
  assert.ok(
    bindUI(source, report.format, read("examples/bindings/targets.json")).clip,
  );
  writeFileSync(join(output, "runtime.json"), "keep");
  cli(1, "capture", input, "-o", output);
  assert.equal(readFileSync(join(output, "runtime.json"), "utf8"), "keep");
});
