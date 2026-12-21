# SpinKit test clips

The timing in [clips.mjs](clips.mjs) adapts three CSS loaders from
[Tobias Ahlin’s SpinKit](https://github.com/tobiasahlin/SpinKit/blob/742a71277c49b69053b5beb9fad80d720840a2ab/spinkit.css).
The [upstream MIT license](LICENSE) accompanies these examples.

- Wave uses a common 400 ms phase shift so each bar starts on a hold.
- Grid shortens the stagger from 100 ms to 95 ms to keep all returns inside the loop.
- Pulse uses the original scale, opacity, duration and cubic Bézier controls.

These regression fixtures run under `pnpm test`. The public demo uses the [Figma guide examples](../../../examples/figma/README.md).
