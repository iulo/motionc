import test from "node:test";
import assert from "node:assert/strict";
import {
  applyPose,
  applyTracks,
  bindImageTracks,
  createTrackBatch,
  prepareTrack,
  prepareTracks,
  samplePreparedTrack,
  sampleTrack,
  trackEase,
} from "../dist/phaser.js";
import {
  createSampler,
  createTrackReader,
  type RuntimeClip,
} from "../dist/index.js";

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
test("numeric and compiled tracks share easing across modes and seeks", () => {
  for (const [name, c] of [
    ["in", [0.42, 0, 1, 1]],
    ["out", [0, 0, 0.58, 1]],
    ["inOut", [0.42, 0, 0.58, 1]],
    [null, [1, -1, 0, 2]],
  ] as const) {
    const clip: RuntimeClip = [
      "mc",
      1,
      2,
      [["dot", 1, 0]],
      [[0, 0, 0]],
      [[0, 1]],
      [[-12.125, 43.234]],
      [[0, 0]],
      [[...c]],
    ];
    const keys = [
      [0, -12.125, name ?? c],
      [1, 43.234],
    ] as const;
    for (const precision of ["balanced", "exact"] as const) {
      const opts = { precision };
      clip[2] = precision === "exact" ? 0 : 2;
      const read = createTrackReader(clip, 0);
      const sample = createSampler(clip);
      const prepared = prepareTrack(keys, opts);
      const batch = createTrackBatch([keys], 0, opts);
      for (let i = 0; i <= 4096; i++) {
        const t = ((i * 31) % 4097) / 4096;
        const expected = read.sample(t);
        assert.equal(sample(t)[0].values.x, expected);
        if (name) assert.equal(trackEase(t, name, opts), trackEase(t, c, opts));
        assert.equal(sampleTrack(keys, t, 0, opts), expected);
        assert.equal(samplePreparedTrack(prepared, t), expected);
        assert.equal(batch(t)[0], expected);
      }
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

test("live keys reflect edits and preserve signed zero and boundary values", () => {
  const keys: [number, number][] = [
    [0, -0],
    [0, 2],
    [2, 4],
  ];
  assert.equal(sampleTrack(keys, -1), -0);
  assert.equal(sampleTrack(keys, 0), 2);
  assert.equal(sampleTrack(keys, 1), 3);
  keys[1][1] = 6;
  assert.equal(sampleTrack(keys, 1), 5);
  keys.push([2, 8]);
  assert.equal(sampleTrack(keys, 2), 8);
  assert.equal(sampleTrack(keys, NaN), 8);
  assert.equal(sampleTrack(Object.freeze(keys), 1), 5);
});

test("prepared tracks handle tied keys, constant runs and independent clocks", () => {
  const cases: import("../dist/phaser.js").NumericTrack[] = [
    [],
    [[1, -0]],
    [
      [1, 0],
      [2, -0],
      [3, 0],
    ],
    [
      [0, 5],
      [1, 5],
      [1, 7],
      [2, 7],
      [3, 7],
    ],
    [
      [-5, 3],
      [-4, 3, "out"],
      [-2, 5, "hold"],
      [0, 8],
      [0, 3, "inOut"],
      [2, 5, [0.1, 1.2, 0.9, -1]],
      [4, 1],
      [6, 1],
    ],
    [
      [2, 1],
      [2, 5],
      [2, 9],
    ],
  ];
  for (const keys of cases) {
    const read = prepareTrack(Object.freeze(keys));
    for (const t of [
      -Infinity,
      -4,
      -3,
      -2,
      0,
      0.25,
      1,
      1.25,
      2,
      3,
      5,
      9,
      NaN,
      Infinity,
      1,
      0,
      -1,
      3,
      -3,
      4,
      1,
    ]) {
      const expected = sampleTrack(keys, t, 17);
      assert.equal(samplePreparedTrack(read, t, 17), expected);
    }
  }
});

test("prepared transforms preserve visibility, crop and rest across seeks", () => {
  const raw: import("../dist/phaser.js").TransformTracks = {
    alpha: [
      [0, 0],
      [2, 1],
    ],
    x: [
      [0, 0, "out"],
      [4, 8],
    ],
    y: [
      [1, 1],
      [2, -2],
    ],
    rotation: [
      [0, 0],
      [4, 0.25],
    ],
    scale: [
      [0, 1],
      [2, 2],
    ],
    scaleX: [],
    scaleY: [[1, 1.5]],
  };
  const ready = prepareTracks(raw);
  const a = target(),
    b = target(),
    opts = { clip: { x: 0, y: 0, width: 46, height: 32 } };
  const left = bindImageTracks(a, raw, opts),
    right = bindImageTracks(b, ready, opts);
  const values = (n: ReturnType<typeof target>) =>
    Object.values(n).filter((v) => typeof v !== "function");
  for (const t of [0, 1, 3, 2, 4, 1, 0, undefined]) {
    if (t !== undefined) {
      applyTracks(a, raw, t, 10, 20, 2, 0.6, [3, 4]);
      applyTracks(b, ready, t, 10, 20, 2, 0.6, [3, 4]);
      assert.deepEqual(values(a), values(b));
    }
    left(t, 0.3);
    right(t, 0.3);
    assert.deepEqual(values(a), values(b));
  }
});

test("batch sampling keeps output order across activation, ties and reverse seeks", () => {
  const rows: import("../dist/phaser.js").NumericTrack[] = [
    [
      [4, 1],
      [5, 1],
      [8, 2, "hold"],
      [10, 5],
      [10, 1],
      [11, 1],
    ],
    [
      [2, 3, "out"],
      [4, 2],
      [6, 8],
    ],
    [],
    [[0, -0]],
    [
      [4, 7],
      [4, -0],
    ],
    [
      [-3, 2, [0.1, -2, 0.4, 1.5]],
      [5, 6],
      [8, 4],
    ],
    [
      [0, -0],
      [1, 0],
      [2, -0],
    ],
    [
      [2, 3],
      [2, 4],
      [2, 3],
    ],
    [
      [0, 3],
      [2, 3],
      [2, 9],
      [6, 9],
    ],
  ];
  rows.push(rows[1]);
  const batch = createTrackBatch(rows, 17),
    independent = createTrackBatch(rows, 17);
  const buffer = batch(5);
  assert.notEqual(buffer, independent(5));
  for (const t of [
    5,
    5,
    5.5,
    6,
    7,
    8,
    9,
    10,
    11,
    Infinity,
    0,
    -Infinity,
    4,
    8,
    4,
    -1,
    NaN,
    7,
    1,
    2,
    2.1,
    12,
    0,
    1,
    2,
  ]) {
    assert.equal(batch(t), buffer);
    assert.deepEqual(
      [...buffer],
      rows.map((row) => sampleTrack(row, t, 17)),
    );
    assert.deepEqual(
      [...independent(5)],
      rows.map((row) => sampleTrack(row, 5, 17)),
    );
  }
  assert.equal(createTrackBatch([])(1).length, 0);
});

test("exact clips keep their solver and direct track reads follow edited controls", () => {
  const clip: RuntimeClip = [
    "mc",
    1,
    0,
    [["dot", 1, 0]],
    [[0, 0, 0]],
    [[0, 1]],
    [[0, 1]],
    [[0, 0]],
    ["ease-in"],
  ];
  const exact = createTrackReader(clip, 0);
  const controls: [number, number, number, number] = [0.42, 0, 1, 1];
  const u = 0.314;
  assert.equal(exact.sample(u), trackEase(u, "in", { precision: "exact" }));
  assert.equal(trackEase(u, controls), trackEase(u, "in"));
  controls[0] = 0;
  controls[2] = 0.58;
  assert.equal(trackEase(u, controls), trackEase(u, "out"));
  assert.throws(
    () => prepareTrack([[0, 1]], { precision: "unknown" as never }),
    /invalid precision/,
  );
});
