---
name: motionc-optimize
description: Optimize an existing animation pipeline with motionc. Use for reducing delivered JS and JSON bytes, accelerating timeline sampling, or choosing between compact JSON, key tuples and indexed tracks in an existing renderer.
---

# Optimize an existing animation

Start from the application's current production build and player. Trace a representative animation from its authoring data to the property writes. Identify the clock, units, easing convention, frame lookup, events and direct reads of individual keys. Capture a baseline before changing any of them. Work in a separate build directory. Keep proprietary inputs, generated modules and measurements inside the consuming project or a private temporary directory.

## Choose a representation

Use the installed CLI at `node_modules/.bin/motionc` or a built checkout's `node packages/cli/dist/cli.js`. For a Figma snapshot run `motionc import clip/source.json -o ir.json` first. For Dev Mode include `--format figma-dev`. For motionc IR try the following in a fresh directory.

```sh
motionc analyze ir.json
motionc optimize ir.json --lossless -o shared.json
motionc build shared.json --target runtime --precision exact -o clip.json
motionc verify ir.json clip.json --exact
```

- Use runtime JSON with the standard sampler or Phaser adapter. Resolve bindings once and reuse writers and output buffers.
- If the host already samples key tuples, try `motionc build shared.json --target module -o keys.mjs`. For direct channel sampling try `--target indexed` and `sampleIndexed`. Import the generated module at build time. Keep the compiler out of the player bundle.
- For host-owned static data, validate literal keys and compile with `emitTrackList` or `emitTrackModule` from `@motionc/compiler`. Preserve custom labels, duplicate times and missing easing. Keep dynamic expressions in the application. Treat shared rows as read-only. Use `indexedKey` for occasional reads. Profile frequent full-row access before migrating it.
- Supply the existing blend function and local milliseconds. Check curve sampling against the source, including flat tangents and endpoints. Prepare once per curve. Include table memory and setup time in the comparison.

## Evaluate sparse playback

Build with a matching CLI and runtime. Eligible clips in both precision modes automatically include 256 ms sampling windows. This is a scheduling interval. Keep the original playback clock and frame cadence. Treat the clip, plan and decoded columns as immutable. Regenerate from the source to change them.

Measure clips with long holds or staggered layers separately from dense motion. Benchmark the existing writer policy first. For idempotent targets also try dynamic bindings with `write: "skipStatic"` as described in motionc-bind. Fixed writers still run on every seek. Include any increase in JSON, shared player size, parsing, setup and memory when reporting a playback gain.

## Measure the final build

Build both variants with the same targets, minifier, assets and feature flags. Pass the two actual deployment roots to the bundled helper, relative to this skill directory.

```sh
node scripts/size.mjs BASELINE_DIR CANDIDATE_DIR
```

The helper sums emitted JS and JSON and estimates gzip per file. Include shared player code once. Exclude images, fonts, audio, maps and unrelated build directories. An inlined asset counts toward its containing file. Report animation-only figures separately when a bundler manifest or controlled build makes attribution possible. Do not double-count data bundled into JS or infer transfer size from source length.

Time setup, sequential playback, randomized seeks and property writes separately. Alternate order across warmed runs, consume outputs and report medians and spread. Check actual scene timing separately when available. Compare to the original player using independent timestamps and value checks before recommending a change. Disclose regressions and unmeasured targets. Keep the baseline if improvements do not justify the cost.
