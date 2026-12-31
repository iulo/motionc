# Changelog

## [0.10.1](https://github.com/iulo/motionc/compare/v0.10.0...v0.10.1) (2026-12-31)

### Bug Fixes

* **skills:** avoid repeated rounding and check property ownership before skipping writes ([056278e](https://github.com/iulo/motionc/commit/056278e55f6afc057750187726166d0a8733730a))

## [0.10.0](https://github.com/iulo/motionc/compare/v0.9.1...v0.10.0) (2026-12-31)

### Features

* **runtime:** compile 256 ms sampling and writer windows for sparse clips ([734d103](https://github.com/iulo/motionc/commit/734d103b2c303d113a8ab81159a04aac630be085))

## [0.9.1](https://github.com/iulo/motionc/compare/v0.9.0...v0.9.1) (2026-12-30)

### Performance Improvements

* **runtime:** sample full-length linear tracks directly when clocks rarely repeat ([a5f50f2](https://github.com/iulo/motionc/commit/a5f50f287d86026bcb38cd96967c2ceb0d2eb19b))

## [0.9.0](https://github.com/iulo/motionc/compare/v0.8.0...v0.9.0) (2026-12-30)

### Features

* compress motion clips and support dynamic bindings with skipStatic ([36e36ed](https://github.com/iulo/motionc/commit/36e36ed7569bc47f699c1484c3135b8a061f94db))

## [0.8.0](https://github.com/iulo/motionc/compare/v0.7.0...v0.8.0) (2026-12-23)

### Features

* **runtime:** unify balanced preset splines and accelerate exact curve solving ([0dee79f](https://github.com/iulo/motionc/commit/0dee79f8fc0e9175ea2392ad861d04a79f40a300))

## [0.7.0](https://github.com/iulo/motionc/compare/v0.6.0...v0.7.0) (2026-12-22)

### Features

* **runtime:** store loop and precision flags in the mc header ([b2257e1](https://github.com/iulo/motionc/commit/b2257e14d785df5efa694c8d339703942ecdf3f6))

## [0.6.0](https://github.com/iulo/motionc/compare/v0.5.0...v0.6.0) (2026-12-22)

### Features

* compile named keyframes and unify clip metadata and Phaser track readers ([cf0ad04](https://github.com/iulo/motionc/commit/cf0ad04d73e9169419d2d76d097007784e7afc72))

## [0.5.0](https://github.com/iulo/motionc/compare/v0.4.0...v0.5.0) (2026-12-22)

### Features

* prepare Phaser tracks and compile shared batches with remapped bindings ([267612d](https://github.com/iulo/motionc/commit/267612d1e1534a6450bed440d634ce7e48d12eff))

## [0.4.0](https://github.com/iulo/motionc/compare/v0.3.0...v0.4.0)

### Precision and compatibility

- Runtime builds now default to `balanced`. Use `--precision exact` to preserve the original numeric values and reference interpolation. Existing unmarked clips still play in exact mode.
- Balanced builds select shorter values when they improve compression within the error budget. Local error limits can reach 0.1 units or degrees and 0.001 for scale or opacity. Rebuild earlier balanced clips from source before verification.

### Playback and packaging

- Balanced Bézier sampling uses shared 64-point tables to seed Newton iteration. Results are independent of playback history.
- The sampler resolves easing functions at setup, handles single tracks directly and skips tracks that remain on the same held value outside their key range.
- The compiler can store timing and value columns separately to reduce compressed host track size while preserving numeric values and easing labels.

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
