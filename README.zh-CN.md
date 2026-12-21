# motionc

[English](README.md) · [下载离线演示](https://github.com/iulo/motionc/releases/latest/download/motionc-playground.zip) · [下载 Figma 插件](https://github.com/iulo/motionc/releases/latest/download/motionc-figma-plugin.zip) · [安装技能](#让编程助手接入) · [命令手册](docs/reference.md)

**把 Figma Motion 或 CSS 关键帧用在你已经写好的组件上。** motionc 把动画编译成一个 JSON 文件。播放时，零依赖的运行时根据时间算出属性值，你把这些值写到网页元素或 Phaser 对象上。

比如用户点一次「加入购物袋」，商品数量加一，袋子晃一下，数字弹起，「已添加」提示淡出。**加购由你的代码处理，动画可以单独重播。**

> **不用安装，先试一下**
>
> [下载演示 ZIP](https://github.com/iulo/motionc/releases/latest/download/motionc-playground.zip)，解压后双击 **`bindings.html`**。
> 点 **Add to bag**，再点 **Replay motion**，动画又播了一遍，数量仍然是 1。
> 点 **Disconnect** 断开动画，再加购一次，数量会变成 2。

## 跑一个能点的购物袋

准备好 **Node.js 24** 和 npm，在 macOS、Linux 或 Git Bash 里运行下面这段命令。示例会新建一个网页项目，不需要 Figma 账号，也不用克隆仓库。

```sh
mkdir motionc-demo && cd motionc-demo
npm init -y
npm install @motionc/runtime
npm install -D @motionc/cli vite

base=https://raw.githubusercontent.com/iulo/motionc/main/examples/bindings
curl -fsSL "$base/add.json" -o add.json
curl -fsSL "$base/targets.json" -o targets.json
curl -fsSL "$base/quickstart.html" -o index.html

npx motionc bind add.json targets.json --format figma -o cart.json
npx vite --open
```

在浏览器里连续点两次 **Add to bag**。每次点击只加一件商品，动画会从头播放。体验结束后，在终端按 **Ctrl+C** 停止开发服务器。

### 这四个文件分别做什么？

`motionc bind` 把设计图层和你指定的组件一一对应，生成播放器需要的文件。

| 文件 | 在这个例子里做什么 |
| --- | --- |
| [`add.json`](examples/bindings/add.json) | 手写的 Figma 格式快照，包含 3 个图层、1.2 秒的动画。接入时换成自己的导出文件。 |
| [`targets.json`](examples/bindings/targets.json) | 记录每个组件的名字和能改的属性。比如数量标签叫 `quantity`，能改横向、纵向缩放。 |
| `cart.json` | 编译好的动画数据。线上只需带上这份动画文件和播放器。 |
| [`index.html`](examples/bindings/quickstart.html) | 网页本身，包含按钮、加购逻辑和动画播放代码。Vite 只用来启动示例。 |

### 设计图层怎么找到页面元素？

以数量标签为例。设计里的 “Quantity” 匹配到了清单里的 `quantity`。播放时，同名函数收到当前的缩放值，直接改页面上的数字大小。

下面是[完整示例](examples/bindings/quickstart.html)里负责动画的部分。`bag`、`count` 和 `notice` 都是页面上已有的元素。

```js
import { bindSampler } from "@motionc/runtime";
import clip from "./cart.json";

const draw = bindSampler(clip, {
  bagIcon(v) {
    bag.style.rotate = v.rotation + "deg";
    bag.style.scale = v.scaleX + " " + v.scaleY;
  },
  quantity(v) { count.style.scale = v.scaleX + " " + v.scaleY; },
  notice(v) {
    notice.style.opacity = String(v.opacity);
    notice.style.translate = "0 " + v.y + "px";
  },
});

draw(240); // 第 240 毫秒，数字正好放大到 1.5 倍。
```

传入一次 `draw(240)` 就能跳到这一刻。想连续播放，在每帧调用 `draw(elapsedMs)`，传入已播放的毫秒数。数量只在点击事件里更新，所以拖动时间轴或重播都不会重复加购。

## 换成自己的动画

### 从 Figma Motion 导出

1. [下载并解压插件](https://github.com/iulo/motionc/releases/latest/download/motionc-figma-plugin.zip)，在 Figma 桌面端将 `manifest.json` 导入为开发插件。
2. 选中一个带动画的画框，打开 **motionc · Local export**，点 **Save source**。把导出文件保存为 `add.json`。
3. 按实际组件修改 [`targets.json`](examples/bindings/targets.json) 和同名回调。先去掉 `-o cart.json` 运行上面的 `bind` 命令检查匹配结果。确认后用新的输出文件名生成动画，更新页面的导入路径。

如果项目直接用 Figma 节点 ID 找组件，点 **Export runtime JSON** 就能跳过命令行编译。只有设计链接时，需要已授权的桥接工具读取文件。CLI 本身只读本地文件。[采集说明](docs/capture.md) · [中文接入指南](docs/bindings.zh-CN.md)

### 从 CSS 生成

把下面这段淡入动画保存为 `fade.css`。

```css
@keyframes notice {
  from { opacity: 0; }
  to   { opacity: 1; }
}
```

```sh
npx motionc import fade.css --duration 300 -o fade.source.json
npx motionc build fade.source.json --target runtime -o fade.json
npx motionc verify fade.source.json fade.json --exact
```

导入生成的 `fade.json`，给 `bindSampler` 传入 `notice(v) { notice.style.opacity = String(v.opacity); }` 这一个回调即可。绑定名取自 `@keyframes` 后面的名字。每次导入一个动画，变换需按 `translate(...) rotate(...) scale(...)` 的顺序写全。[支持的 CSS 写法](docs/reference.md#accepted-source-profiles)

### 接到 Phaser

在 Phaser 项目中运行 `npm install @motionc/runtime`。把同一份 `cart.json` 预加载为 `cart`，再传入场景中已有的三个对象。

```js
import { play } from "@motionc/runtime/phaser";

// 在 Scene 中使用，先加载动画并创建好对象。
const clip = this.cache.json.get("cart");
const player = play(this, clip, { bagIcon, quantity, notice });
```

播放器跟随场景时钟更新。如果要保留对象原来的位置，在此基础上做偏移，使用[相对变换](packages/runtime/PHASER.md)。

使用 Vite 时，可以把 `@motionc/compiler` 装为开发依赖，通过 [Vite 插件](packages/compiler/README.md) 自动编译 `*.motion.json` 时间轴。上面的购物袋示例已经编译好了，直接播放即可。

### 让编程助手接入

在项目根目录运行下面的命令即可，npm 会按需下载 CLI。

```sh
npx @motionc/cli@latest skills install
```

这条命令把 CLI 内置的四个技能安装到当前项目的 `.agents/skills/`。Claude Code 用户可加 `--agent claude`。[安装选项](docs/reference.md#install-coding-assistant-skills)

例如，你可以把下面这段话发给编程助手。

> 用 `motionc-bind` 把 `add.json` 接到我已有的购物袋组件。保留原来的加购逻辑，验证重播动画不会增加商品数量。

[采集](skills/motionc-capture/SKILL.md) · [绑定](skills/motionc-bind/SKILL.md) · [优化](skills/motionc-optimize/SKILL.md) · [验证](skills/motionc-verify/SKILL.md)

## 从旧版迁移

构建脚本把 `@motionc/core` 换成 `@motionc/compiler`。游戏代码把 `@motionc/phaser` 换成 `@motionc/runtime/phaser`。播放只需安装 `@motionc/runtime`，项目里需要编译动画时再把 `@motionc/compiler` 装为开发依赖。改完引用后即可卸载两个旧包。

## 上线时带什么？

应用加载编译好的 JSON，使用 `@motionc/runtime` 或 Phaser 适配器播放。CLI、设计源文件和目标清单留在开发环境。当前为 **0.3.0 预览版**，升级时请用配套的编译器重新生成动画。

精确校验覆盖导入后的关键帧、曲线、绑定和事件。布局、素材、旋转中心和渲染由应用负责，画面需要在实际设备上验证。小动画经过 gzip 压缩后也可能变大。

[播放对照实验](docs/playback-lab.md) · [命令和格式](docs/reference.md) · [源码构建与测试](docs/workspace.md) · [更新记录](CHANGELOG.md) · [MIT 许可](LICENSE) · [第三方许可](test/fixtures/spinkit/LICENSE)
