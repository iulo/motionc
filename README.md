# motionc

[简体中文](README.zh-CN.md) · [Open playground](https://iulo.github.io/motionc/?lang=en) · [Try the offline demo](https://github.com/iulo/motionc/releases/latest/download/motionc-playground.zip) · [Figma guide](docs/capture.md) · [Assistant skills](#with-a-coding-assistant) · [CLI reference](docs/reference.md)

**Play Figma Motion or CSS keyframes on UI you already built.** Compile the
animation to a JSON file, then use a small, dependency-free player to update
your DOM elements or Phaser objects.

Imagine an **Add to bag** button. A click adds one item. The bag tilts, the
count pops and a confirmation fades out. You can replay the entire animation
without adding another item. Your code owns the cart. motionc supplies the
rotation, scale and opacity at each point in time.

[Open the playground](https://iulo.github.io/motionc/?lang=en) and pick an example or drop a Figma Motion snapshot, Dev Mode JSON, motionc IR or a single CSS `@keyframes` rule. Compilation and comparison run locally in your browser. Files stay on your device. Choose **Balanced** or **Exact**, scrub the timeline and download the runtime JSON.

Both previews use the same Canvas renderer, with numbered shapes for imported layers. Sizes compare minified IR and runtime JSON. Sampling times exclude drawing. [Try binding an existing shopping bag](https://iulo.github.io/motionc/bindings.html).

> **See it without installing anything**
>
> [Download the playground ZIP](https://github.com/iulo/motionc/releases/latest/download/motionc-playground.zip), unzip it and open **`bindings.html`**.
> Click **Add to bag**, then **Replay motion**. The count stays at 1.
> Click **Disconnect** and add another item. The count reaches 2 without animation.

## Run the shopping bag example

Use **Node.js 24** and npm in a terminal with `curl` (macOS, Linux or Git Bash).
The commands create a small web app. You don't need Figma or a clone of this repository.

```sh
mkdir motionc-demo && cd motionc-demo
npm init -y
npm install @motionc/runtime
npm install -D @motionc/cli vite

base=https://raw.githubusercontent.com/iulo/motionc/main/examples/bindings
curl -fsSL "$base/add.json" -o add.json
curl -fsSL "$base/targets.json" -o targets.json
curl -fsSL "$base/quickstart.html" -o index.html

npx motionc bind add.json targets.json --format figma -o cart.json
npx vite --open
```

Click **Add to bag** in the browser. Try clicking twice quickly. Each click
counts once and restarts the animation. Stop the dev server with **Ctrl+C**.

### What did you just build?

| File | What it does |
| --- | --- |
| [`add.json`](examples/bindings/add.json) | A hand-written Figma-format snapshot of three layers over 1.2 seconds. Replace it with your own export. |
| [`targets.json`](examples/bindings/targets.json) | Maps design layers to names in your app, such as `quantity`. |
| `cart.json` | The compiled animation. Ship this file with your app. |
| [`index.html`](examples/bindings/quickstart.html) | The actual button, count, event handler and playback code. Vite serves this example. |

### How does a layer reach the screen?

The “Quantity” layer maps to `quantity` in `targets.json`. The player calls
the matching function with the scale for the current frame. Here is the
core of the [complete example](examples/bindings/quickstart.html).

```js
import { bindSampler } from "@motionc/runtime";
import clip from "./cart.json";

const draw = bindSampler(clip, {
  bagIcon(v) {
    bag.style.rotate = v.rotation + "deg";
    bag.style.scale = v.scaleX + " " + v.scaleY;
  },
  quantity(v) { count.style.scale = v.scaleX + " " + v.scaleY; },
  notice(v) {
    notice.style.opacity = String(v.opacity);
    notice.style.translate = "0 " + v.y + "px";
  },
});

draw(240); // At 240 ms the count is 1.5× its original size.
```

In the example, `bag`, `count` and `notice` are existing elements. Call
`draw(elapsedMs)` from your animation loop to play, or call it once to seek.
The button's click handler changes the count. The animation never writes it.

## Bring your own animation

### From Figma Motion to a component

**Already connected to Figma through MCP? Start there.** The motionc plugin is for file handoff. A designer can select a frame and send a developer the animation without setting up MCP or sharing access to the design file.

| Starting point | Next step |
| --- | --- |
| A selection in Figma Desktop | [Download the plugin](https://github.com/iulo/motionc/releases/latest/download/motionc-figma-plugin.zip) and click **Save source** to share `source.json`. [Which export?](docs/capture.md#plugin) |
| Figma's official desktop MCP | Ask your assistant to call `get_motion_context` recursively on the frame. [Copy the prompt](docs/capture.md#desktop) |
| Figma Console MCP | Open Desktop Bridge in the target file and have your assistant run a read-only collector. [Copy the prompt](docs/capture.md#console) |

For example, the **Quantity** layer drives the existing `quantity` callback in the cart. See [a complete export-to-playback example](docs/capture.md#play) or [bind multiple layers](docs/bindings.md). The CLI alone cannot fetch a design URL.

### From CSS

Save a single animation as `fade.css`.

```css
@keyframes notice {
  from { opacity: 0; }
  to   { opacity: 1; }
}
```

```sh
npx motionc import fade.css --duration 300 -o fade.source.json
npx motionc build fade.source.json --target runtime -o fade.json
npx motionc verify fade.source.json fade.json
```

In this checkout, runtime builds, binding and capture default to `balanced`.
The compiler tries shorter decimals within local error limits when they improve
compression. Rendered pixels can differ. The player uses a
faster Bézier solver. Use `--precision exact` for original values and strict
sampling. Keep the source for rebuilding. See [precision](docs/reference.md#precision).

For `fade.json`, use a single writer, `notice(v) { notice.style.opacity = String(v.opacity); }`. The
keyframes name becomes the binding name. The [supported CSS subset](docs/reference.md#accepted-source-profiles)
also accepts transforms in the order `translate(...) rotate(...) scale(...)`.

### Read a named frame

Declare `requiredMarkers` in the [source JSON](examples/markers.motion.json).
Wrap a key as `{"mark":"departAt","key":[120,5,"linear"]}` to export its time
in milliseconds, or add `"take":"value"` for its original value.
Run `npx motionc build examples/markers.motion.json --target markers` to
inspect the constants. Read `clipInfo(clip).markers.departAt` at setup.
Keep the annotated source for editing and upgrade the player with marked
assets. [JSON and snapshot annotations](docs/reference.md#named-frames-in-json)

### In Phaser

Run `npm install @motionc/runtime` in your Phaser app. With the same
`cart.json` loaded as `cart`, pass your existing game objects to the adapter.

```js
import { play } from "@motionc/runtime/phaser";

// Inside a Scene, with the clip preloaded and the objects created.
const clip = this.cache.json.get("cart");
const player = play(this, clip, { bagIcon, quantity, notice });
```

The scene advances playback. Use [relative transforms](packages/runtime/PHASER.md)
when the animation should move an object from its current position.

Using Vite? Install `@motionc/compiler` as a dev dependency and add [the Vite plugin](packages/compiler/README.md) to compile `*.motion.json` timelines. The cart example already uses a compiled clip.

### With a coding assistant

From the project root, run this once. npm can fetch the CLI for you.

```sh
npx @motionc/cli@latest skills install
```

This copies the four bundled skills into `.agents/skills/` in the current
project. Use `--agent claude` for Claude Code. [Installation options](docs/reference.md#install-coding-assistant-skills)

> Use `motionc-bind` to connect `add.json` to my existing cart. Keep the
> click handler and test that replay never changes the item count.

[Capture](skills/motionc-capture/SKILL.md) · [Bind](skills/motionc-bind/SKILL.md) · [Optimize](skills/motionc-optimize/SKILL.md) · [Verify](skills/motionc-verify/SKILL.md)

## Collections and late binding

Exact and Balanced both [compress profitable runtime clips automatically](docs/reference.md#automatic-runtime-compression).
Pass the JSON directly to the matching runtime or Phaser adapter.
Reuse each parsed clip across players to decode it only once.

In a source build, [pack runtime clips together](docs/reference.md#clip-collections)
to share repeated timestamps and store reversible integer rows. The compiler
keeps ordinary JSON arrays when packing would increase either size score.
[Dynamic bindings](docs/reference.md#dynamic-bindings-and-loop-ranges) let
new targets join a running animation at the current pose.

## What ships?

Use the compiled JSON and `@motionc/runtime` or the Phaser adapter. Keep the
CLI, design source and mapping files in development. **0.10.0 preview** ·
Rebuild clips with the matching compiler when upgrading. Larger clips with
long holds may include a 256 ms sampling plan. It adds JSON to reduce work
per frame while preserving key times and values.

Exact verification covers imported keyframes, curves, bindings and events.
Layout, assets, pivots and rendering stay in your app. Check the result on
your target device. Small clips can grow after gzip.

[Playback comparisons](docs/playback-lab.md) · [CLI and formats](docs/reference.md) · [Build and test from source](docs/workspace.md) · [Changelog](CHANGELOG.md) · [MIT](LICENSE) · [Notices](test/fixtures/spinkit/LICENSE)
