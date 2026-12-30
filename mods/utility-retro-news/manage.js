// "Manage sources" dialog: every source with an on/off switch, grouped by category; the person's own feeds can be
// removed (click twice). "+ Source" opens the add form: URL, name and a category (an existing one or a new one).
// Saving fetches the URL once and only stores it when it parses as RSS/Atom with at least one item.
// The config lives in shared(CONFIG_KEY), so the panel follows every change at once.
// Keyboard, list: Tab moves "+ Source" -> Esc -> sources; Up/Down/Home/End move, Space/Enter turns the source
// on or off, Delete on your own feed arms it and Delete/Enter again removes it. Add form: Tab moves URL -> Name
// -> Category (Left/Right pick) -> New category -> Cancel -> Save; Enter moves on / saves.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme, shared, setShared, checking } from "herdr";
import { R, framed } from "./style.js";
import { ICON, ERROR } from "./panel.js";
import { CONFIG_KEY, normalize, allSources, categoryOptions, validateSource, addSource, removeSource, toggleSource, categoryId, NAME_MAX, CATEGORY_MAX } from "./config.js";
import { parseFeed } from "./feed.js";
import { getText } from "./net.js";
import { hostOf } from "./text.js";
import { stop as focusStop, release, cycle, isTab, isPress, listMove, button, ring } from "./kbd.js";

const NEW = "__new__";

export class Manage {
  init(cx) {
    this.mode = "list";       // or "add"
    this.armed = "";          // custom source id waiting for the second delete click
    this.checkingUrl = false;
    this.error = "";
    this.pick = "";           // chosen category label, or NEW
    this.focusOn = "";
    this.attempt = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.stops = { add: focusStop(cx), esc: focusStop(cx), chips: focusStop(cx), cancel: focusStop(cx), save: focusStop(cx) };
    this.cursor = "";         // "<category>-<source>" row the keyboard is on
    const input = (placeholder, key) => {
      const s = InputState.new({ value: "", placeholder });
      s.on("focus", (_e, cx) => { this.focusOn = key; cx.notify(); });
      s.on("blur", (_e, cx) => { if (this.focusOn === key) this.focusOn = ""; cx.notify(); });
      s.on("change", (_e, cx) => { if (this.error) { this.error = ""; cx.notify(); } });
      s.on("submit", (_e, cx) => this.next(key, cx));
      return s;
    };
    this.url = input("https://example.com/feed", "url");
    this.name = input(`Name (${NAME_MAX} max)`, "name");
    this.newCategory = input(`New category (${CATEGORY_MAX} max)`, "category");
  }

  // Enter in URL goes to Nama; Enter in Nama saves (or goes to a new category's field when that's picked).
  next(key, cx) {
    if (key === "url") this.name.focus();
    else if (key === "name" && this.pick === NEW && !this.newCategory.value().trim()) this.newCategory.focus();
    else this.save(cx);
  }

  // Tab / Shift-Tab between the fields.
  cycle(back) {
    const fieldStop = (key, state) => ({ focus: () => state.focus(), is: () => this.focusOn === key });
    const s = this.stops;
    cycle([fieldStop("url", this.url), fieldStop("name", this.name), s.chips,
      this.pick === NEW ? fieldStop("category", this.newCategory) : null, s.cancel, this.checkingUrl ? null : s.save], back);
  }

  close() { this.closed = true; release(Object.values(this.stops)); }

  config() { return normalize(shared(CONFIG_KEY)); }
  write(config) { if (!checking()) setShared(CONFIG_KEY, config); }

  dismiss() { this.closed = true; closeOverlay(props().overlay); }

  startAdd(cx) {
    this.mode = "add";
    this.error = "";
    this.pick = "";
    this.url.set_value("");
    this.name.set_value("");
    this.newCategory.set_value("");
    this.url.focus();
    cx.notify();
  }

  back(cx) {
    this.mode = "list";
    this.error = "";
    this.attempt++;           // an in-flight check is ignored
    this.checkingUrl = false;
    this.handle.focus();
    cx.notify();
  }

  save(cx) {
    if (this.checkingUrl) return;
    const category = this.pick === NEW ? this.newCategory.value() : this.pick;
    const v = validateSource({ url: this.url.value(), name: this.name.value(), category }, this.config());
    if (v.error) { this.error = v.error; cx.notify(); return; }
    this.error = "";
    this.checkingUrl = true;
    const attempt = ++this.attempt;
    cx.notify();
    cx.spawn(async acx => {
      let error = "";
      try {
        const { text } = await getText(v.source.url, acx);
        const feed = parseFeed(text, { url: v.source.url });
        if (!feed.items.length) error = "The feed is empty (no items)";
      } catch (e) { error = String(e?.message ?? e).slice(0, 60); }
      if (this.closed || attempt !== this.attempt) return;
      this.checkingUrl = false;
      if (error) { this.error = error; acx.notify(); return; }
      // Check again: the config may have changed while the feed loaded.
      const now = this.config();
      const again = validateSource(v.source, now);
      if (again.error) { this.error = again.error; acx.notify(); return; }
      this.write(addSource(now, again.source));
      this.mode = "list";
      this.handle.focus();
      acx.notify();
    });
  }

  // The rows in screen order, as [group, source].
  rows() {
    const config = this.config();
    const sources = allSources(config);
    return categoryOptions(config).flatMap(c => sources.filter(s => s.categories.includes(c.id)).map(s => [c, s]));
  }

  listKey(e, cx) {
    const rows = this.rows();
    const key = ([g, s]) => `${g.id}-${s.id}`;
    const at = rows.findIndex(r => key(r) === this.cursor);
    const to = listMove(e, at, rows.length);
    if (to !== null) { cx.stop_propagation(); this.armed = ""; this.cursor = key(rows[to]); cx.notify(); return true; }
    if (at < 0) return false;
    const [, src] = rows[at];
    const m = e.modifiers ?? {};
    const plain = !m.platform && !m.control && !m.alt && !m.shift;
    if (e.key === "escape" && this.armed) { cx.stop_propagation(); this.armed = ""; cx.notify(); return true; }
    if (src.custom && plain && (e.key === "delete" || e.key === "backspace" || (e.key === "enter" && this.armed === src.id))) {
      cx.stop_propagation();
      if (this.armed === src.id) { this.armed = ""; this.write(removeSource(this.config(), src.id)); }
      else {
        this.armed = src.id;
        cx.timer.after(3000, acx => { if (this.armed === src.id && !this.closed) { this.armed = ""; acx.notify(); } });
      }
      cx.notify();
      return true;
    }
    if (isPress(e)) {
      cx.stop_propagation();
      const on = !normalize(shared(CONFIG_KEY)).disabled.includes(src.id);
      this.armed = "";
      this.write(toggleSource(this.config(), src.id, !on));
      cx.notify();
      return true;
    }
    return false;
  }

  chipKey(e, cx) {
    const m = e.modifiers ?? {};
    if ((e.key !== "left" && e.key !== "right") || m.platform || m.control || m.alt || m.shift) return;
    cx.stop_propagation();
    const keys = [...categoryOptions(this.config()).map(c => c.label), NEW];
    const i = keys.indexOf(this.pick);
    this.pick = keys[i < 0 ? 0 : (i + (e.key === "right" ? 1 : -1) + keys.length) % keys.length];
    this.error = "";
    cx.notify();
  }

  render() { return framed(theme(), this.body()); }

  body() {
    const t = theme();
    return v_flex().id("news-sources").relative().size_full().track_focus(this.handle).p(18).gap(12).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (this.mode === "add" && e.key === "tab") { cx.stop_propagation(); this.cycle(e.modifiers?.shift); cx.notify(); return; }
        if (this.mode === "list" && isTab(e)) {
          cx.stop_propagation();
          cycle([this.stops.add, this.stops.esc, { focus: () => this.handle.focus(), is: () => this.handle.is_focused() }], e.modifiers.shift, cx);
          return;
        }
        if (this.mode === "add" && this.stops.chips.is()) { this.chipKey(e, cx); if (e.key !== "escape") return; }
        if (this.mode === "list" && this.handle.is_focused() && this.listKey(e, cx)) return;
        if (e.key !== "escape") return;
        cx.stop_propagation();
        if (this.mode === "add") this.back(cx); else this.dismiss();
      })
      .child(this.header(t))
      .child(this.mode === "add" ? this.form(t) : this.list(t));
  }

  header(t) {
    const stop = (_e, cx) => cx.stop_propagation();
    const add = this.mode === "add";
    return h_flex().h(36).flex_none().items_center().gap(10)
      .child(div().size(28).flex_none().flex().items_center().justify_center().rounded(R(7)).border_1().border_color(t.input).bg(t.raised)
        .child(svg(`${ICON}/news.svg`).size(15).text_color(t.accent)))
      .child(v_flex().min_w(0)
        .child(div().text_size(15).font_semibold().child(add ? "Add source" : "Manage sources"))
        .child(div().text_size(11.5).text_color(t.dim).truncate().child(add ? "An RSS or Atom feed at an https:// address" : "Turn sources on or off, or add your own feeds")))
      .child(div().flex_1())
      .when(!add, el => el.child(button(div().id("news-add-source").h(24).px(10).flex_none().flex().items_center().rounded(R(12)).cursor_pointer()
        .border_2().border_color(t.solid).bg(t.solid).text_color(t.solid_foreground).text_size(11.5).font_semibold().hover(s => s.opacity(0.85))
        .accessibility_label("Add source").on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); this.startAdd(cx); }).child("+ Source"), this.stops.add, t, cx => this.startAdd(cx))))
      .child(button(h_flex().id("news-sources-esc").h(22).px(8).items_center().rounded(R(6)).border_1().border_color(t.input).bg(t.raised)
        .text_size(11).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
        .accessibility_label(add ? "Back" : "Close").tooltip(add ? "Back (Esc)" : "Close (Esc)")
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); if (add) this.back(cx); else this.dismiss(); })
        .child("Esc"), this.stops.esc, t, cx => { if (add) this.back(cx); else this.dismiss(); }));
  }

  list(t) {
    const stop = (_e, cx) => cx.stop_propagation();
    const config = this.config();
    const off = new Set(config.disabled);
    const sources = allSources(config);
    const groups = categoryOptions(config).map(c => ({ ...c, sources: sources.filter(s => s.categories.includes(c.id)) })).filter(g => g.sources.length);

    const toggle = (id, on, action) => h_flex().id(id).w(36).h(20).px(3).flex_none().items_center()
      .when(on, el => el.justify_end())
      .rounded(R(10)).border_1().border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).cursor_pointer()
      .accessibility_label(on ? "Turn off" : "Turn on")
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(div().size(12).rounded(R(6)).bg(on ? t.accent : t.dim));

    const row = (g, s, last) => {
      const on = !off.has(s.id);
      const flip = cx => { this.armed = ""; this.write(toggleSource(this.config(), s.id, !on)); cx.notify(); };
      const shared2 = s.categories.length > 1 ? ` · also in ${s.categories.filter(c => c !== g.id).map(c => categoryOptions(config).find(o => o.id === c)?.label ?? c).join(", ")}` : "";
      const armed = this.armed === s.id;
      const here = this.cursor === `${g.id}-${s.id}`;
      return h_flex().id(`news-src-${g.id}-${s.id}`).h(44).flex_none().px(12).gap(10).items_center()
        .when(!last, el => el.border_b(1).border_color(t.border))
        .when(here, el => el.bg(this.handle.is_focused() ? t.selected : t.hover))
        .cursor_pointer().hover(st => st.bg(t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); this.cursor = `${g.id}-${s.id}`; this.handle.focus(); flip(cx); })
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(12.5).truncate().text_color(on ? t.foreground : t.dim).child(s.name))
          .child(div().text_size(11).truncate().text_color(t.dim).child(`${hostOf(s.url)}${s.custom ? " · yours" : ""}${shared2}`)))
        .when(Boolean(s.custom), el => el.child(div().id(`news-del-${g.id}-${s.id}`).h(26).flex_none().flex().items_center().justify_center()
          .rounded(R(6)).cursor_pointer().text_size(11.5).font_medium()
          .when(armed, e2 => e2.px(10).bg(ERROR).text_color(t.solid_foreground).hover(st => st.opacity(0.9)).child("Delete?"))
          .when(!armed, e2 => e2.w(26).text_color(t.muted).hover(st => st.bg("#ef444426").text_color(ERROR)).child(svg(`${ICON}/trash.svg`).size(13)))
          .accessibility_label(armed ? "Confirm delete" : "Delete source").tooltip(armed ? "Click again to delete" : "Delete source")
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            if (!armed) {
              this.armed = s.id;
              cx.timer.after(3000, acx => { if (this.armed === s.id && !this.closed) { this.armed = ""; acx.notify(); } });
            } else { this.armed = ""; this.write(removeSource(this.config(), s.id)); }
            cx.notify();
          })))
        .child(toggle(`news-tg-${g.id}-${s.id}`, on, flip));
    };

    const activeCount = sources.filter(s => !off.has(s.id)).length;
    return v_flex().flex_1().min_h(0).gap(8)
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${activeCount} of ${sources.length} sources on · ${config.custom.length} yours`))
      .child(v_flex().id("news-src-list").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").gap(12).pr(4)
        .children(groups.map(g => v_flex().flex_none().gap(6)
          .child(div().text_size(12).font_semibold().text_color(t.muted).child(g.label))
          .child(v_flex().flex_none().rounded(R(9)).border_1().border_color(t.input).bg(t.raised).overflow_hidden()
            .children(g.sources.map((s, i) => row(g, s, i === g.sources.length - 1)))))));
  }

  form(t) {
    const stop = (_e, cx) => cx.stop_propagation();
    const config = this.config();
    const field = (label, el) => v_flex().flex_none().gap(6).child(div().text_size(12).font_semibold().child(label)).child(el);
    const input = (state, key) => Input.new(state).h(32).px(8).rounded(R(6)).border_1()
      .border_color(this.focusOn === key ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground);

    const options = [...categoryOptions(config).map(c => c.label), NEW];
    const holder = options.includes(this.pick) ? this.pick : options[0];
    const chip = (key, label) => {
      const on = this.pick === key;
      return div().id(`news-pick-${key === NEW ? "new" : categoryId(key)}`).h(24).px(10).flex_none().flex().items_center().rounded(R(12)).cursor_pointer()
        .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : "#00000000")
        .when(key === holder, el => ring(el.track_focus(this.stops.chips.handle), t, 2))
        .text_size(11.5).text_color(on ? t.foreground : t.muted).font_medium()
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          this.pick = key;
          this.error = "";
          if (key === NEW) this.newCategory.focus();
          cx.notify();
        })
        .child(label);
    };

    const busy = this.checkingUrl;
    const primary = button(h_flex().id("news-save-source").h(30).px(14).items_center().flex_none().rounded(R(6)).border_2().border_color(t.accent).bg(t.accent)
      .text_size(12).font_medium().text_color(t.accent_foreground ?? t.background).opacity(busy ? 0.6 : 1)
      .on_mouse_down("left", stop)
      .when(!busy, el => el.cursor_pointer().hover(s => s.opacity(0.9)).on_click((_e, cx) => { cx.stop_propagation(); this.save(cx); }))
      .child(busy ? "Checking…" : "Save"), this.stops.save, t, cx => this.save(cx))
      .focus(s => s.border_color(t.foreground));
    const cancel = button(h_flex().id("news-cancel-source").h(30).px(12).items_center().flex_none().rounded(R(6)).border_2().border_color(t.input).bg(t.raised)
      .text_size(12).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.back(cx); }).child("Cancel"), this.stops.cancel, t, cx => this.back(cx));

    return v_flex().id("news-add-form").flex_1().min_h(0).gap(14).overflow_y_scrollbar()
      .child(field("URL feed", input(this.url, "url")))
      .child(field("Name", input(this.name, "name")))
      .child(field("Category", v_flex().gap(8)
        .child(h_flex().gap(6).flex_wrap().children(categoryOptions(config).map(c => chip(c.label, c.label))).child(chip(NEW, "+ New category")))
        .when(this.pick === NEW, el => el.child(input(this.newCategory, "category")))))
      .child(div().flex_none().min_h(18).text_size(12).text_color(this.error ? ERROR : t.dim)
        .child(this.error || (busy ? "Fetching the feed to make sure the address works…" : "The feed is fetched once to check it before it is saved.")))
      .child(h_flex().flex_none().gap(8).child(div().flex_1()).child(cancel).child(primary));
  }
}
