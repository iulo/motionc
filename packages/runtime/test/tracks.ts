import test from "node:test";
import assert from "node:assert/strict";
import {
  applyPose,
  applyTracks,
  bindImageTracks,
  sampleTrack,
  trackEase,
} from "../dist/phaser.js";
import { prepareBezier12 } from "../dist/index.js";

function target() {
  return {
    visible: true,
    alpha: 1,
    rotation: 0,
    scale: [1, 1],
    crop: [] as number[],
    x: 12,
    y: 4,
    width: 160,
    height: 80,
    displayWidth: 80,
    displayHeight: 40,
    setVisible(v: boolean) {
      this.visible = v;
    },
    setAlpha(a: number) {
      this.alpha = a;
    },
    setPosition(x: number, y: number) {
      this.x = x;
      this.y = y;
    },
    setScale(x: number, y: number) {
      this.scale = [x, y];
    },
    setRotation(v: number) {
      this.rotation = v;
    },
    setDisplaySize(w: number, h: number) {
      this.displayWidth = w;
      this.displayHeight = h;
    },
    setCrop(...values: number[]) {
      this.crop = values;
    },
  };
}
test("seeking, repeated keys, holds and fallback", () => {
  const keys: import("../dist/phaser.js").NumericTrack = [
    [2, 5, "hold"],
    [3, 6],
    [3, 7],
    [4, 8],
    [4, 9],
  ];
  assert.deepEqual(
    [4, 3.5, 3, 2.5, 2, 0, 7].map((t) => sampleTrack(keys, t)),
    [9, 7.5, 7, 5, 5, 5, 9],
  );
  assert.equal(sampleTrack(undefined, 0, 3), 3);
  assert.equal(sampleTrack([], 0), 0);
  assert.equal(sampleTrack([[1, -1]], 10), -1);
  assert.equal(trackEase(1, "hold"), 1);
});
test("custom and named easing match the fixed precision solver", () => {
  for (const [name, c] of [
    ["in", [0.42, 0, 1, 1]],
    ["out", [0, 0, 0.58, 1]],
    ["inOut", [0.42, 0, 0.58, 1]],
    [null, [1, -1, 0, 2]],
  ] as const) {
    const expected = prepareBezier12(c[0], c[1], c[2], c[3]);
    for (let i = 0; i <= 4096; i++) {
      const t = i / 4096;
      assert.equal(trackEase(t, c), expected(t));
      if (name) assert.equal(trackEase(t, name), expected(t));
    }
  }
});
test("write local pose with axis overrides and application-owned translation", () => {
  const n = target();
  const tracks: import("../dist/phaser.js").TransformTracks = {
    x: [[0, 1]],
    y: [[0, -3]],
    alpha: [
      [0, 0],
      [1, 1],
    ],
    rotation: [[0, 0.2]],
    scale: [[0, 2]],
    scaleY: [[0, 0.5]],
  };
  applyTracks(n, tracks, 0, 10, 20);
  assert.equal(n.visible, false);
  applyTracks(n, tracks, 1, 10, 20, 2, 0.6, [3, 4]);
  assert.deepEqual(
    [n.visible, n.alpha, n.x, n.y, n.rotation, n.scale],
    [true, 0.6, 12, 14, 0.2, [6, 2]],
  );
  applyTracks(n, tracks, 1, 10, 20, 0);
  assert.deepEqual([n.x, n.y, n.scale], [10, 20, [2, 0.5]]);
  applyPose(n, 1, 2, 3, 4, 5, 1.5);
  assert.equal(n.alpha, 1);
});
test("centered display transform is stable across seeks and rest", () => {
  const n = target();
  const draw = bindImageTracks(
    n,
    { rotation: [[0, Math.PI / 2]], x: [[0, 2]], scale: [[0, 0.5]] },
    { unit: 3 },
  );
  for (let i = 0; i < 2; i++) {
    draw(0);
    // cos(pi/2) is not exactly zero in binary floating point.
    assert.ok(Math.abs(n.y - 4) <= 1e-14);
    assert.deepEqual(
      [n.x, n.displayWidth, n.displayHeight, n.rotation],
      [68, 40, 20, Math.PI / 2],
    );
  }
  draw(undefined);
  assert.equal(n.visible, false);
  draw(undefined, 0.2);
  assert.deepEqual(
    [n.visible, n.x, n.y, n.displayWidth, n.rotation, n.alpha],
    [true, 12, 4, 80, 0, 0.2],
  );
});
test("image crop uses source pixels and recovers from an empty intersection", () => {
  const n = target();
  const draw = bindImageTracks(
    n,
    {
      x: [
        [0, 0],
        [1, 100],
      ],
      scaleX: [[0, 0.5]],
    },
    { clip: { x: 42, y: 14, width: 15, height: 40 } },
  );
  draw(1);
  assert.equal(n.visible, false);
  draw(0);
  assert.equal(n.visible, true);
  assert.deepEqual(n.crop, [40, 20, 60, 60]);
});
