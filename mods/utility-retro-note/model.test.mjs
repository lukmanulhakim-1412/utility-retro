// node --test mods/utility-retro-note/model.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cleanTitle, fileName, datePrefix, titleOf, uniqueName, parseStat, sortNotes, matches, snippet,
  formatWhen, relative, wrap, link, list, heading, quote, codeBlock, format, apply, continued,
} from "./model.js";

const run = (text, sel, action) => { const e = format(action, text, sel); return { text: apply(text, e), select: e.select }; };

test("window copy of model.js is identical", () => {
  const here = readFileSync(new URL("./model.js", import.meta.url), "utf8");
  const there = readFileSync(new URL("../utility-retro-note-window/model.js", import.meta.url), "utf8");
  assert.equal(there, here);
});

test("titles become safe file names", () => {
  assert.equal(cleanTitle("  a/b:c\\d\n e  "), "a b c d e");
  assert.equal(cleanTitle("...hidden"), "hidden");
  assert.equal(cleanTitle(""), "Untitled");
  assert.equal(cleanTitle("   "), "Untitled");
  assert.equal(cleanTitle("x".repeat(100)).length, 80);
  assert.equal(fileName("Idea", new Date(2026, 11, 29)), "2026-12-29 Idea.md");
  assert.equal(fileName("Idea", "2026-01-05"), "2026-01-05 Idea.md");
});

test("date prefix and title from a file name", () => {
  assert.equal(datePrefix("2026-12-29 Idea.md"), "2026-12-29");
  assert.equal(datePrefix("Idea.md"), null);
  assert.equal(titleOf("2026-12-29 Game idea.md"), "Game idea");
  assert.equal(titleOf("Loose.md"), "Loose");
});

test("unique names count up, ignoring case", () => {
  assert.equal(uniqueName("2026-12-29 A.md", new Set()), "2026-12-29 A.md");
  assert.equal(uniqueName("2026-12-29 A.md", new Set(["2026-12-29 a.md"])), "2026-12-29 A 2.md");
  assert.equal(uniqueName("2026-12-29 A.md", new Set(["2026-12-29 A.md", "2026-12-29 A 2.md"])), "2026-12-29 A 3.md");
});

test("stat output, sorting and search", () => {
  const notes = parseStat("1798500000\t1798540000\t/h/Notes/2026-12-29 B.md\n0\t1798530000\t/h/Notes/2026-12-28 A.md\n1\t2\t/h/Notes/.hidden.md\njunk");
  assert.equal(notes.length, 2);
  assert.deepEqual(notes[0], { path: "/h/Notes/2026-12-29 B.md", file: "2026-12-29 B.md", title: "B", created: 1798500000000, edited: 1798540000000 });
  assert.equal(notes[1].created, 1798530000000); // no birth time: the change time
  assert.deepEqual(sortNotes(notes).map(n => n.title), ["B", "A"]);
  assert.ok(matches({ title: "Game Idea" }, "body text", "idea"));
  assert.ok(matches({ title: "x" }, "Hello World", "world hello"));
  assert.ok(!matches({ title: "x" }, "Hello", "nope"));
  assert.ok(matches({ title: "x" }, "", ""));
});

test("snippet drops Markdown marks", () => {
  assert.equal(snippet("\n\n# Title\nmore"), "Title");
  assert.equal(snippet("- [ ] **buy** [milk](http://x) `now`"), "buy milk now");
  assert.equal(snippet("x".repeat(100)).length, 80);
  assert.equal(snippet(""), "");
});

test("dates", () => {
  const now = new Date(2026, 11, 29, 18, 0).getTime();
  assert.equal(formatWhen(new Date(2026, 11, 29, 7, 5).getTime()), "29 Dec 2026, 07:05");
  assert.equal(relative(now - 10_000, now), "just now");
  assert.equal(relative(now - 5 * 60_000, now), "5m ago");
  assert.equal(relative(now - 3 * 3_600_000, now), "3h ago");
  assert.equal(relative(new Date(2026, 11, 28, 23, 0).getTime(), now), "yesterday");
  assert.equal(relative(new Date(2026, 11, 20).getTime(), now), "20 Dec");
  assert.equal(relative(new Date(2025, 11, 20).getTime(), now), "20 Dec 2025");
});

test("bold, italic, strike and code toggle", () => {
  let r = run("make it bold", { start: 8, end: 12 }, "bold");
  assert.equal(r.text, "make it **bold**");
  r = run(r.text, r.select, "bold");
  assert.equal(r.text, "make it bold");
  assert.equal(run("word", { start: 2, end: 2 }, "italic").text, "_word_");
  assert.equal(run("", { start: 0, end: 0 }, "strike").text, "~~~~");
  assert.equal(run("a b", { start: 2, end: 3 }, "code").text, "a `b`");
});

test("links", () => {
  assert.deepEqual(link("see", { start: 0, end: 3 }), { range: { start: 0, end: 3 }, insert: "[see](url)", select: { start: 6, end: 9 } });
  assert.equal(apply("https://x.dev", link("https://x.dev", { start: 0, end: 13 })), "[](https://x.dev)");
});

test("headings switch level and toggle off", () => {
  assert.equal(run("Title", { start: 0, end: 0 }, "h1").text, "# Title");
  assert.equal(run("# Title", { start: 3, end: 3 }, "h2").text, "## Title");
  assert.equal(run("## Title", { start: 3, end: 3 }, "h2").text, "Title");
  assert.equal(run("a\nb", { start: 0, end: 3 }, "h1").text, "# a\n# b");
  const r = run("Title", { start: 2, end: 2 }, "h1");
  assert.deepEqual(r.select, { start: 4, end: 4 });
});

test("quote and lists over several lines", () => {
  assert.equal(run("a\nb", { start: 0, end: 3 }, "quote").text, "> a\n> b");
  assert.equal(run("> a\n> b", { start: 0, end: 7 }, "quote").text, "a\nb");
  assert.equal(run("a\nb", { start: 0, end: 3 }, "bullets").text, "- a\n- b");
  assert.equal(run("- a\n- b", { start: 0, end: 7 }, "bullets").text, "a\nb");
  assert.equal(run("a\nb", { start: 0, end: 3 }, "numbers").text, "1. a\n2. b");
  assert.equal(run("a", { start: 0, end: 0 }, "tasks").text, "- [ ] a");
  assert.equal(run("- [ ] a", { start: 0, end: 0 }, "tasks").text, "- [x] a");
});

test("code blocks", () => {
  assert.equal(run("x = 1", { start: 0, end: 5 }, "codeblock").text, "```\nx = 1\n```");
  assert.equal(run("```\nx = 1\n```", { start: 0, end: 13 }, "codeblock").text, "x = 1");
  const r = codeBlock("", { start: 0, end: 0 });
  assert.equal(r.insert, "```\n\n```");
  assert.deepEqual(r.select, { start: 4, end: 4 });
  assert.equal(format("nope", "", { start: 0, end: 0 }), null);
  assert.ok(heading && quote && wrap && list);
});

test("Enter continues lists", () => {
  const enter = (before, at) => { const text = before.slice(0, at) + "\n" + before.slice(at); const e = continued(before, text, at + 1); return e ? apply(text, e) : text; };
  assert.equal(enter("1. a", 4), "1. a\n2. ");
  assert.equal(enter("1. a\n2. b", 4), "1. a\n2. \n3. b");
  assert.equal(enter("- a", 3), "- a\n- ");
  assert.equal(enter("- [x] a", 7), "- [x] a\n- [ ] ");
  assert.equal(enter("> a", 3), "> a\n> ");
  assert.equal(enter("1. a\n2. ", 8), "1. a\n");
  assert.equal(enter("plain", 5), "plain\n");
});
