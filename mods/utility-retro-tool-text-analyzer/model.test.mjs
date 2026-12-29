import { test } from "node:test";
import assert from "node:assert/strict";
import { naturalCompare, words, CASES, SORTS, analyze, normalize, withEol, utf8Bytes, shuffle } from "./model.js";

const run = (list, id, text, rand) => list.find(c => c.id === id).run(text, rand);
const kase = (id, text, rand) => run(CASES, id, text, rand);
const sort = (id, text, rand) => run(SORTS, id, text, rand);

test("words splits on separators and inside camelCase", () => {
  assert.deepEqual(words("hello world_foo-bar.baz"), ["hello", "world", "foo", "bar", "baz"]);
  assert.deepEqual(words("XMLHttpRequest"), ["XML", "Http", "Request"]);
  assert.deepEqual(words("userId2Name"), ["user", "Id2", "Name"]);
  assert.deepEqual(words("  "), []);
});

test("case conversions", () => {
  const s = "hello World foo_bar";
  assert.equal(kase("lower", "HeLLo"), "hello");
  assert.equal(kase("upper", "HeLLo"), "HELLO");
  assert.equal(kase("sentence", "hELLO. wORLD! ok?\nnext line"), "Hello. World! Ok?\nNext line");
  assert.equal(kase("title", "the QUICK fox's tail"), "The Quick Fox's Tail");
  assert.equal(kase("camel", s), "helloWorldFooBar");
  assert.equal(kase("pascal", s), "HelloWorldFooBar");
  assert.equal(kase("snake", s), "hello_world_foo_bar");
  assert.equal(kase("constant", s), "HELLO_WORLD_FOO_BAR");
  assert.equal(kase("kebab", s), "hello-world-foo-bar");
  assert.equal(kase("cobol", s), "HELLO-WORLD-FOO-BAR");
  assert.equal(kase("train", s), "Hello-World-Foo-Bar");
  assert.equal(kase("alternating", "alternating case"), "aLtErNaTiNg cAsE");
  assert.equal(kase("inverse", "inverse case"), "InVeRsE CaSe");
  let n = 0;
  assert.equal(kase("random", "abcd", () => (n++ % 2 ? 0.9 : 0.1)), "aBcD");
});

test("joined cases keep lines, indentation and blank lines", () => {
  assert.equal(kase("snake", "  Foo Bar\n\nbaz qux"), "  foo_bar\n\nbaz_qux");
  assert.equal(kase("camel", "--- !!"), "--- !!");
});

test("sorting lines", () => {
  const t = "banana split\napple pie\nCherry tart\nitem10\nitem9";
  assert.equal(sort("alpha", t), "apple pie\nbanana split\nCherry tart\nitem9\nitem10");
  assert.equal(sort("alpha-rev", t), "item10\nitem9\nCherry tart\nbanana split\napple pie");
  assert.equal(sort("last", "x pie\ny apple\nz cherry"), "y apple\nz cherry\nx pie");
  assert.equal(sort("last-rev", "x pie\ny apple\nz cherry"), "x pie\nz cherry\ny apple");
  assert.equal(sort("reverse", "a\nb\nc"), "c\nb\na");
  const r = sort("random", "a\nb\nc\nd", () => 0);
  assert.deepEqual(r.split("\n").sort(), ["a", "b", "c", "d"]);
  assert.deepEqual(shuffle([1, 2, 3], () => 0), [2, 3, 1]);
});

test("analyze counts", () => {
  assert.deepEqual(analyze(""), { characters: 0, words: 0, lines: 0, sentences: 0, bytes: 0 });
  const a = analyze("Hello world. It's me!\nnaïve 😀");
  assert.equal(a.words, 5);
  assert.equal(a.lines, 2);
  assert.equal(a.sentences, 3);
  assert.equal(a.characters, 29);
  assert.equal(a.bytes, 33);
  assert.equal(analyze("a\nb", "crlf").characters, 4);
  assert.equal(utf8Bytes("é€😀"), 2 + 3 + 4);
});

test("line breaks", () => {
  assert.deepEqual(normalize("a\r\nb\rc\nd"), { text: "a\nb\nc\nd", crlf: true });
  assert.deepEqual(normalize("a\nb"), { text: "a\nb", crlf: false });
  assert.equal(withEol("a\nb", "crlf"), "a\r\nb");
  assert.equal(withEol("a\nb", "lf"), "a\nb");
});

test("naturalCompare", () => {
  const list = ["b2", "B10", "a", "b1", "A", "b02x"].sort(naturalCompare);
  assert.deepEqual(list, ["a", "A", "b1", "b2", "b02x", "B10"]);
});
