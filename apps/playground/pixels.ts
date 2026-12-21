import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { PNG } from "pngjs";
import { z } from "zod";
import { buildRuntime, optimize, sample } from "@motionc/compiler";
import { createSampler } from "@motionc/runtime";
import { importDevMode } from "@motionc/figma";
import { mount } from "./browser.ts";

const num = z.number(),
  positive = num.positive(),
  color = z.string().regex(/^#[a-f0-9]{6}([a-f0-9]{2})?$/i);
const png = z
  .base64()
  .refine((x) => x.startsWith("iVBORw0KGgo"), "expected base64 PNG");
const rect = { x: num, y: num, width: positive, height: positive };
const baseLayer = z.strictObject({
  id: z.string().min(1),
  width: positive,
  height: positive,
  matrix: z.tuple([num, num, num, num, num, num]).optional(),
  pivot: z.tuple([num, num]).optional(),
  hidden: z.boolean().optional(),
  clip: z.boolean().optional(),
  fill: color.optional(),
  opacity: num.min(0).max(1).optional(),
  png: png.optional(),
  mask: z
    .discriminatedUnion("type", [
      z.strictObject({ ...rect, type: z.literal("ellipse") }),
      z.strictObject({ ...rect, type: z.literal("alpha"), png }),
    ])
    .optional(),
});
export type Layer = z.infer<typeof baseLayer> & { children?: Layer[] };
const layer: z.ZodType<Layer> = baseLayer.extend({
  children: z.lazy(() => z.array(layer)).optional(),
});
const size = z.int().positive().max(4096);
const schema = z.strictObject({
  version: z.literal(1),
  width: size,
  height: size,
  background: color,
  times: z.array(num.nonnegative()).min(1),
  layers: z.array(layer).min(1),
  references: z
    .array(z.strictObject({ time: num.nonnegative(), png }))
    .optional(),
  staticReference: png.optional(),
});

export function compare(
  a: Pick<PNG, "data" | "width" | "height">,
  b: Pick<PNG, "data" | "width" | "height">,
) {
  if (a.width !== b.width || a.height !== b.height)
    throw Error("reference dimensions differ");
  let changed = 0,
    gt2 = 0,
    max = 0,
    total = 0;
  const heat = new PNG({ width: a.width, height: a.height });
  for (let i = 0; i < a.data.length; i += 4) {
    let peak = 0;
    for (let j = 0; j < 4; j++) {
      const d = Math.abs(a.data[i + j] - b.data[i + j]);
      peak = Math.max(peak, d);
      total += d;
    }
    if (peak) changed++;
    if (peak > 2) gt2++;
    max = Math.max(max, peak);
    heat.data[i] = Math.min(255, peak * 10);
    heat.data[i + 1] = heat.data[i + 2] = 0;
    heat.data[i + 3] = 255;
  }
  return { metrics: { changed, gt2, max, total }, heat };
}

type Metrics = ReturnType<typeof compare>["metrics"];
type FrameReport = {
  time: number;
  css: Metrics;
  optimization: Metrics;
  reference?: Metrics;
};
type Payload = { nodes: { nodeId: string; codeSnippets: { css: string } }[] };
export type Layout = {
  scene: Pick<z.infer<typeof schema>, "background" | "layers">;
  nodes: ReturnType<typeof validate>["nodes"];
};
function validate(scene: z.infer<typeof schema>, payload: Payload) {
  const ids = new Map<string, Layer>(),
    names = new Set();
  function visit(n: Layer) {
    if (ids.has(n.id)) throw Error("duplicate layer " + n.id);
    ids.set(n.id, n);
    n.children?.forEach(visit);
  }
  scene.layers.forEach(visit);
  const times = new Set(scene.times);
  if (times.size !== scene.times.length) throw Error("duplicate sample time");
  const refs = new Map<number, string>();
  for (const ref of scene.references ?? []) {
    if (!times.has(ref.time) || refs.has(ref.time))
      throw Error("invalid reference time");
    refs.set(ref.time, ref.png);
  }
  const nodes = payload.nodes.map(({ nodeId, codeSnippets: { css } }) => {
    if (!ids.has(nodeId)) throw Error("missing scene layer " + nodeId);
    // The importer validated animated values. Keep static CSS inside its closed profile.
    if (
      /[^a-zA-Z0-9,.%:;'(){}@<>\s_+*-]|url\s*\(|@(?!(?:property|keyframes)\s)/i.test(
        css,
      )
    )
      throw Error("unsafe or unsupported CSS");
    for (const m of css.matchAll(/@keyframes\s+([\w-]+)/g)) {
      if (names.has(m[1])) throw Error("duplicate animation name");
      names.add(m[1]);
    }
    return {
      nodeId,
      codeSnippets: { css },
      pivotOverride: !!ids.get(nodeId)!.pivot,
    };
  });
  return { nodes, refs };
}
export async function render(payload: Payload, input: unknown, output: string) {
  const { ir } = importDevMode(payload),
    compiled = createSampler(buildRuntime(optimize(ir)));
  const scene = schema.parse(input);
  const { nodes, refs } = validate(scene, payload);
  const { width, height, times, staticReference, references, ...layout } =
    scene;
  mkdirSync(output, { recursive: true });
  const save = (name: string, data: Uint8Array) =>
    writeFileSync(join(output, name + ".png"), data);
  const browser = await chromium.launch({
    ...(process.env.MOTIONC_BROWSER
      ? { executablePath: process.env.MOTIONC_BROWSER }
      : { channel: "chrome" }),
    args: [
      "--force-color-profile=srgb",
      "--disable-gpu",
      "--disable-partial-raster",
    ],
  });
  try {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
    });
    await page.route("**/*", (r) => r.abort());
    await page.setContent(
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:\">",
    );
    const visible = await page.evaluate(mount, { scene: layout, nodes });
    const report = {
      width,
      height,
      browser: browser.version(),
      visible,
      frames: [] as FrameReport[],
      worstTime: 0,
      static: undefined as Metrics | undefined,
      motionDetected: false,
      lossless: false,
      cssExact: false,
      referenceExact: null as boolean | null,
    };
    const snap = () => page.screenshot({ type: "png" });
    const read = (t: string) =>
      PNG.sync.read(readFileSync(join(output, t + ".png")));
    for (const t of times) {
      await page.evaluate((t) => window.seek(t), t);
      save("css-" + t, await snap());
    }
    for (const [label, poseAt] of [
      ["raw", (t: number) => sample(ir, t)],
      ["compiled", compiled],
    ] as const) {
      for (const t of times) {
        await page.evaluate((v) => window.pose(v), poseAt(t));
        save(label + "-" + t, await snap());
      }
    }
    let worst = -1,
      motion = false;
    const first = read("css-" + times[0]);
    for (const t of times) {
      const css = read("css-" + t),
        compiled = read("compiled-" + t);
      if (!motion && compare(first, css).metrics.changed) motion = true;
      const { metrics, heat } = compare(css, compiled);
      const row: FrameReport = {
        time: t,
        css: metrics,
        optimization: compare(read("raw-" + t), compiled).metrics,
      };
      if (refs.has(t))
        row.reference = compare(
          PNG.sync.read(Buffer.from(refs.get(t)!, "base64")),
          compiled,
        ).metrics;
      report.frames.push(row);
      if (metrics.gt2 > worst) {
        worst = metrics.gt2;
        report.worstTime = t;
        save("difference", PNG.sync.write(heat));
      }
    }
    if (staticReference) {
      await page.evaluate(() => window.restore());
      save("static", await snap());
      report.static = compare(
        PNG.sync.read(Buffer.from(staticReference, "base64")),
        read("static"),
      ).metrics;
    }
    report.motionDetected = motion;
    report.lossless = report.frames.every((r) => !r.optimization.changed);
    report.cssExact = report.frames.every((r) => !r.css.changed);
    report.referenceExact = refs.size
      ? report.frames.every((r) => !r.reference?.changed)
      : null;
    writeFileSync(join(output, "report.json"), JSON.stringify(report, null, 2));
    return report;
  } finally {
    await browser.close();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [clip, scene, out, ...extra] = process.argv.slice(2);
  const strict = extra.length === 1 && extra[0] === "--strict-css";
  if (!out || (extra.length && !strict)) {
    console.error(
      "pixels CLIP.json SCENE.json OUTPUT_DIRECTORY [--strict-css]",
    );
    process.exitCode = 2;
  } else
    try {
      const load = (file: string) => JSON.parse(readFileSync(file, "utf8"));
      const r = await render(load(clip), load(scene), out);
      console.log(
        JSON.stringify({
          report: join(out, "report.json"),
          lossless: r.lossless,
          cssExact: r.cssExact,
          referenceExact: r.referenceExact,
          motionDetected: r.motionDetected,
        }),
      );
      if (
        (strict && !r.cssExact) ||
        !r.lossless ||
        r.referenceExact === false ||
        !r.motionDetected
      )
        process.exitCode = 3;
    } catch (e) {
      console.error(
        JSON.stringify({ error: e instanceof Error ? e.message : String(e) }),
      );
      process.exitCode = 1;
    }
}
