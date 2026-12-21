# Bind a timeline to an existing view

[中文](bindings.zh-CN.md)

A component owns the click and its data. Motion owns only the animated properties.
In the sample, adding a print increments the counter. Scrubbing and replaying the
clip leave that count alone.

## Run the example

From a source checkout with Node.js 22 or newer, run `pnpm install --frozen-lockfile` and `pnpm run bindings`.
Open `apps/playground/dist/bindings.html` directly. Inspect `apps/playground/dist/bindings.report.json` to see how
each layer was resolved. The deployable animation is `apps/playground/dist/bindings.runtime.json`.
The input is an original, hand-authored Figma-format snapshot.

For a separate app, run `npm install -D @motionc/cli`. Use
`./node_modules/.bin/motionc` there in place of `pnpm exec motionc`.
Client code only needs `@motionc/runtime`.

## Ask a coding assistant

Give your assistant access to the component and a local snapshot. Point it at
`skills/motionc-bind/SKILL.md` in the checkout, or at the same path under
`node_modules/@motionc/cli`. A request you can adapt follows.

> Follow skills/motionc-bind/SKILL.md. Connect add.json to the existing cart
> in src/Cart.tsx. Infer targets from real refs and write targets.json. Run bind,
> integrate the runtime and test replay, rapid clicks and unmount. Preserve the
> current state and layout. List uncertain matches instead of guessing.

The assistant reads and edits your app. The compiler works offline with JSON.
For large inputs, give the assistant a local `pack` summary first. Only share
files suitable for the assistant's environment.

## Preview and build

In the checkout, start with this array in `examples/bindings/targets.json`.

```json
[
  { "key": "bagIcon", "channels": ["rotation", "scaleX", "scaleY"] },
  { "key": "quantity", "channels": ["scaleX", "scaleY"] },
  { "key": "notice", "from": "10:3", "channels": ["opacity", "y"] }
]
```

```sh
pnpm exec motionc bind examples/bindings/add.json examples/bindings/targets.json --format figma
mkdir -p dist
pnpm exec motionc bind examples/bindings/add.json examples/bindings/targets.json --format figma -o dist/cart.runtime.json
```

Use a new output path each time. The first call prints a JSON report. The second
also writes a verified clip when `ok` is true. The command accepts `figma`,
`figma-dev` and `ir`. Import plain CSS to IR first. An empty manifest `[]`
lists required layers and channels in a failed report.

A target's `key` is the app's stable writer name. Its `channels` declare the
properties it handles, including constants. An explicit `from` pins a target to
the exact source binding. Otherwise the compiler matches exact binding keys
or layer names ignoring case, spaces, underscores and hyphens. The result must
be one-to-one. `parent` helps review the hierarchy. The renderer owns parenting
and pivots.

| Report | Resolution |
| --- | --- |
| `missing` | Locate an existing handle and declare its target. |
| `ambiguous` or `reused-target` | Check layer IDs and parents, then pin the relevant targets with `from`. |
| `unsupported` | Implement all listed channels before declaring support. |
| `duplicate-target` or `unknown-source` | Remove a duplicate key or correct a stale pin. |
| `unused` | These unpinned targets are idle. This is informational. |

## Drive the view

```js
import { bindSampler, clipInfo } from "@motionc/runtime";

export function connect(clip, cart) {
  const draw = bindSampler(clip, {
    bagIcon(v) {
      cart.bagIcon.style.rotate = v.rotation + "deg";
      cart.bagIcon.style.scale = v.scaleX + " " + v.scaleY;
    },
    quantity(v) {
      cart.quantity.style.scale = v.scaleX + " " + v.scaleY;
    },
    notice(v) {
      cart.notice.style.translate = "0 " + v.y + "px";
      cart.notice.style.opacity = String(v.opacity);
    },
  });
  return { draw, ...clipInfo(clip) };
}
```

Pass the parsed clip to `connect` once per instance. Call `draw(elapsedMs)` from
your frame clock. For one-shot clips, draw the end at `durationMs` before
stopping. Looping time wraps automatically. Dispatch events in your app. Each
writer must be an own function on the object. Missing writers fail at setup.
The sampler reuses its values, so copy anything you keep. It cannot verify
a live ref, a pivot or a writer's behavior.

In the checkout, see `examples/bindings/motion.ts` for replay, reduced motion,
teardown and restoration of owned CSS properties. `panel.ts` pairs with
`panel-targets.json` for an event-driven renderer with static scale and rotation
in radians. Run `pnpm test` for both mappings and `pnpm run test:pixels` for the
Chrome interaction test.

At build time, `bindUI(source, format, targets)` from `@motionc/cli` returns
`{report, clip}`. A mapping conflict returns a null clip. Invalid input throws.
The compiler verifies the binding substitution before applying precision.
Use `--precision exact` or a fourth argument `{ precision: "exact" }` to preserve
all original values. The default is [balanced](reference.md#precision). A direct
`verify --exact` against unbound input will flag renamed bindings. Source IDs
and event names remain in the asset. Review them before distributing it.
