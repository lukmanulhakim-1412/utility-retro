// The News panel (right-hand stack): category chips and the newest items, text only.
// Feeds are fetched by one worker task (never from render), four at a time, each with a 10 s timeout; one pass
// runs at a time. Results are cached in this mod's localStorage, so the list shows at once after a restart.
// A feed is fetched again after 30 minutes (5 after a failure), by the minute timer or the refresh button.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, shared, openOverlay, checking } from "herdr";
import { R, overlay } from "./style.js";
import { ALL } from "./sources.js";
import { CONFIG_KEY, normalize, activeSources, categories, signature } from "./config.js";
import { itemsFor, relative, dueSources, merge, lastUpdate, failed } from "./model.js";
import { parseFeed } from "./feed.js";
import { getText, pool } from "./net.js";

export const MOD = "utility-retro-news";
export const ICON = `mods/${MOD}/icons`;
export const READER = { width: 820, height: 680 };
export const SOURCES_DIALOG = { width: 600, height: 620 };
export const ERROR = "#ef4444";
const CACHE_KEY = "cache.v1";
const CATEGORY_KEY = "category";
const CONCURRENCY = 4;

const reason = e => String(e?.message ?? e ?? "Gagal").slice(0, 60);

function loadCache() {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

export class Panel {
  init(cx) {
    this.cache = loadCache();       // sourceId -> { items, fetchedAt, okAt, error }
    this.category = (() => { try { return localStorage.getItem(CATEGORY_KEY) || ALL; } catch { return ALL; } })();
    this.version = 0;               // bumps when cached items change (for the row memo)
    this.memo = { key: "", rows: [] };
    this.configKey = null;
    this.config = normalize(undefined);
    this.sig = signature(this.config);
    this.busy = false;
    this.progress = { done: 0, total: 0 };
    this.opened = "";
    this.wanted = false;
    this.forceNext = false;
    this.wakeup = null;
    this.readConfig();
    if (checking()) return;
    cx.spawn(cx => this.loop(cx));
    // Relative times move on; stale feeds get fetched.
    this.ticker = cx.timer.every(60_000, cx => {
      if (this.closed) return;
      if (!this.busy && dueSources(activeSources(this.config), this.cache, Date.now()).length) this.kick(false);
      cx.notify();
    });
    this.kick(false);
  }

  close() {
    this.closed = true;
    this.ticker?.cancel();
    const w = this.wakeup; this.wakeup = null; w?.();
  }

  kick(force) {
    if (force) this.forceNext = true;
    this.wanted = true;
    const w = this.wakeup; this.wakeup = null; w?.();
  }

  async loop(cx) {
    try {
      for (;;) {
        if (!this.wanted) await new Promise(r => { this.wakeup = r; });
        if (this.closed) return;
        this.wanted = false;
        const force = this.forceNext; this.forceNext = false;
        await this.refresh(cx, force);
      }
    } catch {
      // The context throws once this build is reloaded or closed: the loop ends with it.
    }
  }

  async refresh(cx, force) {
    const sources = activeSources(this.config);
    this.prune(sources);
    const due = force ? sources : dueSources(sources, this.cache, Date.now());
    if (!due.length) return;
    this.busy = true;
    this.progress = { done: 0, total: due.length };
    cx.notify();
    await pool(due, CONCURRENCY, async s => {
      let result;
      try {
        const { text } = await getText(s.url, cx);
        result = { items: parseFeed(text, s).items };
      } catch (e) { result = { error: reason(e) }; }
      if (this.closed) return;
      this.progress.done++;
      // Switched off or removed while it loaded: drop it.
      if (activeSources(this.config).some(a => a.id === s.id && a.url === s.url)) {
        this.cache[s.id] = merge(this.cache[s.id], result, Date.now());
        this.version++;
      }
      cx.notify();
    });
    this.busy = false;
    this.save();
    cx.notify();
  }

  // Only active sources keep a cache entry, so memory and the stored file stay bounded.
  prune(sources) {
    const keep = new Set(sources.map(s => s.id));
    for (const id of Object.keys(this.cache)) if (!keep.has(id)) { delete this.cache[id]; this.version++; }
  }

  save() {
    if (checking()) return;
    const out = {};
    for (const [id, e] of Object.entries(this.cache)) {
      // The full HTML some feeds carry stays in memory only; the reader fetches the page after a restart.
      out[id] = { fetchedAt: e.fetchedAt, okAt: e.okAt ?? 0, error: e.error ?? "", items: (e.items ?? []).map(({ html, tags, image, ...rest }) => rest) };
    }
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(out)); } catch { /* full or unavailable: the next pass tries again */ }
  }

  readConfig() {
    const raw = shared(CONFIG_KEY);
    const key = JSON.stringify(raw ?? null);
    if (key === this.configKey) return;
    this.configKey = key;
    this.config = normalize(raw);
    const sig = signature(this.config);
    if (sig !== this.sig) {
      this.sig = sig;
      this.version++;
      // New or re-enabled sources: the worker fetches what has no fresh cache.
      if (!checking()) this.kick(false);
    }
  }

  choose(id, cx) {
    this.category = id;
    if (!checking()) { try { localStorage.setItem(CATEGORY_KEY, id); } catch { /* ignore */ } }
    cx.notify();
  }

  rows(sources) {
    const key = `${this.category}|${this.version}|${this.sig}`;
    if (this.memo.key !== key) this.memo = { key, rows: itemsFor(this.category, sources, this.cache) };
    return this.memo.rows;
  }

  open(row) {
    this.opened = `${row.source}:${row.id}`;
    const source = activeSources(this.config).find(s => s.id === row.source);
    const item = {
      title: row.title, link: row.link, date: row.date, author: row.author, summary: row.summary, image: row.image,
      comments: row.comments, label: row.label, source: source?.name ?? row.label,
    };
    // Only what the feed carried in full (dev.to) and still in memory; capped in feed.js.
    const full = this.cache[row.source]?.items?.find(i => i.link === row.link)?.html;
    if (full) item.html = full;
    openOverlay(overlay({ mod: MOD, kind: "dialog", ...READER, props: { view: "reader", item } }));
  }

  openSources() {
    openOverlay(overlay({ mod: MOD, kind: "dialog", ...SOURCES_DIALOG, props: { view: "sources" } }));
  }

  render() {
    this.readConfig();
    const t = theme();
    const now = Date.now();
    const stop = (_e, cx) => cx.stop_propagation();
    const sources = activeSources(this.config);
    const chips = categories(this.config);
    if (!chips.some(c => c.id === this.category)) this.category = ALL;
    const rows = this.rows(sources);
    const bad = failed(sources, this.cache);
    const last = lastUpdate(sources, this.cache);

    const iconButton = (id, icon, label, onClick, disabled = false) => div().id(id).size(28).flex_none().flex().items_center().justify_center()
      .rounded(R(8)).text_color(t.muted).accessibility_label(label).tooltip(label).opacity(disabled ? 0.4 : 1)
      .on_mouse_down("left", stop)
      .when(!disabled, el => el.cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
      .child(svg(`${ICON}/${icon}.svg`).size(14));

    const chip = c => {
      const on = this.category === c.id;
      return div().id(`news-cat-${c.id}`).h(24).px(10).flex_none().flex().items_center().rounded(R(12)).cursor_pointer()
        .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : "#00000000")
        .text_size(11.5).text_color(on ? t.foreground : t.muted).font_medium()
        .hover(s => s.bg(t.hover)).on_click((_e, cx) => this.choose(c.id, cx)).child(c.label);
    };

    const row = r => {
      const key = `${r.source}:${r.id}`;
      const when = relative(r.date, now);
      return v_flex().id(`news-${key}`).w_full().px(12).py(8).gap(4).cursor_pointer()
        .when(this.opened === key, el => el.bg(t.selected))
        .hover(s => s.bg(t.hover)).on_click(() => this.open(r))
        .child(div().text_size(12.8).font_medium().line_height("18px").max_h(36).overflow_hidden().text_color(t.foreground).child(r.title))
        .child(h_flex().gap(8).items_center().min_w(0).text_size(11)
          .child(div().h(16).px(6).flex_none().flex().items_center().rounded(R(8)).bg(t.selected).text_color(t.dim).text_size(10.5).child(r.label))
          .when(Boolean(when), el => el.child(div().flex_none().text_color(t.dim).child(when))));
    };

    const empty = (msg, action) => v_flex().flex_1().items_center().justify_center().gap(10).px(16)
      .child(div().text_size(12.5).text_color(t.muted).child(msg))
      .when(Boolean(action), el => el.child(action));

    const manage = div().id("news-empty-manage").h(26).px(12).flex().items_center().rounded(R(13)).cursor_pointer()
      .border_1().border_color(t.border).text_size(11.5).text_color(t.foreground).hover(s => s.bg(t.hover))
      .on_click(() => this.openSources()).child("Kelola sumber");

    const list = !sources.length ? empty("Semua sumber nonaktif", manage)
      : rows.length ? v_flex().id("news-list").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").children(rows.map(row))
      : this.busy || !last ? empty(this.busy ? "Memuat berita…" : bad.length ? "Berita belum bisa dimuat" : "Memuat berita…")
      : empty("Belum ada berita di kategori ini");

    const status = this.busy ? `Memuat ${this.progress.done}/${this.progress.total}`
      : last ? (relative(last, now) === "baru" ? "baru saja" : `${relative(last, now)} lalu`) : "";

    return v_flex().size_full().bg(t.background).text_color(t.foreground)
      .child(h_flex().h(40).px(12).gap(8).items_center().flex_none()
        .child(div().text_size(13).font_semibold().child("News"))
        .child(div().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(status))
        .when(bad.length > 0 && !this.busy, el => el.child(div().id("news-failed").flex_none().text_size(11.5).text_color(ERROR)
          .tooltip(`Gagal: ${bad.map(s => `${s.name} (${this.cache[s.id]?.error})`).join(", ")}`).child(`· ${bad.length} gagal`)))
        .child(div().flex_1())
        .child(iconButton("news-refresh", "refresh", this.busy ? "Memuat…" : "Muat ulang", () => this.kick(true), this.busy || !sources.length))
        .child(iconButton("news-sources", "sliders", "Kelola sumber", () => this.openSources())))
      .when(chips.length > 0, el => el.child(h_flex().px(12).pb(8).gap(6).flex_wrap().flex_none().children(chips.map(chip))))
      .child(div().h(1).w_full().bg(t.border).flex_none())
      .child(list);
  }
}
