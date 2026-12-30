// node --test mods/utility-retro-news/news.test.mjs
// Fixtures are real feeds and pages from 30 Dec 2026, trimmed (fixtures/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { CATEGORIES, SOURCES, ALL } from "./sources.js";
import { parseFeed, parseDate, SUMMARY_MAX } from "./feed.js";
import { itemsFor, relative, isStale, dueSources, merge, isHealth, failed, lastUpdate, TTL_MS } from "./model.js";
import { normalize, validateSource, addSource, removeSource, toggleSource, categories, activeSources, categoryId, categoryOptions, urlKey } from "./config.js";
import { extractArticle } from "./extract.js";
import { decodeEntities, plain, resolveUrl, clip, isWebUrl } from "./text.js";

// The fixtures are copies of real articles: kept locally, left out of the public repo (sync.sh), so these tests skip there.
const HAVE = existsSync(new URL("./fixtures/urls.json", import.meta.url));
const fx = f => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const URLS = HAVE ? JSON.parse(fx("urls.json")) : {};
const ftest = (name, fn) => test(name, { skip: !HAVE && "no fixtures" }, fn);
const src = id => SOURCES.find(s => s.id === id);

test("sources: unique ids, https, known categories, more than one per category", () => {
  const ids = new Set();
  const cats = new Set(CATEGORIES.map(c => c.id));
  for (const s of SOURCES) {
    assert.ok(!ids.has(s.id), `duplicate ${s.id}`); ids.add(s.id);
    assert.match(s.url, /^https:\/\//);
    assert.ok(s.label && s.label.length <= 8, s.id);
    for (const c of s.categories) assert.ok(cats.has(c) && c !== ALL, `${s.id}: ${c}`);
  }
  const count = c => SOURCES.filter(s => s.categories.includes(c)).length;
  assert.ok(count("teknologi") >= 3);
  for (const c of CATEGORIES) if (c.id !== ALL) assert.ok(count(c.id) >= 1, c.id);
});

test("text helpers", () => {
  assert.equal(decodeEntities("AT&amp;T &#8220;x&#x201D; &hellip; &copy; &nbsp;"), "AT&T “x” … ©  ");
  assert.equal(decodeEntities("Q&A and &unknown;"), "Q&A and &unknown;");
  assert.equal(plain("<p>Hello <b>world</b></p><p>again</p>"), "Hello world again");
  assert.equal(resolveUrl("/a/b?x", "https://ex.com/news/1"), "https://ex.com/a/b?x");
  assert.equal(resolveUrl("../c", "https://ex.com/news/1/2"), "https://ex.com/news/c");
  assert.equal(resolveUrl("//cdn.ex.com/i.png", "https://ex.com/"), "https://cdn.ex.com/i.png");
  assert.equal(clip("one two three four", 9), "one two…");
  assert.ok(isWebUrl("https://a.b/c") && !isWebUrl("javascript:alert(1)") && !isWebUrl("file:///etc/passwd"));
});

test("dates: RFC 822 with offsets and names, ISO", () => {
  assert.equal(parseDate("Wed, 30 Dec 2026 10:18:19 +0700"), Date.UTC(2026, 11, 30, 3, 18, 19));
  assert.equal(parseDate("Tue, 29 Dec 2026 17:50:11 GMT"), Date.UTC(2026, 11, 29, 17, 50, 11));
  assert.equal(parseDate("2026-12-29T23:24:45-05:00"), Date.UTC(2026, 11, 30, 4, 24, 45));
  assert.equal(parseDate("2026-12-30T03:54:23Z"), Date.UTC(2026, 11, 30, 3, 54, 23));
  assert.equal(parseDate("garbage"), 0);
});

ftest("feed: CNN Indonesia RSS with CDATA and images", () => {
  const { title, items } = parseFeed(fx("cnn-teknologi.xml"), src("cnn-teknologi"));
  assert.match(title, /CNN Indonesia/);
  assert.equal(items.length, 5);
  const i = items[0];
  assert.match(i.link, /^https:\/\/www\.cnnindonesia\.com\/teknologi\//);
  assert.ok(i.title.length > 10 && !i.title.includes("CDATA"));
  assert.ok(i.date > Date.UTC(2026, 11, 1));
  assert.ok(i.summary && !/<img/.test(i.summary));
  assert.match(i.image, /^https:\/\//);
});

ftest("feed: BBC, WIRED (authors, tags), ANTARA", () => {
  const bbc = parseFeed(fx("bbc-world.xml"), src("bbc-world")).items;
  assert.equal(bbc.length, 5);
  assert.match(bbc[0].link, /bbc\.co\.uk/);
  const wired = parseFeed(fx("wired.xml"), src("wired")).items;
  assert.ok(wired[0].author && wired[0].tags.length);
  const antara = parseFeed(fx("antara.xml"), src("antara")).items;
  assert.ok(antara.every(i => i.summary.length <= SUMMARY_MAX + 1 && !i.summary.includes("<")));
});

ftest("feed: Atom (The Verge)", () => {
  const { title, items } = parseFeed(fx("verge.xml"), src("verge"));
  assert.equal(title, "The Verge");
  assert.equal(items.length, 4);
  assert.match(items[0].link, /^https:\/\/www\.theverge\.com\/.+/);
  assert.ok(items[0].author && items[0].date);
});

ftest("feed: Hacker News counts, dev.to full HTML", () => {
  const hn = parseFeed(fx("hn.xml"), src("hn")).items;
  assert.match(hn[0].summary, /^\d+ points · \d+ comments/);
  assert.doesNotMatch(hn[0].summary, /Points:|Comments URL/);
  assert.match(hn[0].comments, /news\.ycombinator\.com\/item/);
  const dev = parseFeed(fx("devto.xml"), src("devto")).items;
  assert.ok(dev[0].html && dev[0].html.length > 500);
  assert.ok(!parseFeed(fx("wired.xml"), src("wired")).items[0].html, "only full sources keep HTML");
});

test("feed: not a feed", () => {
  assert.throws(() => parseFeed("<html><body>hi</body></html>"), /Not an RSS\/Atom feed/);
  assert.throws(() => parseFeed('{"a":1}'), /Not an RSS\/Atom feed/);
});

ftest("model: category items, dedupe, newest first, health filter", () => {
  const gaya = parseFeed(fx("cnn-gayahidup.xml"), src("cnn-gayahidup")).items;
  const tech = parseFeed(fx("cnn-teknologi.xml"), src("cnn-teknologi")).items;
  const cache = { "cnn-gayahidup": { items: gaya }, "cnn-teknologi": { items: tech }, "wired": { items: [{ ...tech[0] }] } };
  const sources = [src("cnn-gayahidup"), src("cnn-teknologi"), src("wired")];
  const health = itemsFor("kesehatan", sources, cache);
  assert.ok(health.length > 0 && health.length < gaya.length, "the filter keeps some, not all");
  assert.ok(health.every(isHealth));
  assert.equal(itemsFor("gaya-hidup", sources, cache).length, gaya.length);
  const all = itemsFor(ALL, sources, cache);
  assert.equal(all.length, gaya.length + tech.length, "the duplicate link shows once");
  for (let i = 1; i < all.length; i++) assert.ok((all[i - 1].date || 0) >= (all[i].date || 0));
  assert.equal(all.find(r => r.link === tech[0].link).source, "cnn-teknologi");
  assert.equal(itemsFor(ALL, sources, cache, 10).length, 10);
});

test("model: relative time, staleness, merge keeps items on failure", () => {
  const now = Date.UTC(2026, 11, 30, 12);
  assert.equal(relative(now - 20_000, now), "now");
  assert.equal(relative(now - 5 * 60_000, now), "5m");
  assert.equal(relative(now - 3 * 3600_000, now), "3h");
  assert.equal(relative(now - 2 * 86_400_000, now), "2d");
  assert.match(relative(Date.UTC(2026, 10, 2, 12), now), /^2 Nov$/);
  assert.equal(relative(0, now), "");
  assert.ok(isStale(undefined, now));
  assert.ok(!isStale({ fetchedAt: now - 60_000 }, now));
  assert.ok(isStale({ fetchedAt: now - TTL_MS }, now));
  assert.ok(isStale({ fetchedAt: now - 6 * 60_000, error: "Timeout" }, now), "a failed feed is retried after 5 minutes");
  assert.ok(!isStale({ fetchedAt: now - 4 * 60_000, error: "Timeout" }, now));
  const ok = merge(undefined, { items: [{ link: "x" }] }, now);
  const bad = merge(ok, { error: "Timeout" }, now + 1);
  assert.deepEqual(bad.items, [{ link: "x" }]);
  assert.equal(bad.error, "Timeout");
  assert.equal(bad.okAt, now);
  const s = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(dueSources(s, { a: ok, b: { fetchedAt: now - TTL_MS * 2 } }, now + 1000).map(x => x.id), ["c", "b"]);
  assert.deepEqual(failed(s, { a: bad }).map(x => x.id), ["a"]);
  assert.equal(lastUpdate(s, { a: bad }), now);
});

test("config: normalize drops bad entries and unknown ids", () => {
  const c = normalize({ disabled: ["bbc-sport", "nope", 3], custom: [
    { name: "9to5Mac", url: "https://9to5mac.com/feed/", category: "Apple" },
    { name: "dup", url: "https://9to5mac.com/feed", category: "Apple" },
    { name: "http", url: "http://x.com/rss", category: "X" },
    { name: "", url: "https://y.com/rss", category: "X" },
    { name: "builtin", url: "https://www.wired.com/feed/rss/", category: "X" },
  ] });
  assert.deepEqual(c.disabled, ["bbc-sport"]);
  assert.equal(c.custom.length, 1);
  assert.match(c.custom[0].id, /^u-/);
  assert.deepEqual(normalize(null), { disabled: [], custom: [] });
  assert.equal(urlKey("https://WWW.Ex.com/feed/"), urlKey("http://ex.com/feed"));
});

test("config: validation rules", () => {
  const c = normalize({});
  const ok = { url: "https://9to5mac.com/feed/", name: "9to5Mac", category: "Apple" };
  assert.ok(validateSource(ok, c).source);
  assert.match(validateSource({ ...ok, url: "" }, c).error, /URL/);
  assert.match(validateSource({ ...ok, url: "http://9to5mac.com/feed/" }, c).error, /https/);
  assert.match(validateSource({ ...ok, url: "https://www.wired.com/feed/rss" }, c).error, /already added/);
  assert.match(validateSource({ ...ok, name: "" }, c).error, /name/i);
  assert.match(validateSource({ ...ok, name: "x".repeat(25) }, c).error, /24/);
  assert.match(validateSource({ ...ok, category: "" }, c).error, /category/i);
  assert.match(validateSource({ ...ok, category: "x".repeat(21) }, c).error, /20/);
  assert.match(validateSource({ ...ok, category: "all" }, c).error, /taken/);
  assert.equal(validateSource({ ...ok, category: "teknologi" }, c).source.category, "Technology");
  let many = c;
  for (let i = 0; i < 30; i++) many = addSource(many, { id: `u-${i}`, name: `n${i}`, url: `https://e${i}.com/rss`, category: "X" });
  assert.match(validateSource(ok, many).error, /30 of your own/);
});

test("config: categories follow active sources; a custom category comes and goes", () => {
  let c = normalize({});
  assert.deepEqual(categories(c).map(x => x.id), CATEGORIES.map(x => x.id));
  c = toggleSource(c, "bbc-science", false);
  assert.ok(!categories(c).some(x => x.id === "sains"), "no active source, no chip");
  assert.ok(!activeSources(c).some(s => s.id === "bbc-science"), "a disabled source isn't fetched");
  c = toggleSource(c, "bbc-science", true);
  assert.ok(categories(c).some(x => x.id === "sains"));
  const s = validateSource({ url: "https://9to5mac.com/feed/", name: "9to5Mac", category: "Apple" }, c).source;
  c = addSource(c, s);
  assert.equal(categories(c).at(-1).label, "Apple");
  assert.equal(categories(c).at(-1).id, categoryId("apple"));
  assert.ok(categoryOptions(c).some(o => o.label === "Apple" && o.custom));
  assert.ok(activeSources(c).some(x => x.id === s.id && x.categories[0] === "c-apple"));
  c = toggleSource(c, s.id, false);
  assert.ok(!categories(c).some(x => x.label === "Apple"));
  c = removeSource(c, s.id);
  assert.equal(c.custom.length, 0);
  assert.ok(!c.disabled.includes(s.id));
  for (const id of SOURCES.map(x => x.id)) c = toggleSource(c, id, false);
  assert.deepEqual(categories(c), []);
});

ftest("extract: CNN Indonesia without ads, 'Pilihan Redaksi' or Gambas", () => {
  const r = extractArticle(fx("cnn-article.html"), URLS["cnn-article.html"]);
  assert.ok(r && r.words > 300, `words ${r?.words}`);
  assert.doesNotMatch(r.markdown, /ADVERTISEMENT|SCROLL TO CONTINUE|Pilihan Redaksi|Gambas|Lihat Juga/i);
  assert.match(r.markdown, /^Intensitas \*\*\[serangan siber\]/);
});

ftest("extract: BBC article without byline; BBC video is null", () => {
  const r = extractArticle(fx("bbc-article.html"), URLS["bbc-article.html"]);
  assert.ok(r && r.words > 300);
  assert.doesNotMatch(r.markdown.split("\n")[0], /Updated|ago/);
  assert.match(r.markdown, /Security Council/);
  assert.equal(extractArticle(fx("bbc-video.html"), URLS["bbc-video.html"]), null);
});

ftest("extract: WIRED keeps its 'paywall' paragraphs and headings", () => {
  const r = extractArticle(fx("wired-article.html"), URLS["wired-article.html"]);
  assert.ok(r && r.words > 800, `words ${r?.words}`);
  assert.match(r.markdown, /^## /m);
  assert.doesNotMatch(r.markdown, /Power up with unlimited access/);
});

ftest("extract: CNBC and ANTARA without sign-offs", () => {
  const cnbc = extractArticle(fx("cnbc-article.html"), URLS["cnbc-article.html"]);
  assert.ok(cnbc && cnbc.words > 200);
  assert.doesNotMatch(cnbc.markdown, /Next Article|\(fys\/wur\)/);
  const antara = extractArticle(fx("antara-article.html"), URLS["antara-article.html"]);
  assert.ok(antara && antara.words > 200);
  assert.doesNotMatch(antara.markdown, /Pewarta:|Dilarang keras|Copyright/);
});

test("extract: generic page and nothing to find", () => {
  const html = `<html><body><nav><a href="/">Home</a></nav><div class="story">${
    Array.from({ length: 5 }, (_, i) => `<p>Paragraph ${i} has enough words, commas, and length to count as part of the story text here.</p>`).join("")
  }<ul class="related"><li><a href="/x">Other story</a></li></ul></div><footer>© Site</footer></body></html>`;
  const r = extractArticle(html, "https://example.com/a");
  assert.ok(r);
  assert.equal(r.markdown.split("\n\n").length, 5);
  assert.doesNotMatch(r.markdown, /Home|Other story|© Site/);
  assert.equal(extractArticle("<html><body><p>Short.</p></body></html>", "https://example.com/b"), null);
  assert.equal(extractArticle("", "https://example.com/c"), null);
});

ftest("extract: dev.to feed HTML to Markdown", async () => {
  const { fragmentToMarkdown } = await import("./extract.js");
  const dev = parseFeed(fx("devto.xml"), src("devto")).items[0];
  const r = fragmentToMarkdown(dev.html, dev.link, dev.title);
  assert.ok(r && r.words > 100, `words ${r?.words}`);
  assert.doesNotMatch(r.markdown, /<p>|&lt;/);
  assert.equal(fragmentToMarkdown("<p>tiny</p>", "https://dev.to/x"), null);
});

test("speed-ups keep the output: raw elements, long summaries, JSON-LD", async () => {
  const { parseHtml, textOf } = await import("./html.js");
  const { ldArticleBody } = await import("./extract.js");
  const page = "<p>A<!-- x <script>no</script> -->B</p><SCRIPT type=x>bad()</Script ><svg><text>no</text></svg><p>C</p><style>p{}";
  assert.equal(textOf(parseHtml(page)), "AB C");
  assert.equal(textOf(parseHtml("<p>keep<!-- open")), "keep");
  const long = `<p>${"word ".repeat(3000)}</p><script>secret()</script>`;
  const feed = `<rss><channel><title>T</title><item><title>I</title><link>https://x.com/a</link><description><![CDATA[${long}<script>tail()]]></description></item></channel></rss>`;
  const { title, items } = parseFeed(feed, { url: "https://x.com/" });
  assert.equal(title, "T");
  assert.ok(items[0].summary.startsWith("word word") && items[0].summary.length <= SUMMARY_MAX + 1);
  assert.ok(!/secret|tail|</.test(items[0].summary));
  const body = "x".repeat(400);
  assert.equal(ldArticleBody(`<script>no</script><script type="application/ld+json">{"articleBody":"${body}"}</script>`), body);
  assert.equal(ldArticleBody("<p>application/ld+json in text</p>"), "");
});
