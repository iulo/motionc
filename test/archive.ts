import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compressJSON, decompressJSON } from "@motionc/cli/archive";
import { brotliCompressSync } from "node:zlib";

function motion() {
  const data = Array.from({ length: 384 }, (_, i) => ({
    id: "object:" + (i + 900),
    timelinePosition: i / 60,
    value: i % 9 === 0 ? { x: i / 5, y: -i } : i % 4,
    metadata: { label: "帧🎞️", id: "frame:" + (i % 7) },
  }));
  return Buffer.from(JSON.stringify(data));
}

test("motion columns preserve the source, including precision, ID resets, escapes and duplicate keys", () => {
  const extra = String.raw`{"id":"p:0","id":"p:999999999","id":"p:1","id":"p:01","id":"p:1000000000","value":-0.00,"x":5.210000E+10,"y":-2e-123,"value":9842374982347234982374,"s":"\u0000\u0001\u0005\uD800"}`;
  const input = Buffer.from(
    "\uFEFF[\r\n" + motion() + ", " + extra + "\r\n]\n",
  );
  const compressed = compressJSON(input);
  assert.equal(JSON.parse(compressed.toString()).codec, "columns+br");
  assert.ok(compressed.length < brotliCompressSync(input).length);
  assert.deepEqual(compressed, compressJSON(input));
  assert.deepEqual(decompressJSON(compressed), input);
});

test("raw Brotli fallback, pretty JSON, and unsupported future motion properties stay intact", () => {
  for (const text of [
    "null",
    "\r\n42.0 ",
    "false",
    '"😀"',
    String.raw`{"future":{"z":[{"curve":"spring"}]},"y":-0}`,
    readFileSync("examples/pulse.json", "utf8"),
  ]) {
    const bytes = Buffer.from(text),
      archive = compressJSON(bytes);
    if (text === "null")
      assert.equal(JSON.parse(archive.toString()).codec, "br");
    assert.deepEqual(decompressJSON(archive), bytes);
  }
  for (const invalid of [
    Buffer.from(""),
    Buffer.from("[]garbage"),
    Buffer.from([34, 255, 34]),
  ])
    assert.throws(() => compressJSON(invalid));
});

test("damaged or oversized archives cannot silently restore content", () => {
  for (const bytes of [Buffer.from("true"), motion()]) {
    const archive = compressJSON(bytes);
    const obj = JSON.parse(archive.toString());
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value));
    const payload = Buffer.from(obj.data, "base64");
    const damaged = Buffer.from(payload);
    damaged[damaged.length - 1] ^= 1;
    for (const change of [
      { $motionc: 2 },
      { codec: "unknown" },
      { sourceBytes: 0 },
      { sourceBytes: 1 },
      { sourceBytes: 2 ** 30 },
      { checksum: "0".repeat(64) },
      { data: obj.data + "!" },
      { data: obj.data.slice(0, -4) },
      { data: damaged.toString("base64") },
      { data: Buffer.concat([payload, Buffer.of(0)]).toString("base64") },
      { unknown: true },
    ])
      assert.throws(() => decompressJSON(encode({ ...obj, ...change })));
    assert.throws(() => decompressJSON(payload));
    assert.throws(() => decompressJSON(archive.subarray(0, -1)));
  }
});

test("CLI archive, bytewise verification, restore and pack without replacing files", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "motionc-archive-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function cli(code: number, ...args: string[]) {
    const r = spawnSync(
      process.execPath,
      ["packages/cli/dist/cli.js", ...args],
      {
        encoding: "utf8",
      },
    );
    assert.equal(r.status, code, r.stderr);
    return r.stdout && JSON.parse(r.stdout);
  }
  const source = join(dir, "弹窗.v2.json"),
    file = join(dir, "弹窗.v2.motionc.json"),
    copy = join(dir, "copy.json"),
    out = join(dir, "clip");
  writeFileSync(source, readFileSync("examples/pulse.json"));
  cli(0, "compress", source);
  cli(1, "compress", source);
  // Simulate a JSON service parsing, reordering and pretty-printing the fields.
  const envelope = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(envelope.$motionc, 1);
  writeFileSync(
    file,
    JSON.stringify(
      Object.fromEntries(Object.entries(envelope).reverse()),
      null,
      2,
    ),
  );
  cli(1, "compress", "examples/orbit.json", "-o", file);
  cli(2, "decompress", file);
  cli(0, "decompress", file, "-o", copy);
  assert.deepEqual(readFileSync(source), readFileSync(copy));
  assert.equal(cli(0, "verify-archive", source, file).ok, true);
  writeFileSync(copy, readFileSync(source, "utf8") + "\n");
  assert.equal(cli(3, "verify-archive", copy, file).ok, false);
  cli(1, "decompress", file, "-o", copy);
  const renamed = join(dir, "download.json");
  writeFileSync(renamed, readFileSync(file));
  cli(0, "pack", renamed, "--format", "figma", "-o", out);
  for (const f of [source, file])
    assert.equal(cli(0, "verify-pack", f, out, "--format", "figma").ok, true);
  const bad = join(dir, "bad.json");
  writeFileSync(file, Buffer.from("not JSON"));
  cli(1, "decompress", file, "-o", bad);
  assert.ok(!existsSync(bad));
});
