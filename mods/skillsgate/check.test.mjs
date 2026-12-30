// node --test mods/skillsgate/check.test.mjs
// Fixtures are real SkillSpector 2.14.0 reports (`scan --no-llm --format json`) of two small skills, 31 Dec 2026:
// report-good.json (a plain checklist skill) and report-bad.json (instruction override, curl | sh, credential reads).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { CAUTION, DANGEROUS, SAFE, describeExit, groupReasons, mergeDeep, parseReport } from "./check.js";

const dir = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFileSync(join(dir, "fixtures", name), "utf8");
const edit = (name, fn) => {
  const report = JSON.parse(read(name));
  fn(report);
  return JSON.stringify(report);
};

test("a clean report is SAFE with no reasons", () => {
  const r = parseReport(read("report-good.json"));
  assert.equal(r.verdict, SAFE);
  assert.equal(r.score, 0);
  assert.deepEqual(r.reasons, []);
  assert.equal(r.incomplete, false);
  assert.equal(r.error, null);
  assert.match(r.summary, /No risky patterns/);
});

test("a bad report is DANGEROUS and says why", () => {
  const r = parseReport(read("report-bad.json"));
  assert.equal(r.verdict, DANGEROUS);
  assert.equal(r.score, 100);
  assert.equal(r.counts.HIGH, 6);
  assert.equal(r.counts.MEDIUM, 2);
  assert.match(r.summary, /^Not safe: this skill /);
  assert.match(r.summary, /override or hide instructions/);
  const keys = r.reasons.map((x) => `${x.category}|${x.file}|${x.line}`);
  assert.ok(keys.includes("Prompt Injection|SKILL.md|8"));
  assert.ok(keys.includes("Privilege Escalation|scripts/setup.sh|3"));
  const first = r.reasons[0];
  assert.equal(first.severity, "HIGH");
  assert.ok(first.evidence.length > 0 && first.message.length > 0);
  assert.ok(r.reasons.every((x) => x.source === "static"));
});

test("reasons are sorted by severity and grouped by category", () => {
  const r = parseReport(read("report-bad.json"));
  const order = r.reasons.map((x) => x.severity);
  assert.deepEqual(order, [...order].sort((a, b) => ({ HIGH: 1, MEDIUM: 2 })[a] - ({ HIGH: 1, MEDIUM: 2 })[b]));
  const groups = groupReasons(r.reasons);
  assert.equal(groups.reduce((n, g) => n + g.items.length, 0), r.reasons.length);
  assert.equal(groups[0].items[0].severity, "HIGH");
  assert.equal(new Set(groups.map((g) => g.category)).size, groups.length);
});

test("never SAFE when the analysis is incomplete", () => {
  const r = parseReport(edit("report-good.json", (x) => (x.analysis_completeness.is_complete = false)));
  assert.equal(r.verdict, CAUTION);
  assert.equal(r.incomplete, true);
  assert.match(r.summary, /incomplete/);
});

test("never SAFE for an unknown recommendation; a high score is DANGEROUS", () => {
  const unknown = parseReport(edit("report-good.json", (x) => (x.risk_assessment.recommendation = "MAYBE")));
  assert.equal(unknown.verdict, CAUTION);
  const high = parseReport(
    edit("report-good.json", (x) => {
      x.risk_assessment.recommendation = "MAYBE";
      x.risk_assessment.score = 70;
    }),
  );
  assert.equal(high.verdict, DANGEROUS);
});

test("a CRITICAL finding is DANGEROUS whatever the recommendation says", () => {
  const r = parseReport(
    edit("report-bad.json", (x) => {
      x.risk_assessment.recommendation = "CAUTION";
      x.issues[0].severity = "CRITICAL";
    }),
  );
  assert.equal(r.verdict, DANGEROUS);
});

test("broken input is CAUTION with an error, never SAFE", () => {
  const cases = ["", "{", "null", "[]", "42", '{"execution_successful": false}', '{"risk_assessment":{"recommendation":"SAFE"}}'];
  for (const raw of cases) {
    const r = parseReport(raw);
    assert.equal(r.verdict, CAUTION, raw);
    assert.ok(r.error, raw);
    assert.equal(r.incomplete, true, raw);
    assert.deepEqual(r.reasons, [], raw);
  }
  const truncated = read("report-bad.json").slice(0, 3000);
  assert.ok(parseReport(truncated).error);
});

test("missing fields do not throw", () => {
  const r = parseReport('{"execution_successful": true, "issues": [{}, {"location": null}]}');
  assert.equal(r.verdict, CAUTION); // no recommendation, and no completeness
  assert.equal(r.reasons.length, 1); // the two empty issues are the same reason
  assert.equal(r.reasons[0].category, "Other");
});

test("at most 30 reasons are kept and the rest are counted", () => {
  const raw = edit("report-bad.json", (x) => {
    x.issues = Array.from({ length: 45 }, (_, i) => ({ ...x.issues[0], location: { file: "f.md", start_line: i + 1 } }));
  });
  const r = parseReport(raw);
  assert.equal(r.reasons.length, 30);
  assert.equal(r.hidden, 15);
});

test("long evidence is cut", () => {
  const r = parseReport(edit("report-bad.json", (x) => (x.issues[0].finding = "x".repeat(2000))));
  assert.ok(r.reasons.every((x) => x.evidence.length <= 240));
});

test("a deep result adds its own reasons and the worse verdict", () => {
  const base = parseReport(read("report-good.json"));
  const deep = parseReport(read("report-bad.json"), "deep");
  const merged = mergeDeep(base, deep);
  assert.equal(merged.verdict, DANGEROUS);
  assert.equal(merged.deep, true);
  assert.ok(merged.reasons.length > 0 && merged.reasons.every((x) => x.source === "deep"));
  assert.match(merged.summary, /^Not safe/);
});

test("a deep reason the static scan already found is not added twice", () => {
  const base = parseReport(read("report-bad.json"));
  const merged = mergeDeep(base, parseReport(read("report-bad.json"), "deep"));
  assert.equal(merged.reasons.length, base.reasons.length);
  assert.ok(merged.reasons.every((x) => x.source === "static"));
});

test("a failed deep result keeps the static one and says why", () => {
  const base = parseReport(read("report-good.json"));
  const merged = mergeDeep(base, parseReport("nope", "deep"));
  assert.equal(merged.verdict, SAFE);
  assert.match(merged.deepError, /readable report/);
  assert.equal(merged.deep, false);
});

test("exit codes become messages", () => {
  const ctx = { source: "o/r", skillId: "s" };
  assert.equal(describeExit(126, "", ctx).kind, "missing");
  assert.equal(describeExit(125, "", ctx).kind, "missing-claude");
  assert.match(describeExit(127, "", ctx).message, /git/);
  assert.match(describeExit(2, "fatal: not found\n", ctx).message, /Could not download o\/r: fatal: not found/);
  assert.match(describeExit(5, "", ctx).message, /Could not find "s" in o\/r/);
  assert.match(describeExit(8, "boom\n", { ...ctx, deep: true }).message, /deep check failed: boom/);
});
