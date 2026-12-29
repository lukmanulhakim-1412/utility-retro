// Text Analyzer & Utilities: the pure text functions (no Herdr imports, so node can test them).
// Case changes work line by line, so the line count never changes. Lines are split on "\n";
// the dialog keeps "\r\n" out of the editor and adds it back on Copy and Save when CRLF is chosen.

/** Splits one line into words: at spaces, punctuation and _-., and inside camelCase / PascalCase
 *  ("XMLHttpRequest" -> XML, Http, Request). Letters and digits of any script count as word characters. */
export function words(line) {
  return line
    .replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

const cap = w => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w;
const perLine = (text, fn) => text.split("\n").map(fn).join("\n");
// The pattern restarts at each word ("aLtErNaTiNg cAsE"); only letters count inside a word.
const alternate = (text, upperFirst) => {
  let i = 0;
  return [...text].map(ch => {
    if (/\s/.test(ch)) { i = 0; return ch; }
    if (ch.toLowerCase() === ch.toUpperCase()) return ch;
    const up = (i++ % 2 === 0) === upperFirst;
    return up ? ch.toUpperCase() : ch.toLowerCase();
  }).join("");
};
const joined = (text, sep, fn) => perLine(text, line => {
  const lead = line.match(/^\s*/)[0];
  const ws = words(line);
  return ws.length ? lead + ws.map(fn).join(sep) : line;
});

export const CASES = [
  { id: "lower", label: "lower case", run: t => t.toLowerCase() },
  { id: "upper", label: "UPPER CASE", run: t => t.toUpperCase() },
  { id: "sentence", label: "Sentence case",
    run: t => t.toLowerCase().replace(/(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu, (_m, pre, ch) => pre + ch.toUpperCase()) },
  { id: "title", label: "Title Case", run: t => t.replace(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu, cap) },
  { id: "camel", label: "camelCase", run: t => joined(t, "", (w, i) => i ? cap(w) : w.toLowerCase()) },
  { id: "pascal", label: "PascalCase", run: t => joined(t, "", cap) },
  { id: "snake", label: "snake_case", run: t => joined(t, "_", w => w.toLowerCase()) },
  { id: "constant", label: "CONSTANT_CASE", run: t => joined(t, "_", w => w.toUpperCase()) },
  { id: "kebab", label: "kebab-case", run: t => joined(t, "-", w => w.toLowerCase()) },
  { id: "cobol", label: "COBOL-CASE", run: t => joined(t, "-", w => w.toUpperCase()) },
  { id: "train", label: "Train-Case", run: t => joined(t, "-", cap) },
  { id: "alternating", label: "aLtErNaTiNg cAsE", run: t => perLine(t, l => alternate(l, false)) },
  { id: "inverse", label: "InVeRsE CaSe", run: t => perLine(t, l => alternate(l, true)) },
  { id: "random", label: "raNdoM cASe",
    run: (t, rand = Math.random) => [...t].map(ch => rand() < 0.5 ? ch.toLowerCase() : ch.toUpperCase()).join("") },
];

// Natural order, case-insensitive ("item9" before "item10"). Herdr's QuickJS may have no Intl, so this is by hand.
export function naturalCompare(a, b) {
  const re = /(\d+|\D+)/g, x = a.toLowerCase().match(re) ?? [], y = b.toLowerCase().match(re) ?? [];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const p = x[i], q = y[i];
    if (p === q) continue;
    const dp = /^\d/.test(p), dq = /^\d/.test(q);
    if (dp && dq) {
      const u = p.replace(/^0+/, ""), v = q.replace(/^0+/, "");
      if (u.length !== v.length) return u.length - v.length;
      if (u !== v) return u < v ? -1 : 1;
      continue;
    }
    return p < q ? -1 : 1;
  }
  return x.length - y.length;
}
const compareText = (a, b) => naturalCompare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
const lastWord = line => { const ws = line.trim().split(/\s+/); return ws[ws.length - 1] ?? ""; };
const lines = (text, fn) => fn(text.split("\n")).join("\n");

export function shuffle(list, rand = Math.random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export const SORTS = [
  { id: "alpha", label: "Alphabetize", run: t => lines(t, l => l.slice().sort(compareText)) },
  { id: "alpha-rev", label: "Reverse alphabetize", run: t => lines(t, l => l.slice().sort((a, b) => compareText(b, a))) },
  { id: "last", label: "Alphabetize by last word",
    run: t => lines(t, l => l.slice().sort((a, b) => compareText(lastWord(a), lastWord(b)) || compareText(a, b))) },
  { id: "last-rev", label: "Reverse alphabetize by last word",
    run: t => lines(t, l => l.slice().sort((a, b) => compareText(lastWord(b), lastWord(a)) || compareText(b, a))) },
  { id: "reverse", label: "Reverse", run: t => lines(t, l => l.slice().reverse()) },
  { id: "random", label: "Randomize", run: (t, rand) => lines(t, l => shuffle(l, rand)) },
];

/** UTF-8 byte length without TextEncoder (QuickJS has none). */
export function utf8Bytes(text) {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/** Counts for the header. `eol` decides whether line breaks count as 1 or 2 characters/bytes. */
export function analyze(text, eol = "lf") {
  const breaks = (text.match(/\n/g) ?? []).length, extra = eol === "crlf" ? breaks : 0;
  return {
    characters: [...text].length + extra,
    words: (text.match(/[\p{L}\p{N}]+(?:['’_-][\p{L}\p{N}]+)*/gu) ?? []).length,
    lines: text === "" ? 0 : breaks + 1,
    sentences: (text.match(/[^.!?\s][^.!?]*(?:[.!?]+|$)/g) ?? []).filter(s => /[\p{L}\p{N}]/u.test(s)).length,
    bytes: utf8Bytes(text) + extra,
  };
}

/** "\r\n" and lone "\r" become "\n"; says whether the text used CRLF. */
export function normalize(text) {
  return { text: text.replace(/\r\n?/g, "\n"), crlf: /\r\n/.test(text) };
}
export const withEol = (text, eol) => eol === "crlf" ? text.replace(/\n/g, "\r\n") : text;
