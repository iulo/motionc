# Play Figma Motion on an existing component

[简体中文](capture.zh-CN.md) · [Export a file](#plugin) · [Official desktop MCP](#desktop) · [Console MCP](#console) · [Try playback](#play)

Suppose your app already saves a document and shows a **Saved** message. The designer has animated the message in Figma. Capture **when its opacity changes**. Your app still owns the text, layout and save request.

**Pick one route.** Use the plugin to hand off a file, desktop MCP to read a selection, or Console MCP to repeat a native capture from a link. Neither MCP route requires the motionc plugin.

For the commands below, use Node.js 22+ and npm. Run `npm install -D @motionc/cli` in the project. Optionally run `npx motionc skills install capture bind` for assistant instructions. Skills do not connect to Figma. Choose a fresh output directory each time.

The plugin and Console script use the beta [Motion API](https://developers.figma.com/docs/plugins/api/Motion/).

<a id="plugin"></a>
## A · Hand off a file with the plugin

The designer needs only Figma Desktop. The plugin reads the selection and its descendants, checks the timeline and creates JSON locally. Its manifest allows no network domains.

1. [Download and unzip the plugin](https://github.com/iulo/motionc/releases/latest/download/motionc-figma-plugin.zip). In Figma Desktop, choose **Plugins → Development → Import plugin from manifest…** and select the extracted `manifest.json`.
2. Select **one** frame or layer containing the animation in Figma Design. Run **motionc · Local export**. Click **Refresh** after edits. Check **Loop playback** to repeat.
3. For a developer binding layers to existing components, click **Save source** and send them `source.json`.

| Button | Output | When to use it |
| --- | --- | --- |
| **Save source** | `source.json` | Keep native tracks and bind them to your own component names. |
| **Export runtime JSON** | `animation.runtime.json` | Skip the CLI if your writers already use Figma node IDs. |
| **Copy for AI** | Layer summary, with a `summary.json` fallback | Help an assistant identify components. Send the source too. The summary lacks the full keys. |
| **Export reference MP4** | `reference.mp4` | Compare the rendered result. The plugin shows this button for animated frames directly on a page. |

Put the source in your project root, run this command, then [bind the component](#play). Omit `--url` because the saved snapshot has no root identifier.

```sh
npx motionc capture source.json -o clip
```

To build from a checkout, run `pnpm run plugin` and import `apps/figma-plugin/dist/manifest.json`. If your client requires an assigned development ID, use your own plugin ID in the manifest.

<a id="desktop"></a>
## B · Use Figma's official desktop MCP

Select the animated frame in Figma and check that your assistant offers [`get_motion_context`](https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts/). For first-time setup, [enable the desktop server](https://developers.figma.com/docs/figma-mcp-server/local-server-installation/) in Dev Mode and connect your assistant. The separate `get_design_context` tool provides static design information.

**Prompt for your assistant**

> Read the selected animated frame in Figma Desktop. Confirm the file and root node ID, then call get_motion_context on that same node with recursive set to true. Save the complete JSON response to result.json in this project. Preserve nodes, codeSnippets.css and timelineCohorts. Never infer keys from screenshots or static design data. Stop and explain if the tool is missing, the response is truncated or there are multiple timelines.

```sh
npx motionc capture result.json -o clip
```

Confirm `format` is `figma-dev` in `clip/report.json`, then [bind the component](#play). This route parses Dev Mode CSS snippets. Percentage times may already be rounded. It requires [one complete timeline and supported CSS](reference.md#figma-dev-mode-css-profile-v1). For native keys, use A or C.

<a id="console"></a>
## C · Use Figma Console MCP

Run [Figma Console's Desktop Bridge](https://github.com/southleft/figma-console-mcp) in the target design file. It lets the assistant run Plugin API code. The separate motionc **Local export** plugin handles manual exports. Copy a frame link with a `node-id`.

**Prompt for your assistant** — substitute your own link.

> Use the project’s @motionc/cli to read <frame link>. Call figma_list_open_files to confirm Desktop Bridge is connected to the linked file. Generate read.js with motionc capture-script. Pass the entire body as code to figma_execute with the link's fileKey. Execute only after confirming the file. Save the complete successful response as result.json, then validate it with motionc capture and the original URL. Do not edit the document, reconstruct keyframes or substitute a different file.

To inspect those same steps manually, start in a shell with the frame link.

```sh
URL='paste the frame link here'
npx motionc capture-script "$URL" -o read.js
```

Have the assistant run the body through **figma_execute** and save `result.json`. It needs Figma's plugin environment. Running it with Node alone will fail. In the same shell, continue with the result.

```sh
npx motionc capture result.json --url "$URL" -o clip
```

Confirm `format` is `figma`. Use an HTTPS Figma design or file link with one numeric pair such as `node-id=12-34`. Playback defaults to once. Pass `--loop` to `capture-script` to repeat. Node IDs can recur across files. The CLI checks the root and any returned file key. If `fileKey` is null, verify file identity through the connector.

With **official remote MCP**, an assistant with [`use_figma`](https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts/) can run the same collector in the specified file. That tool is unavailable on the official desktop server.

<a id="play"></a>
## Bind opacity to the Saved message

After A, B or C you already have a `clip/` directory. To **try without Figma**, install the CLI as above in a fresh npm project and substitute this single-track sample adapted from Figma's guide.

```sh
curl -fsSL https://raw.githubusercontent.com/iulo/motionc/main/examples/figma/fade.json -o source.json
npx motionc capture source.json -o clip
```

Read `layers` against `columns` in `clip/summary.json`. The sample's first column is `notification` and the changing property is `opacity`. Save this as `targets.json`. Use the design binding as `from` and choose a callback name for `key`. For your own design, map every animated layer and include changing and constant channels.

```json
[
  { "key": "notice", "from": "notification", "channels": ["opacity"] }
]
```

Choose one pair of commands based on `format` in `clip/report.json`. Preview first. If `ok` is true, write the bound clip to a new path.

**Plugin, Console MCP or the public example above (`figma`)**

```sh
npx motionc bind clip/source.json targets.json --format figma
npx motionc bind clip/source.json targets.json --format figma -o notice.json
```

**Official desktop MCP (`figma-dev`)**

```sh
npx motionc bind clip/source.json targets.json --format figma-dev
npx motionc bind clip/source.json targets.json --format figma-dev -o notice.json
```

Run `npm install @motionc/runtime` and `npm install -D vite`. Save this as `index.html` beside `notice.json` and run `npx vite --open`.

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

Click **Replay**. The text stays hidden for two seconds and fades in over the next half second. The example stops after one cycle. A looping clip returns to its first frame at the boundary. See [the cart example](bindings.md) for multiple layers.

## Check your result

- **What ships?** Load `notice.json` for named callbacks or `clip/runtime.json` for node IDs. Choose one. Keep `clip/source.json` for rebinding. It omits transport metadata. Review design identifiers and permissions before sharing any capture, summary or report.
- **No tracks?** Select a single frame with a Figma Motion timeline. Native capture supports translation, rotation, scale and opacity. Springs, stacked tracks and offset operations are unsupported. See [native capture](reference.md#native-capture-v2).
- **Invalid MCP payload?** Keep the original JSON. The CLI accepts supported objects, a Console success envelope, MCP `structuredContent` or a single plain JSON text block in `content`. Avoid tables, Markdown fences and truncated text. Use the plugin if a complete response cannot be saved.
- **Timeline verified but visuals differ?** `timelineExact` checks imported tracks only. Delayed starts hold the first key. Native capture retains the nearest animated ancestor within the selection. Check layout, pivots and static transforms against a reference video on the target device.
