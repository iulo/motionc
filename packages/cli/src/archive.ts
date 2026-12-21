// Node-only CLI support. Keep the sampler and the browser entry point portable.
import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import { z } from "zod";

const limit = 32 * 1024 * 1024;
const archiveSchema = z.strictObject({
  $motionc: z.literal(1),
  codec: z.enum(["br", "columns+br"]),
  sourceBytes: z.int().min(1).max(limit),
  checksum: z.string().regex(/^[0-9a-f]{64}$/),
  data: z.string().min(1),
});

const fields = ["timelinePosition", "value", "x", "y"];

function validate(bytes: Buffer) {
  if (!bytes.length || bytes.length > limit || !isUtf8(bytes))
    throw Error("expected UTF-8 JSON up to 32 MiB");
  // Parse only for validation. The original byte sequence is authoritative.
  const text = bytes.toString("utf8");
  JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  return text;
}

// Bytes 0..5 cannot appear literally in valid JSON. Reserve 0 to separate
// columns, 1 for decimal ID suffixes and 2..5 for raw numeric lexemes.
// Matching is lexical so spacing, escapes, duplicate keys and precision survive.
function splitColumns(text: string) {
  let lastId = 0;
  const columns = Array.from(
    { length: fields.length + 1 },
    () => [] as string[],
  );
  const template = text.replace(
    /:(0|[1-9]\d{0,8})"|"(timelinePosition|value|x|y)":(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
    (_, id, field, value) => {
      if (id !== undefined) {
        columns[0].push(String(Number(id) - lastId));
        lastId = Number(id);
        return "\x01";
      }
      const index = fields.indexOf(field) + 1;
      columns[index].push(value);
      return String.fromCharCode(index + 1);
    },
  );
  return Buffer.from(
    [template, ...columns.map((c) => c.join("\n"))].join("\0"),
  );
}

function joinColumns(data: Buffer, size: number) {
  const fail = (): never => {
    throw Error("invalid motion column data");
  };
  const end = data.indexOf(0);
  if (end < 0) fail();
  let start = end + 1;
  const columns = Array.from({ length: fields.length + 1 }, (_, i) => {
    const stop = i === fields.length ? data.length : data.indexOf(0, start);
    if (stop < start) fail();
    const bytes = data.subarray(start, stop);
    start = stop + 1;
    return { bytes, at: 0 };
  });
  function take(index: number) {
    const column = columns[index];
    const { bytes, at } = column;
    if (at >= bytes.length) fail();
    const sep = bytes.indexOf(10, at);
    const stop = sep < 0 ? bytes.length : sep;
    if (stop === at || sep === bytes.length - 1) fail();
    column.at = sep < 0 ? stop : stop + 1;
    return bytes.subarray(at, stop);
  }
  const output = Buffer.allocUnsafe(size);
  let cursor = 0,
    lastId = 0,
    literal = 0;
  function append(bytes: Buffer) {
    if (bytes.length > size - cursor) fail();
    cursor += bytes.copy(output, cursor);
  }
  const prefixes = fields.map((k) => Buffer.from('"' + k + '":'));
  for (let i = 0; i < end; i++) {
    const marker = data[i];
    if (marker > columns.length) continue;
    append(data.subarray(literal, i));
    literal = i + 1;
    const token = take(marker - 1);
    if (marker === 1) {
      if (token.length > 10) fail();
      lastId += Number(token.toString());
      if (!Number.isInteger(lastId) || lastId < 0 || lastId > 999999999) fail();
      append(Buffer.from(":" + lastId + '"'));
    } else {
      append(prefixes[marker - 2]);
      append(token);
    }
  }
  append(data.subarray(literal, end));
  if (cursor !== size || columns.some((c) => c.at !== c.bytes.length)) fail();
  return output;
}

// Hash the decoded fields in a fixed order so JSON transport can reformat
// the envelope. This checks corruption, not authenticity.
function checksum(codec: string, payload: Buffer, raw: Buffer) {
  return createHash("sha256")
    .update(JSON.stringify([1, codec, raw.length]))
    .update(payload)
    .update(raw)
    .digest("hex");
}

function compress(bytes: Buffer) {
  return brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  });
}

export function compressJSON(raw: Buffer) {
  const text = validate(raw);
  const plain = compress(raw);
  const columns = splitColumns(text);
  const packed = columns.length <= raw.length ? compress(columns) : plain;
  const useColumns = packed.length < plain.length;
  const payload = useColumns ? packed : plain;
  const codec = useColumns ? "columns+br" : "br";
  const archive = Buffer.from(
    JSON.stringify({
      $motionc: 1,
      codec,
      sourceBytes: raw.length,
      checksum: checksum(codec, payload, raw),
      data: payload.toString("base64"),
    }),
  );
  if (!decompressJSON(archive).equals(raw))
    throw Error("archive round trip failed");
  return archive;
}

function readJSON(bytes: Buffer): unknown {
  if (!isUtf8(bytes)) throw Error("expected UTF-8 JSON");
  return JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, ""));
}

function restore(input: unknown) {
  const {
    codec,
    sourceBytes,
    checksum: expected,
    data,
  } = archiveSchema.parse(input);
  const payload = Buffer.from(data, "base64");
  if (payload.toString("base64") !== data)
    throw Error("invalid archive Base64");
  const unpacked = brotliDecompressSync(payload, {
    maxOutputLength: sourceBytes,
  });
  const raw =
    codec === "columns+br" ? joinColumns(unpacked, sourceBytes) : unpacked;
  if (raw.length !== sourceBytes || checksum(codec, payload, raw) !== expected)
    throw Error("archive checksum mismatch");
  validate(raw);
  return raw;
}

export function decompressJSON(archive: Buffer) {
  return restore(readJSON(archive));
}

export function readCapture(bytes: Buffer): unknown {
  const value = readJSON(bytes);
  return value !== null &&
    typeof value === "object" &&
    Object.hasOwn(value, "$motionc")
    ? readJSON(restore(value))
    : value;
}
