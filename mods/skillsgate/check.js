// The "Check skill" report: turns SkillSpector's JSON report (`skillspector scan --format json`) into what the
// dialog shows. Logic only: it imports nothing from Herdr, so `node --test mods/skillsgate/check.test.mjs` covers it.
//
// Verdicts: SAFE, CAUTION, DANGEROUS (SkillSpector's SAFE, CAUTION, DO_NOT_INSTALL). A report that is unreadable,
// failed, or did not cover everything is never SAFE.

export const SAFE = "SAFE";
export const CAUTION = "CAUTION";
export const DANGEROUS = "DANGEROUS";

const RECOMMENDATION = { SAFE, CAUTION, DO_NOT_INSTALL: DANGEROUS };
const SEVERITY_RANK = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, INFO: 4 };
const VERDICT_RANK = { [SAFE]: 0, [CAUTION]: 1, [DANGEROUS]: 2 };
export const MAX_REASONS = 30;
const SNIPPET_MAX = 240;

// What a category means in a sentence, for the summary line. Unknown categories fall back to their name.
const PHRASE = {
  "Prompt Injection": "tries to override or hide instructions from the agent",
  "Data Exfiltration": "may send or collect your data",
  "Privilege Escalation": "reads credentials or asks for more access than it needs",
  "Supply Chain": "downloads or runs code from elsewhere",
  "Excessive Agency": "asks the agent to act without your approval",
  "Tool Misuse": "misuses tools or runs commands in a risky way",
  "Output Handling": "passes unchecked output on to other tools",
  "System Prompt Leakage": "tries to expose the agent's system prompt",
  "Memory Poisoning": "tries to change what the agent remembers",
  "Rogue Agent": "tries to make the agent act on its own",
  "Anti-Refusal": "tries to stop the agent from refusing unsafe requests",
  "Trigger Abuse": "triggers itself in situations it should not",
  "Dangerous Code": "contains dangerous code",
};

const worse = (a, b) => (VERDICT_RANK[a] >= VERDICT_RANK[b] ? a : b);
const sevRank = (s) => SEVERITY_RANK[String(s ?? "").toUpperCase()] ?? 5;
const text = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));

function snippet(value) {
  const s = text(value).replace(/\s+/g, " ").trim();
  return s.length > SNIPPET_MAX ? `${s.slice(0, SNIPPET_MAX - 1)}…` : s;
}

// One report issue as a reason. `source` is "static" or "deep".
function toReason(issue, source) {
  const where = issue?.location ?? issue?.occurrences?.[0] ?? {};
  return {
    category: text(issue?.category) || "Other",
    severity: text(issue?.severity).toUpperCase() || "LOW",
    pattern: text(issue?.pattern),
    message: text(issue?.explanation) || text(issue?.finding),
    evidence: snippet(issue?.finding),
    file: text(where.file),
    line: Number.isInteger(where.start_line) ? where.start_line : null,
    remediation: text(issue?.remediation),
    source,
  };
}

const reasonKey = (r) => `${r.category}\u0001${r.pattern}\u0001${r.file}\u0001${r.line}\u0001${r.evidence}`;

function sortReasons(reasons) {
  return [...reasons].sort(
    (a, b) =>
      sevRank(a.severity) - sevRank(b.severity) ||
      a.category.localeCompare(b.category) ||
      a.file.localeCompare(b.file) ||
      (a.line ?? 0) - (b.line ?? 0),
  );
}

export function countSeverities(reasons) {
  const counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  for (const r of reasons) if (r.severity in counts) counts[r.severity] += 1;
  return counts;
}

// One sentence from the top findings, built from fixed phrases (no model).
export function summarize(verdict, reasons, incomplete) {
  const top = [];
  for (const r of sortReasons(reasons)) {
    if (top.length === 3) break;
    if (!top.includes(r.category)) top.push(r.category);
  }
  const phrases = top.map((c) => PHRASE[c] ?? c.toLowerCase());
  const list = phrases.length > 1 ? `${phrases.slice(0, -1).join(", ")} and ${phrases[phrases.length - 1]}` : phrases[0];
  let line;
  if (verdict === DANGEROUS) line = `Not safe: this skill ${list}.`;
  else if (verdict === CAUTION && list) line = `Review before installing: this skill ${list}.`;
  else if (verdict === CAUTION) line = "Could not confirm this skill is safe.";
  else line = "No risky patterns found by the static scan.";
  if (incomplete) line += " The analysis was incomplete, so this is not a guarantee.";
  return line;
}

const failed = (error) => ({
  verdict: CAUTION,
  score: null,
  counts: countSeverities([]),
  summary: error,
  reasons: [],
  hidden: 0,
  incomplete: true,
  error,
  deep: false,
});

// The report text -> the result shown in the dialog. Never throws.
export function parseReport(raw, source = "static") {
  let report;
  try {
    report = JSON.parse(raw);
  } catch {
    return failed("SkillSpector did not return a readable report");
  }
  if (!report || typeof report !== "object" || Array.isArray(report)) return failed("SkillSpector did not return a readable report");
  if (report.execution_successful !== true) return failed("SkillSpector could not finish the scan");

  const risk = report.risk_assessment ?? {};
  const issues = Array.isArray(report.issues) ? report.issues : [];
  const seen = new Set();
  const all = [];
  for (const issue of issues) {
    const reason = toReason(issue, source);
    const key = reasonKey(reason);
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(reason);
  }
  const sorted = sortReasons(all);
  const score = Number.isFinite(risk.score) ? risk.score : null;

  let verdict = RECOMMENDATION[risk.recommendation];
  if (!verdict) verdict = score !== null && score >= 51 ? DANGEROUS : CAUTION; // an unknown label is never SAFE
  if (sorted.some((r) => r.severity === "CRITICAL")) verdict = DANGEROUS;

  const incomplete = report.analysis_completeness?.is_complete !== true;
  if (incomplete && verdict === SAFE) verdict = CAUTION;

  return {
    verdict,
    score,
    counts: countSeverities(sorted),
    summary: summarize(verdict, sorted, incomplete),
    reasons: sorted.slice(0, MAX_REASONS),
    hidden: Math.max(0, sorted.length - MAX_REASONS),
    incomplete,
    error: null,
    deep: false,
  };
}

// The static result plus a deep (model) result: the worse verdict, and the deep reasons added under their own
// label. A deep result that failed leaves the static result as it was, with `deepError` saying why.
export function mergeDeep(base, deep) {
  if (!base || base.error) return base;
  if (!deep || deep.error) return { ...base, deepError: deep?.error ?? "The deep check returned nothing" };
  const seen = new Set(base.reasons.map(reasonKey));
  const extra = deep.reasons.filter((r) => !seen.has(reasonKey(r))).map((r) => ({ ...r, source: "deep" }));
  const reasons = sortReasons([...base.reasons, ...extra]);
  const verdict = worse(base.verdict, deep.verdict);
  const incomplete = base.incomplete || deep.incomplete;
  return {
    ...base,
    verdict,
    score: Math.max(base.score ?? 0, deep.score ?? 0),
    counts: countSeverities(reasons),
    summary: summarize(verdict, reasons, incomplete),
    reasons: reasons.slice(0, MAX_REASONS),
    hidden: base.hidden + deep.hidden + Math.max(0, reasons.length - MAX_REASONS),
    incomplete,
    deep: true,
    deepError: null,
  };
}

// Reasons grouped by category, the group with the worst finding first.
export function groupReasons(reasons) {
  const groups = new Map();
  for (const r of reasons) {
    if (!groups.has(r.category)) groups.set(r.category, []);
    groups.get(r.category).push(r);
  }
  return [...groups.entries()]
    .map(([category, items]) => ({ category, items: sortReasons(items) }))
    .sort((a, b) => sevRank(a.items[0].severity) - sevRank(b.items[0].severity) || a.category.localeCompare(b.category));
}

export const INSTALL_COMMAND = "pipx install --python python3.13 skillspector";

// What the CHECK script's exit code means (scripts.js). `deep` says which run it was.
export function describeExit(code, stderr, { source, skillId, deep = false } = {}) {
  const why = text(stderr).trim().split("\n").filter(Boolean).pop() ?? "";
  switch (code) {
    case 126:
      return { kind: "missing", message: "SkillSpector is not installed on this computer" };
    case 125:
      return { kind: "missing-claude", message: "The claude command was not found, so the deep check cannot run" };
    case 127:
      return { kind: "error", message: "git is not installed on this computer" };
    case 2:
      return { kind: "error", message: why ? `Could not download ${source}: ${why}` : `Could not download ${source}` };
    case 5:
      return { kind: "error", message: `Could not find "${skillId}" in ${source}` };
    case 64:
      return { kind: "error", message: `Can't check "${skillId}" from ${source}` };
    case -1:
      return { kind: "error", message: why || "The check could not start" };
    default:
      return { kind: "error", message: why ? `The ${deep ? "deep " : ""}check failed: ${why}` : `The ${deep ? "deep " : ""}check failed (exit ${code})` };
  }
}
