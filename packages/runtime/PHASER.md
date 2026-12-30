# @motionc/runtime/phaser

Install `@motionc/runtime`. Your application supplies Phaser. The adapter works with existing game objects.

```ts
import { play, bindPhaser } from "@motionc/runtime/phaser";

// In Scene.create(), after loading the clip and texture.
const clip = this.cache.json.get("pulse");
const dot = this.add.image(100, 80, "icons", "idle");
const player = play(this, clip, { dot });
// player.pause(), player.seek(250), player.resume(), player.destroy()
```

For an existing clock use `const apply = bindPhaser(clip, { dot })` instead.
Call `apply(elapsedMs)` with absolute elapsed milliseconds, including after
a seek. This form registers no listeners. Stop calling it when a target is
destroyed. Both APIs resolve bindings once and sample shared numeric tracks
directly without constructing per-layer pose objects.

`play` applies time zero immediately and advances by Scene update deltas.
Seeking clamps negative times to zero. A one-shot detaches at its final
pose. Scene shutdown, Scene destruction, destruction of any bound object
and manual teardown stop the whole clip. Subsequent calls are inert.
Use the manual API to scrub freely. The application owns clip events.

## Binding contract

- Use trusted compiler output. Supply each layer by binding name. Missing
  bindings and missing texture frames are checked before the first write.
- Position and scale are absolute local values. Rotation uses clockwise
  degrees via `angle`. Opacity writes `alpha` clamped to 0–1. Other channels
  stay untouched. Choose the parent, pivot and coordinate conversion in the app.
- Frame tracks use unsigned integer indices. For a named atlas pass
  `{ frames: { dot: ["idle", "lit"] } }` as the last argument. Keep the
  texture and mapping stable. The adapter skips `setFrame` when the same
  frame is already active. Frame changes use Phaser's normal size and origin rules.
- Avoid other writers or tweens on the same animated properties.

## Relative transforms

Import `relativeTransform` from `@motionc/runtime/phaser`. Use
`{ transforms: { dot: relativeTransform({ unit: 2, pivot: [6, 4] }) } }` in the options to
interpret position as offsets from the starting position, scale as factors
and rotation as an offset in degrees. Bind after layout. Each seek uses the
original transform. Rebind after changing the base layout. The pivot is a
local pixel offset from the current origin. Its position in the parent stays
fixed during rotation and scaling, then follows the translated position.
This mode controls both position axes when compensating for a pivot.

For an image reveal use `{ transforms: { dot: relativeTransform({ crop: [0, 0, 120, 24] }) } }`.
Supply the rectangle in source frame pixels and a scaleX track. Its clamped
0–1 fraction controls the visible width while the image keeps its base scale.
Keep frame dimensions and origin stable. Opacity and frame stay absolute.

## Numeric tracks

For existing numeric key arrays, import these helpers directly. No Scene
clock, extra Phaser copy or conversion to a compiled clip is required.

```js
import { applyTracks, bindImageTracks } from "@motionc/runtime/phaser";

const tracks = { x: [[0, 0, "out"], [250, 16]], alpha: [[0, 0], [250, 1]] };
const draw = bindImageTracks(icon, tracks); // bind once with origin (0, 0)
function update(elapsed) {
  applyTracks(label, tracks, elapsed, 32, 24);
  draw(elapsed);
}
```

- Supply sorted `[time, value, outgoingEase?]` keys in the same time units
  as the clock. The last key at a repeated time wins. Omit easing for linear
  interpolation or use `"hold"`, `"in"`, `"out"`, `"inOut"`, or cubic controls
  `[x1, y1, x2, y2]` with x in [0,1]. Numeric tracks share the clip player’s
  Bézier solver. They default to balanced easing.
- Numeric rotation and baseAngle use **radians**. x and y are offsets.
  scaleX and scaleY override scale. Invisible targets skip pose writes.
  `applyTracks(target, tracks, time, x, y, unit, opacity, baseScale)`
  defaults to unit 1, opacity 1 and scale [1,1]. Use unit 0 when providing
  the final position. `applyPose` writes a composed pose without visibility changes.
- `bindImageTracks(image, tracks, { unit, baseAngle, clip })` snapshots position
  and display size. It rotates about the center using the top-left origin.
  Optional clip {x,y,width,height} intersects the unrotated display rectangle
  at the computed position and crops in source pixels. Use positive sizes
  and unrotated images for a fixed rectangular reveal. Keep the frame stable.
  Call draw(undefined, alpha) for the rest pose (hidden by default).

### Repeated playback

For stable key arrays, call `prepareTrack` once per numeric track or
`prepareTracks` once per transform. Reuse the result across frames.

```js
import { prepareTrack, prepareTracks, samplePreparedTrack, applyTracks, bindImageTracks } from "@motionc/runtime/phaser";

const progress = prepareTrack([[0, 0], [250, 1, "hold"], [400, 1]]);
const pose = prepareTracks({ x: [[0, 0, "out"], [250, 16]] });
const draw = bindImageTracks(icon, pose);
function update(elapsed) {
  const opacity = samplePreparedTrack(progress, elapsed, 1);
  applyTracks(label, pose, elapsed, 32, 24, 1, opacity);
  draw(elapsed);
}
```

Each prepared track retains the original keys and a cursor for the current
segment. Seeks, reverse playback and loops recheck the interval. Preparation
preserves the original timestamps, tie rules and easing precision. An empty
track prepares to `undefined`, so `samplePreparedTrack` still uses its fallback.

Keep the keys and curve controls unchanged while using a cursor. Prepare
again after edits, or pass ordinary arrays directly for live editing.
Use the original arrays for indexing, mapping and serialization.
The player updates the prepared cursor in place. Keep it outside frozen
application state. The original keys can be frozen.

### Sampling a batch on one clock

When many channels share a clock and the caller consumes all their values,
prepare one batch per clock. Keep sparse or independently timed reads on
`sampleTrack` or `samplePreparedTrack`.

```js
import { createTrackBatch } from "@motionc/runtime/phaser";

// Build once from stable key arrays in the order expected by the writer.
const read = createTrackBatch(layers.map(layer => layer.alphaKeys), 1);
function update(elapsed) {
  const alpha = read(elapsed);
  for (let i = 0; i < layers.length; i++) layers[i].image.setAlpha(alpha[i]);
}
```

An empty row uses the second argument (default 0). Each call reuses the
same output buffer. Read it before the next call, leave its contents untouched
and use `slice()` only when retaining a snapshot. Rebuild after editing keys.
The batch tracks active intervals during forward playback. Backward seeks
rebuild the active set. For frequent random seeks, benchmark individual
prepared tracks as well. Batch setup sorts the rows and keeps a cursor per
changing row plus a reusable output array. Keep setup outside the frame loop.

### Precompute batch order at build time

For a large, fixed batch, the compiler can remove constant leading and trailing
segments and sort the activation order before shipping. Build the module once.

```js
import { writeFileSync } from "node:fs";
import { emitTrackBatch } from "@motionc/compiler";

writeFileSync("alpha.mjs", emitTrackBatch(layers.map(layer => layer.alphaKeys)));
```

At runtime, pass the generated default export directly to the same player.

```js
import { createTrackBatch } from "@motionc/runtime/phaser";
import batch from "./alpha.mjs";

const read = createTrackBatch(batch);
```

This option trades an extra list of indices for lower setup cost. Compare
compressed size with ordinary keys in your bundle. Each row must be nonempty.
Keep the original clip duration separately, including any final hold. Treat the
generated module as read-only playback data. Use the source keys for editing,
indexing or inspecting the original timestamps.

### Remap output slots in a build plugin

When your plugin generates every binding, `compileTrackBatch` can move the
activation order into the row layout itself. Identical trimmed tracks share
one slot. Use `indices[originalIndex]` while generating the references in your
existing bindings. Keep the indices array in the build process.

```js
import { compileTrackBatch } from "@motionc/compiler";
import { writeFileSync } from "node:fs";

const { source, indices } = compileTrackBatch(layers.map(layer => layer.alphaKeys));
writeFileSync("alpha.mjs", source);
const bindings = layers.map(({ id }, i) => ({ id, alphaSlot: indices[i] }));
writeFileSync("bindings.mjs", "export default " + JSON.stringify(bindings));
```

At runtime, sample once and use the bound slots. The result can be shorter
than the list of layers. Always regenerate the bindings and batch together.

```js
import { createTrackBatch } from "@motionc/runtime/phaser";
import batch from "./alpha.mjs";
import bindings from "./bindings.mjs";

const read = createTrackBatch(batch);
function update(elapsed) {
  const values = read(elapsed);
  for (const { id, alphaSlot } of bindings) {
    images.get(id).setAlpha(values[alphaSlot]);
  }
}
```

Use `emitTrackBatch` if any consumer still reads by original position.
Measure the size of the batch and its bindings together. A separate mapping
shipped alongside positional consumers can cancel the savings.

### Playback precision

Compiled clips carry their precision. Numeric tracks default to balanced
and keep the original key values. To request the reference solver, pass
`{ precision: "exact" }` to `prepareTrack`, `prepareTracks` or `bindTrackBatch`.
For `createTrackBatch` and `sampleTrack`, pass options after the numeric fallback.
For `trackEase`, pass them after the curve. Prepared tracks retain their precision.

### Late targets

Use `createPhaserBindings(clip, options)` if sprites load or get replaced
while a clip plays. It takes the same frame maps and transforms as
`bindPhaser`. Supply the clock and release targets when they leave the scene.

```ts
import { createPhaserBindings } from "@motionc/runtime/phaser";
const player = createPhaserBindings(clip);
player.seek(300);
const detach = player.bind("dot", sprite); // immediately applies 300 ms
player.seek(450);
detach();
player.dispose();
```

Each registration captures its own base transform. Restore the base pose
before registering the same sprite again with a relative transform.

When the sprite is owned exclusively by this binding, use
`player.bind("dot", sprite, { write: "skipStatic" })` to skip redundant writes
during compiler-identified holds. This also skips automatic frame repairs.
If external code replaces a frame or resets the sprite, call
`player.invalidate("dot")` before the next seek. For layout-dependent or
side-effecting transforms keep the default `write: "always"`. Invalidation
rewrites the current pose using the captured base transform. Rebind to
capture a different base transform.
