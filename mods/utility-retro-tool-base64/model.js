// Base64 for text, in plain JavaScript (no btoa/atob or TextEncoder in this runtime).
// Text is UTF-8. Decoding accepts standard and URL-safe alphabets, whitespace and missing padding.

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const INDEX = new Map([...ALPHABET].map((c, i) => [c, i]));
INDEX.set("-", 62).set("_", 63);

export function utf8Bytes(text) {
  const out = [];
  for (const ch of text) {
    let c = ch.codePointAt(0);
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd; // a lone surrogate
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

// Strict UTF-8: returns null for bytes that are not valid text.
export function utf8Text(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    let n, c, min;
    if (b < 0x80) { s += String.fromCharCode(b); i++; continue; }
    else if ((b & 0xe0) === 0xc0) { n = 1; c = b & 31; min = 0x80; }
    else if ((b & 0xf0) === 0xe0) { n = 2; c = b & 15; min = 0x800; }
    else if ((b & 0xf8) === 0xf0) { n = 3; c = b & 7; min = 0x10000; }
    else return null;
    if (i + n >= bytes.length) return null; // cut off mid-character
    for (let k = 1; k <= n; k++) {
      const x = bytes[i + k];
      if ((x & 0xc0) !== 0x80) return null;
      c = (c << 6) | (x & 63);
    }
    if (c < min || c > 0x10ffff || (c >= 0xd800 && c <= 0xdfff)) return null;
    s += String.fromCodePoint(c);
    i += n + 1;
  }
  return s;
}

export function encode(text, { urlSafe = false } = {}) {
  const b = utf8Bytes(text);
  let out = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63]
      + (i + 1 < b.length ? ALPHABET[(n >> 6) & 63] : "=")
      + (i + 2 < b.length ? ALPHABET[n & 63] : "=");
  }
  return urlSafe ? out.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : out;
}

// Returns { text } or { error }.
export function decode(input) {
  const clean = input.replace(/\s+/g, "");
  if (!clean) return { text: "" };
  const body = clean.replace(/=+$/, "");
  if (clean.length - body.length > 2) return { error: "Too much padding (=) at the end." };
  const bad = [...body].findIndex(c => !INDEX.has(c));
  if (bad >= 0) return { error: `"${body[bad]}" is not a Base64 character.` };
  if (body.length % 4 === 1) return { error: "The length is wrong: one character too many or too few." };
  const bytes = [];
  for (let i = 0; i < body.length; i += 4) {
    const v = [0, 1, 2, 3].map(k => INDEX.get(body[i + k]) ?? 0);
    const n = (v[0] << 18) | (v[1] << 12) | (v[2] << 6) | v[3];
    const left = body.length - i;
    bytes.push((n >> 16) & 255);
    if (left > 2) bytes.push((n >> 8) & 255);
    if (left > 3) bytes.push(n & 255);
  }
  const text = utf8Text(bytes);
  if (text === null) return { error: `Decoded ${bytes.length} bytes, but they are not UTF-8 text (binary data?).` };
  return { text };
}
