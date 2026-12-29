import test from "node:test";
import assert from "node:assert/strict";
import { parseDeadline, formatDeadline, isOverdue, sortTodos, newTodo, cleanList } from "./model.js";

test("parseDeadline blank is null", () => {
  assert.equal(parseDeadline(""), null);
  assert.equal(parseDeadline("  "), null);
});

test("parseDeadline rejects bad input", () => {
  for (const bad of ["2026-13-01", "2026-02-30", "26-01-01", "2026-01-01 24:00", "2026-01-01 10:60", "besok"])
    assert.throws(() => parseDeadline(bad), bad);
});

test("date only is due at end of day, round-trips", () => {
  const d = parseDeadline("2026-12-29");
  assert.equal(d.timed, false);
  assert.equal(new Date(d.at).getHours(), 23);
  assert.equal(formatDeadline(d), "2026-12-29");
});

test("date and time round-trips, midnight accepted", () => {
  const d = parseDeadline("2026-12-29 00:00");
  assert.equal(d.timed, true);
  assert.equal(formatDeadline(d), "2026-12-29 12:00 AM");
  assert.equal(formatDeadline(parseDeadline("2026-12-29 09:05")), "2026-12-29 09:05 AM");
});

test("leap day", () => {
  assert.ok(parseDeadline("2028-02-29"));
  assert.throws(() => parseDeadline("2027-02-29"));
});

test("isOverdue ignores done and no deadline", () => {
  const past = parseDeadline("2020-01-01");
  assert.equal(isOverdue({ done: false, deadline: past }, Date.now()), true);
  assert.equal(isOverdue({ done: true, deadline: past }, Date.now()), false);
  assert.equal(isOverdue({ done: false, deadline: null }, Date.now()), false);
  // Date-only deadline is not overdue during its own day.
  const d = parseDeadline("2026-12-29");
  assert.equal(isOverdue({ done: false, deadline: d }, new Date(2026, 11, 29, 12).getTime()), false);
  assert.equal(isOverdue({ done: false, deadline: d }, new Date(2026, 11, 30, 0, 1).getTime()), true);
});

test("sortTodos: deadline asc, no deadline next, done last", () => {
  const mk = (id, dl, done = false, created = 0) => ({ id, done, created, deadline: dl ? parseDeadline(dl) : null });
  const list = [
    mk("done", "2020-01-01", true), mk("none2", null, false, 2), mk("late", "2026-12-31"),
    mk("none1", null, false, 1), mk("soon", "2026-01-02"),
  ];
  assert.deepEqual(sortTodos(list).map(t => t.id), ["soon", "late", "none1", "none2", "done"]);
});

test("newTodo rejects empty title, ids are unique", () => {
  assert.equal(newTodo("   ", null), null);
  const ids = new Set();
  for (let i = 0; i < 200; i++) ids.add(newTodo("x", { id: "s1", name: "a" }, 1000).id);
  assert.equal(ids.size, 200);
  const t = newTodo("  beli susu ", { id: "s1", name: "proj" });
  assert.equal(t.title, "beli susu");
  assert.equal(t.space, "s1");
  assert.equal(t.spaceName, "proj");
});

test("newTodo is due today at 23:59", () => {
  const now = new Date(2026, 5, 4, 9, 15).getTime();
  const t = newTodo("x", null, now);
  assert.equal(formatDeadline(t.deadline), "2026-06-04 11:59 PM");
  assert.equal(t.deadline.timed, true);
  assert.equal(isOverdue(t, now), false);
  assert.equal(isOverdue(t, new Date(2026, 5, 5, 0, 1).getTime()), true);
});

test("cleanList keeps valid priority only", () => {
  const out = cleanList([{ id: "a", title: "x", priority: "high" }, { id: "b", title: "y", priority: "urgent" }, { id: "c", title: "z" }]);
  assert.deepEqual(out.map(t => t.priority), ["high", null, null]);
  assert.equal(newTodo("t", null).priority, null);
});

test("cleanList drops junk", () => {
  assert.deepEqual(cleanList(null), []);
  const out = cleanList([{ id: "a", title: "x", deadline: { at: "no" } }, 5, { title: "no id" }]);
  assert.equal(out.length, 1);
  assert.equal(out[0].deadline, null);
});
