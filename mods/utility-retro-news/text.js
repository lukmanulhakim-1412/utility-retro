// Small text helpers shared by the feed parser and the article extractor (pure, no Herdr imports).

const NAMED = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ",
  hellip: "…", mdash: "—", ndash: "–", minus: "−", lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„",
  laquo: "«", raquo: "»", lsaquo: "‹", rsaquo: "›", prime: "′", Prime: "″", bull: "•", middot: "·", deg: "°",
  copy: "©", reg: "®", trade: "™", euro: "€", pound: "£", yen: "¥", cent: "¢", sect: "§", para: "¶", times: "×", divide: "÷",
  plusmn: "±", frac12: "½", frac14: "¼", frac34: "¾", sup2: "²", sup3: "³", micro: "µ", iexcl: "¡", iquest: "¿",
  shy: "", zwj: "", zwnj: "", lrm: "", rlm: "",
  aacute: "á", Aacute: "Á", agrave: "à", Agrave: "À", acirc: "â", Acirc: "Â", auml: "ä", Auml: "Ä", atilde: "ã", aring: "å",
  eacute: "é", Eacute: "É", egrave: "è", Egrave: "È", ecirc: "ê", euml: "ë", iacute: "í", igrave: "ì", icirc: "î", iuml: "ï",
  oacute: "ó", Oacute: "Ó", ograve: "ò", ocirc: "ô", ouml: "ö", Ouml: "Ö", otilde: "õ", oslash: "ø",
  uacute: "ú", Uacute: "Ú", ugrave: "ù", ucirc: "û", uuml: "ü", Uuml: "Ü", ntilde: "ñ", Ntilde: "Ñ", ccedil: "ç", Ccedil: "Ç",
  szlig: "ß", yacute: "ý", yuml: "ÿ", aelig: "æ", oelig: "œ",
  larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", check: "✓",
};

const fromCode = n => (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)) ? String.fromCodePoint(n) : "";

/** Decodes named and numeric character references. Unknown names stay as written. */
export function decodeEntities(s) {
  if (!s || s.indexOf("&") < 0) return s ?? "";
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);?/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return fromCode(n) || m;
    }
    const v = NAMED[e] ?? NAMED[e.toLowerCase()];
    // A bare name without ";" is only taken for the common ones, so "&copy2" or "AT&T" survive.
    if (v === undefined || (!m.endsWith(";") && !["amp", "lt", "gt", "quot", "nbsp"].includes(e))) return m;
    return v;
  });
}

/** Unwraps a CDATA section if the whole value is one (or several). */
export function unCdata(s) {
  return (s ?? "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

/** Collapses whitespace runs into single spaces and trims. */
export const squash = s => (s ?? "").replace(/[\s\u00a0\u200b]+/g, " ").trim();

/** HTML or text to one line of plain text. */
export function plain(s) {
  if (!s) return "";
  const noTags = String(s)
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6])>/gi, " ")
    .replace(/<[^>]*>/g, "");
  return squash(decodeEntities(noTags));
}

/** Cuts text to `max` characters on a word boundary, with an ellipsis. */
export function clip(s, max) {
  if (!s || s.length <= max) return s ?? "";
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:–—-]+$/, "") + "…";
}

/** True for an absolute http(s) URL with a host. */
export function isWebUrl(u) {
  return typeof u === "string" && /^https?:\/\/[^\s/?#]+[^\s]*$/i.test(u) && u.length < 4096;
}

/** Resolves `href` against `base` without the URL class (QuickJS may lack it). */
export function resolveUrl(href, base) {
  if (!href) return "";
  href = href.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return href;
  const m = /^(https?:)\/\/([^/?#]+)([^?#]*)/i.exec(base ?? "");
  if (!m) return href;
  const [, scheme, host, path] = m;
  if (href.startsWith("//")) return scheme + href;
  if (href.startsWith("/")) return `${scheme}//${host}${href}`;
  if (href.startsWith("#") || href.startsWith("?")) return `${scheme}//${host}${path}${href}`;
  const dir = path.slice(0, path.lastIndexOf("/") + 1) || "/";
  const parts = (dir + href).split("/");
  const out = [];
  for (const p of parts) {
    if (p === "..") { if (out.length > 1) out.pop(); }
    else if (p !== ".") out.push(p);
  }
  return `${scheme}//${host}${out.join("/")}`;
}

/** The host of a URL without "www.", for labels ("theverge.com"). */
export function hostOf(u) {
  const m = /^https?:\/\/([^/?#:]+)/i.exec(u ?? "");
  return m ? m[1].toLowerCase().replace(/^www\./, "") : "";
}

/** A short, stable hash (FNV-1a, base 36) for ids. */
export function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
