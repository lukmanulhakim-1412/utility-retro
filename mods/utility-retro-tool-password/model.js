// Password Generator model: character sets, a uniform random index from a secure source, and the generator.
// No Math.random anywhere: randomness comes from crypto.getRandomValues (or a function passed in for tests).

export const MIN_LENGTH = 8, MAX_LENGTH = 30, DEFAULT_LENGTH = 16;
export const LENGTHS = Array.from({ length: MAX_LENGTH - MIN_LENGTH + 1 }, (_, i) => MIN_LENGTH + i);

// Special characters leave out quotes, backslash, backtick and space, so a password pastes safely into a shell,
// a .env file or JSON.
export const SETS = [
  { id: "lower", label: "Lowercase", sample: "a–z", chars: "abcdefghijklmnopqrstuvwxyz" },
  { id: "upper", label: "Uppercase", sample: "A–Z", chars: "ABCDEFGHIJKLMNOPQRSTUVWXYZ" },
  { id: "digits", label: "Digits", sample: "0–9", chars: "0123456789" },
  { id: "special", label: "Special", sample: "!@#$%…", chars: "!@#$%^&*()-_=+[]{};:,.<>?/~|" },
];

// Characters people misread: offered as the default exclusion.
export const AMBIGUOUS = "il1Lo0O";

/** A uniform integer in [0, n) from 32-bit random words, rejecting the biased top range. */
export function secureIndex(n, words = randomWords) {
  if (!Number.isInteger(n) || n <= 0 || n > 2 ** 32) throw new RangeError("n out of range");
  const limit = Math.floor(2 ** 32 / n) * n;
  for (;;) {
    const w = words();
    if (w < limit) return w % n;
  }
}

// A small buffer of secure 32-bit words, refilled when used up.
let buffer = new Uint32Array(0), at = 0;
export function randomWords() {
  if (at >= buffer.length) {
    const c = globalThis.crypto;
    if (!c || typeof c.getRandomValues !== "function") throw new Error("No secure random source");
    buffer = new Uint32Array(64);
    c.getRandomValues(buffer);
    at = 0;
  }
  const w = buffer[at];
  buffer[at++] = 0;
  return w;
}

/** The sets in use: selected ones minus excluded characters, empty sets dropped. */
export function activeSets(options) {
  const exclude = new Set(options.exclude ? [...(options.excludeChars ?? "")] : []);
  return SETS.filter(s => options[s.id])
    .map(s => ({ ...s, chars: [...s.chars].filter(ch => !exclude.has(ch)).join("") }))
    .filter(s => s.chars.length > 0);
}

/**
 * Makes a password of options.length with at least one character from each active set.
 * Returns { password, pool, bits } or { error }.
 */
export function generate(options, words = randomWords) {
  const length = Math.min(MAX_LENGTH, Math.max(MIN_LENGTH, Math.trunc(Number(options.length) || DEFAULT_LENGTH)));
  if (!SETS.some(s => options[s.id])) return { error: "Turn on at least one character set" };
  const sets = activeSets(options);
  if (!sets.length) return { error: "Every character of the selected sets is excluded" };
  const pool = [...new Set(sets.flatMap(s => [...s.chars]))].join("");
  const pick = chars => chars[secureIndex(chars.length, words)];
  const out = sets.map(s => pick(s.chars));
  while (out.length < length) out.push(pick(pool));
  // Fisher–Yates, so the guaranteed characters are not always first.
  for (let i = out.length - 1; i > 0; i--) {
    const j = secureIndex(i + 1, words);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return { password: out.join(""), pool: pool.length, bits: Math.floor(length * Math.log2(pool.length)) };
}

/** A rough label for the entropy in bits. */
export function strength(bits) {
  if (bits < 50) return "weak";
  if (bits < 80) return "fair";
  if (bits < 110) return "strong";
  return "very strong";
}
