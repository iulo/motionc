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

Run `motionc build timeline.json --target markers` to print the resolved
[named frame constants](https://github.com/iulo/motionc/blob/main/docs/reference.md#named-frames-in-json).
Marked runtime clips also include those constants in `clipInfo(clip).markers`.

## Install coding assistant skills

From your app directory, run `npx motionc skills install` to copy the four
bundled skills into `.agents/skills/`. This step is optional and offline.

```sh
npx motionc skills list
npx motionc skills install --dry-run
npx motionc skills install capture bind --agent claude
npx motionc skills install --agent codex --global
```

The default is project scope. Use `--global` for your home directory.
Codex and Grok use `.agents/skills/`, Claude Code uses `.claude/skills/`,
and Cursor uses `.cursor/skills/`. Repeating an install skips matching files.
Move conflicting files aside before trying again.

See `docs/reference.md` in the installed package for the input formats and
supported CSS subset.

For playback, install `@motionc/runtime` and import its optional Phaser adapter from `@motionc/runtime/phaser`.
