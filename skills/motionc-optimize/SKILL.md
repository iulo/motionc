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

## Preserve precision during upgrades

Prefer the original capture or unrounded IR. Build each candidate from that same source. A Balanced clip can already contain rounded keys. Rebuilding it with Balanced can round them again, even when the new build passes its own precision check.

If only a deployed clip remains, keep a copy and record its precision with `motionc analyze previous.json`. For a storage-only migration, run `motionc verify previous.json candidate.json --exact` with a CLI that reads both formats. This checks resolved keys and metadata. Also compare the playback precision and sample both players at identical times. An Exact rebuild preserves the available key values but can change the easing solver. If keys, precision or required samples differ, retain the previous asset and matching player until the difference is resolved.

## Evaluate sparse playback

Build with a matching CLI and runtime. Eligible clips in both precision modes automatically include 256 ms sampling windows. This is a scheduling interval. Keep the original playback clock and frame cadence. Treat the clip, plan and decoded columns as immutable. Regenerate from the source to change them.

Choose the write policy per binding by tracing every property the callback writes, including visibility, frame and crop. Use dynamic bindings as described in motionc-bind.

- Try `write: "skipStatic"` when the animation owns all those properties and repeating a pose has no side effects. An isolated decorative glow is a typical candidate.
- Keep `write: "always"` if ownership is uncertain, any property is shared, or the result depends on changing layout or other state. For example, a pulse added to opacity each frame needs the base opacity restored first.
- After an occasional external reset of an otherwise isolated target, call `player.invalidate(key)` before the next seek. Rebind if the base transform changed.

Compare final target state with `always` across holds, resets, reverse seeks and loop wraps. Keep `always` if the states diverge. Fixed writers still run on every seek. Benchmark the existing policy first and measure sparse clips separately from dense motion. Include JSON, shared player size, parsing, setup and memory in the comparison.

## Measure the final build

Build both variants with the same targets, minifier, assets and feature flags. Pass the two actual deployment roots to the bundled helper, relative to this skill directory.

```sh
node scripts/size.mjs BASELINE_DIR CANDIDATE_DIR
```

The helper sums emitted JS and JSON and estimates gzip per file. Include shared player code once. Exclude images, fonts, audio, maps and unrelated build directories. An inlined asset counts toward its containing file. Report animation-only figures separately when a bundler manifest or controlled build makes attribution possible. Do not double-count data bundled into JS or infer transfer size from source length.

Time setup, sequential playback, randomized seeks and property writes separately. Alternate order across warmed runs, consume outputs and report medians and spread. Check actual scene timing separately when available. Compare to the original player using independent timestamps and value checks before recommending a change. Disclose regressions and unmeasured targets. Keep the baseline if improvements do not justify the cost.
