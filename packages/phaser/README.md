# @motionc/phaser

Drive existing Phaser objects with a compiled motionc `mc` clip. The adapter
depends only on `@motionc/runtime`. Your application supplies Phaser. For
local preview builds install both matching archives together.

```sh
npm install ./motionc-runtime-0.1.1.tgz ./motionc-phaser-0.1.1.tgz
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
