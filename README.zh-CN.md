# motionc

[English](README.md) · [完整命令和格式说明](docs/reference.md) · [更新记录](CHANGELOG.md)

把动画时间轴编译成紧凑的 JSON，直接驱动已有的 UI 组件。应用继续负责布局、素材、事件和时钟。播放器根据传入的毫秒数，返回各组件在这一刻的属性值。

**0.1.2 预览版** · Node.js 22+ · pnpm 10 · MIT · 安装依赖后可离线使用

## 安装命令行工具

```sh
npm install -D @motionc/cli
npm exec -- motionc --help
```

只需播放动画时，安装 `@motionc/runtime` 即可。

## 工作区

源码开发使用 Node 22.18 及以上的 22.x 版本或 Node 24+。
在根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm run build`。播放器、编译器、Figma 适配、[Phaser 适配](packages/phaser/README.md) 和 CLI 分别位于 `packages/` 下，插件和演示页位于 `apps/` 下。[构建与打包说明](docs/workspace.md)

合入 `main` 时使用 Conventional Commits。CI 通过后，`fix` 和 `perf` 升补丁版本，`feat` 升次版本，带 `!` 或 `BREAKING CHANGE:` 的破坏性变更升主版本。仅修改文档、测试或做内部重构时，用 `docs`、`test`、`refactor` 跳过发布。五个包统一版本，提交前无需手动改版本号或打标签。[自动发布与失败重试](docs/workspace.md#release-from-github-actions)

## 编程助手技能

CLI 安装包的 `node_modules/@motionc/cli/skills/` 里包含四个技能。把需要的目录完整复制或链接到编程助手的技能目录，保留其中的脚本。播放器运行时无需调用模型。

- [motionc-capture](skills/motionc-capture/SKILL.md) 从设计文件或本地快照提取关键帧。
- [motionc-bind](skills/motionc-bind/SKILL.md) 将图层绑定到已有 UI 组件。
- [motionc-optimize](skills/motionc-optimize/SKILL.md) 选择采样方式，对比交付的 JS 和 JSON 字节数。
- [motionc-verify](skills/motionc-verify/SKILL.md) 独立检查时间轴、播放行为、渲染和性能。

## 先让已有组件动起来

在源码目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm run bindings
```

直接打开 **`apps/playground/dist/bindings.html`**。点 **Add to bag**，购物袋、数量和提示一起响应。拖动时间轴或点 **Replay motion**，数量不会增加。点 **Disconnect** 断开动画后，加购功能仍可使用。示例使用自制的三层本地快照。

**交给 AI** · 将[绑定技能](skills/motionc-bind/SKILL.md)、本地动画文件和目标组件路径交给编程助手。它可以读取已有引用、生成绑定清单、接入播放并运行交互测试。CLI 自身不调用模型。遇到多个候选组件时先检查映射。

**手动接入** · 参考[目标清单](examples/bindings/targets.json)，先运行以下命令预览匹配结果。这一步不会写入文件。

```sh
pnpm exec motionc bind examples/bindings/add.json examples/bindings/targets.json --format figma
```

[中文接入指南](docs/bindings.zh-CN.md) · [DOM 示例](examples/bindings/motion.ts) · [场景树示例](examples/bindings/panel.ts)

## 对比播放效果

在项目根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm run demo
```

浏览器直接打开 **`apps/playground/dist/demo.html`**。拖动进度条可同步查看原始时间轴和运行时 JSON 的画面。点击 **Check full loop** 比较一轮里的采样帧，点击 **Time sampling** 测量当前设备的采样耗时。四个示例的关键帧参数来自 [Figma 官方指南](examples/figma/README.md)，涵盖旋转缩放、文字强调、水平移动和延迟淡入。我们将参数写成本地快照，使用自制图形在同一 Canvas 渲染器中对比导入结果与编译结果。

运行 `pnpm run test:references` 后打开 `apps/playground/dist/references.html`，可查看[八组独立对照](docs/playback-lab.md)。左侧用浏览器播放 CSS 或 Web Animations，右侧用 motionc 播放。测试覆盖 Figma 预设模型、GitHub Primer 和采用线性时钟的 Google Material 转场。Figma 原生画面需要另行提供导出视频进行核验。

查看 `apps/playground/dist/references/report.json` 中的 `passed` 判断浏览器测试是否整体通过。每个用例分别记录时间轴、播放时序、属性值、画面变化和像素差异。原生 Figma 与 Android 渲染独立标注。

## 编译和校验

```sh
mkdir -p dist
pnpm exec motionc import examples/figma/spin.json -o dist/spin.json
pnpm exec motionc build dist/spin.json --target runtime -o dist/spin.runtime.json
pnpm exec motionc verify dist/spin.json dist/spin.runtime.json --exact
pnpm exec motionc analyze dist/spin.json
pnpm exec motionc analyze dist/spin.runtime.json
```

播放器只读取 [`mc` 运行时 JSON](docs/reference.md#ship-a-runtime-clip)。升级预览版时请用原始时间轴重新编译，并将播放器和 JSON 一起部署。文件后缀仍为 `.json`。

编译器复用相同轨道和重复的时间、数值、缓动列，并对序列化后的产物做反向展开校验。比较维度包括关键帧、曲线、事件顺序和绑定关系。小动画的 JSON 即使缩小，gzip 后也可能变大，建议同时比较两项。

## 接入现有组件

运行 `pnpm run pack:all`，在业务项目安装 `dist/packages/motionc-runtime-0.1.2.tgz` 即可使用独立播放器 `@motionc/runtime`。Phaser 项目可一起安装同目录的 `motionc-phaser-0.1.2.tgz`，用 `play(scene, clip, { dot: sprite })` 跟随场景播放，或用 `bindPhaser` 接入自己的时钟。英文首页有[可直接复用的 DOM 绑定示例](README.md#apply-values-to-your-ui)。

```js
import { createSampler } from "@motionc/runtime";

const sampleAt = createSampler(clip);
function update(elapsedMs) {
  for (const { binding, values } of sampleAt(elapsedMs)) {
    const target = components.get(binding);
    if (target) target.applyMotion(values);
  }
}
```

示例中的 `clip` 是已解析的运行时 JSON，`components` 和 `applyMotion` 由业务提供。每个播放实例使用独立采样器。返回对象会复用，跨帧保存时请复制所需字段。只读一条轨道或个别关键帧时，可先用 `trackIndex(clip, binding, "scaleX")` 查找轨道，返回值为 `-1` 表示该属性没有动画。找到轨道后再用 [createTrackReader](docs/reference.md#shared-interpolation-and-single-tracks)。

项目已有自己的播放器时，可以[生成轨道模块](docs/reference.md#compile-for-a-custom-player)。用 `--target module` 保留关键帧数组，或用 `--target indexed` 按需采样。两种方式都能复用项目的插值和组件更新逻辑。

## Figma 输入

把选中图层的设计链接交给 [motionc-capture](skills/motionc-capture/SKILL.md)。需要已授权的 Figma MCP 或插件桥接。CLI 本身只生成只读采集脚本并处理本地结果。已有快照或符合要求的 MCP 响应可以直接运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm exec motionc capture examples/bindings/add.json -o new-clip
```

播放器使用 `runtime.json`。绑定业务组件时，把 `source.json` 和报告里的格式交给 [motionc-bind](skills/motionc-bind/SKILL.md)。保留 `summary.json` 和 `report.json` 供开发使用。时间轴校验只覆盖已导入数据，画面还需要单独验证。

也可以运行 `pnpm run plugin`，在 Figma 桌面端导入 `apps/figma-plugin/dist/manifest.json` 作为开发插件。选中一个动画容器后导出播放文件或源快照。修改动画后点 Refresh。默认播放一次，可选循环。支持的顶层画板还可请求导出参考视频。[采集说明](docs/capture.md)

可以选取 [Figma 官方动效练习文件](https://www.figma.com/community/file/1663955790391641238) 或 [自定义动画样式练习文件](https://www.figma.com/community/file/1682540379260940278/figma-motion-updates) 中的动画，按[采集约定](docs/reference.md#native-capture-v2)在 Figma 插件环境中使用[只读辅助函数](examples/capture.js)。这两个外部练习文件均未打包进项目，也未作为自动测试依据。

还可以使用 [CSS 示例](examples/dot.css)、[Dev Mode CSS 片段数据](examples/orbit.json) 或已导入的 IR。导入前请确认输入符合对应格式。

## 无损范围

- 运行时 JSON 保留受支持的导入时间轴。静态布局、编辑器元数据和实际渲染效果需要另行验证。
- 开发阶段可使用 [pack](docs/reference.md#pack-once-for-an-ai-reader-and-a-program) 生成供人和 AI 阅读的摘要，以及供程序使用的完整轨道。
- 实验性的 `.motionc.json` 归档可逐字节恢复输入 JSON。线上只需要运行时 JSON 和采样器，无需实时解压归档。

## 测试

```sh
pnpm run check
pnpm test
pnpm run test:pixels
```

像素测试需要本机安装 Chrome，或将 `MOTIONC_BROWSER` 指向 Chromium 可执行文件。核心命令行工具无需浏览器。

[MIT 许可](LICENSE) · [第三方许可](test/fixtures/spinkit/LICENSE)
