# CLI and format reference

Run these examples from the repository root with Node.js 22+ and pnpm 10. See the [quick start](../README.md).

## Install coding assistant skills

Install `@motionc/cli` as a dev dependency, then run these from the project
where you want the skills. For a one-off install without a local dependency,
use `npx @motionc/cli@latest skills install` instead. npm may download the CLI.
The installer itself reads only the files shipped with the CLI.

```sh
npx motionc skills list
npx motionc skills install --dry-run
npx motionc skills install
npx motionc skills install capture bind --agent claude
npx motionc skills install optimize verify --agent cursor --global
```

With no names, `install` copies all four skills. Accepts short names or full
names such as `motionc-bind`. The default is the current directory, including
when run in a monorepo subdirectory. With `--global` the base is your home
directory. Choose one agent per invocation.

| Agent | Directory relative to the base |
| --- | --- |
| `codex` (default), `grok` | `.agents/skills/` |
| `claude` | `.claude/skills/` |
| `cursor` | `.cursor/skills/` |

The JSON result lists the destination, selected skills and files written
(or planned for `--dry-run`). The optimizer includes `scripts/size.mjs`.
Matching files are skipped. A conflicting file or a symbolic link on a
destination path stops the install before copying. For upgrades, review
and move any conflicting local copy aside before reinstalling. Remove only
the skill folders you installed to uninstall them. Start a new assistant
session if it has already scanned for skills.

## Run from this directory

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm test
pnpm run build
mc() { pnpm exec motionc "$@"; }
mc --help
out=$(mktemp -d)
mc import examples/dot.css --duration 1000 --loop -o "$out/source.json"
mc analyze "$out/source.json"
mc optimize "$out/source.json" --lossless -o "$out/small.json"
mc analyze "$out/small.json"
mc verify --exact "$out/source.json" "$out/small.json"
mc build "$out/small.json" --target json -o "$out/dot.json"
mc import examples/pulse.json -o "$out/pulse.json"
mc optimize "$out/pulse.json" --lossless -o "$out/pulse-small.json"
mc verify --exact "$out/pulse.json" "$out/pulse-small.json"
```

Except for bind, pack, compress and decompress, JSON goes to stdout or -o FILE. Help is text. Errors go to stderr as JSON. Exit 0 success, 1 input/IO failure, 2 usage, 3 verification mismatch (report on stdout). Import accepts only CSS or JSON data. Never evaluates JS or React. Use unique JSON keys (standard JSON.parse last-key semantics).

## Bind layers to existing components

```sh
mc bind examples/bindings/add.json examples/bindings/targets.json --format figma -o "$out/cart.runtime.json"
```

`bind SOURCE TARGETS --format figma|figma-dev|ir [-o NEW.runtime.json]`
always reports a completed match attempt on stdout. A mapping conflict exits
3 and produces no asset. Schema and file failures exit 1. See the
[binding guide](bindings.md) for the manifest, error codes, integration and
exactness checks. `clipInfo(clip)` returns durationMs, loop, precision, events and markers.
`bindSampler(clip, writers)` resolves all callbacks before the first draw.
Both are exported from `@motionc/runtime`.

## Upgrading to 0.10

Upgrade the compiler, CLI, adapters and runtime together. Rebuild the
runtime assets from their sources before deploying. Players before 0.10 reject clips
with window plans. Publish the matching player before replacing hosted JSON. The runtime
expects trusted compiler output. Validate assets from external sources
with the matching compiler before loading them.

Use `write: "skipStatic"` for eligible writers. Omitting the option keeps
the default `"always"` behavior.

## Automatic runtime compression

Both precision modes first choose their playback values, then test lossless
storage for each clip. This applies to `buildRuntime`, CLI runtime builds,
capture, binding and the Vite plugin. No extra option or decompression call
is required. Use the same release for compilation and playback. Earlier
players reject the new flag.

The compiler compares literal columns, differences of indices into a sorted
time dictionary, reversible scaled integers and the combination. It never
subtracts fractional timestamps. A scaled row is used only when every value
survives the exact inverse operation. The selected JSON is parsed, decoded
and verified against the timeline before it is returned.

Current selection reserves at least 1536 UTF-8 bytes and 768 level-9
DEFLATE bytes for the shared decoder. To limit work on large columns,
it also requires at least one raw byte and one quarter of a compressed
byte saved per restored number. These are build-time estimates. Measure
startup and memory on target hardware, especially for many short-lived
clips. The runtime includes decoder code even when a clip stays plain.

`createSampler`, `createColumnSampler`, `createTrackReader`, dynamic bindings
and Phaser bindings decode only at setup. Reuse the same parsed clip object
to share restored columns across playback instances. Their clocks remain
independent. Treat clips and decoded data as immutable. Code that directly
reads numeric columns can call `decodeClip(clip)` once. The cache is weakly
keyed by the original clip and retains both representations while it lives.

## Clip collections

For additional cross-clip sharing, the optional `pack-clips` command takes a JSON array of compiled runtime
clips. Keep clips that load together in one collection. Preserve their
order and keep your own names or IDs outside the collection.

```sh
mc pack-clips clips.json -o collection.json
mc unpack-clips collection.json -o restored.json
```

Both commands also write to stdout if you omit `-o`. Output paths must be
new. This operation preserves runtime data, including existing precision
modes. Unpacking restores ordinary columns and removes storage flags. Use the archive commands instead if you need the original file bytes.

```js
// Build
import { packClips } from "@motionc/compiler";
const text = JSON.stringify(packClips([introClip, sparkleClip]));

// Load once
import { unpackClips, createSampler } from "@motionc/runtime";
const clips = unpackClips(JSON.parse(text));
const first = createSampler(clips[0]);
const second = createSampler(clips[0]); // independent clock and scratch buffer
```

The compiler compares a shared time dictionary, reversible integer rows
and their combination. A row is eligible only if every integer is safe
and `Math.fround(q / s) / u` restores the corresponding value exactly.
Other rows keep their original numbers. The input must be JSON-safe.
`buildRuntime` returns the verified JSON representation, normalizing signed
zeros throughout the clip. You can pass this result directly to `packClips`.
For externally supplied arrays, non-finite numbers and negative zero are
rejected before encoding because
ordinary JSON serialization would change them.

The result is either the original list or a versioned `mc-pack` object.
The compiler picks the smallest level-9 DEFLATE candidate that also beats
the original list in compact UTF-8 bytes, then decodes the serialized result
and checks it against the input. Short or dissimilar lists often stay plain.
Compare the final asset and the cost of including the decoder in your bundle.
Other compressors may choose a different winner.

Pass either representation to `unpackClips`. It expects trusted compiler
output, checks the envelope and compact fields, and shares unchanged arrays.
Treat returned clips as read-only. For external files use `unpack-clips`
offline to validate the expanded timelines before distribution.

For a collection whose clips are rarely used together, call
`const reader = createClipReader(JSON.parse(text))` from `@motionc/runtime`.
The file is parsed up front, but `reader.get(index)` restores and caches
just that clip. Valid indices run from 0 to `reader.length - 1`.
Discard the reader when the collection is unloaded. Use separate samplers
for concurrent playback of the same clip.

## Dynamic bindings and loop ranges

Use `bindSampler` for a fixed set of targets. Use `createBindings` for
targets that appear, disappear or get reused during playback.

```js
import { createBindings, createLoopClock } from "@motionc/runtime";
const player = createBindings(clip);
const clock = createLoopClock(clip, "idleStart", "idleEnd");
player.seek(clock(1200));
const detach = player.bind("icon", ({ opacity }) => {
  icon.style.opacity = String(opacity ?? 1);
}); // applies the current pose immediately
player.seek(clock(1230));
detach();
player.dispose();
```

`bind` replaces one writer. Its cleanup only detaches that registration,
even if the replacement uses the same function. `unbind(key)` removes the
current writer. Before the first seek, registration does not write.
Unbound layers are skipped. By default each seek writes all bound layers
in source order, even when values are unchanged. Read borrowed values synchronously.
A writer may invalidate, unbind or dispose during its first call, including
the immediate call on a late bind. It must not call bind or seek recursively.
If the first write throws, the previous writer is restored unless the slot
was explicitly removed or the player was disposed. A failed seek leaves
earlier writes in place. Resolve the error and repeat the same seek to
synchronize all bound targets.
Disposal releases all writers and rejects future binds and seeks. The host
must cancel stale asynchronous requests before binding their results.

`createLoopClock(clip, from, to = clip[1])` accepts milliseconds or the names
of time markers. It returns a pure time mapper. Negative input clamps to
zero. The intro plays once, then the half-open interval [from, to) repeats.
For example, [1000, 2000) maps 2030 to 1030, also after a seek. The range
must be nonempty and inside the clip. The host owns scheduling, stopping
and event delivery. Pass only time markers, since markers can also hold
property values.

### Skip writes during holds

Use `{ write: "skipStatic" }` on individual registrations whose output depends
only on their sampled channels. The default is `"always"`. Keep the default
for callbacks that drive other effects, depend on live layout or observe
a parent changing each frame.

```ts
const player = createBindings(clip);
player.bind("glow", drawGlow, { write: "skipStatic" });
player.bind("label", updateLabel);
player.seek(elapsedMs);
player.invalidate("glow"); // external reset, write again on the next seek
player.seek(elapsedMs);
```

`invalidate()` marks all targets. During a writer callback, pending targets
can still be refreshed in the current pass. Targets already visited will
refresh on the next seek. A writer is called at most once per seek.
Binding or replacing a target applies the
current pose immediately after a seek. The first seek, rewinds, loop wraps
and crossing a changing interval write the destination even if playback
skipped over that interval. A static hint skips pose copying and dispatch
for that binding. When no writer is due, dynamic bindings also skip column
sampling. A target bound during a hold receives the latest seek time.
Fixed bindings and direct samplers keep their existing behavior.

The compiler scores each candidate including its activity table and any window plan. Each
entry corresponds to one layer in order. A flat list of start/end pairs
describes possible changes in milliseconds. A pair with identical times
represents a jump. An empty list denotes a constant layer. A null entry
or missing table requests ordinary writes. The compiler counts holds of
at least 100 ms, omitting hints below 25% held time per layer and below
25% estimated skips across the clip. For step curves with up to eight
steps at least 100 ms apart, it isolates the jumps using the sampler's
floating-point convention. Denser steps stay active. These are conservative
hints, so some identical values will still be written. Keys and their indices are
unchanged. Deploy the matching runtime before distributing these clips.

## Precision

`build --target runtime`, `bind` and `capture` accept `--precision balanced`
(default) or `--precision exact`. In JS use `buildRuntime(ir, { precision: "exact" })`,
`motionc({ precision: "exact" })` in Vite, or pass the options as the final
argument of `bindUI`, `bindTimeline` or `compileCapture(input, expected, options)`.

- **exact** keeps imported numbers and uses the reference-equivalent sampler.
- **balanced** first rounds position and rotation to two decimal places
  and scale and opacity to four. If a segment cannot meet the corresponding
  local error budget (0.01 units or degrees, 0.0001 scale or opacity),
  including overshoot and solver error, the entire clip uses exact.
  The compiler also tries one fewer decimal place per property family
  (0.1 local units for position, 0.05 degrees for rotation and 0.001 for
  scale or opacity). Shared tracks use the strictest applicable limit.
  A track keeps its finer values if the shorter version exceeds its budget
  or merges adjacent values that were distinct at the finer precision.

  The compiler compares up to four complete encodings including activity,
  window plans, markers, events and lossless compression. Shorter decimals
  must reduce the DEFLATE score (fflate level 9) without increasing raw
  JSON bytes relative to the initial rounding. Actual transfer savings
  depend on the compressor and bundling. This search runs only at build
  and verification time. Parent transforms and rasterization can amplify
  small local differences. Pixel equality is not guaranteed.

  The player uses a 64-point table to start Newton iteration for non-preset
  cubic Béziers. When the squared Newton step is below 1e-8 times
  the slope, Balanced reuses the inverse slope for one final correction.
  Flat slopes or out-of-range results trigger bisection. Sampling a time
  does not depend on earlier seeks.
  Choose `exact` to retain the original key values and reference solver results.

Both players read precision directly from the compiled clip.
Balanced uses cached cubic Hermite
interpolation for ease-in, ease-out and ease-in-out, including equivalent
numeric controls. Each preset has 64 intervals and uses 2 KiB of coefficients.
Balanced builds these coefficients with four Newton steps per interior node.
The three intervals nearest a flat endpoint use the same direct solver
with a square-root starting estimate. These presets need no inverse seed table.
Both preserve timestamps, ties, curve definitions, frame indices and events.
Use `clipInfo(clip).precision` or `motionc analyze clip.json` to check the effective mode.
For a balanced candidate, `verify source.json clip.json` checks decoded keys
against the deterministic rounded timeline. `verify --exact` always compares
decoded timelines strictly, independent of the playback algorithm. Neither
check measures rendered pixels. Expanding rounded data or recompiling it
as exact cannot recover the original values.

## Ship a runtime clip

Build the runtime asset offline. Compare it to the full tracks on the same
animation. Short clips can grow when there is little to share.

```sh
out=$(mktemp -d)
mc() { pnpm exec motionc "$@"; }
mc pack examples/orbit.json --format figma-dev -o "$out/design"
mc build "$out/design/tracks.json" --target runtime --precision exact -o "$out/runtime.json"
mc verify "$out/design/tracks.json" "$out/runtime.json" --exact
mc analyze "$out/design/tracks.json"
mc analyze "$out/runtime.json"
```

Deliver only `runtime.json` and the sampler to the application. Keep the
capture, optional archive, AI summary and expanded tracks in development.
Import `@motionc/runtime` through the app bundler to include the sampler once
in the existing JavaScript bundle. It has no external runtime dependencies.
The clip can be bundled as JSON or loaded separately. Sampling reads its
columns directly, without rebuilding the original tracks.

```js
import { createSampler } from "@motionc/runtime";
const sampleAt = createSampler(JSON.parse(runtimeText));
function draw(elapsedMs) {
  for (const { binding, values } of sampleAt(elapsedMs)) {
    applyToExistingComponent(binding, values);
  }
}
```

Use one sampler per playback instance. It looks up keys directly in shared
arrays and reuses a buffer and pose objects. Consume results synchronously.
Copy a pose if you retain it across calls.

At setup the column sampler resolves easing functions and sorts clocks by
their first key. A single track reads its values directly. Tracks sharing
a clock reuse one interval lookup and one eased fraction. If two samples
both precede the first key or both fall at or beyond the last key, the
sampler retains the held value in its output buffer. A seek across the
entire interval still updates that value. Treat the returned buffer as
read-only.

For other Bézier curves, Balanced playback
interpolates a starting parameter from 64 equally spaced progress samples.
Each interior entry uses 12 bisections at setup. Newton iteration refines
the estimate and falls back to 28 bisections if needed. Curves with the
same pair of x controls share a 256-byte Float32 table. The runtime caches
up to 32 tables (8 KiB of data plus object overhead). Active samplers retain
their tables even after eviction.

Exact playback uses the same 64-point inverse table for its initial guess,
including for preset curves. It verifies two adjacent
dyadic cells around the predicted root
using the reference polynomial. It repeats the midpoint comparison, then
finishes the reference search inside the selected cell. Uncertain bounds
and failed predictions use all 56 reference subdivisions.

For exact playback the two cells have width `2^-D` with D equal to 46 or
43. The center is the only grid point strictly inside the bracket at depth D
or earlier. Every other comparison through depth D is forced by monotonicity
if the bounds are reliable. The center can belong to an earlier split, so
the solver repeats its original comparison, including the tie rule. This
selects the same depth-D cell and leaves `56 - D` splits.

The bracket check uses the original Bernstein expression. For x controls in
[0, 1] its terms are nonnegative and their exact sum is at most one.
Counting both uses of the rounded complement, each contribution passes
through at most nine roundings including the two additions. With unit
roundoff `Number.EPSILON / 2`, the resulting absolute error is below
`8 * Number.EPSILON` (subnormal rounding contributes negligible absolute
error here). The guard reserves twice that bound to cover both the endpoint
and an earlier comparison. The expanded polynomial only predicts the root.

Treat clip and results as read-only.
The application owns the clock, dispatches events and applies layout offsets.
The sampler expects trusted build output. Run validation offline before
deploying assets. It checks the format tag and precision marker at initialization.

The compiler and sampler use a single JSON layout. Rebuild runtime assets from
their source timelines when upgrading the preview. Deploy the player and its
assets together.

```text
["mc", durationMs, flags, layers, tracks, times, values, easings, curves, metadata?]
```

Duration is positive and may include fractional milliseconds. The required
integer `flags` uses bit 0 for looping, bit 1 for balanced precision and bit 2
for lossless storage. All other bits are rejected. Metadata holds ordered
events (`e`), marker constants (`m`) and optional activity ranges (`a`).
Eligible clips also carry two arrays of strings, sampling windows (`p`)
and writer windows (`w`). Both arrays have one entry per 256 ms, including
an entry at the exact end if duration is a multiple of 256. These hints
are independent of bit 2. Each code unit stores an integer plus 35.
A sampling row starts with the single-clock count, followed by sorted
index deltas for those clocks and then for shared clocks. Indices restart
at zero for each list. Both lists use the runtime's group order by first
change, then first track index. A writer row stores sorted layer index
deltas doubled, with one added for layers active throughout the window.
The compiler reconstructs both tables when validating a clip offline.

Bit 2 requires at least one of a time dictionary (`t`), scaled-row
descriptors (`s`) or indexed activity ranges (`i`). An indexed table
replaces `a` when it saves both raw and DEFLATE bytes. Each endpoint is
a zero-based index into the concatenated time columns of its own layer,
in channel order. The player restores times before resolving indices and
checks that the range pairs are ordered and within the clip duration.
The compiler checks that the schedule agrees with the actual keys. With `t`, sum index deltas
starting from zero in each time row and look up the original timestamps.
Each `[row, scale, unit]` in `s` restores the indicated value row with
`Math.fround(integer / scale) / unit`. Unlisted rows are literal.

```ts
const { durationMs, loop, precision, events, markers } = clipInfo(clip);
```

Read this once at setup. Missing events and markers become an empty list
and an empty map. Use the application clock to schedule events.

A layer stores its binding, a bit mask, one track index per set bit in ascending
order, and a final string ID only when it differs from the binding. Bits 0–6
select x, y, scaleX, scaleY, rotation, opacity and frame. For example,
`["tile", 33, 0, 2]` animates x with track 0 and opacity with track 2.
Each track is a triple of indices into times, values and easings. Each easing
entry indexes curves. The compiler checks the serialized clip against the
selected precision projection, including endpoint keys, ties and event order.
Use `build runtime.json --target json` to expand offline.
CLI analyze reports the input format's compact byte size. Counts refer to
resolved tracks, each counted once.

### Shared interpolation and single tracks

The compiler assigns short numeric indices to frequently used rows when this
reduces the number of decimal digits. Pool indices are local to an asset.
Resolve a binding and its channel again after rebuilding. Tracks with the
same time and easing columns share interval lookup and eased progress within
a sampler. Instances using the same immutable clip share prepared timing
groups and binding indices through weak caches. Cursors, writer registrations
and result buffers are private to each instance. At setup the sampler finds the common leading and trailing holds
of each group. It reuses the last output during these holds only while
every column in the group is constant. Seeking backward or across a loop does not require replay.

For clips with activity hints and at least 24 clock groups, the compiler
precomputes a 256 ms sampling plan for the generic
and Phaser players. It skips plans for clips longer than 60 seconds or
with more than 16,000 tracks or layers. This trades extra JSON for less
work per seek. The window length does not change sampling precision.
The first sample and transitions between windows use the normal group
scan. Within one window the sampler only visits groups that can change.
Dynamic bindings can also skip scanning inactive writers on forward
seeks when every scheduled layer opts into `skipStatic`. Invalidation,
rewinds and wraps restore the full writer check. The default `always`
policy still writes every bound target.

For full-duration linear motion with few shared time columns and no activity
table, the player selects a direct loop at setup. It pairs each track's times
with its values once, then skips clock grouping and hold checks on each frame.
It still respects tied keys, loop boundaries and reverse seeks. This choice
is internal to the column sampler and independent of the writer policy.

Use the track reader to drive one property or inspect its original keys.
It reads columns directly. Only requested key tuples are built and cached.
The tuple and its curve are read-only. Indexes are zero-based and the reader
throws for missing tracks and keys.

```js
import { createTrackReader, trackIndex } from "@motionc/runtime";
const clip = JSON.parse(runtimeText);
const index = trackIndex(clip, "tile-0", "scaleX");
if (index === -1) throw Error("Missing tile-0 scaleX channel");
const scaleX = createTrackReader(clip, index);
const [startMs, initialScale, curve] = scaleX.key(0);
const currentScale = scaleX.sample(250);
```

## Compile for a custom player

If your application already owns interpolation and writes properties to sprites, export only the data it needs. For a scene managed by `bindPhaser` or `play`, keep using the `runtime` JSON target.

```sh
mc build "$out/source.json" --target module -o "$out/keys.mjs"
mc build "$out/source.json" --target indexed -o "$out/indexed.mjs"
```

Both targets accept IR or compact JSON and export a read-only table keyed by binding and channel. They also export `timeline` with duration in milliseconds, loop and events. Dispatch events in your host. Identical rows and curves may share storage. Bundle the generated ES module at build time if your engine loads classic scripts.

- `module` exports arrays of key tuples for an existing sampler.
- `indexed` exports interleaved time/value pairs and an easing column. Sample only the channels your UI needs. The sampler holds at the boundaries and selects the last key at equal times.

```js
import tracks, { timeline } from "./indexed.mjs";
import { sampleIndexed, indexedKey } from "@motionc/runtime";
import { clipTime, interpolate } from "@motionc/runtime/timing";

const dot = Object.values(tracks)[0]; // first layer of examples/dot.css
const firstKey = indexedKey(dot.x, 0);
function apply(sprite, elapsedMs) {
  const t = clipTime(timeline.duration, timeline.loop, elapsedMs);
  sprite.x = sampleIndexed(dot.x, t, interpolate);
}
```

### Named frames in JSON

[Example timeline](../examples/markers.motion.json). Wrap an individual
`[timeMs, value, outgoingCurve]` with `{"mark":"departAt","key":[120,5,"linear"]}`.
Use `"take":"value"` to extract the authored value instead of the time.
Declare all names once in the timeline's top-level `requiredMarkers` array.
Names are case-sensitive and unique across the timeline. Use a prefix to
distinguish layers. Empty or blank names and `__proto__` are rejected.
Marking both sides of a tied timestamp with distinct names is supported.

```sh
npx motionc build examples/markers.motion.json --target markers
npx motionc build examples/markers.motion.json --target runtime -o slide.json
npx motionc verify examples/markers.motion.json slide.json
```

`parseIR` resolves tags into a sorted `markers` map before trimming, track
sharing, binding or rounding. A value marker retains the authored number
even when balanced playback approximates it. Keep the marked source for
editing. Normalized JSON, optimized tracks and packs carry resolved constants,
so subsequent edits to those derivatives cannot move the constants. Never
combine resolved `markers` and authoring tags in the same input.

Use `clipInfo(clip).markers` once at setup, or `timeline.markers` in module
and indexed exports. The runtime returns an empty map for unmarked clips. The markers
target prints only the map (an empty object for unmarked input).
Markers neither schedule callbacks nor change event order. Verification
checks the map even when all sampled transforms match.

For motionc Figma snapshots v1 and v2, attach `mark` and optional `take`
directly to each chosen keyframe and declare `requiredMarkers` on the
snapshot. Time is converted to milliseconds, and scalar rotation values use
the imported clockwise convention. For a vector choose `"x"` or `"y"` as
the selector, or omit it for time. These annotations belong to the saved
snapshot. Figma and Dev Mode do not supply the business names automatically.

### Named frames in numeric exports

Use `markedTracks` from `@motionc/compiler` in the exporter, before compiling
a batch. Put each name on the key it describes. The second argument lists
the names the consumer requires. Missing, repeated or undeclared names
fail the export.

```ts
import { markedTracks, compileTrackBatch } from "@motionc/compiler";

const slide = markedTracks({ x: [
  { mark: "originX", take: "value", key: [0, -20] },
  [50, -20],
  { mark: "departAt", key: [120, -20, "out"] },
  [480, 0],
]}, ["originX", "departAt"]);
const { source, indices } = compileTrackBatch([slide.x]);
const binding = { slot: indices[0], start: slide.departAt, origin: slide.originX };
```

The default selector copies the key time. `take: "value"` copies the
authored number. Inserting a key before departure leaves the marker
attached to the same key. Moving that key changes the exported time.
Keep the tags in the editable source across re-exports. The exporter
must supply them explicitly. Animation data alone does not identify
which keys matter to the host.

The returned channel contains plain numeric keys. Pass only channels to
the batch compiler and emit the needed constants in host bindings.
Pass all channels in the group together to reject collisions before object
spread. The lightweight entry `@motionc/compiler/markers` exports only
`markedTracks` and is suitable for source modules loaded during development.

For nested static modules, `emitTrackTree(data, { channels, clock })`
generates named ESM exports. Supply a set of channel names and a function
from a path of field names and array indices to a shared clock ID.
Return `undefined` to preserve the numeric arrays. The generated module
uses `bindTrackBatch` from `@motionc/runtime/phaser` for each clock.
Use `sampleTrack` or `applyTracks` for both arrays and compiled readers.
Only assign a clock when the host samples those tracks together.

### Numeric batches

For numeric tracks sampled together, `emitTrackBatch(tracks)` produces a standalone ESM default export for `createTrackBatch` from `@motionc/runtime/phaser`. It preserves output order and sampled values, trims constant edges, and stores the activation order. Keep the source duration separately. See [precomputing a batch](../packages/runtime/PHASER.md#precompute-batch-order-at-build-time).

When the build plugin controls every numeric output reference, `compileTrackBatch(tracks)` returns `{ source, indices }`. Write `source` as a standalone module and replace each binding's original position `i` with `indices[i]` at build time. The generated batch uses activation order and shares identical trimmed tracks. See [remapping output slots](../packages/runtime/PHASER.md#remap-output-slots-in-a-build-plugin).

For a build plugin, `buildTrackModule(ir, "indexed")` includes the timeline. To compile host data directly, use `emitTrackModule({dot: {x: keys}}, "indexed")` or `emitTrackList([keys], "indexed")` from `@motionc/compiler`. Those two functions return ES module source with only a default export. Omit the layout argument for ordinary key tuples. Keys are `[timeMs, value]` or `[timeMs, value, easing]` in nondecreasing, nonnegative time order. Integer deltas can be packed with easing indices and decoded once at import. Fractional or unsafe times use literals. For `emitTrackList` with ordinary keys, the compiler also tries storing time deltas and easing indices separately from values. A row can use scaled integers only when division reproduces every number exactly, including signed zero. The compiler picks a split layout only if its UTF-8 source is no larger and its level-9 DEFLATE score is smaller than the previous encoding. Decoding happens once at module initialization. The player sees the same key tuples. Measure the final bundle separately because minification and other compression formats can change the result.

With custom data supply a blend function `(from, to, easing, progress) => number` that understands your easing labels and handles `null` for omitted easing. Equal values skip blending.

## Byte-exact JSON archives (experimental)

Use an archive when you need to recover the original capture, including
editor metadata, key IDs, base values, unknown fields, whitespace, numeric
spelling, escape sequences and an optional UTF-8 BOM. The CLI accepts valid
UTF-8 JSON up to 32 MiB per source. It works in memory and uses Brotli quality
11 for offline storage. Small inputs can grow. No additional dependencies.

```sh
out=$(mktemp -d)
mc() { pnpm exec motionc "$@"; }
cp examples/pulse.json "$out/pulse.json"
mc compress "$out/pulse.json"
mc verify-archive examples/pulse.json "$out/pulse.motionc.json"
mc decompress "$out/pulse.motionc.json" -o "$out/restored.json"
cmp examples/pulse.json "$out/restored.json"
mc pack "$out/pulse.motionc.json" --format figma -o "$out/clip"
mc verify-pack examples/pulse.json "$out/clip" --format figma
```

Compression verifies a full byte-for-byte round trip before writing. Both
compression and decompression require a new output path. An invalid archive
exits 1. A valid archive compared to different source bytes exits 3.
By default, compress writes `name.motionc.json` beside `name.json`.
Use `-o PATH` to override the destination. Serve the archive as ordinary
`application/json`. Both pack and verify-pack detect archives by content,
so renamed downloads work too.
These still require a supported animation profile. They parse JSON with
standard number and duplicate-key handling. Only the archive retains the
source bytes. Keep private archives out of source control.

### JSON archive format

The UTF-8 JSON object has five required fields. `$motionc` is the version
number 1, `codec` is `br` or `columns+br`, `sourceBytes` is the original byte
count, and `data` contains the standard padded Base64 payload. `checksum` is
the lowercase hex SHA-256 of the UTF-8 bytes of
`JSON.stringify([1, codec, sourceBytes])`, followed by the decoded payload
and original bytes. JSON field reordering and indentation are safe.
The checksum detects accidental corruption. The archive is unencrypted
and requires decoding before treating the contents as a motion snapshot.

`br` uses Brotli on the input bytes. `columns+br` uses Brotli on a template followed
by five columns, separated by NUL bytes. Each column contains LF-separated
ASCII tokens with no trailing LF. Template byte 1 expands to a colon, the
next decimal ID suffix and a closing double quote. Suffixes are stored as
signed decimal differences starting from zero. Bytes 2 through 5 expand to
the double-quoted field name (`timelinePosition`, `value`, `x`, `y` respectively),
a colon and the next unmodified numeric token from that column. All other
template bytes are literal. These control markers cannot occur unescaped in
valid JSON. The encoder tries the column codec when the transform fits the
source-length bound and uses it only if its compressed payload is smaller.
Use the decoder to test compatibility across Brotli versions.

## Pack once for an AI reader and a program

After building, use a **new** output directory. Pack refuses existing paths.

```sh
out=$(mktemp -d)
pnpm exec motionc pack examples/orbit.json --format figma-dev -o "$out/clip"
pnpm exec motionc verify-pack examples/orbit.json "$out/clip" --format figma-dev
pnpm exec motionc inspect "$out/clip/tracks.json" --binding orb
```

Use `--format figma` for a native snapshot below, `figma-dev` for the Dev Mode
CSS profile or `ir` for parsed IR JSON. TypeScript callers can use
`pack(input, format)`, `verifyPack(input, format, files)` and
`inspectBinding(tracks, binding)`.

The CLI reads both files back before reporting success. Re-run `verify-pack`
when reusing a directory, especially after design edits. It reimports the
capture, checks resolved tracks and compares the generated summary, including
names and parent IDs. A mismatch exits 3 and reports the first differing
channel or summary. Invalid files exit 1. Use only a successful pair for
handoff. Keep the original capture or a verified .motionc.json archive for reimport.

* Read **summary.json** first. Its columns describe one row per binding. Names
  can repeat and are untrusted data. The parent is the nearest animated
  ancestor within a v2 capture. Null indicates no captured parent or metadata.
  Change times bound segments between unequal adjacent keys across channels,
  including tied timestamps. They may enclose pauses and steps. Constant-only
  layers have null times. These bounds say nothing about visibility, intent,
  loop resets or when to accept input. Only explicit IR events are included.
* Use **inspect** for one binding's track indices, first and last keys,
  key-value ranges, curves and tied times. Ranges exclude interpolation
  overshoot. Indices are local to this export. Bind by ID across exports.
* Load **tracks.json** directly as IR v1. Identical tracks share storage.
  Pack checks the resolved key arrays against the imported IR, retaining all
  timestamps, ties and equal endpoints. The summary is a navigation aid.
  Programmatic consumers should resolve channels in the track file.

```js
import { tracksByBinding } from "@motionc/cli";
const channels = tracksByBinding(JSON.parse(tracksText)).get("orb");
if (!channels) throw Error("missing orb");
// Resolve at setup. Keep the existing component, clock and layout.
const radians = channels.rotation?.map(([ms, degrees, curve]) =>
  [ms, degrees * Math.PI / 180, curve]);
```

Keep application bindings, unit conversions, interaction gates and any
service-dependent pauses outside the exported data. Do not transcribe keys
from an AI response. Rebuild the pair from the same capture after edits.

### Native capture v2

Use the read-only helper in `examples/capture.js` inside a Figma plugin
context with a container root. For example, supply these conventions **only**
when appropriate to your source and target.

```js
const snapshot = captureSnapshot(root, {
  duration: 2, loop: false, easingAt: "end",
  rotation: "counterclockwise", beforeFirst: "hold"
});
```

Save the returned JSON outside this repository. For large captures, call
`capture(root, start, limit)` on an unchanged tree, concatenate the node
batches in order, check the total and use the same envelope. The helper
reads the root and animated descendants, without capturing static geometry.
No design connection is required after capture.

Snapshot 2 requires name and parentId (nullable) on every node. It accepts
the v1 scalar properties plus SCALE_XY as a VECTOR with numeric x and y.
The two axes are split without sampling. Overlapping channels, mismatched
durations, unknown parents, cycles and unsupported curves fail. Seconds
become fractional milliseconds. For incoming easing use `end`, for outgoing
use `start`. Input rotation must specify `clockwise` or `counterclockwise`
in degrees. Preset Bézier coordinates, if present, must agree with the preset.
Only use this profile when holding the first key before a delayed start is
appropriate. Base values are ignored. The caller controls looping. Compare
against the actual target before relying on native playback equivalence.

## Core

```js
import { importCSS, sample, shareTracks, verifyExact, build, parseIR } from '@motionc/cli'
const clip = importCSS('@keyframes glow { from {opacity:0} to {opacity:1} }', 800)
const compact = shareTracks(clip)
if (!verifyExact(clip, compact).ok) throw Error('mismatch')
const loaded = parseIR(JSON.parse(build(compact)))
console.log(sample(loaded, 640), sample(loaded, 100))
```

The compiler uses Zod for runtime validation, no Node APIs or DOM. Pass parsed IR to sample. For compiled mc clips, use [@motionc/runtime/phaser](../packages/runtime/PHASER.md). For raw IR only, see examples/phaser.ts. In a scene call applyPose(clip, elapsedMs, new Map([['dot', sprite]])) with a local timeline clock. Sprite origin, parent space and texture frames are the caller's responsibility. Tested with a sprite double.

## IR v1

Runtime contract in packages/compiler/src/ir.ts. Unknown fields and versions fail. Example with a timed cue and sprite sequence:

```json
{"version":1,"duration":500,"loop":false,"boundary":"hold","events":[{"name":"blink","time":250}],"layers":[{"id":"eye","binding":"eyeSprite","channels":{"x":0,"frame":1}}],"tracks":[[[0,0,"linear"],[500,80,"linear"]],[[0,1,["steps",1,"end"]],[250,2,["steps",1,"end"]]]]}
```

Each layer has unique id and unique binding, channels point into a zero-based immutable track pool. Each key is [milliseconds, scalar, outgoingCurve]. x/y are local translation in px right/down, rotation clockwise degrees without shortest-path wrapping, scaleX/scaleY multipliers, opacity scalar (clamp at display), frame nonnegative integer with steps(1,end). No layout, pivot, compositing or rasterization. Curves are linear, ease, ease-in, ease-out, ease-in-out, [x1,y1,x2,y2] with x in [0,1], or ["steps",positiveInteger,"start"|"end"]. Cubic x is inverted by bisection. Uses JS doubles.

Clamp time to [0,duration] or repeat modulo duration including negative seeks, so exactly duration wraps to 0 when looping. Hold outside a track. Segments are left-closed, right-open. At a tie the incoming segment targets the first key and the last key starts the outgoing segment. Step-start jumps immediately, independent of seek direction. Events are ordered independent timestamps, including cues at duration. Players dispatch them separately when crossing times. Sampling never fires callbacks. No frame-index metadata references.

## Accepted source profiles

* [CSS Animations 1](https://www.w3.org/TR/css-animations-1/) and [CSS Easing 1](https://www.w3.org/TR/css-easing-1/) subset, see examples/dot.css. One lowercase @keyframes with simple ASCII name, one strictly increasing selector per block (from/to or decimal percentages), explicit 0 and 100, complete same properties each block. Decimal literals only. opacity 0..1 and/or the fixed transform list translate(Xpx,Ypx) rotate(Adeg) scale(S) or scale(Sx,Sy). Optional animation-timing-function on the outgoing block, default ease. Named curves above, cubic-bezier and steps with explicit start/end. Duration in ms from CLI, one pass unless --loop. No cascade, sparse declarations, variables, expressions or implicit transforms.
* [Figma Motion Plugin API Beta](https://developers.figma.com/docs/plugins/api/Motion/) node.animations (KeyframeBinding) projection. examples/pulse.json defines our snapshot envelope v1, **not** a Dev Mode export, manualKeyframeTracks or a Figma interchange standard. snapshot=1, duration in seconds, loop boolean, easingAt=start or end (choose according to capture semantics), nodes with id and animations. Each TRANSLATION_X/Y, SCALE_X/Y, ROTATION or OPACITY binding requires FLOAT baseValue, matching timelineDuration and exactly one track with id, keyframeOperation SET and ordered keyframes starting at 0. Keys require id, timelinePosition in seconds, FLOAT value and easing. Capture must supply local values in IR conventions, including clockwise degrees. Base is overridden at zero. Source track/key IDs are provenance only, not runtime references. Node ID becomes binding and layer ID. LINEAR, HOLD (one end step), EASE_IN, EASE_OUT, EASE_IN_AND_OUT (CSS presets by convention), CUSTOM_CUBIC_BEZIER with easingFunctionCubicBezier {x1,y1,x2,y2}. Incoming easing moves to the preceding key. Unused boundary easing has no effect. No springs, aliases, vectors, offsets or stacked tracks. The Figma fixtures are synthetic. Native renderer parity is untested.

## Lossless scope

**Exact timeline.** Use `pack` or `optimize --lossless` (`shareTracks`).
Only identical serialized tracks share storage. Use `verify --exact`
(`verifyExact`) for two IR files. It resolves pool references and directly
compares duration, loop, boundary, ordered events and layers, IDs, bindings,
channel membership, and every ordered time, value and outgoing curve. Pool
indices may change. Numbers follow JSON / JS double semantics including
normalization of signed zero. No time tolerance or value rounding is applied.
Analyze measures compact UTF-8 IR and gzip level 9. Savings vary by input.

The guarantee begins at the imported IR. Keep source files for authoring
metadata, base values, original key IDs, timing conventions, static layout
and other data outside the profile. Verification cannot confirm the capture
settings or renderer behavior.

**Sample equivalence.** The old endpoint trimming mode is available as
`optimize --trim-holds` (existing JS `optimize(ir)`). It trims equal-value
outer holds on non-frame tracks and keeps timestamp ties. Avoid it for
clients reading explicit keys. For unmarked clips and IR, plain `verify` checks normalized structure
and samples around keys, events and wraps, plus grid and deterministic seek
times. It can accept a trimmed clip that fails `verify --exact`.

## Figma Dev Mode CSS profile (v1)

Save the JSON object from the Figma MCP get_motion_context text result with recursive traversal enabled. Use the object with nodes and timelineCohorts, without the MCP transport wrapper. All compilation after capture works offline. An original miniature example is included.

```sh
out=$(mktemp -d)
mc() { pnpm exec motionc "$@"; }
mc import examples/orbit.json --format figma-dev -o "$out/scene.json"
mc analyze "$out/scene.json"
mc optimize "$out/scene.json" --lossless -o "$out/compact.json"
mc verify --exact "$out/scene.json" "$out/compact.json"
mc build "$out/compact.json" --target json -o "$out/animation.json"
```

The @motionc/figma entry point importDevMode(payload) returns {ir, diagnostics}. CLI diagnostics go to stderr as JSON. Plain JSON import still selects the native Plugin API snapshot profile.

* One complete timeline cohort with rootNodeId, durationMs, loopMode (loop or once), and memberNodeIds matching nodes exactly. Each node needs a unique nodeId and codeSnippets.css. Optional nodeName, nodeType, fallbackNodeId and codeSnippets.motionDev are metadata only. No code execution.
* CSS animation list entries must each specify a unique name, matching duration in seconds or milliseconds and linear timing. Repeating clips require animation-iteration-count: infinite. Each named @keyframes has strictly increasing percentages from 0 to 100 and one scalar or paired property. Per-key animation-timing-function is outgoing and defaults to linear.
* Supports opacity, translate (two px values), --translateX-transform and --translateY-transform (px), --rotate-transform (rad), --scale-transform (uniform), --motion-translate-x/y, --motion-scale-x/y and --motion-rotate (unitless radians). Rotation becomes clockwise degrees. Overlapping channels, partial timelines, unknown animated properties, expressions in keys and unsupported curves fail.
* This profile extracts numeric channels. Static transform strings, origin, layout, fallback matrices and initial style declarations are not reproduced. Bind to the appropriate local coordinate system separately. Exported percentages may already be rounded. Verification compares imported IR with optimized IR, without checking Figma-native interpolation or pixels.

## Offline pixel regression (optional)

This separate runner uses playwright-core, pngjs and locally installed Google Chrome.
Set MOTIONC_BROWSER to an absolute Chromium executable path to override Chrome.
Use a consistent browser version and OS when comparing runs. No browser is downloaded
by the build. Run from this checkout with development dependencies installed.

```sh
pnpm run build
pnpm run test:pixels
out=$(mktemp -d)
pnpm run pixels examples/orbit.json examples/scene.json "$out"
cat "$out/report.json"
```

Supply a Dev Mode JSON payload plus a scene v1 sidecar. Use a fresh output folder.
No Figma connection is used. The runner validates the CSS profile, blocks network
requests and uses an isolated page. React and motionDev strings are never run.
Animation names must be unique across the scene.

* Scene fields are version (1), width and height in pixels, background (hex),
  times (unique nonnegative milliseconds) and layers in paint order. Include
  at least two visually distinct times. A static or empty reference fails the
  motion check to prevent false positives on blank scenes.
* Every layer needs a unique id, width and height. Use the matching nodeId for
  animated layers. Optional matrix [a,b,c,d,tx,ty] maps local points to parent
  coordinates as [a*x+c*y+tx,b*x+d*y+ty]. It applies on a wrapper outside
  the animated transform. Supply only local geometry not already baked into
  PNGs. Optional pivot [x,y] in local pixels overrides CSS transform-origin.
  It does not rewrite explicit translations inside the transform list.
* Optional fields include children, clip (bounds), hidden, opacity, fill (hex),
  png (base64 without a URL prefix), and mask. A mask uses local x, y, width,
  height and type "ellipse" or "alpha". Alpha masks require a base64 png.
  Masks affect the layer and its children. Group masked siblings together.
  Prepare assets and layout separately. Filters, complex paints and blend
  modes must be baked into assets when possible.
* Supply references as [{time, png}] for independent same-size timed PNGs at
  selected sample times. An optional staticReference base64 PNG compares the
  scene before animation styles, independently of playback time.

The runner writes css-, raw- and compiled- PNGs for each time. report.json
compares Chrome CSS to the runtime sampler (css), raw IR to the sampler
(optimization) and timed PNGs to the sampler (reference, when supplied).
The compiled path uses the runtime clip built from trimmed IR. All paths share
scene geometry and styling. Numeric CSS export rounding and compositing can
produce differences. Exact CSS agreement alone does not establish design-tool
parity. The static comparison is informational.

changed counts pixels with any RGBA difference. gt2 counts pixels with at
least one channel differing by more than 2 out of 255. max is the largest
channel error and total sums absolute channel errors. difference.png shows
the largest gt2 CSS frame with red intensity amplified tenfold. Exit 1 indicates
invalid input or runtime failure, 2 usage, 3 optimization mismatch, timed
reference mismatch or missing motion. Append --strict-css to also fail on any
CSS pixel difference. The browser is launched with GPU and partial raster
disabled to reduce variation between repeated captures.
