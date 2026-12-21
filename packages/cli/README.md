# @motionc/cli

Compile a Figma motion snapshot or a CSS keyframes block into compact JSON
for existing UI components. Requires Node.js 22 or newer.

```sh
npm install --save-dev @motionc/cli
npm exec -- motionc --help
npm exec -- motionc import animation.css --duration 1000 -o timeline.json
npm exec -- motionc build timeline.json --target runtime -o clip.json
npm exec -- motionc verify timeline.json clip.json --exact
```

The CLI includes four coding assistant skills under
`node_modules/@motionc/cli/skills/`. See `docs/reference.md` in the installed
package for the input formats and supported CSS subset.

For playback, install `@motionc/runtime` or the `@motionc/phaser` adapter.
