# Figma guide examples

These are small, hand-authored motionc v2 snapshots of the numeric examples
in Figma’s official MCP guides. The demo consumes the JSON through
`importFigma`, then compiles the resulting IR with `buildRuntime`.
The drawings and the snapshot envelopes are supplied by motionc.
No Figma project, screenshot, logo, plugin code or customer file is included.

| Input | Timing and source |
| --- | --- |
| [Spin and scale](spin.json) | [Simple example](https://github.com/figma/mcp-server-guide/blob/e72fb1f3551281c6e044c1fc6fcdb7e70317ff1e/skills/figma-implement-motion/references/examples-and-anti-examples.md#simple-example) · node 1:380 rotates 0–360° and scales from 1 to 2 over 10 s. Both use cubic Bézier (0.5, 0, 0.5, 1). |
| [Text emphasis](stat.json) | [Plain text element example](https://github.com/figma/mcp-server-guide/blob/e72fb1f3551281c6e044c1fc6fcdb7e70317ff1e/skills/figma-implement-motion/references/examples-and-anti-examples.md#plain-text-element-example) · node 16:2894 scales on both axes. In a 2 s loop it peaks at 1.18 at 350 ms, returns at 750 ms and holds. |
| [Horizontal move](slide.json) | [Translation track](https://github.com/figma/mcp-server-guide/blob/e72fb1f3551281c6e044c1fc6fcdb7e70317ff1e/skills/figma-use-motion/references/motion-patterns.md#add-a-translation-track) · node 123:456 moves 120 px in 1 s with ease-out. |
| [Delayed fade](fade.json) | [First and last keyframes](https://github.com/figma/mcp-server-guide/blob/e72fb1f3551281c6e044c1fc6fcdb7e70317ff1e/skills/figma-use-motion/references/motion-patterns.md#pre-first-and-post-last-keyframe-behaviour) · opacity holds at 0 until 2 s, then reaches 1 at 2.5 s with ease-out. |

## Conversion choices

The first example spans one full duration. The second uses fractional offsets. The JSON
stores seconds and combines equal X/Y scale channels into a vector.
Rotation follows the clockwise direction of the transform example.
The last two examples are manual tracks. The demo repeats them for inspection
and sets the fade timeline to 3 s so its final hold is visible. Snapshot IDs
for individual keys, labels and base values are local metadata. The first
key uses a linear placeholder since easing belongs to the arriving key.

The demo compares motionc's imported IR with the compiled runtime, using
the same Canvas drawing code. It does not compare Figma-rendered pixels.
These examples are independent of the Community playground files.

## Run a single example

From the repository root after `pnpm install --frozen-lockfile` and `pnpm run build`, run these commands.

```sh
mkdir -p dist
pnpm exec motionc import examples/figma/spin.json -o dist/spin.json
pnpm exec motionc build dist/spin.json --target runtime -o dist/spin.runtime.json
pnpm exec motionc verify dist/spin.json dist/spin.runtime.json --exact
```

Run `pnpm run demo` to build all four examples in `apps/playground/dist/figma/` and inspect
them in `apps/playground/dist/demo.html`.
