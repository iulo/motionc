# 把 Figma Motion 动画接到已有组件

[English](capture.md) · [插件导出](#plugin) · [官方桌面 MCP](#desktop) · [Console MCP](#console) · [直接试播放](#play)

假设设计稿里有一条「已保存」提示，开发者已经写好了保存按钮和提示元素。需要从 Figma 带走的是**提示何时出现、透明度怎么变**。文字、布局、点击和保存请求仍由应用负责。

**下面三条路任选一条。** 插件适合交文件，官方桌面 MCP 适合直接读取选区，Console MCP 适合按链接重复采集原生轨道。后两条都不用安装 motionc 插件。

命令示例使用 Node.js 22+ 和 npm。在项目根目录运行 `npm install -D @motionc/cli`。使用编程助手时，可以额外运行 `npx motionc skills install capture bind`。技能提供操作说明，不会自动连接 Figma。每次导出请换一个新目录，避免覆盖上一次的文件。

插件和 Console 脚本使用仍在测试中的 [Motion API](https://developers.figma.com/docs/plugins/api/Motion/)。

<a id="plugin"></a>
## A · 设计师用插件交付文件

只做导出时，无需 Node、终端或 AI。插件在 Figma 内读取所选图层及其子图层，检查时间轴，并在本地生成 JSON。插件没有网络权限。

1. [下载插件 ZIP](https://github.com/iulo/motionc/releases/latest/download/motionc-figma-plugin.zip) 并解压。在 Figma 桌面端用 **Plugins → Development → Import plugin from manifest…** 选择解压后的 `manifest.json`。
2. 打开 Figma Design，选中**一个**包含完整动画的画框或图层，运行 **motionc · Local export**。修改后点 **Refresh**。需要循环时勾选 **Loop playback**。
3. 如果开发者要把图层对应到已有组件，点 **Save source**。把 `source.json` 发给开发者即可。

| 按钮 | 文件或内容 | 适用场景 |
| --- | --- | --- |
| **Save source** | `source.json` | 保留原生轨道，方便换组件名、重新绑定。 |
| **Export runtime JSON** | `animation.runtime.json` | 应用用 Figma 节点 ID 作为回调名时可直接播放，跳过 CLI。 |
| **Copy for AI** | 图层和属性摘要，复制失败时保存 `summary.json` | 供助手找对应组件。摘要没有完整关键帧，仍要附上源文件。 |
| **Export reference MP4** | `reference.mp4` | 对照实际画面。插件只对页面直属的动画画框显示此按钮。 |

开发者把文件放在项目根目录，执行下方命令，然后[绑定组件](#play)。插件保存的源文件没有根节点标识，省略 `--url`。

```sh
npx motionc capture source.json -o clip
```

从仓库构建插件可运行 `pnpm run plugin`，导入 `apps/figma-plugin/dist/manifest.json`。如果客户端要求已分配的开发插件 ID，请使用自己的开发插件 ID。

<a id="desktop"></a>
## B · 已有 Figma 官方桌面 MCP

在 Figma 选中动画画框，确认助手的工具列表里有 [`get_motion_context`](https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts/)。如果还没连接，按[官方桌面配置](https://developers.figma.com/docs/figma-mcp-server/local-server-installation/)在 Dev Mode 开启服务器，并将它添加到助手。只有 `get_design_context` 时只能取得静态设计信息。

**复制给助手**

> 读取 Figma Desktop 当前选中的动画画框。先确认文件名和根节点 ID，再对同一节点调用 get_motion_context，设置 recursive 为 true。把工具返回的完整 JSON 原样保存到项目的 result.json，保留 nodes、codeSnippets.css 和 timelineCohorts。不要从截图或静态设计推测关键帧。如果工具缺失、响应截断或存在多条时间轴，停下并说明原因。

```sh
npx motionc capture result.json -o clip
```

确认 `clip/report.json` 的 `format` 是 `figma-dev`，再[绑定组件](#play)。这条路径解析 Dev Mode 返回的 CSS 片段，百分比时间可能已被舍入。只支持[单条完整时间轴和指定的 CSS 写法](reference.md#figma-dev-mode-css-profile-v1)。需要原生关键帧时用 A 或 C。

<a id="console"></a>
## C · 已有 Figma Console MCP

在目标设计文件运行 [Figma Console 的 Desktop Bridge](https://github.com/southleft/figma-console-mcp)。它让助手在文件里执行 Plugin API 脚本。motionc 的 **Local export** 是单独的手动导出工具。复制动画画框的链接，确认带有 `node-id`。

**复制给助手，把尖括号替换成自己的链接**

> 用项目里的 @motionc/cli 只读采集 <画框链接>。先用 figma_list_open_files 确认 Desktop Bridge 连到了链接对应的文件。用 motionc capture-script 生成 read.js，把完整脚本作为 figma_execute 的 code，fileKey 指定链接里的文件。仅在确认目标文件后执行。把成功响应完整保存为 result.json，再用原链接运行 motionc capture 校验。不要修改文件、重写关键帧或用别的文件代替。

如果想自己检查流程，以下命令与助手执行的步骤相同，选一种方式即可。在同一个终端里先生成脚本。

```sh
URL='替换为画框链接'
npx motionc capture-script "$URL" -o read.js
```

让助手通过 **figma_execute** 运行脚本并保存 `result.json`。脚本使用 Figma 提供的全局对象，在普通 Node 终端里不能执行。拿到结果后再运行：

```sh
npx motionc capture result.json --url "$URL" -o clip
```

确认 `format` 是 `figma`。链接须为 Figma Design 或 file 链接，带一个数字节点对，例如 `node-id=12-34`。默认播放一次，循环时给 `capture-script` 加 `--loop`。不同文件可能有同名节点 ID。`--url` 检查根节点及可用的文件标识，`fileKey` 为空时必须由连接器确认文件。

如果用的是**官方远程 MCP**，且有 [`use_figma`](https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts/)，可让助手在指定文件用它执行同一脚本。官方桌面 MCP 没有这个工具。

<a id="play"></a>
## 把透明度绑定到「已保存」提示

完成 A、B 或 C 后，你已经有了 `clip/`。如果想**先体验、不打开 Figma**，在一个新的 npm 项目里安装上文的 CLI，再用下面的示例代替采集。它按 Figma 指南手写，只有一条透明度轨道。

```sh
curl -fsSL https://raw.githubusercontent.com/iulo/motionc/main/examples/figma/fade.json -o source.json
npx motionc capture source.json -o clip
```

打开 `clip/summary.json`。对照 `columns` 看 `layers`，示例里第一列是 `notification`，变化的属性是 `opacity`。把下方内容保存为 `targets.json`。其中 `from` 是设计里的绑定标识，`key` 是自己起的回调名。用自己的设计时，每个动画图层写一行，包含变化和恒定属性。

```json
[
  { "key": "notice", "from": "notification", "channels": ["opacity"] }
]
```

看 `clip/report.json` 的 `format`，只运行对应的一组命令。第一条预览匹配，确认 `ok` 为真后再运行第二条。输出文件必须是新路径。

**插件、Console MCP 或上面的公开示例（`figma`）**

```sh
npx motionc bind clip/source.json targets.json --format figma
npx motionc bind clip/source.json targets.json --format figma -o notice.json
```

**官方桌面 MCP（`figma-dev`）**

```sh
npx motionc bind clip/source.json targets.json --format figma-dev
npx motionc bind clip/source.json targets.json --format figma-dev -o notice.json
```

在示例项目运行 `npm install @motionc/runtime` 和 `npm install -D vite`，把下面内容保存为和 `notice.json` 同目录的 `index.html`，运行 `npx vite --open`。

```html
<!doctype html>
<meta charset="utf-8">
<button id="play">Replay</button>
<span id="message">Saved</span>
<script type="module">
  import { bindSampler, clipInfo } from "@motionc/runtime";
  import clip from "./notice.json";

  const message = document.querySelector("#message");
  const draw = bindSampler(clip, {
    notice({ opacity }) { message.style.opacity = String(opacity) }
  });
  const { durationMs } = clipInfo(clip);
  let frame;
  draw(0);
  document.querySelector("#play").onclick = () => {
    cancelAnimationFrame(frame);
    const start = performance.now();
    function tick(now) {
      const elapsed = Math.max(0, now - start);
      draw(Math.min(elapsed, durationMs));
      if (elapsed < durationMs) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  };
</script>
```

点击 **Replay**，前两秒文字隐藏，接下来半秒淡入。示例在一个周期后停止，循环动画到达周期边界会回到首帧。需要绑定多层组件时，参看[购物袋示例](bindings.zh-CN.md)。

## 看结果与排错

- **该交付哪个文件？** 有自己的回调名就随应用发布 `notice.json`。按节点 ID 播放才用 `clip/runtime.json`。两者选一个。`clip/source.json` 是去掉通信包装的源数据，留给下次绑定。摘要、报告和源文件可能含设计信息，交付前核对权限。
- **没有读到轨道？** 选择包含动画的单个画框，确认有 Figma Motion 时间轴。原生采集支持位移、旋转、缩放、透明度。弹簧、叠加轨道和偏移运算等不受支持。详见[原生采集格式](reference.md#native-capture-v2)。
- **MCP 响应解析失败？** 保留原始 JSON。CLI 接受支持的对象、Console 成功包装、MCP 的 `structuredContent` 或只有一段纯 JSON 文本的 `content`。表格、Markdown 围栏和截断文本不能直接导入。无法完整保存时改用插件。
- **校验通过但画面不同？** `timelineExact` 只验证导入后的轨道。延迟开始时会保持首个关键帧值。原生采集只保留选区内最近的动画父层，应用仍需处理静态布局、旋转中心和父级变换。请用参考视频对照目标设备。
