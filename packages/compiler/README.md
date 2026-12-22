# @motionc/compiler

Compile and verify motionc timelines in a build script or Vite. Install
`@motionc/runtime` for playback and `@motionc/compiler` as a dev dependency.

## Vite

```ts
// vite.config.ts
import { defineConfig } from "vite";
import { motionc } from "@motionc/compiler/vite";

export default defineConfig({ plugins: [motionc()] });
```

Use a **motionc IR v1** timeline as the source. For example, run
`pnpx @motionc/cli import fade.css --duration 300 -o fade.motion.json`.
Import the JSON from application code. The plugin compiles it and verifies
the selected precision before Vite handles the JSON import. The default is
`balanced`. Use `motionc({ precision: "exact" })` or
`buildRuntime(ir, { precision: "exact" })` to preserve every imported value.

```js
import clip from "./fade.motion.json";
import { createSampler } from "@motionc/runtime";

const sample = createSampler(clip);
console.log(sample(150));
```

Only plain imports ending in `.motion.json` are transformed. Keep Figma
snapshots and compiled clips in ordinary `.json` files. In TypeScript,
JSON inference describes the source file. Use a type assertion through
`unknown` to `RuntimeClip` for a transformed JSON import.

For custom track formats, `hostModules(new Map([[absolutePath, emit]]))`
from the Vite entry creates a build-only plugin. Use normalized absolute
paths and trusted callbacks returning ES module code. Register custom
JSON under ordinary `.json` names. The host owns interpolation and units.

For numeric exports, [named frames](https://github.com/iulo/motionc/blob/main/docs/reference.md#named-frames-in-numeric-exports)
let a host read a time or value before batch compilation trims constant keys.
