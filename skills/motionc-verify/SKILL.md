---
name: motionc-verify
description: Verify motionc timeline fidelity, playback, visual output and performance after integration or optimization. Use for regression checks, mismatch diagnosis and evidence reports comparing original and candidate animations.
---

# Verify an animation change

Identify the independent reference, the candidate and the expected clock before testing. Record renderer, build flags, dimensions, pixel ratio, font readiness and input sequence. Use local fixtures and keep captured assets and logs out of public reports.

## Check the data

Invoke the installed motionc CLI or a built checkout's `node packages/cli/dist/cli.js`. Choose commands for the actual input format.

- IR or compact runtime JSON: `motionc verify ir.json candidate.json --exact` compares the resolved timeline. Import a raw capture first with `motionc import clip/source.json -o ir.json` (include `--format figma-dev` for Dev Mode). Run `motionc verify ir.json candidate.json` to compare a balanced runtime candidate with the compiler’s rounded timeline. For IR and exact candidates this runs sampled and canonical checks. Check exit status and the report. Exit code 3 means mismatch. Input failures are not verification results.
- A packed capture: `motionc verify-pack source.json packed-dir --format figma` with the actual format (`figma`, `figma-dev` or `ir`). For a byte archive use `motionc verify-archive source.json archive.motionc.json`.
- Generated ES modules: load only trusted build outputs in the test harness. Compare bindings, channels, timeline metadata and each key against the original. Read indexed keys using `indexedKey(track, i)` for every index in `track.e`. For positional lists verify the original ordinal mapping. Compare the host interpolation separately.

Exercise starts, ends, both sides of every transition, coincident times, loop boundaries, reverse and random seeks. Compare actual values for every mapped channel. For a mismatch retain the first failing timestamp, property, expected and observed values locally.

## Verify scheduled clips

Validate external runtime JSON offline with the matching compiler before playback. `expandRuntime` reconstructs the paired sampling and writer plans from decoded columns and rejects mismatches. Rebuild stale assets from source. Never edit a cached clip in place.

For clips with window plans, probe immediately before, at and after 256 ms boundaries. Include a jump over several windows, a reverse seek, a loop wrap and a seek to the exact duration. Compare every channel against an independent baseline in the same precision mode. For `skipStatic`, compare resulting target state with `always` and record writer counts separately. Test late binding, invalidation during a hold and retry after a writer error.

## Check playback independently

Drive the original and candidate with identical elapsed milliseconds. Derive reference duration and easing independently. Assert known poses at key times and verify activity on both sides where motion is expected. Test the real play control across two cycles, pause, seek, replay, teardown and event counts. Frozen or blank pairs can match pixel for pixel.

Capture aligned frames after rendering. Report compared and changed frames, maximum channel error and differing pixels with an explicit threshold. Distinguish comparisons against the design renderer from comparisons between two local players. Test the harness with a disposable negative control such as a shifted target, frozen clock or changed duration. Confirm the relevant check and aggregate verdict fail.

## Report evidence

Separate timeline, numeric, playback, pixels, delivered JS and JSON bytes, and timing. For performance claims compare warmed alternating runs with the same workload, initialization and rendering measured separately. Include device and engine, medians, spread and sample counts. A sampler speedup does not establish a frame-rate improvement. Mark missing references and unexecuted checks explicitly. Fail the overall result for any required mismatch and leave it incomplete for required checks that could not run.
