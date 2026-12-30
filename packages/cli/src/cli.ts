#!/usr/bin/env node
import { skills, skillsHelp } from "./skills.js";
import { compressJSON, decompressJSON, readCapture } from "./archive.js";
import { captureScript, figmaLink } from "./figma-link.js";
import { compileCapture } from "@motionc/figma";
import { join } from "node:path";
import { mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { parseArgs } from "node:util";
import {
  clipInfo,
  packClips,
  unpackClips,
  type RuntimeClip,
  bindUI,
  pack,
  verifyPack,
  shareTracks,
  verifyExact,
  verifyBalanced,
  inspectBinding,
  type Format,
  build,
  buildRuntime,
  buildTrackModule,
  expandRuntime,
  importCSS,
  importFigma,
  importDevMode,
  optimize,
  parseIR,
  verify,
  type IR,
} from "./index.js";
const help = `motionc <command> [options] [-o FILE] (default stdout)
${skillsHelp}
 capture-script FIGMA_NODE_URL [--loop] [-o NEW.js]
 capture RESULT.json [--precision exact|balanced] [--url FIGMA_NODE_URL] -o NEW_DIR
 compress SOURCE.json [-o NEW.motionc.json] (default SOURCE.motionc.json)
 decompress ARCHIVE.json -o NEW.json
 verify-archive SOURCE.json ARCHIVE.json
 import FILE.css --duration MS [--loop]
 import SNAPSHOT.json
 import MOTION.json --format figma-dev
 bind FILE.json TARGETS.json [--precision exact|balanced] --format figma|figma-dev|ir [-o NEW.runtime.json] (report on stdout)
 pack FILE.json --format figma|figma-dev|ir -o NEW_DIR
 pack-clips CLIPS.json [-o NEW.json]
 unpack-clips COLLECTION.json [-o NEW.json]
 verify-pack FILE.json DIR --format figma|figma-dev|ir
 inspect IR.json --binding ID
 analyze IR.json
 optimize IR.json --lossless | --trim-holds
 verify SOURCE.json CANDIDATE.json [--exact]
 build IR.json --target json|runtime|module|indexed|markers
 Runtime JSON only: [--precision exact|balanced] (default balanced)
Exit 0 success, 1 input/IO, 2 usage, 3 mismatch`;
function analyze(ir: IR, encoded: unknown) {
  const bytes = Buffer.from(JSON.stringify(encoded));
  return {
    ...(ir.markers && { markers: ir.markers }),
    keyframes: ir.tracks.reduce((sum, k) => sum + k.length, 0),
    tracks: ir.tracks.length,
    rawBytes: bytes.length,
    gzipBytes: gzipSync(bytes, { level: 9 }).length,
  };
}
function run() {
  if (process.argv[2] === "skills") return skills(process.argv.slice(3));
  const {
    values: v,
    positionals: [cmd, file, other, ...extra],
  } = parseArgs({
    allowPositionals: true,
    options: {
      url: { type: "string" },
      help: { type: "boolean", short: "h" },
      output: { type: "string", short: "o" },
      exact: { type: "boolean" },
      "trim-holds": { type: "boolean" },
      lossless: { type: "boolean" },
      duration: { type: "string" },
      loop: { type: "boolean" },
      binding: { type: "string" },
      format: { type: "string" },
      precision: { type: "string" },
      target: { type: "string" },
    },
  });
  if (v.help || cmd === "help" || !cmd) return console.log(help);
  const { precision = "balanced" } = v;
  const css = cmd === "import" && file?.endsWith(".css");
  const commands: Record<string, string[]> = {
    "capture-script": ["loop"],
    capture: ["url", "precision"],
    compress: [],
    decompress: [],
    "verify-archive": [],
    bind: ["format", "precision"],
    pack: ["format"],
    "verify-pack": ["format"],
    "pack-clips": [],
    "unpack-clips": [],
    inspect: ["binding"],
    import: css ? ["duration", "loop"] : ["format"],
    optimize: ["lossless", "trim-holds"],
    build: ["target", ...(v.target === "runtime" ? ["precision"] : [])],
    analyze: [],
    verify: ["exact"],
  };
  const allowed = [
    "output",
    ...(Object.hasOwn(commands, cmd) ? commands[cmd] : []),
  ];
  if (
    (precision !== "exact" && precision !== "balanced") ||
    (["pack", "decompress", "capture"].includes(cmd) && !v.output) ||
    (["pack", "verify-pack", "bind"].includes(cmd)
      ? !["figma", "figma-dev", "ir"].includes(v.format ?? "")
      : v.format !== undefined && v.format !== "figma-dev") ||
    (cmd === "inspect" && !v.binding) ||
    !file ||
    !!other !==
      ["verify", "verify-pack", "verify-archive", "bind"].includes(cmd) ||
    extra.length ||
    Object.keys(v).some((k) => !allowed.includes(k)) ||
    !Object.hasOwn(commands, cmd) ||
    (cmd === "build" &&
      v.target !== "json" &&
      v.target !== "runtime" &&
      v.target !== "module" &&
      v.target !== "markers" &&
      v.target !== "indexed") ||
    (cmd === "optimize" && !!v.lossless === !!v["trim-holds"]) ||
    (css && !v.duration) ||
    (cmd === "import" && !css && !file.endsWith(".json"))
  ) {
    process.exitCode = 2;
    throw Error(help);
  }
  if (cmd === "capture-script") {
    const body = captureScript(file, v.loop);
    if (v.output) writeFileSync(v.output, body, { flag: "wx" });
    else process.stdout.write(body);
    return;
  }
  if (cmd === "capture") {
    const files = compileCapture(
      JSON.parse(readFileSync(file, "utf8")),
      v.url === undefined ? undefined : figmaLink(v.url),
      { precision },
    );
    const dir = v.output!;
    mkdirSync(dir);
    try {
      for (const [name, value] of Object.entries(files))
        writeFileSync(join(dir, name + ".json"), JSON.stringify(value), {
          flag: "wx",
        });
    } catch (error) {
      rmSync(dir, { recursive: true, force: true });
      throw error;
    }
    process.stdout.write(JSON.stringify(files.report));
    return;
  }
  if (cmd === "compress" || cmd === "decompress") {
    const data = readFileSync(file);
    const out = cmd === "compress" ? compressJSON(data) : decompressJSON(data);
    const path = v.output ?? file.replace(/\.json$/i, "") + ".motionc.json";
    writeFileSync(path, out, { flag: "wx" });
    return;
  }
  const read = (path: string) => readFileSync(path, "utf8");
  if (cmd === "pack-clips" || cmd === "unpack-clips") {
    const input = JSON.parse(read(file));
    const result = cmd === "pack-clips" ? packClips(input) : unpackClips(input);
    if (cmd === "unpack-clips" && Array.isArray(result))
      for (const clip of result) expandRuntime(clip);
    const json = JSON.stringify(result);
    if (v.output) writeFileSync(v.output, json, { flag: "wx" });
    else process.stdout.write(json);
    return;
  }
  function load(path: string) {
    const encoded = JSON.parse(read(path));
    const ir = Array.isArray(encoded)
      ? expandRuntime(encoded)
      : parseIR(encoded);
    return {
      encoded,
      ir,
      mode: Array.isArray(encoded)
        ? clipInfo(encoded as RuntimeClip).precision
        : undefined,
    };
  }
  function checkPack(input: unknown, dir: string) {
    return verifyPack(input, v.format as Format, {
      tracks: JSON.parse(read(join(dir, "tracks.json"))),
      summary: JSON.parse(read(join(dir, "summary.json"))),
    });
  }
  if (cmd === "bind") {
    const { report, clip } = bindUI(
      readCapture(readFileSync(file)),
      v.format as Format,
      JSON.parse(read(other)),
      { precision },
    );
    if (!clip) process.exitCode = 3;
    else if (v.output)
      writeFileSync(v.output, JSON.stringify(clip), { flag: "wx" });
    process.stdout.write(JSON.stringify(report));
    return;
  }
  if (cmd === "pack") {
    const input = readCapture(readFileSync(file));
    const { summary, tracks } = pack(input, v.format as Format);
    const dir = v.output!;
    mkdirSync(dir);
    try {
      writeFileSync(join(dir, "tracks.json"), build(tracks), { flag: "wx" });
      writeFileSync(join(dir, "summary.json"), JSON.stringify(summary), {
        flag: "wx",
      });
      const report = checkPack(input, dir);
      if (!report.ok) {
        process.exitCode = 3;
        throw Error("pack readback failed at " + report.mismatch);
      }
    } catch (e) {
      rmSync(dir, { recursive: true, force: true });
      throw e;
    }
    return;
  }
  const options = { precision } as const;
  function execute() {
    if (cmd === "verify-archive") {
      const raw = readFileSync(file);
      const archive = readFileSync(other);
      const restored = decompressJSON(archive);
      const ok = raw.equals(restored);
      if (!ok) process.exitCode = 3;
      return {
        mode: "bytes",
        ok,
        sourceBytes: raw.length,
        archiveBytes: archive.length,
        restoredBytes: restored.length,
      };
    }
    if (cmd === "import" && v.format === "figma-dev") {
      const { ir, diagnostics } = importDevMode(JSON.parse(read(file)));
      console.error(JSON.stringify({ diagnostics }));
      return ir;
    }
    if (cmd === "import")
      return css
        ? importCSS(read(file), Number(v.duration), v.loop)
        : importFigma(JSON.parse(read(file)));
    if (cmd === "verify-pack") {
      const report = checkPack(readCapture(readFileSync(file)), other);
      if (!report.ok) process.exitCode = 3;
      return report;
    }
    const { ir, encoded, mode } = load(file);
    switch (cmd) {
      case "inspect":
        return inspectBinding(ir, v.binding!);
      case "analyze":
        return { ...analyze(ir, encoded), precision: mode };
      case "optimize": {
        if (v["trim-holds"]) return optimize(ir);
        const compact = shareTracks(ir);
        const report = verifyExact(ir, compact);
        if (!report.ok)
          throw Error("lossless check failed at " + report.mismatch);
        return compact;
      }
      case "verify": {
        const candidate = load(other);
        const report = v.exact
          ? verifyExact(ir, candidate.ir)
          : candidate.mode === "balanced"
            ? verifyBalanced(ir, candidate.ir)
            : verify(ir, candidate.ir);
        if (!report.ok) process.exitCode = 3;
        return report;
      }
      default:
        if (v.target === "markers") return ir.markers ?? {};
        if (v.target === "module") return buildTrackModule(ir);
        if (v.target === "indexed") return buildTrackModule(ir, "indexed");
        return v.target === "runtime"
          ? buildRuntime(ir, options)
          : JSON.parse(build(ir));
    }
  }
  const result = execute();
  const out = typeof result === "string" ? result : JSON.stringify(result);
  if (v.output) writeFileSync(v.output, out);
  else process.stdout.write(out);
}
try {
  run();
} catch (e) {
  process.exitCode ??= String((e as NodeJS.ErrnoException).code).startsWith(
    "ERR_PARSE_ARGS",
  )
    ? 2
    : 1;
  console.error(JSON.stringify({ error: (e as Error).message }));
}
