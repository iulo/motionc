# motionc

[中文](README.zh-CN.md) · [CLI and format reference](docs/reference.md) · [Changelog](CHANGELOG.md)

Compile animation timelines into compact JSON and play them on existing UI
components. The app keeps its own layout, artwork, events and clock. A small
TypeScript sampler returns the property values to apply at any time.

**0.1.2 preview** · Node.js 22+ · pnpm 10 · MIT · Offline after installation

## Install the CLI

```sh
npm install -D @motionc/cli
npm exec -- motionc --help
```

For playback alone, install `@motionc/runtime`.

## Workspace

For source development use Node 22.18+ on the 22.x line or Node 24+.
Run `pnpm install --frozen-lockfile` and `pnpm run build` at the repository root.
The five packages are [runtime](packages/runtime), [core](packages/core),
[Figma](packages/figma), [Phaser](packages/phaser) and [motionc CLI](packages/cli). Both applications
have their own build and test commands. See [workspace and packaging](docs/workspace.md).

For Phaser, [bind a compiled clip](packages/phaser/README.md) with
`play(scene, clip, { dot: sprite })` or drive it with your own clock using
`bindPhaser(clip, { dot: sprite })`.

## Coding assistant skills

The CLI ships these folders under `node_modules/@motionc/cli/skills/`. Copy or link the complete folders into your assistant’s skills directory, including the measurement script. The player has no AI dependency.

- [motionc-capture](skills/motionc-capture/SKILL.md) imports keyframes from a design or a saved capture.
- [motionc-bind](skills/motionc-bind/SKILL.md) connects layers to existing UI components.
- [motionc-optimize](skills/motionc-optimize/SKILL.md) compares player choices and emitted JS and JSON sizes.
- [motionc-verify](skills/motionc-verify/SKILL.md) checks fidelity, playback and performance against a reference.

## Capture Figma Motion

Give the [capture skill](skills/motionc-capture/SKILL.md) a Figma Design node link
and a connected bridge, or build the local export plugin with `pnpm run plugin`.
To compile a saved snapshot or supported MCP result, run
`pnpm exec motionc capture result.json -o new-clip` after the build.
[Capture guide](docs/capture.md) · [Local plugin](apps/figma-plugin)

## Animate an existing component

Run these commands from a source checkout. The app keeps handling clicks even
when you detach the animation.

```sh
pnpm install --frozen-lockfile
pnpm run bindings
```

Open **`apps/playground/dist/bindings.html`** offline. Add a print to the bag, scrub the
timeline, then disconnect motion and click again. Replay changes only the
animation. The example uses an original local snapshot with three layers.

**With a coding assistant** · Point it to the [binding skill](skills/motionc-bind/SKILL.md),
your local animation file and the component to animate. It can inspect real refs,
write the target manifest, integrate playback and run interaction tests.
The CLI makes no model calls. Review ambiguous matches before shipping.

**Without an assistant** · Start from the [target manifest](examples/bindings/targets.json).
Run the following command to preview the mapping without writing an asset.

```sh
pnpm exec motionc bind examples/bindings/add.json examples/bindings/targets.json --format figma
```

[Integration guide](docs/bindings.md) · [DOM example](examples/bindings/motion.ts) ·
[Scene graph example](examples/bindings/panel.ts)

## Compare animation playback

From this checkout, run the following commands.

```sh
pnpm install --frozen-lockfile
pnpm run demo
```

Open **`apps/playground/dist/demo.html`** in a modern browser. Scrub two synchronized
canvases, compare pixels across a loop and time the samplers on your device.
No server or design account is required. The demo uses four
[Figma guide examples](examples/figma/README.md) covering rotation and
scale, text emphasis, horizontal travel and a delayed fade. The numeric
keyframes come from Figma’s official MCP guides. We wrote local snapshots
and original artwork for this demo. Both views use the same Canvas renderer.

Run `pnpm run test:references` for the [playback lab](docs/playback-lab.md).
Open `apps/playground/dist/references.html` to compare eight cases against Chrome's CSS
and Web Animations engines. The lab includes a modeled Figma preset board,
Primer timing and Material transitions with a linear clock. A separate
video check accepts a native Figma export.

Use the top-level `passed` in `apps/playground/dist/references/report.json` for the
browser result. Per-case checks cover timeline, timing, property values,
visible movement and pixel differences.

## Compile and verify

```sh
mkdir -p dist
pnpm exec motionc import examples/figma/spin.json -o dist/spin.json
pnpm exec motionc build dist/spin.json --target runtime -o dist/spin.runtime.json
pnpm exec motionc verify dist/spin.json dist/spin.runtime.json --exact
pnpm exec motionc analyze dist/spin.json
pnpm exec motionc analyze dist/spin.runtime.json
```

The player reads [compact `mc` JSON](docs/reference.md#ship-a-runtime-clip)
directly. Rebuild runtime assets from source when upgrading this preview.
Deploy the player and JSON together.

The compiler shares tracks and repeated time, value and easing columns.
It expands the serialized asset offline and checks every ordered key, binding,
event and curve against the imported timeline. No quantization is required.
Compare both JSON and gzip sizes. A small input may grow after compression.

## Apply values to your UI

Build with `pnpm run build` before importing from a local checkout.
For a separate app, use `pnpm run pack:all`, then install just
`dist/packages/motionc-runtime-0.1.2.tgz` in the app. The player has no dependencies.

```js
import { createSampler } from "@motionc/runtime";

// Load dist/spin.runtime.json once. The application owns the element.
export function bindSpin(clip, element) {
  const read = createSampler(clip);
  return (elapsedMs) => {
    const [{ values: v }] = read(elapsedMs);
    element.style.transform = `rotate(${v.rotation}deg) scale(${v.scaleX}, ${v.scaleY})`;
  };
}
```

Use one sampler per playback instance. It reuses its result objects.
Copy any values you want to retain. Multiple components can map the
`binding` field to existing targets. For a single channel or individual
key tuples, see [createTrackReader](docs/reference.md#shared-interpolation-and-single-tracks).

Already have an animation player? [Generate a track module](docs/reference.md#compile-for-a-custom-player) for your existing interpolator, or sample selected channels with the indexed target.

## Choose an input

| Input | Starting point |
| --- | --- |
| A supported CSS keyframes block | [dot.css](examples/dot.css) |
| Figma plugin snapshot | [Capture helper](examples/capture.js) and [snapshot conventions](docs/reference.md#native-capture-v2) |
| Figma Dev Mode CSS snippet envelope | [orbit.json](examples/orbit.json) and [profile](docs/reference.md#figma-dev-mode-css-profile-v1) |
| Existing motionc IR | [Schema and examples](docs/reference.md#ir-v1) |

The CLI reads local files. It cannot fetch a Figma link. To explore a
public design, start with [Figma Motion Playground](https://www.figma.com/community/file/1663955790391641238)
from [Figma Learn](https://help.figma.com/hc/en-us/articles/41274629073303-Explore-Figma-Motion)
or the [custom animation styles playground](https://www.figma.com/community/file/1682540379260940278/figma-motion-updates).
These are external practice files. They are not bundled or used as test evidence.

## What “lossless” covers

- **Runtime JSON** preserves the supported imported timeline. It does not
  capture the entire design, its static geometry or its renderer. Check
  visual equivalence in your target UI.
- **Development output** from [pack](docs/reference.md#pack-once-for-an-ai-reader-and-a-program)
  pairs a human-readable summary with exact machine-readable tracks.
- **Experimental archives** (`.motionc.json`) restore the original JSON
  bytes. Keep these offline. Playback needs only the runtime asset and sampler.

## Test

```sh
pnpm run check
pnpm test
pnpm run test:pixels
```

The last command needs Google Chrome or `MOTIONC_BROWSER` set to a Chromium
executable. It also checks the offline demo. The core CLI needs no browser.

[MIT](LICENSE) · [Third-party notices](test/fixtures/spinkit/LICENSE)
