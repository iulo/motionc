# Changelog

## [0.4.0](https://github.com/iulo/motionc/compare/v0.3.0...v0.4.0) (2026-12-21)

### Features

* support balanced and exact precision for runtime clips ([29dee27](https://github.com/iulo/motionc/commit/29dee27ba838f36a9d1ac44ff644294d63d7c72e))

### Performance Improvements

* **runtime:** reuse Bézier predictions for short balanced forward steps ([3461793](https://github.com/iulo/motionc/commit/3461793407e28834bf6b5d74b11bdac516ad43f0))
* **runtime:** share Bézier prediction and verify centered dyadic intervals ([f6f2a41](https://github.com/iulo/motionc/commit/f6f2a41c048c0226df6dacca311a3e44d6268459))
* **runtime:** skip held tracks and seed balanced easing from shared tables ([8e1d060](https://github.com/iulo/motionc/commit/8e1d060ebbdb8fd5e96126220aa9b734bac4dbb7))

## Unreleased

* Reduce compressed host track lists by separating timing from values when it saves space. The default key layout retains exact numeric values and easing labels.

* Balanced builds can shorten decimals when compression improves. Local error limits can reach 0.1 units or degrees and 0.001 scale or opacity. Rebuild older balanced clips from source before verifying with this version.

* Use shared 64-point Bézier tables to seed balanced playback independently of seek history.
* Resolve easing functions during setup and skip tracks that remain before their first key or after their last key.
* Runtime builds now default to balanced precision. Choose `--precision exact` for strict numeric parity. Unmarked clips retain exact playback.

## [0.3.0](https://github.com/iulo/motionc/compare/v0.2.0...v0.3.0) (2026-12-21)

### Features

* add compiler Vite plugin and ship Phaser under runtime/phaser ([20fe08c](https://github.com/iulo/motionc/commit/20fe08c96376c94e2cac714d8dd90549b25f85dd))

## [0.2.0](https://github.com/iulo/motionc/compare/v0.1.2...v0.2.0) (2026-12-21)

### Features

* **cli:** install bundled skills for coding assistants ([c4fc935](https://github.com/iulo/motionc/commit/c4fc935b1e158026386b5c8972b5c712f0f96478))

## 0.1.2 — Preview

- Add opt-in relative transforms, pivot offsets and crop reveals for Phaser bindings.
- Add numeric track sampling, local pose writers and centered image transforms to the Phaser adapter.
- Keep existing compiled clip semantics and the runtime format unchanged.

## 0.1.1 — Preview

- Publish all five packages from GitHub Actions using npm trusted publishing.
- Remove the temporary staging token path and retain integrity checks on retries.
- Keep the runtime code, CLI commands and animation format unchanged.

## 0.1.0 — Preview

- Publish the CLI as `@motionc/cli` with the `motionc` executable.
- Add motionc-optimize and motionc-verify skills, a JS and JSON size comparison script and a tagged release workflow.
- Export standalone key tables and indexed tracks for custom players, with optional sampling helpers.
- Add the optional `@motionc/phaser` adapter and low-level `createColumnSampler` for reading a borrowed buffer by track index.
- Split the pnpm workspace into five packages and two apps. The standalone player is `@motionc/runtime`. The `@motionc/cli/runtime` entry remains available in the CLI package.

- Capture Figma Motion with a read-only script, coding skill and local plugin. Verify imported timelines before exporting runtime JSON.
- Match animation layers to existing UI with `bind`, inspect conflicts and drive registered writers with `bindSampler`.
- Add the motionc-bind coding skill, a working offline cart demo and a scene graph example.
- Limit local package contents to compiled modules, declarations, skills and documentation.

- Import a supported CSS keyframes block or a local Figma animation snapshot.
- Share tracks, compile column-based runtime JSON and verify the exact imported timeline.
- Use compact `mc` runtime JSON with sparse layers. Rebuild preview assets and deploy them with the matching sampler.
- Group tracks by timing and easing, reuse interval lookups and resolve single tracks by binding and property.
- Generate summaries for development and optional byte-exact JSON archives.
- Compare offline playback with four timelines from Figma’s motion guides and browser pixel tests.
- Add an offline playback lab for Primer, Material and a modeled Figma preset board, with optional video comparison.
- Fix continuous Pulse playback and detect frozen views, timing drift and visible differences independently.

The snapshot and archive formats are experimental. Direct Figma URL import is outside this release.
