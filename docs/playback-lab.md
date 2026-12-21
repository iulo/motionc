# Playback lab

Run `pnpm install --frozen-lockfile` and `pnpm run test:references` with Node.js 22+ and Chrome.
Set `MOTIONC_BROWSER` to a Chromium executable to override the default.
For the standalone viewer alone, run `pnpm run references`. Open
`apps/playground/dist/references.html` locally. Use the group buttons, example selector
and time slider to inspect the reference and compiled animation together.
The source links are optional. Playback and tests work offline.
Pulse runs continuously. One-shot examples pause for half a second before
replaying in the viewer. That pause is outside their compiled timelines.

## Inputs and provenance

All drawings and test layouts are original. The fixtures in
[cases.mjs](../apps/playground/references/cases.mjs) encode selected numeric parameters
and have no dependency on a Figma account or a third-party UI library.

- **Figma preset model.** Twelve tiles start in three rows at 0, 250 and
  500 ms. Each row slides in from 32 px left, grows from 40%, rotates
  clockwise through 90° and fades in, one effect per tile. The 500 ms linear
  timings are explicit choices. The browser reference uses Web Animations.
  The input is a hand-built v2 snapshot of the expected channels. The
  [preset script](../apps/playground/references/figma.js) requests first-party styles
  through the [Motion API](https://developers.figma.com/docs/plugins/api/Motion/).
  Figma documents [separate style and manual track representations](https://github.com/figma/mcp-server-guide/blob/e72fb1f3551281c6e044c1fc6fcdb7e70317ff1e/skills/figma-use-motion/references/motion-patterns.md).
  Reading only `node.animations` can miss styles. Native rendering requires
  the separate check below.
- **GitHub Primer.** [Pulse, fade in, fade out and scale in](https://github.com/primer/css/blob/116bef30a432d1f223e7b2951b87461ff91d49a2/src/utilities/animations.scss)
  use the upstream durations, offsets, values and curves. The [reference CSS](../apps/playground/references/primer.css)
  is maintained independently of the compiler input. It specifies its own
  duration, iteration count, easing and keyframes. The compiler receives
  the same curve on outgoing keys and explicit identity transforms.
  Both sides hold the boundary values for scrubbing. Opacity is clamped by the browser on overshoot.
- **Google Material Components for Android.** The
  [transition providers](https://github.com/material-components/material-components-android/tree/d925edbfdf673e5d4568e4754b831831b574e6cc/lib/java/com/google/android/material/transition)
  define the 35% progress split (FadeThroughProvider), 0.92 starting scale
  (MaterialFadeThrough), and 0.8 and 1.1 scale factors (ScaleProvider and
  MaterialSharedAxis). The web reference animates two panels with separate
  opacity and scale effects. The compiler receives equivalent IR tracks.
  We chose a 400 ms linear clock to isolate progress from theme easing.
  The comparison excludes native Android rendering and lifecycle behavior.

## Measurements

Each case emits minified IR and runtime JSON under `apps/playground/dist/references/`.
The runner reads the files back, compares them with the data embedded
in the viewer and checks the exact round trip and sampled values
at 121 evenly spaced timestamps including both endpoints. It checks
computed opacity and 2D matrices in a network-disabled browser and compares
paired 320 × 192 screenshots tiled in a grid at device scale 1. Both views
request the same compositor hints for transform and opacity. The report in
`apps/playground/dist/references/report.json` includes the browser version, largest absolute
computed property difference, largest RGB channel difference (0–255),
worst changed pixel count per frame and fraction of all pixels changed.

Read the top-level `passed` field for the overall browser result. Each
case also has a verdict and separate `checks` fields.

- `timeline` requires exact expanded tracks and matching samples.
- `timing` checks the clock, durations, loops and reference seek times.
  The runner clicks Play for Pulse with a controlled clock and checks both
  players at the wrap and their next two peaks.
- `properties` checks agreement between players and their values at
  [fixed checkpoints](../apps/playground/references/validation.mjs).
- `activity` requires each side to render a frame different from its first.
- `pixels` checks RGB agreement at matching times. Identical frozen views
  can meet this condition while failing the activity check.

Failures set `passed` to false and produce a nonzero exit code. An early
error can leave only partial results. The separate `nativeFigma` and
`nativeAndroid` fields stay untested in this browser run.

The regression limits are 0.0001 in computed properties, 4 RGB levels and
under 1% changed pixels across a case. Browser rasterization can vary.

`sizes` contains [raw bytes, gzip level 9 bytes] for IR and runtime in that
order. It excludes code, layout, artwork and container overhead. Small clips
can grow. The `before` and `after` fields measure IR and runtime sampling in
microseconds per call. They use the median of seven warmed runs of 12,000
calls per player. Both benchmarks read the sampled pose properties and
check accumulated values. Setup, rendering and browser animation costs
are excluded.

## Optional Figma video comparison

Use a new empty Figma Design file. Run [figma.js](../apps/playground/references/figma.js)
in a Figma Plugin API sandbox. It checks for an empty single-page document,
creates a frame, verifies style instance IDs and selects the frame. Keep the
layer names. The script requires Motion support. Export the entire frame
as a one-second MP4 at 320 × 192. With the
[official MCP tools](https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts/)
you can also obtain the recursive motion context for this frame. Save the
supported [Dev Mode object](reference.md#figma-dev-mode-css-profile-v1)
without its transport wrapper. The JSON argument is optional.

After building the viewer, install FFmpeg with ffprobe and run one of these
commands with local inputs.

```sh
pnpm --filter @motionc/playground exec node references/video.mjs "$PWD/board.mp4"
pnpm --filter @motionc/playground exec node references/video.mjs "$PWD/board.mp4" "$PWD/motion.json"
```

The first command compares the model with the supplied video. The second
uses the supplied CSS tracks, matched by tile name. Unsupported inputs
fail. Each run writes `apps/playground/dist/references/video.json` with absolute RGB errors
at the video timestamps. Inspect the errors with the source recording.
Compression and color conversion affect the values. The tool cannot
authenticate the recording or establish native parity automatically.
