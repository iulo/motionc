import { copyFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

for (const file of [
  "skills/motionc-capture/SKILL.md",
  "skills/motionc-bind/SKILL.md",
  "skills/motionc-optimize/SKILL.md",
  "skills/motionc-optimize/scripts/size.mjs",
  "skills/motionc-verify/SKILL.md",
  "docs/capture.md",
  "docs/capture.zh-CN.md",
  "docs/bindings.md",
  "docs/bindings.zh-CN.md",
  "docs/reference.md",
]) {
  mkdirSync(dirname(file), { recursive: true });
  copyFileSync("../../" + file, file);
}
