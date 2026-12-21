# 把动画绑定到已有组件

[English](bindings.md)

购物袋组件负责点击和数量。动画只改变图标角度、标签缩放和提示的显示方式。重播动画、拖动进度条、断开再重连都不应重复加购。

## 直接试用

在源码目录用 Node.js 22 或更高版本运行 `pnpm install --frozen-lockfile` 和 `pnpm run bindings`，直接打开 `apps/playground/dist/bindings.html`。匹配报告在 `apps/playground/dist/bindings.report.json`，供应用加载的文件在 `apps/playground/dist/bindings.runtime.json`。输入是手工编写的 Figma 格式快照。

在应用目录运行 `npm install -D @motionc/cli`，然后用 `./node_modules/.bin/motionc` 替代下文的 `pnpm exec motionc`。只播放时，单独安装 `@motionc/runtime` 即可。

## 让编程助手接入

把下面的文件路径换成自己的，交给可以读取应用代码的编程助手。安装本地包后，技能路径是 `node_modules/@motionc/cli/skills/motionc-bind/SKILL.md`。

> 请按 skills/motionc-bind/SKILL.md，把 add.json 接到 src/Cart.tsx 里的已有购物袋组件。读取真实引用，生成 targets.json，运行 bind，接入播放，并测试连续点击、重播和卸载。保留原来的布局、计数和事件逻辑。不能确定的映射请列出候选，不要猜。

编程助手负责理解和修改应用代码。motionc 在本地读取 JSON，不会调用模型。大型输入可先用 `pack` 生成摘要。请只提供允许助手读取的内容。

## 预览映射，再生成运行时文件

示例清单位于 `examples/bindings/targets.json`。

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

两条命令都会输出 JSON 报告。第二条还会在校验通过后写入新文件，已有路径不会被覆盖。支持 `figma`、`figma-dev` 和 `ir`，CSS 请先导入为 IR。用空数组 `[]` 作为清单可从失败报告里读取全部图层和所需属性。

- `key` 是应用里稳定的回调名。`channels` 需要包含该回调支持的所有动画属性，包括常量轨道。
- `from` 指定原始绑定名，优先级最高。其他目标按绑定名精确匹配，或按图层名称匹配。名称匹配忽略大小写、空格、下划线和短横线。
- 图层与目标必须一一对应。报告中的 `parent` 供核对父子关系。应用仍负责层级和旋转中心。

| 报告字段 | 处理方法 |
| --- | --- |
| `missing` | 找到真实组件引用，补齐清单。 |
| `ambiguous`、`reused-target` | 核对图层 ID 和父级，用 `from` 指定对应关系。 |
| `unsupported` | 先实现缺失属性的写入，再声明支持。 |
| `duplicate-target`、`unknown-source` | 去掉重名目标或修正失效的绑定名。 |
| `unused` | 当前动画未用到的目标，仅作提示。 |

## 应用播放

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

每个实例用解析后的 JSON 调用一次 `connect`。每帧调用 `draw(elapsedMs)`，传入从播放开始算起的毫秒数。单次播放在 `durationMs` 处应用最后一帧再停止。循环时间自动回绕，事件由应用派发。初始化时会检查目标是否有自己的回调函数，缺少任何一个都会报错。回调参数会复用，跨帧保存时请复制。回调是否正确写入真实组件仍需在应用中验证。

源码内的 `examples/bindings/motion.ts` 示范重播、减少动态效果、卸载和样式恢复。`panel.ts` 配合 `panel-targets.json` 演示场景树的事件时钟、角度转弧度和静态缩放叠加。运行 `pnpm test` 检查映射和时钟，运行 `pnpm run test:pixels` 检查 Chrome 交互。

编译期也可从 `@motionc/cli` 导入 `bindUI(source, format, targets)`，获得 `{report, clip}`。匹配冲突时 `clip` 为 null，输入格式错误则抛出异常。编译器先核验绑定名替换，再应用精度策略。默认使用 `balanced`。要保留原始数值，命令行加 `--precision exact`，或给 bindUI 传入第四个参数 `{ precision: "exact" }`。直接对改名前后的文件运行 `verify --exact` 会报告绑定名变化。运行时文件保留源图层 ID 和事件名，分发前请核查。
