# @motionc/phaser

Drive existing Phaser objects with a compiled motionc `mc` clip. The adapter
depends only on `@motionc/runtime`. Your application supplies Phaser. For
local preview builds install both matching archives together.

```sh
npm install ./motionc-runtime-0.1.2.tgz ./motionc-phaser-0.1.2.tgz
```

```ts
import { play, bindPhaser } from "@motionc/phaser";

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

Import `relativeTransform` from `@motionc/phaser`. Use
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
import { applyTracks, bindImageTracks } from "@motionc/phaser";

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
  `[x1, y1, x2, y2]` with x in [0,1]. `sampleTrack` and `trackEase` use
  twelve bisections for curves. This precision applies only to numeric tracks.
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
