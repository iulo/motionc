# Capture Figma Motion

The CLI, [capture skill](../skills/motionc-capture/SKILL.md) and local plugin use
one collector and compiler. The plugin has a separate build entry. The app
only imports `@motionc/runtime`. No design credentials, network client, compiler
or plugin code enter that entry point.

## Try a saved result

From a checkout with Node 22 or later:

```sh
pnpm install --frozen-lockfile
pnpm run build
out=$(mktemp -d)
pnpm exec motionc capture examples/bindings/add.json -o "$out/clip"
pnpm exec motionc bind "$out/clip/source.json" examples/bindings/targets.json --format figma -o "$out/cart.runtime.json"
```

Use a fresh output directory. The command validates the imported timeline,
shares tracks and checks the serialized runtime against the resolved tracks.
The output directory contains four files.

- `runtime.json` drives a player keyed by source IDs. Use the **bound** clip instead when targeting app keys.
- `source.json` preserves the input snapshot or Dev Mode object for later binding. Transport metadata is excluded.
- `summary.json` describes the channels, timing, names and animated hierarchy for a coding assistant.
- `report.json` records the input profile, available provenance, applied style labels, loop policy and verification scope.

Keep the last three files private. Review the node IDs in a runtime before distributing it. Store manifests separately so a refresh can reuse existing app keys.

## From a Figma Design link

A link identifies the file and node. The assistant needs authorized access via
[Figma MCP](https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts/)
or a compatible Plugin API bridge. The CLI itself makes no network requests.
Give the assistant a link copied from a selected frame and point it to
`skills/motionc-capture/SKILL.md`. For example, ask it to capture the animation,
play once and bind it to an existing component using `motionc-bind`.

To inspect the two local steps manually, put the design URL in `URL` and use a fresh directory.

```sh
pnpm exec motionc capture-script "$URL" -o read.js
# Run the body in use_figma on the exact file. Save its JSON response as result.json.
pnpm exec motionc capture result.json --url "$URL" -o clip
```

Supported links use HTTPS on figma.com or www.figma.com with a design or file
path and a single numeric node pair such as `node-id=12-34`. Use the containing
frame for complex instance paths. The script ignores share tokens. Add
`--loop` to capture-script to repeat. Node IDs are file-local. Check the
connector's target file before execution. The script checks the file key
when available. The CLI checks the supplied root and any returned file key.
A null file key leaves file identity to the connector.

The CLI accepts the generated collector result, Figma Console success envelope,
a local snapshot, or the [supported Dev Mode object](reference.md#figma-dev-mode-css-profile-v1)
from recursive get_motion_context. It also accepts MCP structuredContent or a
single plain JSON text block. A bare snapshot lacks a root identifier. Import
it as a local file without --url. Partial timelines, incompatible wrappers and
unsupported data fail. Never reconstruct truncated payloads by hand.

## From the Figma desktop app

Run `pnpm run plugin` and import `apps/figma-plugin/dist/manifest.json` as a local
development plugin. The manifest uses a local development ID. If your client
requires an assigned ID, use the ID of your own development plugin in the
manifest. This build requests no network domains.

Select one animated frame or layer, open **motionc · Local export**, and
refresh after edits. Export runtime JSON or save source JSON for the CLI.
**Copy for AI** copies a layer summary with a file download fallback.
The optional reference MP4 uses [Figma video export](https://developers.figma.com/docs/plugins/api/ExportSettings/#video-export)
on an animated frame directly on a page. Compare against the target UI independently.

## Capture assumptions

The [Motion API](https://developers.figma.com/docs/plugins/api/Motion/) is in beta.
The collector walks the selected subtree, reads resolved keyframes and uses
the nearest animated ancestor inside the selection. It requires one shared
timeline. Playback defaults to once. Native rotation is counterclockwise and
easing belongs to the arriving key per the [Figma guide](https://github.com/figma/mcp-server-guide/blob/main/skills/figma-use-motion/references/motion-patterns.md).
The [snapshot profile](reference.md#native-capture-v2) holds the first key
before a delayed start and ignores base values. Check delayed keys, local
coordinates and static transforms in your UI. Only the supported translation,
rotation, scale and opacity tracks compile. Springs, stacked tracks, offsets,
paint and effect animation require additional importer support.

The automated plugin tests simulate Figma nodes and exercise the real UI bundle
in an offline browser. They establish neither native editor compatibility nor
visual parity. The verification flag covers imported keyframes only.
