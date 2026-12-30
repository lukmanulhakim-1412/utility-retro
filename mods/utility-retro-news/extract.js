// Article page HTML to Markdown (pure). Finds the block of the page that holds the story's paragraphs (the way
// Readability does: paragraphs score their parent and grandparent), drops what's around and inside it that isn't
// the story (links lists, ads, share bars), and writes the rest as Markdown.
// Returns { markdown, words } or null when no story is found (a video page, a page built by scripts).
import { parseHtml, walk, textOf, PAGE_MAX } from "./html.js";
import { decodeEntities, isWebUrl, resolveUrl, squash } from "./text.js";

export const MARKDOWN_MAX = 120_000;

// Containers that are never the story. Substrings for the distinctive words, whole words for short ones.
const JUNK_SUB = /promo|related|recirc|recommend|newsletter|subscribe|advert|adsbygoogle|ads-slot|ad-slot|outbrain|taboola|share|social|cookie|consent|breadcrumb|disclaimer|sisip|lihatjg|paradetail|para_caption|trending|popular|most-read|mostread|signup|sign-up|author-bio|authorbio|caption|byline|comment|sidebar|toolbar|pagination|skip-link|visually-hidden|sr-only|product-embed|productcard/i;
const JUNK_WORD = /(^|[\s_-])(nav|navbar|menu|footer|header|ad|ads|banner|sponsor|sponsored|tags|tag-list|modal|popup|overlay|meta|share|print)([\s_-]|$)/i;
const DROP_TAGS = new Set(["nav", "header", "footer", "aside", "form", "button", "input", "label", "dialog", "menu", "figcaption", "picture-caption"]);
const BLOCKS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "table", "figure", "div", "section", "article", "main", "dl", "dt", "dd", "hr", "img", "picture"]);
const JUNK_TEXT = /^(advertisement|iklan|daftar isi|scroll to continue with content|pilihan redaksi|baca juga\b.*|lihat juga\b.*|simak juga\b.*|next article\b.*|artikel selanjutnya\b.*|\[gambas:[^\]]*\]|\([a-z]{2,5}(\/[a-z]{2,5})*\)|(pewarta|editor|copyright|dilarang keras)\b.*|follow [^:]{1,40}:.*|posts from this (topic|author) will be added.*|follow topics and authors.*|see more stories.*|sign up for.*|power up with unlimited access to wired.*|this article was (originally )?published.*|getty images|image source,?.*|image caption,?.*|media caption,?.*|related topics|more on this story|share|save|copy link|read more|advertisement - scroll to continue|(updated|published) .{1,30} ago)$/i;

// Site rules: where a site keeps its story, and pages that never have one.
const SITES = [
  { host: /(^|\.)bbc\.(co\.uk|com)$/, skip: /\/(videos|av|live|sounds)\//, root: el => el.tag === "article" },
  { host: /(^|\.)cnnindonesia\.com$/, root: el => /\bdetail-text\b/.test(el.attrs.class ?? "") },
  { host: /(^|\.)cnbcindonesia\.com$/, root: el => /\bdetail-text\b/.test(el.attrs.class ?? "") },
  { host: /(^|\.)wired\.com$/, root: el => /\bbody__inner-container\b|\barticle__body\b/.test(el.attrs.class ?? "") || el.attrs["data-component"] === "ArticleBody" },
  { host: /(^|\.)theverge\.com$/, root: el => /duet--article--article-body-component/.test(el.attrs.class ?? "") },
  { host: /(^|\.)dev\.to$/, root: el => el.attrs.id === "article-body" },
  { host: /(^|\.)antaranews\.com$/, root: el => /\bpost-content\b|\barticle-content\b/.test(el.attrs.class ?? "") },
];

const hostName = u => (/^https?:\/\/([^/?#:]+)/i.exec(u ?? "")?.[1] ?? "").toLowerCase();

function isJunk(el) {
  if (DROP_TAGS.has(el.tag)) return true;
  const a = el.attrs;
  if (a.hidden !== undefined || a["aria-hidden"] === "true") return true;
  if (a.role === "navigation" || a.role === "complementary" || a.role === "banner" || a.role === "contentinfo") return true;
  const names = `${a.class ?? ""} ${a.id ?? ""} ${a["data-component"] ?? ""}`;
  if (!names.trim()) return false;
  return JUNK_SUB.test(names) || JUNK_WORD.test(names);
}

/** Text length per node, computed once (pages have tens of thousands of nodes). */
function lengths(root) {
  const len = new Map(), linked = new Map();
  const go = (n, inLink) => {
    if (n.text !== undefined) {
      const l = squash(n.text).length;
      return [l, inLink ? l : 0];
    }
    let total = 0, link = 0;
    const isLink = n.tag === "a";
    for (const c of n.children) {
      const [t, k] = go(c, inLink || isLink);
      total += t; link += k;
    }
    len.set(n, total); linked.set(n, link);
    return [total, link];
  };
  go(root, false);
  return { len: n => len.get(n) ?? 0, density: n => (len.get(n) ? (linked.get(n) ?? 0) / len.get(n) : 0) };
}

// Readability's idea: each paragraph scores its parent fully and its grandparent half.
function bestCandidate(root, m) {
  const score = new Map();
  walk(root, el => {
    if (isJunk(el)) return false;
    if (el.tag !== "p" && el.tag !== "pre" && el.tag !== "blockquote") return true;
    const l = m.len(el);
    if (l < 25 || m.density(el) > 0.5) return false;
    const s = 1 + Math.min(3, Math.floor(l / 100)) + (textOf(el).match(/[,،]/g)?.length ?? 0) * 0.5 + l / 50;
    const p = el.parent, g = p?.parent;
    if (p) score.set(p, (score.get(p) ?? 0) + s);
    if (g) score.set(g, (score.get(g) ?? 0) + s / 2);
    return false;
  });
  let best = null, bestScore = 0;
  for (const [el, s] of score) {
    const adjusted = s * (1 - m.density(el));
    if (adjusted > bestScore && el.tag !== "#root") { best = el; bestScore = adjusted; }
  }
  return best ? { el: best, score: bestScore, all: score } : null;
}

/** The story blocks: the best element, plus siblings that read like more of the story (BBC splits it in many). */
function storyBlocks(cand, m) {
  const { el, score, all } = cand;
  const parent = el.parent;
  if (!parent || parent.tag === "#root") return [el];
  const kids = parent.children.filter(c => c.tag !== undefined);
  const keep = kids.map(k => {
    if (k === el) return true;
    if (isJunk(k)) return false;
    const s = all.get(k) ?? 0;
    if (s >= score * 0.2) return true;
    const l = m.len(k), d = m.density(k);
    if (k.tag === "p" && l > 80 && d < 0.25) return true;
    return false;
  });
  // Headings between kept blocks belong to the story too.
  const first = keep.indexOf(true), last = keep.lastIndexOf(true);
  return kids.filter((k, i) => keep[i] || (i > first && i < last && !isJunk(k) && /^h[2-4]$|^div$|^section$/.test(k.tag) && hasHeading(k) && m.len(k) < 200));
}

function hasHeading(el) {
  let found = false;
  if (/^h[2-4]$/.test(el.tag)) return true;
  walk(el, c => { if (/^h[2-4]$/.test(c.tag)) found = true; return !found; });
  return found;
}

// Markdown writing.
const escapeMd = s => s.replace(/([\\`*_[\]])/g, "\\$1").replace(/^(\s*)([#>+-]|\d+\.)(\s)/, "$1\\$2$3");
const mdUrl = u => u.replace(/[()\s<>]/g, c => ({ "(": "%28", ")": "%29", "<": "%3C", ">": "%3E" })[c] ?? "%20");

function imageSrc(el, base) {
  const raw = el.attrs["data-src"] || el.attrs["data-original"] || el.attrs["data-lazy-src"] || el.attrs.src || (el.attrs.srcset ?? "").split(",")[0]?.trim().split(/\s+/)[0] || "";
  const u = resolveUrl(raw, base);
  return isWebUrl(u) && !/\.(svg|gif)(\?|$)/i.test(u) && !/(pixel|spacer|blank|1x1|tracking|logo|icon|avatar)/i.test(u) ? u : "";
}

function inline(node, base, m) {
  let out = "";
  for (const c of node.children) {
    if (c.text !== undefined) { out += escapeMd(decodeEntities(c.text).replace(/[\s\u00a0]+/g, " ")); continue; }
    if (isJunk(c) || c.tag === "img" || c.tag === "picture" || c.tag === "figure") continue;
    if (c.tag === "br") { out += "  \n"; continue; }
    const inner = inline(c, base, m);
    const t = inner.trim();
    if (!t) { out += inner; continue; }
    const lead = /^\s/.test(inner) ? " " : "", tail = /\s$/.test(inner) ? " " : "";
    switch (c.tag) {
      case "a": {
        const href = resolveUrl(c.attrs.href ?? "", base);
        out += isWebUrl(href) && !/\[|\]/.test(t) ? `${lead}[${t}](${mdUrl(href)})${tail}` : inner;
        break;
      }
      case "strong": case "b": out += `${lead}**${t}**${tail}`; break;
      case "em": case "i": out += `${lead}*${t}*${tail}`; break;
      case "code": case "kbd": out += `${lead}\`${textOf(c).replace(/`/g, "'")}\`${tail}`; break;
      case "sup": case "sub": out += inner; break;
      default: out += inner;
    }
  }
  return out;
}

function blocks(node, base, m, out, depth = 0) {
  if (depth > 40) return;
  for (const c of node.children) {
    if (c.text !== undefined) {
      const t = squash(decodeEntities(c.text));
      if (t.length > 1) out.push({ kind: "p", text: escapeMd(t) });
      continue;
    }
    if (isJunk(c)) continue;
    const tag = c.tag;
    if (tag === "p") {
      if (m.density(c) > 0.6 && m.len(c) < 300) continue;
      const imgs = [];
      walk(c, e => { if (e.tag === "img") { const s = imageSrc(e, base); if (s) imgs.push({ kind: "img", src: s, alt: e.attrs.alt ?? "" }); } });
      const text = inline(c, base, m).replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
      if (text) out.push({ kind: "p", text });
      out.push(...imgs.slice(0, 1));
    } else if (/^h[1-6]$/.test(tag)) {
      const text = squash(inline(c, base, m));
      if (text) out.push({ kind: "h", level: Math.min(4, Math.max(2, Number(tag[1]))), text });
    } else if (tag === "ul" || tag === "ol") {
      if (m.density(c) > 0.5) continue;
      const items = c.children.filter(li => li.tag === "li").map(li => squash(inline(li, base, m))).filter(Boolean);
      if (items.length) out.push({ kind: tag, items });
    } else if (tag === "blockquote") {
      const text = squash(inline(c, base, m));
      if (text && !/twitter|instagram|tiktok/i.test(c.attrs.class ?? "")) out.push({ kind: "quote", text });
    } else if (tag === "pre") {
      const code = textOfPre(c);
      if (code.trim()) out.push({ kind: "pre", text: code });
    } else if (tag === "img") {
      const s = imageSrc(c, base);
      if (s) out.push({ kind: "img", src: s, alt: c.attrs.alt ?? "" });
    } else if (tag === "table") {
      if (m.density(c) > 0.4) continue;
      const rows = [];
      walk(c, e => { if (e.tag === "tr") { const cells = e.children.filter(x => x.tag === "td" || x.tag === "th").map(x => squash(inline(x, base, m))); if (cells.some(Boolean)) rows.push(cells.join(" · ")); return false; } });
      for (const r of rows.slice(0, 60)) out.push({ kind: "p", text: r });
    } else if (tag === "hr" || tag === "br") {
      continue;
    } else if (BLOCKS.has(tag) || tag === "picture" || tag === "span" || tag === "font" || tag === "center") {
      // A div holding only inline content is a paragraph; one holding blocks is walked.
      if (tag !== "picture" && !c.children.some(k => k.tag !== undefined && BLOCKS.has(k.tag)) && tag !== "figure") {
        const text = inline(c, base, m).replace(/[ \t]+/g, " ").trim();
        if (text && !(m.density(c) > 0.6 && m.len(c) < 300)) out.push({ kind: "p", text });
      } else blocks(c, base, m, out, depth + 1);
    } else {
      const text = inline(c, base, m).trim();
      if (text) out.push({ kind: "p", text });
    }
  }
}

function textOfPre(el) {
  const parts = [];
  const go = n => { if (n.text !== undefined) parts.push(n.text); else if (n.tag === "br") parts.push("\n"); else n.children.forEach(go); };
  go(el);
  return decodeEntities(parts.join("")).replace(/^\n+|\s+$/g, "");
}

const plainOf = b => (b.text ?? (b.items ?? []).join(" ")).replace(/\\([\\`*_[\]#>+-])/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*+/g, "").trim();

function clean(list, title) {
  const seen = new Set();
  const out = [];
  const titleKey = squash(title ?? "").toLowerCase();
  for (const b of list) {
    if (b.kind === "img") {
      if (!seen.has(b.src) && out.filter(x => x.kind === "img").length < 12) { seen.add(b.src); out.push(b); }
      continue;
    }
    const p = squash(plainOf(b));
    if (!p) continue;
    if (JUNK_TEXT.test(p)) continue;
    if (b.kind === "p" && p.length < 3) continue;
    const key = p.toLowerCase();
    if (key === titleKey && out.length < 3) continue;
    if (seen.has(key) && key.length > 0) continue;
    seen.add(key);
    // CNN glues "[Gambas:Video CNN]" and a closing "(abc)" initials tag inside paragraphs.
    if (b.text) b.text = b.text.replace(/\\?\[Gambas:[^\]]*\\?\]/gi, "").trim();
    if (b.text === "") continue;
    out.push(b);
  }
  // Leading bylines and datelines ("Henry Moore", "Updated 2 hours ago") before the first real paragraph.
  const firstReal = out.findIndex(b => b.kind === "p" && plainOf(b).length >= 80);
  if (firstReal > 0) {
    const keep = out.slice(0, firstReal).filter(b => b.kind === "img" || b.kind === "h"
      || (b.kind === "p" && (plainOf(b).length >= 70 || /[.!?"”]$/.test(plainOf(b)))));
    out.splice(0, firstReal, ...keep);
  }
  // Drop trailing tiny lines (author tags, "(lom)") and headings with nothing under them.
  while (out.length && ((out.at(-1).kind === "p" && plainOf(out.at(-1)).length < 12) || out.at(-1).kind === "h")) out.pop();
  return out;
}

function toMarkdown(list) {
  const parts = [];
  for (const b of list) {
    switch (b.kind) {
      case "h": parts.push(`${"#".repeat(b.level)} ${b.text}`); break;
      case "ul": parts.push(b.items.map(i => `- ${i}`).join("\n")); break;
      case "ol": parts.push(b.items.map((i, n) => `${n + 1}. ${i}`).join("\n")); break;
      case "quote": parts.push(`> ${b.text}`); break;
      case "pre": parts.push("```\n" + b.text.replace(/```/g, "ˋˋˋ") + "\n```"); break;
      case "img": parts.push(`![${escapeMd(squash(b.alt)).slice(0, 120)}](${mdUrl(b.src)})`); break;
      default: parts.push(b.text);
    }
  }
  let md = parts.join("\n\n");
  if (md.length > MARKDOWN_MAX) md = md.slice(0, md.lastIndexOf("\n\n", MARKDOWN_MAX)) + "\n\n*…article cut short.*";
  return md;
}

/** The article text from a JSON-LD block (several sites publish it), as paragraphs. */
export function ldArticleBody(html) {
  // Found with indexOf (a regex over every <script> costs ~30 ms on a 1.5 MB page in QuickJS).
  html = String(html);
  for (let at = html.indexOf("application/ld+json"); at >= 0; at = html.indexOf("application/ld+json", at + 19)) {
    const open = html.lastIndexOf("<script", at);
    const gt = html.indexOf(">", at);
    if (open < 0 || gt < 0 || html.lastIndexOf(">", at) > open) continue;
    const close = html.indexOf("</script>", gt);
    if (close < 0) break;
    let data;
    try { data = JSON.parse(html.slice(gt + 1, close).trim()); } catch { continue; }
    const stack = [data];
    let guard = 0;
    while (stack.length && guard++ < 500) {
      const d = stack.pop();
      if (!d || typeof d !== "object") continue;
      if (typeof d.articleBody === "string" && d.articleBody.length > 300) return d.articleBody;
      for (const v of Array.isArray(d) ? d : Object.values(d)) if (v && typeof v === "object") stack.push(v);
    }
  }
  return "";
}

function fromLd(body) {
  const text = decodeEntities(body).replace(/<[^>]+>/g, " ");
  let paras = text.split(/\n\s*\n|\r?\n/).map(squash).filter(Boolean);
  if (paras.length < 2) paras = squash(text).split(/(?<=[.!?”"])\s+(?=[A-Z“"])/).reduce((acc, s) => {
    if (acc.length && acc.at(-1).length < 400) acc[acc.length - 1] += ` ${s}`; else acc.push(s);
    return acc;
  }, []);
  return paras.filter(p => !JUNK_TEXT.test(p)).map(escapeMd).join("\n\n");
}

/**
 * Extracts the story from an article page. `url` is the page's address (for site rules and relative links),
 * `title` the item title (so a repeated headline is left out). Returns { markdown, words } or null.
 */
export function extractArticle(html, url, title = "") {
  if (typeof html !== "string" || !html) return null;
  if (html.length > PAGE_MAX) html = html.slice(0, PAGE_MAX);
  const host = hostName(url);
  const site = SITES.find(s => s.host.test(host));
  if (site?.skip?.test(url)) return null;
  const ld = ldArticleBody(html);
  const root = parseHtml(html);
  const m = lengths(root);

  let roots = [];
  if (site?.root) {
    walk(root, el => { if (site.root(el)) { roots.push(el); return false; } return true; });
    roots = roots.filter(r => m.len(r) > 200).slice(0, 40);
  }
  let picked;
  if (roots.length) picked = roots;
  else {
    const cand = bestCandidate(root, m);
    picked = cand ? storyBlocks(cand, m) : [];
  }
  const list = [];
  for (const el of picked) {
    if (/^(p|h[1-6]|ul|ol|blockquote|pre|table)$/.test(el.tag)) blocks({ children: [el] }, url, m, list);
    else blocks(el, url, m, list);
  }
  let out = clean(list, title);
  let words = out.reduce((n, b) => n + (b.kind === "img" ? 0 : plainOf(b).split(/\s+/).length), 0);
  const paragraphs = out.filter(b => b.kind === "p").length;
  if ((words < 80 || paragraphs < 2) && ld) {
    const md = fromLd(ld);
    const w = md.split(/\s+/).length;
    if (w > words) return { markdown: md, words: w };
  }
  if (words < 60 || paragraphs < 2) return null;
  return { markdown: toMarkdown(out), words };
}

/** A feed's own article HTML (dev.to puts the whole post in the feed) to Markdown; null when it's too thin. */
export function fragmentToMarkdown(fragment, url, title = "") {
  if (typeof fragment !== "string" || !fragment.trim()) return null;
  const root = parseHtml(`<div>${fragment}</div>`);
  const m = lengths(root);
  const list = [];
  blocks(root, url, m, list);
  const out = clean(list, title);
  const words = out.reduce((n, b) => n + (b.kind === "img" ? 0 : plainOf(b).split(/\s+/).length), 0);
  return words >= 40 ? { markdown: toMarkdown(out), words } : null;
}
