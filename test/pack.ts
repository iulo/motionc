import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  pack,
  verifyPack,
  tracksByBinding,
  inspectBinding,
  sample,
  verify,
  importFigma,
  parseIR,
} from "@motionc/cli";

function fixture() {
  const fade = JSON.parse(readFileSync("examples/pulse.json", "utf8")).nodes[0]
    .animations.OPACITY;
  function track(vector: boolean) {
    const value = (n: number) =>
      vector
        ? { type: "VECTOR", value: { x: n, y: 2 } }
        : { type: "FLOAT", value: n };
    return {
      timelineDuration: 1,
      baseValue: value(0),
      tracks: [
        {
          id: "t",
          keyframeOperation: "SET",
          keyframes: [1, 3, 1].map((n, i) => ({
            id: String(i),
            timelinePosition: [0.1255, 0.4, 0.9][i],
            value: value(n),
            easing:
              i === 1
                ? {
                    type: "EASE_OUT",
                    easingFunctionCubicBezier: {
                      x1: 0,
                      y1: 0,
                      x2: 0.58,
                      y2: 1,
                    },
                  }
                : { type: "LINEAR" },
          })),
        },
      ],
    };
  }
  return {
    snapshot: 2,
    duration: 1,
    loop: false,
    beforeFirst: "hold",
    rotation: "counterclockwise",
    easingAt: "end",
    nodes: [
      {
        id: "a",
        name: "Ring",
        parentId: null as string | null,
        animations: { OPACITY: fade },
      },
      {
        id: "b",
        name: "Ring",
        parentId: "a",
        animations: { SCALE_XY: track(true), ROTATION: track(false) },
      },
    ],
  };
}
test("native v2 keeps hierarchy, fractional times and source signs explicit", () => {
  const input = fixture();
  const { summary, tracks } = pack(input, "figma");
  assert.deepEqual(summary.layers[1], [
    "b",
    "Ring",
    "a",
    125.5,
    900,
    ["scaleX", "rotation"],
    ["scaleY"],
  ]);
  assert.deepEqual(sample(tracks, 0)[1].values, {
    scaleX: 1,
    scaleY: 2,
    rotation: -1,
  });
  const info = inspectBinding(tracks, "b");
  const turn = info.channels.find((c) => c.property === "rotation");
  assert.ok(turn);
  assert.deepEqual(turn.firstKey, [125.5, -1]);
  assert.deepEqual(turn.keyValueRange, [-3, -1]);
  assert.deepEqual(turn.outgoingCurves, ["ease-out", "linear"]);
  assert.equal(tracks.tracks[turn.track][0][2], "ease-out");
  assert.ok(verify(importFigma(input), tracks).ok);
  input.rotation = "clockwise";
  input.easingAt = "start";
  assert.equal(sample(importFigma(input), 400)[1].values.rotation, 3);
  assert.throws(() => inspectBinding(tracks, "Ring"), /unknown binding/);
});

test("invalid parent, overlapping channels, wrong types and ambiguous conventions fail", () => {
  for (const change of [
    (x) => (x.nodes[0].parentId = "b"),
    (x) => (x.nodes[1].parentId = "missing"),
    (x) => delete x.beforeFirst,
    (x) => delete x.rotation,
    (x) => delete x.easingAt,
    (x) =>
      Object.assign(x.nodes[1].animations, {
        SCALE_X: x.nodes[1].animations.ROTATION,
      }),
    (x) => (x.nodes[1].animations.ROTATION = x.nodes[1].animations.SCALE_XY),
    (x) =>
      (x.nodes[1].animations.SCALE_XY!.tracks[0].keyframes[1].easing.easingFunctionCubicBezier!.x2 = 0.4),
    (x) =>
      (x.nodes[1].animations.ROTATION!.tracks[0].keyframes[1].timelinePosition = 0.01),
  ] satisfies ((
    x: Partial<ReturnType<typeof fixture>> & {
      nodes: ReturnType<typeof fixture>["nodes"];
    },
  ) => void)[]) {
    const input = fixture();
    change(input);
    assert.throws(() => pack(input, "figma"));
  }
});

test("identical tracks only, preserve holds, ties, cues and wrap", () => {
  const keys = [
    [0, 0, "linear"],
    [100, 0, "ease-in"],
    [300, 5, "linear"],
    [300, 9, "linear"],
    [900, 9, "linear"],
  ];
  const ir = parseIR({
    version: 1,
    duration: 1000,
    loop: true,
    boundary: "hold",
    events: [
      { name: "b", time: 300 },
      { name: "a", time: 300 },
      { time: 1000, name: "wrap" },
    ],
    tracks: [
      keys,
      keys,
      [...keys.slice(0, -1), [900, 9, "ease"]],
      [[500, 3, "linear"]],
    ],
    layers: [
      {
        id: "original",
        binding: "ring",
        channels: { x: 0, y: 1, rotation: 2 },
      },
      { id: "solo", binding: "fixed", channels: { x: 3 } },
    ],
  });
  const { summary, tracks } = pack(ir, "ir");
  const index = tracksByBinding(tracks);
  assert.equal(index.get("ring")!.x, index.get("ring")!.y);
  assert.deepEqual(index.get("ring")!.x, keys);
  assert.equal(index.get("original"), undefined);
  assert.throws(() => (index.get("ring")!.x![0][0] = 100));
  assert.deepEqual(summary.events, ir.events);
  assert.deepEqual(summary.layers[1], [
    "fixed",
    null,
    null,
    null,
    null,
    [],
    ["x"],
  ]);
  assert.deepEqual(tracks.layers[0].channels, { x: 0, y: 0, rotation: 1 });
  assert.deepEqual(tracks.tracks[0], keys);
  const info = inspectBinding(tracks, "ring").channels[0];
  assert.equal(info.ties, 1);
  assert.deepEqual(info.changeSpanMs, [100, 300]);
  assert.equal(sample(tracks, 300)[0].values.x, 9);
  assert.equal(sample(tracks, 999)[0].values.x, 9);
  assert.equal(sample(tracks, 1000)[0].values.x, 0);
  assert.deepEqual(pack(tracks, "ir").tracks, tracks);
  assert.throws(() => tracks.tracks[0].pop());
});

test("CLI creates fresh outputs, supports lookup and refuses overwrites", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "motionc-pack-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = (code: number, ...args: string[]) => {
    const r = spawnSync(
      process.execPath,
      ["packages/cli/dist/cli.js", ...args],
      {
        encoding: "utf8",
      },
    );
    assert.equal(r.status, code, r.stderr);
    return r.stdout;
  };
  const out = join(dir, "out"),
    path = join(out, "tracks.json");
  const args = [
    "pack",
    "examples/orbit.json",
    "--format",
    "figma-dev",
    "-o",
    out,
  ];
  cli(2, "pack", "examples/orbit.json", "--format", "figma-dev");
  cli(1, "pack", "examples/orbit.json", "--format", "ir", "-o", out);
  assert.ok(!existsSync(out));
  cli(0, ...args);
  const raw = readFileSync(path, "utf8");
  const summary = JSON.parse(readFileSync(join(out, "summary.json"), "utf8"));
  assert.equal(summary.layers[0][0], "orb");
  assert.ok(summary.diagnostics.length);
  assert.equal(
    JSON.parse(cli(0, "inspect", path, "--binding", "orb")).channels.length,
    3,
  );
  cli(1, "inspect", path, "--binding", "missing");
  cli(1, ...args);
  assert.equal(readFileSync(path, "utf8"), raw);
  const dev = JSON.parse(readFileSync("examples/orbit.json", "utf8"));
  dev.nodes[0].nodeName = "Moon";
  assert.equal(pack(dev, "figma-dev").summary.layers[0][1], "Moon");
  assert.equal(JSON.stringify(pack(dev, "figma-dev").tracks), raw);
});

test("recheck rejects a changed name or ancestor even if numeric tracks match", () => {
  const input = fixture();
  const files = pack(input, "figma");
  assert.equal(verifyPack(input, "figma", files).ok, true);
  const next = structuredClone(input);
  next.nodes[1].name = "New";
  assert.equal(verifyPack(next, "figma", files).mismatch, "summary");
  input.nodes[1].parentId = null;
  assert.equal(verifyPack(input, "figma", files).mismatch, "summary");
});
