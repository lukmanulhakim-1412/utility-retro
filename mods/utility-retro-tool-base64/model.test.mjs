import { test } from "node:test";
import assert from "node:assert/strict";
import { encode, decode } from "./model.js";

const samples = ["", "f", "fo", "foo", "foob", "fooba", "foobar", "Halo, dunia!", "héllo wörld", "日本語", "emoji 🚀👍", "line1\nline2\ttab"];

test("encode matches Node's Buffer", () => {
  for (const s of samples) assert.equal(encode(s), Buffer.from(s, "utf8").toString("base64"), s);
});

test("decode round-trips", () => {
  for (const s of samples) assert.deepEqual(decode(encode(s)), { text: s });
});

test("url-safe encode and decode", () => {
  const s = "??>>~~ ünïcode";
  const e = encode(s, { urlSafe: true });
  assert.equal(e, Buffer.from(s).toString("base64url"));
  assert.deepEqual(decode(e), { text: s });
});

test("decode accepts whitespace and missing padding", () => {
  assert.deepEqual(decode("  Zm9v\nYmE "), { text: "fooba" });
  assert.deepEqual(decode("Zm8"), { text: "fo" });
});

test("decode errors", () => {
  assert.match(decode("Zm9v!").error, /not a Base64 character/);
  assert.match(decode("Zm9vY").error, /length/);
  assert.match(decode("Zg===").error, /padding/);
  assert.match(decode("/w==").error, /not UTF-8/); // 0xff
  assert.match(decode("4oI=").error, /not UTF-8/); // cut-off 3-byte char
});
