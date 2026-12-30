// A forgiving HTML parser for article pages (pure). It builds a plain tree:
//   element { tag, attrs, children, parent }   text { text, parent }
// It isn't a spec parser; it closes what browsers close most often (<p> before a block, <li> before <li>) and
// ignores stray end tags. Script, style and similar raw-text elements are dropped before tokenizing.
import { decodeEntities } from "./text.js";

export const PAGE_MAX = 2_000_000;
const NODE_MAX = 80_000;

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const CLOSES_P = new Set(["address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset", "figcaption", "figure",
  "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "nav", "ol", "p", "pre", "section", "table", "ul"]);
const RAW = /<(?:!--|(script|style|noscript|template|iframe|svg|math|canvas|object|select|textarea|video|audio)(?=[\s>/]|$))/gi;

/**
 * Drops comments and raw-text elements (script, style, svg, ...) in one pass. Starts and ends are found by
 * simple scanning regexes and indexOf, never a lazy match across the element: on script-heavy pages (WIRED
 * is ~1.5 MB, mostly JSON in scripts) this is several times faster than lazy `[\s\S]*?` regexes in QuickJS.
 * An element with no end tag runs to the end of the page, as before.
 */
const ENDS = new Map();
const endOf = tag => ENDS.get(tag) ?? (ENDS.set(tag, new RegExp(`</${tag}`, "gi")), ENDS.get(tag));

function stripRaw(src) {
  const out = [];
  let from = 0;
  RAW.lastIndex = 0;
  for (let m; (m = RAW.exec(src)); ) {
    const start = m.index;
    let end;
    if (!m[1]) {
      const e = src.indexOf("-->", start + 4);
      end = e < 0 ? src.length : e + 3;
    } else {
      const close = endOf(m[1].toLowerCase());
      close.lastIndex = start + m[0].length;
      const e = close.exec(src)?.index ?? -1;
      const gt = e < 0 ? -1 : src.indexOf(">", e);
      end = gt < 0 ? src.length : gt + 1;
    }
    out.push(src.slice(from, start));
    from = end;
    RAW.lastIndex = end;
  }
  out.push(src.slice(from));
  return out.join("");
}
const TOKEN = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>|<!--[\s\S]*?-->|<![^>]*>|<\?[^>]*>/g;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
const KEEP_ATTRS = new Set(["class", "id", "href", "src", "data-src", "data-original", "data-lazy-src", "alt", "role", "hidden", "aria-hidden", "data-component", "itemprop", "type", "srcset"]);

function parseAttrs(s) {
  const out = {};
  if (!s) return out;
  for (const m of s.matchAll(ATTR)) {
    const name = m[1].toLowerCase();
    if (KEEP_ATTRS.has(name)) out[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

/** Parses `html` into a root element. Long pages are cut at PAGE_MAX characters. */
export function parseHtml(html) {
  const src = stripRaw(String(html ?? "").slice(0, PAGE_MAX));
  const root = { tag: "#root", attrs: {}, children: [], parent: null };
  const stack = [root];
  let count = 0;
  let last = 0;
  const top = () => stack[stack.length - 1];
  const text = t => { if (t && count < NODE_MAX) { top().children.push({ text: t, parent: top() }); count++; } };
  const popTo = i => { stack.length = i; };
  for (const m of src.matchAll(TOKEN)) {
    text(src.slice(last, m.index));
    last = m.index + m[0].length;
    if (!m[2]) continue; // comment, doctype, processing instruction
    const tag = m[2].toLowerCase();
    if (m[1]) {
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { popTo(i); break; }
      continue;
    }
    if (count >= NODE_MAX) continue;
    if (CLOSES_P.has(tag) && top().tag === "p") stack.pop();
    if (tag === "li" || tag === "dt" || tag === "dd") {
      for (let i = stack.length - 1; i > 0; i--) {
        const t = stack[i].tag;
        if (t === "ul" || t === "ol" || t === "dl") break;
        if (t === tag) { popTo(i); break; }
      }
    }
    const node = { tag, attrs: parseAttrs(m[3]), children: [], parent: top() };
    top().children.push(node);
    count++;
    if (!VOID.has(tag) && !m[4]) stack.push(node);
  }
  text(src.slice(last));
  return root;
}

/** Calls `fn(element)` for every element under `node`, depth first; returning false skips its children. */
export function walk(node, fn) {
  for (const c of node.children ?? []) {
    if (c.tag === undefined) continue;
    if (fn(c) !== false) walk(c, fn);
  }
}

/** The text under a node, entity-decoded, with whitespace squashed. */
export function textOf(node) {
  const parts = [];
  const go = n => {
    if (n.text !== undefined) parts.push(n.text);
    else for (const c of n.children) go(c);
  };
  go(node);
  return decodeEntities(parts.join(" ")).replace(/[\s\u00a0]+/g, " ").trim();
}

/** The share of a node's text that sits inside links (0..1). */
export function linkDensity(node) {
  const all = textOf(node).length;
  if (!all) return 0;
  let linked = 0;
  walk(node, el => { if (el.tag === "a") { linked += textOf(el).length; return false; } });
  return Math.min(1, linked / all);
}
