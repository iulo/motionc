# @motionc/runtime

Play compiled motionc clips with no runtime dependencies.

```js
import { createSampler } from "@motionc/runtime";
const sample = createSampler(clip);
console.log(sample(240)); // milliseconds
```

For Phaser, import `play`, `bindPhaser` or track helpers from
`@motionc/runtime/phaser`. Your app supplies the engine.
See the [Phaser guide](https://github.com/iulo/motionc/blob/main/packages/runtime/PHASER.md).
