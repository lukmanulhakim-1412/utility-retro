// RSS 2.0 / RDF / Atom to a list of items (pure). The feeds are well-formed enough for tag-level regexes;
// a full XML parser would cost more than it buys in QuickJS.
import { decodeEntities, unCdata, plain, clip, isWebUrl, resolveUrl, hash } from "./text.js";

export const MAX_ITEMS = 40;
export const SUMMARY_MAX = 500;
export const FULL_HTML_MAX = 150_000;

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Compiled once per tag name and flag set (a handful of names), not once per item.
const compiled = new Map();
const re = (key, make) => compiled.get(key) ?? (compiled.set(key, make()), compiled.get(key));
const pairRe = (tag, flags) => re(`p${flags}${tag}`, () => new RegExp(`<${esc(tag)}(?:\\s[^>]*)?>([\\s\\S]*?)</${esc(tag)}>`, flags));
const openRe = tag => re(`o${tag}`, () => new RegExp(`<${esc(tag)}(\\s[^>]*)?/?>`, "gi"));

/** The inner text of the first <tag>…</tag> in `xml` (or ""). Matches the exact name, so "title" skips "media:title". */
function child(xml, tag) {
  const m = pairRe(tag, "i").exec(xml);
  return m ? m[1] : "";
}

/** Every inner text of <tag>…</tag>. */
function children(xml, tag) {
  return [...xml.matchAll(pairRe(tag, "gi"))].map(m => m[1]);
}

/** The opening tags <tag …> (or self-closing), as attribute maps. */
function tags(xml, tag) {
  return [...xml.matchAll(openRe(tag))].map(m => attrs(m[1] ?? ""));
}

function attrs(s) {
  const out = {};
  for (const m of s.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>/]+))/g)) {
    out[m[1].toLowerCase()] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? "");
  }
  return out;
}

/** Element content as HTML: CDATA unwrapped, and entity-escaped HTML ("&lt;p&gt;") unescaped once. */
function html(raw) {
  let s = unCdata(raw).trim();
  if (/&lt;\/?[a-z!]/i.test(s) && !/<[a-z]/i.test(s)) s = decodeEntities(s);
  return s;
}

const text = raw => plain(html(raw));

// A summary needs ~500 characters, so long HTML (dev.to puts whole posts in the feed) is cut before it is
// stripped: a partial tag at the cut and an unclosed script/style after it are dropped.
const SUMMARY_SOURCE_MAX = 8000;
const summaryOf = s => plain(s.length <= SUMMARY_SOURCE_MAX ? s
  : s.slice(0, SUMMARY_SOURCE_MAX).replace(/<(script|style|noscript)\b(?![\s\S]*<\/\1>)[\s\S]*$/i, "").replace(/<[^>]*$/, ""));

const TZ = { GMT: 0, UT: 0, UTC: 0, Z: 0, WIB: 420, WITA: 480, WIT: 540, EST: -300, EDT: -240, CST: -360, CDT: -300, MST: -420, MDT: -360, PST: -480, PDT: -420, BST: 60, CET: 60, CEST: 120 };
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11, mei: 4, agu: 7, okt: 9, des: 11 };

const offsetMinutes = z => {
  if (!z) return 0;
  if (/^[+-]\d{2}:?\d{2}$/.test(z)) {
    const sign = z[0] === "-" ? -1 : 1, d = z.replace(":", "");
    return sign * (Number(d.slice(1, 3)) * 60 + Number(d.slice(3, 5)));
  }
  return TZ[z.toUpperCase()] ?? 0;
};

/** RFC 822 ("Wed, 30 Dec 2026 10:18:19 +0700") or ISO 8601 to epoch ms; 0 when unreadable. */
export function parseDate(s) {
  s = (s ?? "").trim();
  if (!s) return 0;
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?/i.exec(s);
  if (m) {
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
    return t - offsetMinutes(m[7]) * 60_000;
  }
  m = /(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*([+-]\d{4}|[a-z]{1,5})?/i.exec(s);
  if (m) {
    const month = MONTHS[m[2].toLowerCase()];
    if (month === undefined) return 0;
    let year = +m[3];
    if (year < 100) year += 2000;
    const t = Date.UTC(year, month, +m[1], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
    return t - offsetMinutes(m[7]) * 60_000;
  }
  return 0;
}

function imageOf(block, desc) {
  for (const a of tags(block, "media:thumbnail")) if (isWebUrl(a.url)) return a.url;
  for (const a of tags(block, "media:content")) if (isWebUrl(a.url) && (a.medium === "image" || /^image\//.test(a.type ?? "") || !a.medium)) return a.url;
  for (const a of tags(block, "enclosure")) if (isWebUrl(a.url) && /^image\//.test(a.type ?? "")) return a.url;
  const m = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(desc);
  return m && isWebUrl(decodeEntities(m[1])) ? decodeEntities(m[1]) : "";
}

function authorOf(block, atom) {
  if (atom) return plain(child(child(block, "author"), "name"));
  const creator = text(child(block, "dc:creator"));
  if (creator) return creator;
  const a = text(child(block, "author"));
  const paren = /\(([^)]+)\)/.exec(a);
  return paren ? paren[1].trim() : (a.includes("@") ? "" : a);
}

function categoriesOf(block, atom) {
  const out = atom ? tags(block, "category").map(a => a.label || a.term || "") : children(block, "category").map(text);
  return [...new Set(out.map(s => s.trim()).filter(Boolean))].slice(0, 6);
}

function linkOf(block, atom, base) {
  if (atom) {
    const links = tags(block, "link");
    const pick = links.find(l => (!l.rel || l.rel === "alternate") && (!l.type || l.type === "text/html")) ?? links.find(l => !l.rel || l.rel === "alternate") ?? links[0];
    return pick?.href ? resolveUrl(pick.href, base) : "";
  }
  const direct = text(child(block, "link"));
  if (isWebUrl(direct)) return direct;
  const guid = /<guid\b([^>]*)>([\s\S]*?)<\/guid>/i.exec(block);
  if (guid && !/isPermaLink\s*=\s*["']false["']/i.test(guid[1])) {
    const g = text(guid[2]);
    if (isWebUrl(g)) return g;
  }
  return resolveUrl(direct, base);
}

// Hacker News items: the description is links and counts, so say the counts instead.
function hnSummary(desc) {
  const points = /Points:\s*(\d+)/i.exec(desc)?.[1];
  const comments = /#\s*Comments:\s*(\d+)/i.exec(desc)?.[1];
  const body = plain(desc.split(/<hr\s*\/?>/i)[0].replace(/<p>\s*(Article URL|Comments URL|Points|#\s*Comments):[\s\S]*?<\/p>/gi, ""));
  const counts = [points && `${points} points`, comments && `${comments} comments`].filter(Boolean).join(" · ");
  return [counts, body].filter(Boolean).join(" — ");
}

/** Parses feed XML. Throws "Not an RSS/Atom feed" for anything else. `source` decides the kind and the base URL. */
export function parseFeed(xml, source = {}, max = MAX_ITEMS) {
  if (typeof xml !== "string") throw new Error("Not an RSS/Atom feed");
  const head = xml.slice(0, 4000);
  const atom = /<feed\b[^>]*xmlns\s*=\s*["']http:\/\/www\.w3\.org\/2005\/Atom/i.test(head) || (/<feed\b/i.test(head) && !/<rss\b|<rdf:RDF\b/i.test(head));
  const rss = /<rss\b|<rdf:RDF\b|<channel\b/i.test(head);
  if (!atom && !rss) throw new Error("Not an RSS/Atom feed");
  const body = xml.replace(/<!--[\s\S]*?-->/g, "");
  // The feed's own title is the first <title> before the first item (no split of the whole feed).
  const first = body.search(atom ? /<entry\b/i : /<item\b/i);
  const title = text(child(first < 0 ? body : body.slice(0, first), "title"));
  const base = source.url ?? "";
  const blocks = children(body, atom ? "entry" : "item");
  const items = [];
  const seen = new Set();
  for (const block of blocks) {
    if (items.length >= max) break;
    const link = linkOf(block, atom, base);
    const itemTitle = text(child(block, "title"));
    if (!itemTitle || !isWebUrl(link) || seen.has(link)) continue;
    seen.add(link);
    const descRaw = html(atom ? child(block, "summary") : child(block, "description"));
    const contentRaw = html(atom ? child(block, "content") : child(block, "content:encoded"));
    let summary = source.kind === "hn" ? hnSummary(descRaw) : summaryOf(descRaw || contentRaw);
    if (summary === itemTitle) summary = "";
    const item = {
      id: hash(text(child(block, atom ? "id" : "guid")) || link),
      title: clip(itemTitle, 300),
      link,
      date: parseDate(text(child(block, atom ? "published" : "pubDate")) || text(child(block, atom ? "updated" : "dc:date")) || text(child(block, "updated"))),
      summary: clip(summary, SUMMARY_MAX),
      author: clip(authorOf(block, atom), 80),
      tags: categoriesOf(block, atom),
      image: imageOf(block, descRaw || contentRaw),
    };
    const comments = text(child(block, "comments"));
    if (isWebUrl(comments) && comments !== link) item.comments = comments;
    if (source.full) {
      const full = contentRaw.length > descRaw.length ? contentRaw : descRaw;
      if (full && full.length <= FULL_HTML_MAX) item.html = full;
    }
    items.push(item);
  }
  if (!items.length && !blocks.length && !/<(item|entry)\b/i.test(body)) {
    // A feed with no items is still a feed; only refuse what has neither the root nor items.
    if (!title) throw new Error("Not an RSS/Atom feed");
  }
  return { title, items };
}
