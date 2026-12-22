// Both source dialects resolve constants before any track transformation.
export function markerCollector(
  required: readonly string[],
  channels: readonly string[] = [],
) {
  const pending = new Set<string>(required);
  for (const name of [...channels, ...required]) {
    if (typeof name !== "string" || !name.trim() || name === "__proto__")
      throw Error("invalid track or marker name");
  }
  if (
    pending.size !== required.length ||
    channels.some((name) => pending.has(name))
  )
    throw Error("duplicate marker or channel name");
  const values = new Map<string, number>();
  return {
    add({
      mark,
      key,
      take = "time",
    }: {
      mark: string;
      key: readonly [number, number, ...unknown[]];
      take?: "time" | "value";
    }) {
      if (typeof mark !== "string" || !mark.trim() || mark === "__proto__")
        throw Error("invalid marker name");
      if (!pending.delete(mark))
        throw Error("unknown or duplicate marker: " + mark);
      if (take !== "time" && take !== "value")
        throw Error("invalid marker selector: " + mark);
      values.set(mark, key[take === "time" ? 0 : 1]);
    },
    finish() {
      if (pending.size)
        throw Error("missing marker: " + [...pending].join(", "));
      return Object.fromEntries(values);
    },
  };
}
