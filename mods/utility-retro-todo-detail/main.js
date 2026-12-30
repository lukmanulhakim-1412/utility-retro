import { R, framed } from "./style.js";
// Detail window for one todo: title, deadline, notes. Props: { todo, owner }.
// The answer goes back to the Todo panel through shared("utility-retro-todo.reply"); Esc and Close send nothing.
// The deadline is five dropdowns (day, month, year, hour, minute). Each list opens inside this
// window, right under its button.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Editor, EditorState, ScrollHandle } from "gpui-base";
import { props, closeOverlay, setShared, theme } from "herdr";
import { parseDeadline, PRIORITIES } from "./model.js";
import { field, stop as kstop, release, cycle, isTab, button as kbutton, bindTabOut, tabOut, onTabOut } from "./kbd.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const pad = n => String(n).padStart(2, "0");
const h12 = h => h % 12 || 12;
const daysIn = (m, y) => new Date(y ?? 2024, m ?? 1, 0).getDate();

// Dropdown buttons, left to right: width of each and the gap between them.
const PAD = 18, GAP = 6, COLON = 4, SEP = 16; // SEP: extra space between the date and the time
const WIDTH = { d: 56, m: 96, y: 66, h: 50, mi: 50, ap: 58, p: 150 };
const LEFT = (() => {
  const d = PAD, m = d + WIDTH.d + GAP, y = m + WIDTH.m + GAP, h = y + WIDTH.y + 2 * GAP + SEP, mi = h + WIDTH.h + GAP + COLON + GAP;
  return { d, m, y, h, mi, ap: mi + WIDTH.mi + GAP, p: PAD };
})();
// Top of the list: just under the dropdown row.
// Notes frame: the editor keeps a gutter on its left, so it is pulled back by NOTES_PULL and widened by the same
// amount, leaving its scrollbar NOTES_RIGHT px from the frame's right edge. WINDOW_WIDTH is the width given to openOverlay.
const WINDOW_WIDTH = 500, NOTES_PULL = 16, NOTES_RIGHT = 4;
const NOTES_INNER = WINDOW_WIDTH - 2 * PAD - 2;
const ITEM_H = 28;
const LIST_TOP = 188, LIST_MAX = 232;
// The priority row sits one label plus one dropdown (66 px) lower.
const LIST_TOP_P = LIST_TOP + 66;

export default class TodoDetail extends View {
  init(_props, cx) {
    bindTabOut(cx); // Tab in the multi-line editor moves on instead of indenting
    const todo = props()?.todo ?? { id: "", title: "", deadline: null, notes: "" };
    this.todo = todo;
    this.title = todo.title;
    this.notes = todo.notes ?? "";
    this.error = "";
    this.focus = "title";
    this.openField = null;
    this.priority = Object.hasOwn(PRIORITIES, todo.priority) ? todo.priority : null;
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();

    // d, m (1-12), y, h, mi: numbers, or null when not chosen. No d/m/y means no deadline.
    this.when = { d: null, m: null, y: null, h: null, mi: null };
    if (todo.deadline) {
      const dt = new Date(todo.deadline.at);
      this.when = { d: dt.getDate(), m: dt.getMonth() + 1, y: dt.getFullYear(),
        h: todo.deadline.timed ? dt.getHours() : null, mi: todo.deadline.timed ? dt.getMinutes() : null };
    }

    this.listScroll = 0;
    this.query = "";

    this.hi = 0; // highlighted row of the open list
    this.s = {};
    for (const k of ["clear", "d", "m", "y", "h", "mi", "ap", "p", "del", "close", "save"]) this.s[k] = kstop(cx);
    this.f = {};

    this.titleInput = InputState.new({ value: this.title, placeholder: "Title" });
    this.titleInput.on("change", (_e, cx) => { this.title = this.titleInput.value(); this.error = ""; cx.notify(); });
    this.titleInput.on("focus", (_e, cx) => { this.focus = "title"; this.f.title.focused = true; cx.notify(); });
    this.titleInput.on("blur", (_e, cx) => { if (this.focus === "title") this.focus = ""; this.f.title.focused = false; cx.notify(); });
    this.titleInput.on("submit", (_e, cx) => this.save(cx));
    // Notes use the editor (multi-line, scrolls on its own). Its text is read when saving.
    this.notesEditor = EditorState.new({ language: "text", readonly: false, line_numbers: false, value: this.notes });
    this.notesEditor.set_soft_wrap(true);
    this.notesEditor.on("focus", (_e, cx) => { this.focus = "notes"; this.openField = null; this.f.notes.focused = true; cx.notify(); });
    this.notesEditor.on("blur", (_e, cx) => { if (this.focus === "notes") this.focus = ""; this.f.notes.focused = false; cx.notify(); });

    this.f.title = field(this.titleInput, { listen: false });
    this.f.notes = field(this.notesEditor, { listen: false });

    this.titleInput.focus();
    cx.timer.after(600, () => this.titleInput.focus());
  }

  close() { release(Object.values(this.s ?? {})); }

  // Everything Tab visits, in screen order.
  order() {
    const w = this.when, hasDate = w.d !== null && w.m !== null && w.y !== null, s = this.s;
    return [this.f.title, hasDate && s.clear, s.d, s.m, s.y, s.h, s.mi, s.ap, s.p, this.f.notes, s.del, s.close, s.save];
  }

  // Keys while a list is open: Up/Down/Home/End/PageUp/PageDown move the highlight. Returns true when handled.
  listKey(e, cx) {
    const n = this.filtered(this.openField).length, k = e.key, m = e.modifiers ?? {};
    if (m.platform || m.control || m.alt) return false;
    let hi = this.hi;
    if (k === "down") hi = Math.min(n - 1, hi + 1);
    else if (k === "up") hi = Math.max(0, hi - 1);
    else if (k === "home") hi = 0;
    else if (k === "end") hi = n - 1;
    else if (k === "pagedown") hi = Math.min(n - 1, hi + 8);
    else if (k === "pageup") hi = Math.max(0, hi - 8);
    else return false;
    this.hi = Math.max(0, hi);
    const total = n * ITEM_H, view = Math.min(total, LIST_MAX), top = this.hi * ITEM_H;
    if (top < this.listScroll) this.listScroll = top;
    else if (top + ITEM_H > this.listScroll + view) this.listScroll = top + ITEM_H - view;
    cx.notify();
    return true;
  }

  closeList(cx) {
    const field = this.openField;
    this.openField = null; this.query = "";
    this.s[field]?.focus();
    cx.notify();
  }

  reply(payload) {
    const p = props();
    setShared("utility-retro-todo.reply", { owner: p.owner, at: Date.now(), ...payload });
    closeOverlay(p.overlay);
  }

  // Text for parseDeadline, "" when there is no date.
  deadlineText() {
    const { d, m, y, h, mi } = this.when;
    if (d === null || m === null || y === null) return "";
    const day = `${y}-${pad(m)}-${pad(d)}`;
    return h === null ? day : `${day} ${pad(h)}:${pad(mi ?? 0)}`;
  }

  save(cx) {
    const title = this.title.trim();
    if (!title) { this.error = "Title can't be empty"; return cx.notify(); }
    let deadline;
    try { deadline = parseDeadline(this.deadlineText()); } catch (e) { this.error = e.message; return cx.notify(); }
    this.reply({ action: "save", todo: { ...this.todo, title, deadline, priority: this.priority, notes: this.notesEditor.value().trimEnd() } });
  }

  options(field) {
    const w = this.when, none = { value: null, label: "—" };
    const now = new Date();
    if (field === "p") return [{ value: null, label: "None" }, ...Object.entries(PRIORITIES).map(([value, p]) => ({ value, label: p.label, color: p.color }))];
    if (field === "d") return [none, ...Array.from({ length: daysIn(w.m, w.y) }, (_, i) => ({ value: i + 1, label: String(i + 1) }))];
    if (field === "m") return [none, ...MONTHS.map((label, i) => ({ value: i + 1, label }))];
    if (field === "y") {
      const from = Math.min(now.getFullYear() - 1, w.y ?? Infinity), to = Math.max(now.getFullYear() + 10, w.y ?? 0);
      return [none, ...Array.from({ length: to - from + 1 }, (_, i) => ({ value: from + i, label: String(from + i) }))];
    }
    if (field === "h") return [none, ...[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(v => ({ value: v, label: pad(v) }))];
    if (field === "ap") return [{ value: "AM", label: "AM" }, { value: "PM", label: "PM" }];
    const mins = new Set(Array.from({ length: 12 }, (_, i) => i * 5));
    mins.add(59);
    if (w.mi !== null) mins.add(w.mi);
    return [{ value: null, label: "00" }, ...[...mins].sort((a, b) => a - b).map(v => ({ value: v, label: pad(v) }))];
  }

  // The options that match what was typed: "2" in the day list leaves 2 and 20-29. Month names match by their first letters.
  filtered(field) {
    const all = this.options(field), q = this.query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(o => o.value !== null && (String(o.label).toLowerCase().startsWith(q) || (field !== "p" && /^\d+$/.test(q) && String(o.value).startsWith(q))));
  }

  typeAhead(e, cx) {
    if (!this.openField || e.modifiers?.platform || e.modifiers?.control || e.modifiers?.alt) return false;
    const k = e.key;
    if (k === "backspace") this.query = this.query.slice(0, -1);
    else if (k === "enter") {
      const first = this.filtered(this.openField)[this.hi];
      if (first) this.choose(this.openField, first.value, cx);
      return true;
    } else if (k.length === 1 && /[0-9a-z]/i.test(k)) this.query += k;
    else return false;
    this.listScroll = 0;
    this.hi = 0;
    cx.notify();
    return true;
  }

  toggle(field, cx) {
    this.openField = this.openField === field ? null : field;
    this.query = "";
    if (this.openField) this.handle.focus();
    cx.notify();
    if (!this.openField) return;
    const list = this.options(field), at = list.findIndex(o => o.value === this.current(field));
    this.hi = Math.max(0, at);
    this.listScroll = at > 3 ? Math.min((at - 3) * ITEM_H, Math.max(0, list.length * ITEM_H + 8 - LIST_MAX)) : 0;
  }

  current(field) {
    if (field === "p") return this.priority;
    const h = this.when.h;
    if (field === "h") return h === null ? null : h12(h);
    if (field === "ap") return h === null ? null : h >= 12 ? "PM" : "AM";
    return this.when[field];
  }

  choose(field, value, cx) {
    if (field === "p") { this.priority = value; this.openField = null; this.query = ""; this.s.p.focus(); cx.notify(); return; }
    let w = this.when;
    const today = new Date();
    if (["d", "m", "y"].includes(field)) {
      if (value === null) { w = this.when = { d: null, m: null, y: null, h: null, mi: null }; }
      else {
        // Choosing any part of the date fills the rest with today, 23:59.
        if (w.d === null || w.m === null || w.y === null) {
          w.d ??= today.getDate(); w.m ??= today.getMonth() + 1; w.y ??= today.getFullYear();
          if (w.h === null) { w.h = 23; w.mi = 59; }
        }
        w[field] = value;
        w.d = Math.min(w.d, daysIn(w.m, w.y));
      }
    } else if (field === "h") {
      w.h = value === null ? null : (value % 12) + ((w.h ?? 0) >= 12 ? 12 : 0);
      if (value === null) w.mi = null; else w.mi ??= 0;
    } else if (field === "ap") {
      w.h = ((w.h ?? 0) % 12) + (value === "PM" ? 12 : 0);
      w.mi ??= 0;
    } else {
      if (w.h === null && value !== null) w.h = 0;
      w.mi = value ?? (w.h === null ? null : 0);
    }
    this.error = "";
    this.openField = null;
    this.query = "";
    this.s[field]?.focus();
    cx.notify();
  }

  // One option list. The wheel moves it by hand (listScroll), and a slim thumb shows where it is.
  scrollList(t, field, options, stop) {
    if (!options.length) return div().h(ITEM_H).px(8).flex().items_center().text_color(t.dim).child("No match");
    const total = options.length * ITEM_H, view = Math.min(total, LIST_MAX), max = Math.max(0, total - view);
    this.listScroll = Math.max(0, Math.min(this.listScroll, max));
    const thumb = Math.max(18, view * view / total), top = max ? (view - thumb) * this.listScroll / max : 0;
    return div().id(`list-scroll-${field}`).relative().h(view).overflow_hidden()
      .on_scroll_wheel((e, cx) => {
        this.listScroll = Math.max(0, Math.min(this.listScroll - e.delta.y, max));
        cx.stop_propagation(); cx.notify();
      })
      .child(v_flex().w_full().mt(-this.listScroll)
        .children(options.map((o, i) => h_flex().id(`opt-${field}-${i}`).h(ITEM_H).px(8).flex_none().items_center().rounded(R(6)).cursor_pointer()
          .border_1().border_color(i === this.hi ? t.accent : "#00000000")
          .bg(o.value === this.current(field) ? t.selected : "#00000000").hover(s => s.bg(t.hover))
          .text_color(o.value === null ? t.dim : t.foreground)
          .on_mouse_down("left", stop)
          .gap(8).on_click((_e, cx) => { cx.stop_propagation(); this.choose(field, o.value, cx); })
          .when(Boolean(o.color), el => el.child(div().size(8).flex_none().rounded(R(4)).bg(o.color))).child(o.label))))
      .when(max > 0, el => el.child(div().absolute().right(0).top(top).w(3).h(thumb).bg(t.dim)));
  }

  render() { return framed(theme(), this.renderBody()); }

  renderBody() {
    const t = theme(), w = this.when;
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, text, kind, action, st) => kbutton(h_flex().id(id).h(32).px(14).items_center().rounded(R(8)).border_1()
      .border_color(kind === "primary" ? t.solid : t.input).bg(kind === "primary" ? t.solid : t.raised)
      .text_color(kind === "primary" ? t.solid_foreground : kind === "danger" ? "#ef4444" : t.foreground)
      .text_size(12.5).font_medium().cursor_pointer().hover(s => s.opacity(0.88))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }), st, t, action).child(text);
    const label = text => div().pt(12).pb(4).text_size(11.5).text_color(t.muted).child(text);
    const dropdown = (field, text, placeholder) => kbutton(h_flex().id(`dd-${field}`).w(WIDTH[field]).h(36).px(8).flex_none().items_center().gap(2)
      .rounded(R(9)).border_1().border_color(this.openField === field ? t.accent : t.input).bg(t.background).cursor_pointer().hover(s => s.bg(t.hover))
      .text_size(12.8).text_color(text === null ? t.dim : t.foreground)
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); this.toggle(field, cx); })
      .child(div().flex_1().min_w(0).truncate().child(this.openField === field && this.query ? this.query : (text ?? placeholder)))
      .child(div().text_size(9).text_color(t.dim).child("▾")), this.s[field], t, cx => this.toggle(field, cx));

    const clearDate = cx => {
      this.when = { d: null, m: null, y: null, h: null, mi: null }; this.openField = null;
      this.s.d.focus(); cx.notify();
    };
    const hasDate = w.d !== null && w.m !== null && w.y !== null;
    const weekday = hasDate ? DAYS[new Date(w.y, w.m - 1, w.d).getDay()] : "";

    const root = onTabOut(v_flex().id("todo-detail").relative().track_focus(this.handle).w_full().min_h(0).p(PAD).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "enter" && e.modifiers?.platform) { cx.stop_propagation(); this.save(cx); return; }
        if (isTab(e)) {
          cx.stop_propagation();
          if (this.openField) { this.openField = null; this.query = ""; }
          cycle(this.order(), e.modifiers.shift); cx.notify();
          return;
        }
        if (this.openField && this.listKey(e, cx)) { cx.stop_propagation(); return; }
        if (this.typeAhead(e, cx)) { cx.stop_propagation(); return; }
        if (e.key !== "escape") return;
        if (this.openField) this.closeList(cx); else closeOverlay(props().overlay);
        cx.stop_propagation();
      }), (back, cx) => { if (this.openField) { this.openField = null; this.query = ""; } cycle(this.order(), back); cx.notify(); })
      // A press outside a dropdown list closes it (the list and the buttons stop their own presses).
      .on_mouse_down("left", (_e, cx) => { if (this.openField) { this.openField = null; cx.notify(); } })
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Todo details"))
        .child(h_flex().id("td-esc").h(22).px(8).items_center().rounded(R(6)).border_1().border_color(t.input).bg(t.raised)
          .text_size(11).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
          .accessibility_label("Close").tooltip("Close (Esc)")
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); closeOverlay(props().overlay); }).child("Esc")))
      .child(label("Title"))
      .child(Input.new(this.titleInput).h(36).px(10).rounded(R(9)).border_1()
        .border_color(this.focus === "title" ? t.accent : t.input).bg(t.background).text_size(12.8).text_color(t.foreground))
      .child(h_flex().items_end().child(div().flex_1().child(label("Due")))
        .when(hasDate, el => el.child(div().pb(4).pr(10).text_size(11.5).text_color(t.muted).child(weekday)))
        .when(hasDate, el => el.child(kbutton(div().id("dd-clear").mb(4).px(3).border_1().border_color("#00000000").text_size(11.5).text_color(t.dim).cursor_pointer().hover(s => s.text_color(t.foreground))
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); clearDate(cx); }), this.s.clear, t, clearDate).child("Clear due date"))))
      .child(h_flex().gap(GAP).items_center()
        .child(dropdown("d", w.d === null ? null : String(w.d), "Day"))
        .child(dropdown("m", w.m === null ? null : MONTHS[w.m - 1], "Month"))
        .child(dropdown("y", w.y === null ? null : String(w.y), "Year"))
        .child(div().w(SEP).flex_none())
        .child(dropdown("h", w.h === null ? null : pad(h12(w.h)), "Hr"))
        .child(div().text_color(t.dim).child(":"))
        .child(dropdown("mi", w.mi === null ? (w.h === null ? null : "00") : pad(w.mi), "Min"))
        .child(dropdown("ap", w.h === null ? null : w.h >= 12 ? "PM" : "AM", "AM/PM")))
      .child(label("Priority"))
      .child(kbutton(h_flex().id("dd-p").w(WIDTH.p).h(36).px(10).items_center().gap(8)
        .rounded(R(9)).border_1().border_color(this.openField === "p" ? t.accent : t.input).bg(t.background).cursor_pointer().hover(s => s.bg(t.hover))
        .text_size(12.8).text_color(this.priority ? t.foreground : t.dim)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); this.toggle("p", cx); })
        .when(Boolean(this.priority), el => el.child(div().size(8).flex_none().rounded(R(4)).bg(PRIORITIES[this.priority].color)))
        .child(div().flex_1().min_w(0).truncate().child(this.openField === "p" && this.query ? this.query : this.priority ? PRIORITIES[this.priority].label : "None"))
        .child(div().text_size(9).text_color(t.dim).child("▾")), this.s.p, t, cx => this.toggle("p", cx)))
      .child(label("Notes"))
      // The frame carries the padding; the editor (which keeps a gutter on its left) is pulled back to line up with the title.
      .child(tabOut(div().id("td-notes")).h(170).py(10).rounded(R(9)).border_1().overflow_hidden()
        .border_color(this.focus === "notes" ? t.accent : t.input).bg(t.background)
        .child(Editor.new(this.notesEditor).h_full().w(NOTES_INNER + NOTES_PULL - NOTES_RIGHT).ml(-NOTES_PULL).text_size(12.8).text_color(t.foreground)))
      .when(Boolean(this.error), el => el.child(div().pt(8).text_size(11.5).text_color("#ef4444").child(this.error)))
      .child(h_flex().pt(16).gap(8)
        .child(button("td-delete", "Delete", "danger", () => this.reply({ action: "delete", id: this.todo.id }), this.s.del))
        .child(div().flex_1())
        .child(button("td-close", "Close", "plain", () => closeOverlay(props().overlay), this.s.close))
        .child(button("td-save", "Save", "primary", cx => this.save(cx), this.s.save)));

    // The open list sits last so it paints over the notes, right under its button.
    if (this.openField) {
      const field = this.openField, options = this.filtered(field);
      const wide = WIDTH[field];
      root.child(v_flex().id(`list-${field}`).absolute().top(field === "p" ? LIST_TOP_P : LIST_TOP).left(LEFT[field]).w(wide).p(4)
        .rounded(R(9)).border_1().border_color(t.border).bg(t.popover).shadow_md().text_size(12.5)
        .on_mouse_down("left", stop)
        .child(this.scrollList(t, field, options, stop)));
    }
    return root;
  }
}
