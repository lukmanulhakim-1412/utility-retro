// Notes: pure helpers (no herdr imports) so they can be tested with `node --test`.
// A note is a Markdown file in ~/herdr-utility-retro/notes named "YYYY-MM-DD Title.md" (the date it was made).
// mods/utility-retro-note-window/model.js is an identical copy: keep the two in sync.
// lines, wordAt, wrap, link and list are adapted from Herdr Power Tools' file-editor
// (mods/file-editor/edit.js, Copyright 2026 Stefano Ginella, Apache-2.0).

const pad = n => String(n).padStart(2, "0");
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// ---------------------------------------------------------------- names

export const dayOf = (date = new Date()) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

// A title that is safe as a file name: no path separators, colons or control characters, no
// leading dots, single spaces, at most 80 characters. An empty one is "Untitled".
export function cleanTitle(title) {
  let s = String(title ?? "").replace(/[\u0000-\u001f\u007f/:\\]/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/^\.+/, "").trim();
  if (s.length > 80) s = s.slice(0, 80).trim();
  return s || "Untitled";
}

export const fileName = (title, date = new Date()) => `${typeof date === "string" ? date : dayOf(date)} ${cleanTitle(title)}.md`;

// "2026-12-29 Idea.md" -> "2026-12-29", or null.
export function datePrefix(file) {
  return /^(\d{4}-\d{2}-\d{2}) /.exec(String(file ?? ""))?.[1] ?? null;
}

// "2026-12-29 Idea.md" -> "Idea"; a file without the date keeps its whole name.
export function titleOf(file) {
  const base = String(file ?? "").replace(/\.md$/i, "");
  return datePrefix(base + ".md") ? base.slice(11) : base;
}

// The name, or "<title> 2.md", "<title> 3.md", ... when it is taken. `taken` holds names (any case).
export function uniqueName(name, taken) {
  const lower = new Set([...taken].map(n => n.toLowerCase()));
  if (!lower.has(name.toLowerCase())) return name;
  const base = name.replace(/\.md$/i, "");
  for (let i = 2; ; i++) {
    const next = `${base} ${i}.md`;
    if (!lower.has(next.toLowerCase())) return next;
  }
}

export const baseName = path => String(path).split("/").pop();
export const dirName = path => String(path).split("/").slice(0, -1).join("/");

// Output of `stat -f '%B\t%m\t%N'` (birth and change time in seconds, path), one file per line.
export function parseStat(output) {
  const notes = [];
  for (const line of String(output ?? "").split("\n")) {
    const m = /^(\d+)\t(\d+)\t(.+\.md)$/i.exec(line.trim());
    if (!m) continue;
    const birth = Number(m[1]) * 1000, edited = Number(m[2]) * 1000, path = m[3], file = baseName(path);
    if (file.startsWith(".")) continue;
    notes.push({ path, file, title: titleOf(file), created: birth > 0 ? birth : edited, edited });
  }
  return notes;
}

export const sortNotes = notes => [...notes].sort((a, b) => b.edited - a.edited || a.title.localeCompare(b.title));

// Case-insensitive search of the title and the text; every word must be there.
export function matches(note, text, query) {
  const words = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${note.title}\n${text ?? ""}`.toLowerCase();
  return words.every(w => hay.includes(w));
}

// The first line with words in it, without Markdown marks, for the list.
export function snippet(text, max = 80) {
  for (const raw of String(text ?? "").split("\n")) {
    let s = raw.replace(/^\s*(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+|```\w*)/, "");
    s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
    s = s.replace(/(\*\*|__|~~|`|\*|_)/g, "").replace(/\s+/g, " ").trim();
    if (s) return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
  }
  return "";
}

// "29 Dec 2026, 17:55"
export function formatWhen(ms) {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// "just now", "5m ago", "3h ago", "yesterday", "26 Dec", "26 Dec 2025"
export function relative(ms, now = Date.now()) {
  const diff = now - ms;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  const d = new Date(ms), today = new Date(now);
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  if (ms >= startToday) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (ms >= startToday - 86_400_000) return "yesterday";
  return d.getFullYear() === today.getFullYear() ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

// ---------------------------------------------------------------- formatting
// Each returns { range, insert, select }: replace `range` with `insert`, then select `select`.
// Offsets are UTF-16, like EditorState's.

const WORD = /[\p{L}\p{N}_]/u;

export function lines(text, sel) {
  const start = text.lastIndexOf("\n", sel.start - 1) + 1;
  const last = sel.end > sel.start && text[sel.end - 1] === "\n" ? sel.end - 1 : sel.end;
  let end = text.indexOf("\n", last);
  if (end < 0) end = text.length;
  return { start, end };
}

export function wordAt(text, at) {
  let start = at, end = at;
  while (start > 0 && WORD.test(text[start - 1])) start--;
  while (end < text.length && WORD.test(text[end])) end++;
  return end > start ? { start, end } : null;
}

// Puts `mark` around the selection (or the word at the cursor), or takes it off when it is there.
export function wrap(text, sel, mark) {
  const n = mark.length;
  let { start, end } = sel;
  const around = (s, e) => s >= n && text.slice(s - n, s) === mark && text.slice(e, e + n) === mark;
  if (start === end) {
    if (around(start, end)) return { range: { start: start - n, end: end + n }, insert: "", select: { start: start - n, end: start - n } };
    const word = wordAt(text, start);
    if (!word) return { range: sel, insert: mark + mark, select: { start: start + n, end: start + n } };
    ({ start, end } = word);
  }
  const inner = text.slice(start, end);
  if (around(start, end)) return { range: { start: start - n, end: end + n }, insert: inner, select: { start: start - n, end: end - n } };
  if (inner.length >= 2 * n && inner.startsWith(mark) && inner.endsWith(mark)) {
    return { range: { start, end }, insert: inner.slice(n, -n), select: { start, end: end - 2 * n } };
  }
  return { range: { start, end }, insert: mark + inner + mark, select: { start: start + n, end: end + n } };
}

// A link from the selection: an address becomes the target, anything else the text with "url" selected.
export function link(text, sel) {
  let { start, end } = sel;
  if (start === end) ({ start, end } = wordAt(text, start) ?? sel);
  const inner = text.slice(start, end);
  if (/^(https?:\/\/|www\.)\S+$/.test(inner)) return { range: { start, end }, insert: `[](${inner})`, select: { start: start + 1, end: start + 1 } };
  const at = start + inner.length + 3;
  return { range: { start, end }, insert: `[${inner}](url)`, select: { start: at, end: at + 3 } };
}

const ITEM = /^([ \t]*)(?:([-*+]|\d+[.)])[ \t]+(?:(\[[ xX]\])[ \t]+)?)?(.*)$/;

// Makes the selected lines a "bullet", "number" or "task" list, or plain text when they are one.
export function list(text, sel, kind) {
  const span = lines(text, sel), rows = text.slice(span.start, span.end).split("\n");
  const parsed = rows.map(row => {
    const m = ITEM.exec(row);
    return { indent: m[1], marker: m[2] ?? null, box: m[3] ?? null, rest: m[4], blank: !m[2] && !m[4].trim() };
  });
  const used = parsed.filter(p => !p.blank), on = used.length ? used : parsed;
  const is = p => (kind === "task" ? Boolean(p.box) : kind === "number" ? /^\d/.test(p.marker ?? "") && !p.box : /^[-*+]$/.test(p.marker ?? "") && !p.box);
  const all = on.every(is), ticked = on.every(p => p.box && p.box !== "[ ]");
  let count = 0;
  const out = parsed.map(p => {
    if (!on.includes(p)) return p.indent + p.rest;
    let lead = "";
    if (kind === "task") lead = all ? `${p.marker} ${ticked ? "[ ]" : "[x]"} ` : `${/^[-*+]$/.test(p.marker ?? "") ? p.marker : "-"} [ ] `;
    else if (!all) lead = kind === "number" ? `${++count}. ` : "- ";
    return p.indent + lead + p.rest;
  }).join("\n");
  return { range: span, insert: out, select: afterLines(sel, span, rows.length, out) };
}

// Where the selection goes after its lines were rewritten: the cursor shifts with the line,
// several lines stay selected.
function afterLines(sel, span, count, out) {
  const grew = out.length - (span.end - span.start);
  if (count > 1) return { start: span.start, end: span.start + out.length };
  const lim = v => Math.min(span.start + out.length, Math.max(span.start, v + grew));
  return { start: lim(sel.start), end: lim(sel.end) };
}

// Prefix every selected line with `lead` (or take it off when all have it). `strip` matches any
// prefix of the same family that is replaced (another heading level).
function prefixLines(text, sel, lead, strip) {
  const span = lines(text, sel), rows = text.slice(span.start, span.end).split("\n");
  const has = r => r.startsWith(lead);
  const all = rows.filter(r => r.trim()).every(has) && rows.some(r => r.trim());
  const out = rows.map(r => {
    if (!r.trim() && rows.length > 1) return r;
    if (all) return r.slice(lead.length);
    return lead + r.replace(strip, "");
  }).join("\n");
  return { range: span, insert: out, select: afterLines(sel, span, rows.length, out) };
}

export const heading = (text, sel, level) => prefixLines(text, sel, "#".repeat(level) + " ", /^#{1,6}\s+/);
export const quote = (text, sel) => prefixLines(text, sel, "> ", /^>\s?/);

// A fenced code block around the selected lines, or an empty one with the cursor inside.
export function codeBlock(text, sel) {
  const span = lines(text, sel), inner = text.slice(span.start, span.end);
  const fenced = /^```[^\n]*\n([\s\S]*)\n```$/.exec(inner);
  if (fenced) return { range: span, insert: fenced[1], select: { start: span.start, end: span.start + fenced[1].length } };
  if (!inner.trim()) {
    const insert = "```\n\n```";
    return { range: span, insert, select: { start: span.start + 4, end: span.start + 4 } };
  }
  const insert = "```\n" + inner + "\n```";
  return { range: span, insert, select: { start: span.start + 4, end: span.start + 4 + inner.length } };
}

// The toolbar and key names -> the edit for them.
export function format(action, text, sel) {
  switch (action) {
    case "h1": return heading(text, sel, 1);
    case "h2": return heading(text, sel, 2);
    case "bold": return wrap(text, sel, "**");
    case "italic": return wrap(text, sel, "_");
    case "strike": return wrap(text, sel, "~~");
    case "code": return wrap(text, sel, "`");
    case "codeblock": return codeBlock(text, sel);
    case "link": return link(text, sel);
    case "bullets": return list(text, sel, "bullet");
    case "numbers": return list(text, sel, "number");
    case "tasks": return list(text, sel, "task");
    case "quote": return quote(text, sel);
    default: return null;
  }
}

// Enter was pressed in a list: `before` is the text it was pressed in, `text` what it left, with
// the cursor at `cursor`. Returns the edit that goes on with the list (the next number, an empty
// box), or ends it when the item was empty; null when the line was not a list item.
// Adapted from Herdr Power Tools' file-editor edit.js (Apache-2.0).
export function continued(before, text, cursor) {
  const typed = text.length - before.length;
  if (typed < 1 || cursor < typed) return null;
  const at = cursor - typed;
  const broke = /^(\r?\n)([ \t]*)$/.exec(text.slice(at, cursor));
  if (!broke || text.slice(cursor) !== before.slice(at)) return null;
  const start = text.lastIndexOf("\n", at - 1) + 1;
  const m = /^([ \t]*)([-*+]|\d+[.)]|>)( \[[ xX]\])?(?: (.*)|)$/.exec(text.slice(start, at));
  if (!m) return null;
  const [, indent, marker, box, rest = ""] = m;
  const after = text[cursor];
  if (!rest.trim() && (after === undefined || after === "\n" || after === "\r")) {
    return { range: { start, end: cursor }, insert: "", select: { start, end: start } };
  }
  const number = /^(\d+)([.)])$/.exec(marker);
  const from = at + broke[1].length;
  const item = (label, rest) => `${indent}${label}${box ? " [ ]" : ""} ${rest}`;
  const done = (label, end, tail) => {
    const lead = item(label, "");
    return { range: { start: from, end }, insert: lead + tail, select: { start: from + lead.length, end: from + lead.length } };
  };
  if (!number) return done(marker, cursor, "");
  // A numbered list counts on: the items under the new one each get the next number.
  const n = Number(number[1]), sibling = /^(\d+)([.)])( .*|)$/;
  const lineEnd = i => { const e = text.indexOf("\n", i); return e < 0 ? text.length : e; };
  const body = i => { const row = text.slice(i, lineEnd(i)); return row.endsWith("\r") ? row.slice(0, -1) : row; };
  const own = row => row.startsWith(indent) ? row.slice(indent.length) : null;
  const first = lineEnd(cursor);
  let out = "", kept = "", upTo = first, count = n + 1, same = false;
  for (let i = first + 1, seen = 0; i <= text.length; i = lineEnd(i) + 1) {
    const row = body(i), rest = own(row), m = rest === null ? null : sibling.exec(rest);
    if (m) {
      if (!seen++ && Number(m[1]) === n) { same = true; break; }
      kept += `\n${indent}${++count}${m[2]}${m[3]}${text[lineEnd(i) - 1] === "\r" ? "\r" : ""}`;
      out += kept; kept = ""; upTo = lineEnd(i);
    } else if (!row.trim() || (rest !== null && /^[ \t]/.test(rest))) kept += "\n" + text.slice(i, lineEnd(i));
    else break;
  }
  return done(`${same ? n : n + 1}${number[2]}`, upTo, text.slice(cursor, first) + out);
}

// Applies an edit to plain text (tests and the window's fallback).
export const apply = (text, e) => text.slice(0, e.range.start) + e.insert + text.slice(e.range.end);
