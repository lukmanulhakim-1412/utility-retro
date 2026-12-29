import { test } from "node:test";
import assert from "node:assert/strict";
import { diffArrays, compare, wordMarks, wrapRows, splitLines, untab } from "./model.js";

// Applying the script to `a` must give `b`, and "same" must pair equal items.
function check(a, b) {
  const ops = diffArrays(a, b);
  const out = [];
  for (const o of ops) {
    if (o.op === "same") { assert.equal(a[o.a], b[o.b]); out.push(b[o.b]); }
    else if (o.op === "add") out.push(b[o.b]);
  }
  assert.deepEqual(out, b);
  assert.deepEqual(ops.filter(o => o.op !== "add").map(o => a[o.a]), a);
  return ops;
}

test("diffArrays is a valid, minimal edit script", () => {
  check([], []);
  check(["a"], []);
  check([], ["a"]);
  const ops = check("ABCABBA".split(""), "CBABAC".split(""));
  assert.equal(ops.filter(o => o.op !== "same").length, 5); // the classic Myers example: D = 5
  for (let r = 0; r < 200; r++) {
    const rnd = () => Array.from({ length: Math.floor(Math.random() * 30) }, () => "abcd"[Math.floor(Math.random() * 4)]);
    check(rnd(), rnd());
  }
});

test("compare pairs a removed and an added line as a change", () => {
  const { rows, stats } = compare("one\ntwo\nthree", "one\nTWO\nthree\nfour");
  assert.deepEqual(stats, { added: 1, removed: 0, changed: 1 });
  assert.equal(rows.length, 4);
  assert.equal(rows[1].left.kind, "del");
  assert.equal(rows[1].right.kind, "add");
  assert.equal(rows[3].left, null);
  assert.equal(rows[3].right.n, 4);
});

test("identical and empty texts", () => {
  assert.deepEqual(compare("a\nb", "a\nb").stats, { added: 0, removed: 0, changed: 0 });
  assert.deepEqual(compare("", "").rows, []);
  assert.deepEqual(compare("a\r\nb", "a\nb").stats, { added: 0, removed: 0, changed: 0 });
});

test("word marks show only the changed words", () => {
  assert.deepEqual(wordMarks("let x = 1;", "let x = 2;"), [[8, 9]]);
  assert.deepEqual(wordMarks("same", "same"), []);
  assert.equal(wordMarks("completely different", "nothing alike here"), null);
});

test("wrapRows splits long lines and keeps both sides even", () => {
  const { rows } = compare("abcdefghijklmnop", "abcdefghij");
  const v = wrapRows(rows, 8);
  assert.equal(v.length, 2);
  assert.equal(v[0].left.text, "abcdefgh");
  assert.equal(v[1].left.text, "ijklmnop");
  assert.equal(v[0].left.n, 1);
  assert.equal(v[1].left.n, null);
  assert.equal(v[1].right.text, "ij");
});

test("tabs and line splitting", () => {
  assert.equal(untab("a\tb"), "a   b");
  assert.deepEqual(splitLines(""), []);
  assert.deepEqual(splitLines("a\n"), ["a", ""]);
});
