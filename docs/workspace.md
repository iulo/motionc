# Workspace

Use Node 22+ and the pnpm version in the root package.json. Run all commands
below from the workspace root. The lockfile covers five libraries and tools
under packages/ and two private apps under apps/. Each has its own manifest.
No registry publication is required.

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm test
pnpm run test:pixels
pnpm run test:references
pnpm run test:packages
```

The TypeScript project references follow the package dependencies.
`pnpm run check` builds and checks declarations. Browser tests require Chrome
or a Chromium executable set in MOTIONC_BROWSER. The packaging check also uses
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
npm install /path/to/motionc/dist/packages/motionc-runtime-0.1.0.tgz
```

For Phaser, install the runtime archive together with
`motionc-phaser-0.1.0.tgz` in one command.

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

Align the versions of all five packages and their workspace dependencies, update the changelog and review the source snapshot. Push a matching `vX.Y.Z` tag from a tested commit. The Release workflow tests the code, inspects the source and archives, installs the exact tarballs in clean consumers, and publishes a GitHub Release with checksums. An existing GitHub Release must match byte for byte. If a single staging request fails, select **Run workflow** on main, choose the failed package and supply the original release tag and that archive's SHA256 from the reviewed release. This downloads the existing archive without rebuilding or resubmitting siblings. Check that the package is absent from the npm staging queue before retrying. Leave the package selector at its default for a normal tag run.

Use a `cli-vX.Y.Z` tag for a separate CLI release at an aligned workspace version. All four sibling packages must already be available at that version on npm. The workflow tests all packages, attaches only the CLI archive and checksums to a separate GitHub Release, keeps the main release as latest and submits only `@motionc/cli`.

On first publication, configure a short-lived, stage-only npm credential in the repository secret `NPM_STAGE_TOKEN`. It must cover the five packages under the motionc scope. Staging new package names can create public placeholders. Review the submissions on npm and approve the packages with two-factor authentication, starting with runtime, then core, Figma, Phaser and CLI. If names are missing and this secret is absent, the workflow records npm as pending and makes no submissions.

Once the packages exist, configure a trusted publisher for each package on npm with the repository owner, repository name and `release.yml` workflow, allowing publish. Remove the staging secret to switch to OIDC. The job then publishes the verified tarballs directly and skips versions whose integrity already matches. A conflicting version stops the job. GitHub Release availability and npm registry availability are separate checks.
