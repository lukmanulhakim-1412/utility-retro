import { test } from "node:test";
import assert from "node:assert/strict";
import { SETS, LENGTHS, AMBIGUOUS, generate, secureIndex, activeSets, strength } from "./model.js";

const all = { lower: true, upper: true, digits: true, special: true, exclude: false, excludeChars: "" };

test("lengths run 8 to 30", () => {
  assert.equal(LENGTHS[0], 8);
  assert.equal(LENGTHS.at(-1), 30);
  assert.equal(LENGTHS.length, 23);
});

test("every length gives that many characters, one from each set", () => {
  for (const length of LENGTHS) {
    for (let k = 0; k < 20; k++) {
      const { password, error } = generate({ ...all, length });
      assert.equal(error, undefined);
      assert.equal([...password].length, length);
      for (const s of SETS) assert.ok([...password].some(ch => s.chars.includes(ch)), `${s.id} missing in ${password}`);
    }
  }
});

test("only selected sets are used", () => {
  for (let k = 0; k < 50; k++) {
    const { password } = generate({ ...all, upper: false, special: false, length: 30 });
    assert.match(password, /^[a-z0-9]+$/);
    assert.match(password, /[a-z]/);
    assert.match(password, /[0-9]/);
  }
});

test("excluded characters never appear, and only while Exclude is on", () => {
  const opts = { ...all, exclude: true, excludeChars: AMBIGUOUS + "!@#", length: 30 };
  for (let k = 0; k < 200; k++) {
    const { password } = generate(opts);
    for (const ch of AMBIGUOUS + "!@#") assert.ok(!password.includes(ch), `${ch} in ${password}`);
  }
  assert.equal(activeSets({ ...all, exclude: false, excludeChars: "abc" })[0].chars.includes("a"), true);
});

test("errors: no set, or everything excluded", () => {
  assert.ok(generate({ length: 16 }).error);
  assert.ok(generate({ digits: true, exclude: true, excludeChars: "0123456789", length: 16 }).error);
});

test("an emptied set is dropped, not required", () => {
  const { password, error } = generate({ lower: true, digits: true, exclude: true, excludeChars: "0123456789", length: 12 });
  assert.equal(error, undefined);
  assert.match(password, /^[a-z]{12}$/);
});

test("length is clamped to 8..30", () => {
  assert.equal(generate({ ...all, length: 3 }).password.length, 8);
  assert.equal(generate({ ...all, length: 99 }).password.length, 30);
});

test("secureIndex is uniform and rejects the biased range", () => {
  // n = 3: limit is 4294967295 (3 × 1431655765), so the word 4294967295 must be rejected.
  const words = [4294967295, 5];
  assert.equal(secureIndex(3, () => words.shift()), 2);
  const counts = new Array(7).fill(0);
  for (let i = 0; i < 70000; i++) counts[secureIndex(7)]++;
  for (const c of counts) assert.ok(c > 9000 && c < 11000, String(counts));
});

test("bits and strength", () => {
  const r = generate({ ...all, length: 16 });
  assert.equal(r.pool, 26 + 26 + 10 + SETS[3].chars.length);
  assert.equal(r.bits, Math.floor(16 * Math.log2(r.pool)));
  assert.equal(strength(40), "weak");
  assert.equal(strength(60), "fair");
  assert.equal(strength(90), "strong");
  assert.equal(strength(120), "very strong");
});
