// "Kelola sumber" dialog: every source with an on/off switch, grouped by category; the person's own feeds can be
// removed (click twice). "+ Sumber" opens the add form: URL, name and a category (an existing one or a new one).
// Saving fetches the URL once and only stores it when it parses as RSS/Atom with at least one item.
// The config lives in shared(CONFIG_KEY), so the panel follows every change at once.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme, shared, setShared, checking } from "herdr";
import { R, framed } from "./style.js";
import { ICON, ERROR } from "./panel.js";
import { CONFIG_KEY, normalize, allSources, categoryOptions, validateSource, addSource, removeSource, toggleSource, categoryId, NAME_MAX, CATEGORY_MAX } from "./config.js";
import { parseFeed } from "./feed.js";
import { getText } from "./net.js";
import { hostOf } from "./text.js";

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
    const input = (placeholder, key) => {
      const s = InputState.new({ value: "", placeholder });
      s.on("focus", (_e, cx) => { this.focusOn = key; cx.notify(); });
      s.on("blur", (_e, cx) => { if (this.focusOn === key) this.focusOn = ""; cx.notify(); });
      s.on("change", (_e, cx) => { if (this.error) { this.error = ""; cx.notify(); } });
      s.on("submit", (_e, cx) => this.next(key, cx));
      return s;
    };
    this.url = input("https://contoh.com/feed", "url");
    this.name = input(`Nama (maks ${NAME_MAX})`, "name");
    this.newCategory = input(`Kategori baru (maks ${CATEGORY_MAX})`, "category");
  }

  // Enter in URL goes to Nama; Enter in Nama saves (or goes to a new category's field when that's picked).
  next(key, cx) {
    if (key === "url") this.name.focus();
    else if (key === "name" && this.pick === NEW && !this.newCategory.value().trim()) this.newCategory.focus();
    else this.save(cx);
  }

  // Tab / Shift-Tab between the fields.
  cycle(back) {
    const order = [["url", this.url], ["name", this.name], ...(this.pick === NEW ? [["category", this.newCategory]] : [])];
    const at = order.findIndex(([k]) => k === this.focusOn);
    const to = at < 0 ? 0 : (at + (back ? -1 : 1) + order.length) % order.length;
    order[to][1].focus();
  }

  close() { this.closed = true; }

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
        if (!feed.items.length) error = "Feed kosong (tidak ada item)";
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

  render() { return framed(theme(), this.body()); }

  body() {
    const t = theme();
    return v_flex().id("news-sources").relative().size_full().track_focus(this.handle).p(18).gap(12).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (this.mode === "add" && e.key === "tab") { cx.stop_propagation(); this.cycle(e.modifiers?.shift); return; }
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
        .child(div().text_size(15).font_semibold().child(add ? "Tambah sumber" : "Kelola sumber"))
        .child(div().text_size(11.5).text_color(t.dim).truncate().child(add ? "Feed RSS atau Atom, alamat https://" : "Nyalakan, matikan, atau tambah feed sendiri")))
      .child(div().flex_1())
      .when(!add, el => el.child(div().id("news-add-source").h(24).px(10).flex_none().flex().items_center().rounded(R(12)).cursor_pointer()
        .bg(t.solid).text_color(t.solid_foreground).text_size(11.5).font_semibold().hover(s => s.opacity(0.85))
        .accessibility_label("Tambah sumber").on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); this.startAdd(cx); }).child("+ Sumber")))
      .child(h_flex().id("news-sources-esc").h(22).px(8).items_center().rounded(R(6)).border_1().border_color(t.input).bg(t.raised)
        .text_size(11).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
        .accessibility_label(add ? "Kembali" : "Tutup").tooltip(add ? "Kembali (Esc)" : "Tutup (Esc)")
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); if (add) this.back(cx); else this.dismiss(); })
        .child("Esc"));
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
      .accessibility_label(on ? "Matikan" : "Nyalakan")
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(div().size(12).rounded(R(6)).bg(on ? t.accent : t.dim));

    const row = (g, s, last) => {
      const on = !off.has(s.id);
      const flip = cx => { this.armed = ""; this.write(toggleSource(this.config(), s.id, !on)); cx.notify(); };
      const shared2 = s.categories.length > 1 ? ` · juga di ${s.categories.filter(c => c !== g.id).map(c => categoryOptions(config).find(o => o.id === c)?.label ?? c).join(", ")}` : "";
      const armed = this.armed === s.id;
      return h_flex().id(`news-src-${g.id}-${s.id}`).h(44).flex_none().px(12).gap(10).items_center()
        .when(!last, el => el.border_b(1).border_color(t.border))
        .cursor_pointer().hover(st => st.bg(t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); flip(cx); })
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(12.5).truncate().text_color(on ? t.foreground : t.dim).child(s.name))
          .child(div().text_size(11).truncate().text_color(t.dim).child(`${hostOf(s.url)}${s.custom ? " · milik sendiri" : ""}${shared2}`)))
        .when(Boolean(s.custom), el => el.child(div().id(`news-del-${g.id}-${s.id}`).h(26).flex_none().flex().items_center().justify_center()
          .rounded(R(6)).cursor_pointer().text_size(11.5).font_medium()
          .when(armed, e2 => e2.px(10).bg(ERROR).text_color(t.solid_foreground).hover(st => st.opacity(0.9)).child("Hapus?"))
          .when(!armed, e2 => e2.w(26).text_color(t.muted).hover(st => st.bg("#ef444426").text_color(ERROR)).child(svg(`${ICON}/trash.svg`).size(13)))
          .accessibility_label(armed ? "Konfirmasi hapus" : "Hapus sumber").tooltip(armed ? "Klik lagi untuk menghapus" : "Hapus sumber")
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
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${activeCount} dari ${sources.length} sumber aktif · ${config.custom.length} milik sendiri`))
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

    const chip = (key, label) => {
      const on = this.pick === key;
      return div().id(`news-pick-${key === NEW ? "new" : categoryId(key)}`).h(24).px(10).flex_none().flex().items_center().rounded(R(12)).cursor_pointer()
        .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : "#00000000")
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
    const primary = h_flex().id("news-save-source").h(30).px(14).items_center().flex_none().rounded(R(6)).border_1().border_color(t.accent).bg(t.accent)
      .text_size(12).font_medium().text_color(t.accent_foreground ?? t.background).opacity(busy ? 0.6 : 1)
      .on_mouse_down("left", stop)
      .when(!busy, el => el.cursor_pointer().hover(s => s.opacity(0.9)).on_click((_e, cx) => { cx.stop_propagation(); this.save(cx); }))
      .child(busy ? "Mengecek…" : "Simpan");
    const cancel = h_flex().id("news-cancel-source").h(30).px(12).items_center().flex_none().rounded(R(6)).border_1().border_color(t.input).bg(t.raised)
      .text_size(12).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.back(cx); }).child("Batal");

    return v_flex().id("news-add-form").flex_1().min_h(0).gap(14).overflow_y_scrollbar()
      .child(field("URL feed", input(this.url, "url")))
      .child(field("Nama", input(this.name, "name")))
      .child(field("Kategori", v_flex().gap(8)
        .child(h_flex().gap(6).flex_wrap().children(categoryOptions(config).map(c => chip(c.label, c.label))).child(chip(NEW, "+ Kategori baru")))
        .when(this.pick === NEW, el => el.child(input(this.newCategory, "category")))))
      .child(div().flex_none().min_h(18).text_size(12).text_color(this.error ? ERROR : t.dim)
        .child(this.error || (busy ? "Mengambil feed untuk memastikan alamatnya benar…" : "Feed diambil sekali untuk dicek sebelum disimpan.")))
      .child(h_flex().flex_none().gap(8).child(div().flex_1()).child(cancel).child(primary));
  }
}
