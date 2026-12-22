import assert from "node:assert/strict";
import test from "node:test";
import { markedTracks, compileTrackBatch } from "@motionc/compiler";
import { createTrackBatch } from "@motionc/runtime/phaser";

test("markers survive insertion, trimming, deduplication and JSON transfer", async () => {
  const frames = [
    { mark: "origin", take: "value", key: [0, -3] },
    [10, -3],
    { mark: "launch", key: [30, -3, "out"] },
    [50, 8],
  ] as const;
  const a = markedTracks({ x: frames }, ["origin", "launch"]);
  const b = markedTracks(
    { x: JSON.parse(JSON.stringify([frames[0], [5, -3], ...frames.slice(1)])) },
    ["origin", "launch"],
  );
  assert.equal(a.origin, -3);
  assert.equal(b.launch, 30);
  assert.equal(a.launch, b.launch);
  const { source, indices } = compileTrackBatch([a.x, b.x]);
  assert.deepEqual(indices, [0, 0]);
  assert.doesNotMatch(source, /launch|origin/);
  const mod = await import(
    "data:text/javascript," + encodeURIComponent(source)
  );
  assert.equal(createTrackBatch(mod.default)(b.launch)[0], b.origin);
});
test("invalid marker contracts fail at export", () => {
  const key = [1, 2] as const;
  const point = { mark: "go", key } as const;
  assert.throws(() => markedTracks({ x: [key] }, ["go"]), /missing marker/);
  assert.throws(() => markedTracks({ x: [point, point] }, ["go"]), /duplicate/);
  assert.throws(() => markedTracks({ x: [point] }, ["go", "go"]), /duplicate/);
  assert.throws(() => markedTracks({ x: [key] }, ["x"]), /duplicate/);
  assert.throws(() => markedTracks({ x: [key] }, ["__proto__"]), /invalid/);
  assert.throws(
    () => markedTracks({ x: [[3, 4], point] }, ["go"]),
    /invalid key/,
  );
});

test("retiming and equal timestamps preserve the selected authored key", () => {
  const exportAt = (time: number) =>
    markedTracks(
      {
        y: [
          [0, 0],
          { mark: "start", key: [time, 3] },
          { mark: "height", take: "value", key: [time, -0] },
        ],
      },
      ["start", "height"],
    );
  assert.equal(exportAt(40).start, 40);
  assert.equal(exportAt(65).start, 65);
  assert.ok(Object.is(exportAt(65).height, -0));
});

test("one marker namespace across numeric channels", () => {
  const frame = { mark: "start", key: [0, 1] } as const;
  const end = { mark: "end", key: [10, 2] } as const;
  assert.throws(
    () => markedTracks({ x: [frame], y: [frame] }, ["start"]),
    /duplicate/,
  );
  assert.throws(
    () => markedTracks({ x: [frame], start: [end] }, ["start", "end"]),
    /duplicate/,
  );
  const group = markedTracks({ x: [frame], y: [end] }, ["start", "end"]);
  assert.deepEqual(group, { x: [[0, 1]], y: [[10, 2]], start: 0, end: 10 });
});
