# Workspace

Use Node 22.18+ on the 22.x line or Node 24+ and the pnpm version in the root package.json. Run all commands
below from the workspace root. The lockfile covers five libraries and tools
under packages/ and two private apps under apps/. Each has its own manifest.
No registry publication is required.

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm run build
pnpm test
pnpm run test:pixels
pnpm run test:references
pnpm run test:packages
```

The workspace uses TypeScript project references. `pnpm run check` runs
`tsc -b`. It emits JavaScript and declarations in each package's dist directory.
Published packages still support Node 22+ and require no TypeScript loader.

The same command checks the apps, tests, examples and tools with
strict types and no emit. The Figma sandbox has its own globals, separate
from the DOM. Node runs the TypeScript scripts and `node:test` suites
directly using native type stripping. Keep these entries erasable and use
explicit .ts imports for local source files. The plugin and offline pages
use esbuild for browser bundles.

The CLI launcher, standalone size script and two pasteable Figma scripts
stay in JavaScript so consumers can run them directly. TypeScript checks
these files with `checkJs`.

Browser tests require Chrome or a Chromium executable set in MOTIONC_BROWSER. The packaging check also uses
npm in temporary consumer projects. The runtime and Phaser consumer checks run offline. The
full CLI install may need registry access for Zod.

## Entry points

- `@motionc/runtime` owns the mc player, writers and timing math. It has zero
  production dependencies. Use `pnpm --filter @motionc/runtime test` to
  build and test it on its own.
- [`@motionc/phaser`](../packages/phaser) binds runtime tracks to existing
  game objects. Only the host app imports the engine.
- `@motionc/core` imports the runtime timing module and validates timelines
  using Zod. It handles CSS input, optimization, verification and binding.
- `@motionc/figma` adapts Figma inputs to the core. The plugin sandbox
  imports only `@motionc/figma/capture`. The UI handles compilation.
- `@motionc/cli` contains the CLI, archive support and the existing combined API.
  `@motionc/cli/runtime` forwards to the standalone player. Run
  `pnpm exec motionc --help` after building. Packaging copies all four skills
  and supporting guides from the workspace into the CLI archive.

For a targeted build include upstream packages with the trailing three dots.
The plugin and playground do not depend on the CLI.

```sh
pnpm --filter @motionc/figma-plugin... run build
pnpm --filter @motionc/figma-plugin test
pnpm --filter @motionc/playground... run build
pnpm --filter @motionc/playground test
```

Import `apps/figma-plugin/dist/manifest.json` for development. Open
`apps/playground/dist/bindings.html`, `demo.html` or `references.html`
offline. The apps ship as files. Their dependencies stay out of the
player package.

## Install from local archives

Run `pnpm run pack:all` to produce five tarballs in `dist/packages/`.
pnpm resolves internal workspace references to exact versions during packing.
For playback alone, run the following from the consuming project, replacing
the path with your checkout.

```sh
npm install /path/to/motionc/dist/packages/motionc-runtime-0.2.0.tgz
```

For Phaser, install the runtime archive together with
`motionc-phaser-0.2.0.tgz` in one command.

For all packages including the CLI and full API before registry publication, install the matching
five local archives in one command in a clean project.

```sh
npm install /path/to/motionc/dist/packages/*.tgz
./node_modules/.bin/motionc --help
```

Keep one version of each archive in the directory. Before distributing a
new version, run the packaging tests with the same pnpm version. Each package
can be packed separately with `pnpm --filter @motionc/runtime pack` or its
own package name. Never ship a workspace directory as an npm tarball.

## Release from GitHub Actions

Push Conventional Commits to `main`. For squash merges, use a conventional
PR title. The Release workflow runs the CI matrix first. On Node 24,
[release-it](https://github.com/release-it/release-it) reads the commits since
the last workspace release and uses the highest applicable bump.

- `fix(core): handle empty tracks` or `perf(runtime): cache easing` increments the patch.
- `feat(phaser): support relative transforms` increments the minor.
- `feat!:` or a `BREAKING CHANGE:` footer increments the major, even before 1.0.
- Documentation, tests, refactoring, chores and CI changes alone skip publication.

Keep the five package versions, app versions, changelog and release tags under
automation. The conventional-changelog and bumper plugins update them in a
disposable checkout. The runner checks the final tarballs in clean consumers
and scans the source and archives before the write job pushes one release
commit and tag atomically. The original v0.2.0 tag is preserved. Only the
initial comparison in the runner uses its tree-identical rewritten commit.
The release commit and tag use the workflow token, so GitHub Release and npm
publication run in the same workflow. Pull the new commit before further work.

Run `pnpm run test:release` with a current Node 24 (24.15+) to exercise the
policy with a temporary local Git remote. The release tooling is development
only. Never run a live npm publish for testing.

If a newer push wins, its run includes the changes since the last tag. For a
partial release, rerun the failed jobs with their original artifacts. After
artifact expiry, dispatch Release on the existing tag. Published files must
match byte for byte. The npm job checks all versions before publishing and
skips matching versions on retry. The legacy `cli-vX.Y.Z` recovery path only
publishes the CLI if all four sibling versions already exist.

Each existing package must authorize GitHub Actions for owner `iulo`, repository `motionc` and workflow `release.yml` in its npm trusted publisher settings. Allow direct publishing. Leave the environment blank. Only the npm job has `id-token: write`. It uses a GitHub-hosted runner without an npm token. Configure new package names separately before adding them to this release flow.

A new connection must publish successfully within two days. See [npm trusted publishers](https://docs.npmjs.com/trusted-publishers/). Verify npm versions and integrity independently of GitHub Release availability.
