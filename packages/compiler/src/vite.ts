import { buildRuntime, type RuntimeOptions } from "./compile-runtime.js";
import { parseIR } from "./ir.js";

/** Transform JSON before Vite's JSON plugin, keeping its normal import and HMR handling. */
export function motionc(options?: RuntimeOptions) {
  return {
    name: "motionc",
    enforce: "pre" as const,
    transform(source: string, id: string) {
      if (!id.endsWith(".motion.json") || id.startsWith("\0")) return;
      try {
        const ir = parseIR(JSON.parse(source.replace(/^\uFEFF/, "")));
        return { code: JSON.stringify(buildRuntime(ir, options)), map: null };
      } catch (cause) {
        throw new Error("Cannot compile " + id + ": " + String(cause), {
          cause,
        });
      }
    },
  };
}

/** For applications with their own timeline formats. Callbacks return ESM
 * for explicitly registered, normalized absolute paths at build time only. */
export function hostModules(modules: ReadonlyMap<string, () => string>) {
  return {
    name: "motionc:host",
    apply: "build" as const,
    enforce: "pre" as const,
    load(id: string) {
      if (!id.endsWith(".json")) return modules.get(id)?.();
    },
    // JSON must first pass through Vite's JSON loader.
    transform: {
      order: "post" as const,
      handler(_source: string, id: string) {
        if (id.endsWith(".json")) return modules.get(id)?.();
      },
    },
  };
}
