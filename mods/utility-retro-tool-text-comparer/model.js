// Text Comparer: line diff (Myers), side-by-side rows, word marks inside changed lines, and wrapping
// into fixed-width visual rows. Pure JavaScript, no app calls, so it runs under `node --test`.

export const MAX_LINES = 20000; // per side; more than this is refused (the diff would stall the window)
const MAX_EDITS = 1500;         // past this many edits the rest is shown as one replaced block
const MAX_TOKENS = 400;         // word marks are skipped for longer lines
export const MAX_CHARS = 2_000_000; // per side; more is refused like MAX_LINES
const MARK_BUDGET = 400_000;    // characters of changed lines that get word marks; later pairs show whole-line color only

export const splitLines = text => (text === "" ? [] : text.replace(/\r\n?/g, "\n").split("\n"));
export const untab = text => (text.includes("\t") ? text.replace(/[^\t\n]*\t/g, s => s.slice(0, -1).padEnd(s.length - 1 + 4 - ((s.length - 1) % 4))) : text);

// Edit script between two arrays: [{ op: "same" | "del" | "add", a?, b? }] (indexes into a and b).
export function diffArrays(a, b) {
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const head = [], tail = [];
  for (let i = 0; i < start; i++) head.push({ op: "same", a: i, b: i });
  for (let i = endA, j = endB; i < a.length; i++, j++) tail.push({ op: "same", a: i, b: j });
  const middle = myers(a, b, start, endA, start, endB);
  return head.concat(middle, tail);
}

function myers(a, b, a0, a1, b0, b1) {
  const n = a1 - a0, m = b1 - b0;
  if (!n && !m) return [];
  const replaced = () => {
    const out = [];
    for (let i = a0; i < a1; i++) out.push({ op: "del", a: i });
    for (let j = b0; j < b1; j++) out.push({ op: "add", b: j });
    return out;
  };
  if (!n || !m) return replaced();
  const max = Math.min(n + m, MAX_EDITS), off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2)); // k from -d-1 to d+1, before step d
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[a0 + x] === b[b0 + y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { found = d; break; }
    }
  }
  if (found < 0) return replaced();
  const ops = [];
  let x = n, y = m;
  for (let d = found; d >= 0; d--) {
    const saved = trace[d], at = k => saved[k + d + 1];
    const k = x - y;
    const prevK = (k === -d || (k !== d && at(k - 1) < at(k + 1))) ? k + 1 : k - 1;
    const prevX = d === 0 ? 0 : at(prevK), prevY = prevX - prevK;
    while (x > prevX && y > prevY) { ops.push({ op: "same", a: a0 + x - 1, b: b0 + y - 1 }); x--; y--; }
    if (d > 0) {
      if (x === prevX) ops.push({ op: "add", b: b0 + y - 1 });
      else ops.push({ op: "del", a: a0 + x - 1 });
      x = prevX; y = prevY;
    }
  }
  return ops.reverse();
}

const tokens = text => text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];

// Which parts of `text` are not in `other`: [[start, end]] in UTF-16 offsets, [] when equal,
// or null when the two have too little in common (then the whole line is the change).
export function wordMarks(text, other) {
  if (text === other) return [];
  const a = tokens(text), b = tokens(other);
  if (!a.length || !b.length || a.length > MAX_TOKENS || b.length > MAX_TOKENS) return null;
  const ops = diffArrays(a, b);
  const out = [];
  let at = 0, kept = 0, total = 0;
  for (const o of ops) {
    if (o.op === "add") continue;
    const tok = a[o.a], blank = !tok.trim();
    if (o.op === "same") { if (!blank) { kept += tok.length; total += tok.length; } }
    else {
      if (!blank) total += tok.length;
      const last = out[out.length - 1];
      if (last && last[1] === at) last[1] = at + tok.length; else out.push([at, at + tok.length]);
    }
    at += tok.length;
  }
  if (total && kept / total < 0.3) return null;
  return out;
}

// Side-by-side rows. Each: { left, right } where a side is { n, text, kind, marks } or null (no line there).
// kind: "same" | "del" | "add". A removed line followed by an added one is shown on one row (a change).
export function compare(original, modified) {
  const a = splitLines(original).map(untab), b = splitLines(modified).map(untab);
  if (a.length > MAX_LINES || b.length > MAX_LINES || original.length > MAX_CHARS || modified.length > MAX_CHARS)
    return { tooLong: true, rows: [], stats: { added: 0, removed: 0, changed: 0 } };
  let budget = MARK_BUDGET;
  const ops = diffArrays(a, b);
  const rows = [];
  const stats = { added: 0, removed: 0, changed: 0 };
  let dels = [], adds = [];
  const flush = () => {
    const pairs = Math.min(dels.length, adds.length);
    for (let i = 0; i < pairs; i++) {
      const l = a[dels[i]], r = b[adds[i]];
      const cost = l.length + r.length, marked = budget >= cost;
      if (marked) budget -= cost;
      const lm = marked ? wordMarks(l, r) : null, rm = lm ? wordMarks(r, l) : null;
      rows.push({ left: { n: dels[i] + 1, text: l, kind: "del", marks: lm && rm ? lm : null },
        right: { n: adds[i] + 1, text: r, kind: "add", marks: lm && rm ? rm : null } });
      stats.changed++;
    }
    for (let i = pairs; i < dels.length; i++) { rows.push({ left: { n: dels[i] + 1, text: a[dels[i]], kind: "del", marks: null }, right: null }); stats.removed++; }
    for (let i = pairs; i < adds.length; i++) { rows.push({ left: null, right: { n: adds[i] + 1, text: b[adds[i]], kind: "add", marks: null } }); stats.added++; }
    dels = []; adds = [];
  };
  for (const o of ops) {
    if (o.op === "del") dels.push(o.a);
    else if (o.op === "add") adds.push(o.b);
    else {
      flush();
      rows.push({ left: { n: o.a + 1, text: a[o.a], kind: "same", marks: null }, right: { n: o.b + 1, text: b[o.b], kind: "same", marks: null } });
    }
  }
  flush();
  return { tooLong: false, rows, stats };
}

// Cuts a side into pieces of at most `columns` characters: [{ text, marks }] with marks clipped to the piece.
function pieces(side, columns) {
  if (!side) return [];
  const t = side.text;
  if (!t.length) return [{ text: "", marks: side.marks }];
  const out = [];
  for (let s = 0; s < t.length; s += columns) {
    const e = Math.min(t.length, s + columns);
    const marks = side.marks?.filter(([ms, me]) => me > s && ms < e).map(([ms, me]) => [Math.max(ms, s) - s, Math.min(me, e) - s]) ?? null;
    out.push({ text: t.slice(s, e), marks });
  }
  return out;
}

// Visual rows of one height: a long line takes several, and both sides of a row take the same number.
// Each: { left, right, first } where a side is { n, text, kind, marks, whole } (n only on its first part),
// { kind, text: "" } when this side's line is shorter, or null when the side has no line.
export function wrapRows(rows, columns) {
  const cols = Math.max(8, columns | 0);
  const out = [];
  rows.forEach((row, index) => {
    const lp = pieces(row.left, cols), rp = pieces(row.right, cols);
    const count = Math.max(1, lp.length, rp.length);
    for (let p = 0; p < count; p++) {
      const side = (s, ps) => !s ? null : p < ps.length
        ? { n: p === 0 ? s.n : null, text: ps[p].text, kind: s.kind, marks: ps[p].marks, whole: !s.marks && s.kind !== "same" }
        : { n: null, text: "", kind: s.kind, marks: [], whole: false };
      out.push({ index, first: p === 0, left: side(row.left, lp), right: side(row.right, rp) });
    }
  });
  return out;
}
