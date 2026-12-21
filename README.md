# motionc

[简体中文](README.zh-CN.md) · [Try the offline demo](https://github.com/iulo/motionc/releases/latest/download/motionc-playground.zip) · [Figma plugin](https://github.com/iulo/motionc/releases/latest/download/motionc-figma-plugin.zip) · [Assistant skills](#with-a-coding-assistant) · [CLI reference](docs/reference.md)

**Play Figma Motion or CSS keyframes on UI you already built.** Compile the
animation to a JSON file, then use a small, dependency-free player to update
your DOM elements or Phaser objects.

Imagine an **Add to bag** button. A click adds one item. The bag tilts, the
count pops and a confirmation fades out. You can replay the entire animation
without adding another item. Your code owns the cart. motionc supplies the
rotation, scale and opacity at each point in time.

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

### From Figma Motion

1. [Download the plugin ZIP](https://github.com/iulo/motionc/releases/latest/download/motionc-figma-plugin.zip) and unzip it. In Figma Desktop, import `manifest.json` as a development plugin.
2. Select one animated frame and open **motionc · Local export**. Choose **Save source** and save the file as `add.json` to bind it to app names.
3. Update [`targets.json`](examples/bindings/targets.json) to match your layers and the properties your UI can apply. Run the `bind` command above with a fresh output filename. Omit `-o cart.json` to preview the matches first.

Already using Figma node IDs in your app? **Export runtime JSON** skips
the CLI step. A design URL needs an authorized bridge. The CLI reads local
files. [Capture guide](docs/capture.md) · [Binding guide](docs/bindings.md)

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
npx motionc verify fade.source.json fade.json --exact
```

For `fade.json`, use a single writer, `notice(v) { notice.style.opacity = String(v.opacity); }`. The
keyframes name becomes the binding name. The [supported CSS subset](docs/reference.md#accepted-source-profiles)
also accepts transforms in the order `translate(...) rotate(...) scale(...)`.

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

## Upgrading from the standalone Phaser package

Replace `@motionc/core` with `@motionc/compiler` in build scripts. Replace imports from `@motionc/phaser` with `@motionc/runtime/phaser`. Install `@motionc/runtime` for playback. Add `@motionc/compiler` as a dev dependency only if your project compiles animations. Remove the old packages once all imports have moved.

## What ships?

Use the compiled JSON and `@motionc/runtime` or the Phaser adapter. Keep the
CLI, design source and mapping files in development. **0.2.0 preview** ·
Rebuild clips with the matching compiler when upgrading.

Exact verification covers imported keyframes, curves, bindings and events.
Layout, assets, pivots and rendering stay in your app. Check the result on
your target device. Small clips can grow after gzip.

[Playback comparisons](docs/playback-lab.md) · [CLI and formats](docs/reference.md) · [Build and test from source](docs/workspace.md) · [Changelog](CHANGELOG.md) · [MIT](LICENSE) · [Notices](test/fixtures/spinkit/LICENSE)
