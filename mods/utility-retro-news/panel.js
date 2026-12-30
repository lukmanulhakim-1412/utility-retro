// The News panel (right-hand stack): category chips and the newest items, text only.
// Feeds are fetched by one worker task (never from render), four at a time, each with a 10 s timeout; one pass
// runs at a time. Results are cached in this mod's localStorage, so the list shows at once after a restart.
// A feed is fetched again after 30 minutes (5 after a failure), by the minute timer or the refresh button.
// Keyboard: a click or Cmd-Option-Right from the terminal (pane.go) gives the panel the keyboard. Tab moves
// Refresh -> Manage sources -> Category -> list. On Category, Enter/Space/Down opens the list, Up/Down move,
// Enter picks, Esc closes. In the news list Up/Down/Home/End move and Enter opens the article.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { theme, shared, openOverlay, checking, nextCommand } from "herdr";
import { stop as focusStop, release, cycle, isTab, isPress, listMove, button, ring, settle } from "./kbd.js";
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

const reason = e => String(e?.message ?? e ?? "Failed").slice(0, 60);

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
    this.menuOpen = false;          // the category drop-down
    this.countMemo = null;
    this.configKey = null;
    this.config = normalize(undefined);
    this.sig = signature(this.config);
    this.busy = false;
    this.progress = { done: 0, total: 0 };
    this.opened = "";
    this.wanted = false;
    this.forceNext = false;
    this.wakeup = null;
    this.list = focusStop(cx);
    this.refreshBtn = focusStop(cx);
    this.sourcesBtn = focusStop(cx);
    this.picker = focusStop(cx);
    this.scroll = ScrollHandle.new();
    this.menuScroll = ScrollHandle.new();
    this.cursor = null;              // "source:id" of the row the keyboard is on
    this.menuCursor = -1;            // highlighted category while the drop-down is open
    this.readConfig();
    if (checking()) return;
    cx.spawn(cx => this.loop(cx));
    // pane.go lands here as "focus", and so does closing a dialog over it.
    cx.spawn(async cx => {
      try {
        for (;;) { if (await nextCommand() === "focus") { this.list.focus(); cx.notify(); await cx.sleep(30); cx.notify(); } }
      } catch { /* closed */ }
    });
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
    release([this.list, this.refreshBtn, this.sourcesBtn, this.picker]);
    this.scroll?.release(); this.menuScroll?.release();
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

  onKey(e, ctx, cx) {
    const { rows, chips } = ctx;
    if (isTab(e)) {
      cx.stop_propagation();
      this.menuOpen = false;
      cycle([this.refreshBtn, this.sourcesBtn, chips.length ? this.picker : null, this.list], e.modifiers.shift, cx);
      return;
    }
    const m = e.modifiers ?? {};
    const plain = !m.platform && !m.control && !m.alt && !m.shift;
    if (this.picker.is()) {
      if (!this.menuOpen) {
        if (e.key === "down" && plain) { // Enter and Space reach the picker's on_click by themselves
          cx.stop_propagation();
          this.menuOpen = true;
          this.menuCursor = Math.max(0, chips.findIndex(c => c.id === this.category));
          this.menuScroll.scroll_to_item(this.menuCursor);
          cx.notify();
        }
        return;
      }
      if (e.key === "escape") { cx.stop_propagation(); this.menuOpen = false; cx.notify(); return; }
      const to = listMove(e, this.menuCursor, chips.length);
      if (to !== null) { cx.stop_propagation(); this.menuCursor = to; this.menuScroll.scroll_to_item(to); cx.notify(); return; }
      return; // Enter/Space: the picker's on_click picks.
    }
    if (!this.list.is()) return;
    const keyOf = r => `${r.source}:${r.id}`;
    const at = rows.findIndex(r => keyOf(r) === this.cursor);
    const to = listMove(e, at, rows.length);
    if (to !== null) {
      cx.stop_propagation();
      this.cursor = keyOf(rows[to]);
      this.scroll.scroll_to_item(to);
      cx.notify();
      return;
    }
    if (at >= 0 && isPress(e)) { cx.stop_propagation(); this.open(rows[at]); }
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
    const listFocused = this.list.is();
    if (this.cursor !== null && !rows.some(r => `${r.source}:${r.id}` === this.cursor)) this.cursor = null;
    if (listFocused && this.cursor === null && rows.length) this.cursor = `${rows[0].source}:${rows[0].id}`;

    const iconButton = (id, icon, label, onClick, disabled, focus) => button(div().id(id).size(28).flex_none().flex().items_center().justify_center()
      .rounded(R(8)).border_2().border_color("#00000000").text_color(t.muted).accessibility_label(label).tooltip(label).opacity(disabled ? 0.4 : 1)
      .on_mouse_down("left", stop)
      .when(!disabled, el => el.cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
      .child(svg(`${ICON}/${icon}.svg`).size(14)), focus, t, cx => { if (!disabled) onClick(cx); });

    const row = r => {
      const key = `${r.source}:${r.id}`;
      const when = relative(r.date, now);
      return v_flex().id(`news-${key}`).w_full().flex_none().px(12).py(8).gap(4).cursor_pointer()
        .when(key === this.cursor, el => el.bg(listFocused ? t.selected : t.hover))
        .when(key !== this.cursor && this.opened === key, el => el.bg(t.hover))
        .hover(s => s.bg(t.hover)).on_click((_e, cx) => { this.cursor = key; cx.notify(); this.open(r); })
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
      .on_click(() => this.openSources()).child("Manage sources");

    const list = !sources.length ? empty("All sources are off", manage)
      : rows.length ? v_flex().id("news-list").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").track_scroll(this.scroll).children(rows.map(row))
      : this.busy || !last ? empty(this.busy ? "Loading news…" : bad.length ? "Could not load the news" : "Loading news…")
      : empty("No news in this category yet");

    const status = this.busy ? `Loading ${this.progress.done}/${this.progress.total}`
      : last ? (relative(last, now) === "now" ? "just now" : `${relative(last, now)} ago`) : "";

    const current = chips.find(c => c.id === this.category) ?? chips[0];
    const counts = this.menuOpen ? this.counts(chips, sources) : null;
    const toggleMenu = (open, cx) => { if (this.menuOpen !== open) { this.menuOpen = open; cx.notify(); } };

    // The category drop-down: a full-width button; the list opens under it, over the news rows.
    const picker = ring(h_flex().id("news-category").h(30).mx(12).mb(8).px(10).gap(8).flex_none().items_center()
      .rounded(R(6)).border_1().border_color(this.menuOpen ? t.accent : t.input).bg(t.background).cursor_pointer()
      .track_focus(this.picker.handle), t, 2)
      .hover(s => s.bg(t.hover)).accessibility_label("Category").tooltip("Category")
      // A click, or Enter/Space (GPUI clicks the focused picker), opens the list; when it is open it picks the
      // highlighted category, which starts on the chosen one, so a mouse click on the open picker just closes it.
      .on_mouse_down("left", stop).on_click((_e, cx) => {
        cx.stop_propagation();
        this.picker.focus();
        if (this.menuOpen) {
          const pick = chips[this.menuCursor];
          this.menuOpen = false;
          if (pick && pick.id !== this.category) this.choose(pick.id, cx); else cx.notify();
          return;
        }
        this.menuCursor = Math.max(0, chips.findIndex(c => c.id === this.category));
        this.menuScroll.scroll_to_item(this.menuCursor);
        toggleMenu(true, cx);
      })
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child("Category"))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_medium().text_color(t.foreground).child(current?.label ?? ""))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(String(rows.length)))
      .child(div().flex_none().text_size(9).text_color(t.dim).child(this.menuOpen ? "▴" : "▾"));

    const MENU_TOP = 40 + 30 + 4, ITEM = 30;
    const menu = () => div().absolute().top(MENU_TOP).left(12).right(12)
      // Hard Retro shadow: 3 px dark step down and right, under a 2 px bordered list.
      .child(div().absolute().top(3).left(3).right(-3).bottom(-3).bg("#5c6412"))
      .child(v_flex().id("news-category-menu").relative().max_h(ITEM * 12 + 8).py(4).overflow_y_scrollbar().track_scroll(this.menuScroll)
        .rounded(R(6)).border_2().border_color(t.border).bg(t.popover).on_mouse_down("left", stop)
        .children(chips.map((c, i) => {
          const on = c.id === this.category;
          return h_flex().id(`news-cat-${c.id}`).h(ITEM).flex_none().px(10).gap(8).items_center().cursor_pointer()
            .bg(i === this.menuCursor ? t.hover : on ? t.selected : "#00000000").hover(s => s.bg(t.hover))
            .when(i === this.menuCursor, el => el.border_l_2().border_color(t.accent))
            .on_mouse_down("left", stop)
            .on_click((_e, cx) => { cx.stop_propagation(); this.menuOpen = false; this.choose(c.id, cx); })
            .child(div().w(10).flex_none().text_size(11).text_color(t.accent).child(on ? "●" : ""))
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(on ? t.foreground : t.muted).child(c.label))
            .child(div().flex_none().text_size(11).text_color(t.dim).child(String(counts.get(c.id) ?? 0)));
        })));

    const root = v_flex().id("news-panel").relative().size_full().bg(t.background).text_color(t.foreground)
      .track_focus(this.list.handle)
      .on_mouse_down("left", (_e, cx) => { this.list.focus(); settle(cx); })
      .on_key_down((e, cx) => this.onKey(e, { rows, chips }, cx))
      .child(h_flex().h(40).px(12).gap(8).items_center().flex_none()
        .child(div().text_size(13).font_semibold().child("News"))
        .child(div().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(status))
        .when(bad.length > 0 && !this.busy, el => el.child(div().id("news-failed").flex_none().text_size(11.5).text_color(ERROR)
          .tooltip(`Failed: ${bad.map(s => `${s.name} (${this.cache[s.id]?.error})`).join(", ")}`).child(`· ${bad.length} failed`)))
        .child(div().flex_1())
        .child(iconButton("news-refresh", "refresh", this.busy ? "Loading…" : "Refresh", () => this.kick(true), this.busy || !sources.length, this.refreshBtn))
        .child(iconButton("news-sources", "sliders", "Manage sources", () => this.openSources(), false, this.sourcesBtn)))
      .when(chips.length > 0, el => el.child(picker))
      .child(div().h(1).w_full().bg(t.border).flex_none())
      .child(list);
    // While open, a clear backdrop over the panel takes the next press (picker included) and only closes the list,
    // so a press on a news row doesn't also open it. A press outside the panel closes it through on_mouse_down_out.
    const close = (_e, cx) => { cx.stop_propagation(); toggleMenu(false, cx); };
    if (this.menuOpen && chips.length) root
      .child(div().id("news-category-backdrop").absolute().inset_0().on_mouse_down("left", close).on_mouse_down("right", close))
      .child(menu().on_mouse_down_out((_e, cx) => toggleMenu(false, cx)));
    else this.menuOpen = false;
    return root;
  }

  // Rows per category for the drop-down, worked out only while it is open and cached until the items change.
  counts(chips, sources) {
    const key = `${this.version}|${this.sig}`;
    if (this.countMemo?.key !== key) {
      const m = new Map();
      for (const c of chips) m.set(c.id, c.id === this.category ? this.rows(sources).length : itemsFor(c.id, sources, this.cache).length);
      this.countMemo = { key, m };
    }
    return this.countMemo.m;
  }
}
