import { R, overlay } from "./style.js";
// Todo panel: one global checklist; each item remembers the space it was added in.
// Only this panel writes storage: ~/herdr-utility-retro/todo.json (see store.js).
// The detail window answers through shared("utility-retro-todo.reply").
// Keyboard: a click or Cmd-Option-Right from the terminal (pane.go) gives the panel the keyboard. Tab moves
// between "+ Add" and the list; in the list Up/Down/Home/End move, Enter opens the todo, Space checks it.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, theme, openOverlay, shared, setShared, notify, nextCommand, checking } from "herdr";
import { stop as focusStop, release, cycle, isTab, isPress, listMove, button, settle } from "./kbd.js";
import { JsonFile } from "./store.js";
import { formatDeadline, isOverdue, sortTodos, newTodo, cleanList, PRIORITIES } from "./model.js";

const OVERDUE = "#ef4444";

export default class Todo extends View {
  init(_props, cx) {
    this.id = `todo-${Math.random().toString(36).slice(2)}`;
    this.items = [];
    this.loaded = false;
    this.file = new JsonFile("todo.json", "items");
    const take = (v, err) => {
      if (err) { notify({ title: "Todo", body: err.message, level: "warning", timeout: 8000 }); return; }
      // The old localStorage copy held the list as a JSON string.
      const list = typeof v === "string" ? JSON.parse(v) : v;
      this.items = cleanList(Array.isArray(list) ? list : []);
    };
    cx.spawn(async cx => {
      try { take(await this.file.load()); } catch (e) { take(undefined, e); }
      this.loaded = true;
      if (this.file.migrating) this.save();
      cx.notify();
    });
    this.file.follow(cx, take, () => this.closed);
    this.filter = "all";
    this.replies = new Map();
    this.list = focusStop(cx);
    this.addBtn = focusStop(cx);
    this.scroll = ScrollHandle.new();
    this.cursor = null;              // id of the todo the keyboard is on
    if (checking()) return;
    // pane.go lands here as "focus", and so does closing the detail window over it.
    cx.spawn(async cx => {
      try {
        for (;;) { if (await nextCommand() === "focus") { this.list.focus(); cx.notify(); await cx.sleep(30); cx.notify(); } }
      } catch { /* closed */ }
    });
  }

  save() { this.file.save(this.items); }

  close() { this.closed = true; this.file.stop(); release([this.list, this.addBtn]); this.scroll?.release(); }

  onListKey(e, shown, cx) {
    let at = shown.findIndex(i => i.id === this.cursor);
    const to = listMove(e, at, shown.length);
    if (to !== null) {
      cx.stop_propagation();
      this.cursor = shown[to].id;
      this.scroll.scroll_to_item(to);
      cx.notify();
      return;
    }
    if (at < 0 || !isPress(e)) return;
    cx.stop_propagation();
    if (e.key === "space") this.toggle(shown[at].id, cx);
    else this.openDetail(shown[at]);
  }

  activeSpace() {
    const s = spaces().find(s => s.active);
    return s ? { id: s.id, name: s.name } : null;
  }

  // Add opens the detail window with an empty draft. Saving there adds it (see takeReply).
  add() {
    const draft = newTodo("x", this.activeSpace());
    if (!draft) return;
    this.openDetail({ ...draft, title: "", isNew: true });
  }

  toggle(id, cx) {
    this.items = this.items.map(t => (t.id === id ? { ...t, done: !t.done } : t));
    this.save();
    cx.notify();
  }

  openDetail(todo) {
    openOverlay(overlay({
      mod: "utility-retro-todo-detail", kind: "window", key: "utility-retro-todo-detail", width: 500, height: 530,
      props: { todo, owner: this.id },
    }));
  }

  // The detail window leaves its answer in shared state; take it if it is ours.
  takeReply() {
    const r = shared("utility-retro-todo.reply");
    if (!this.loaded || !r || r.owner !== this.id) return;
    setShared("utility-retro-todo.reply", null);
    if (r.action === "delete") {
      this.items = this.items.filter(t => t.id !== r.id);
      this.save();
    } else if (r.action === "save" && r.todo) {
      const [clean] = cleanList([r.todo]);
      if (clean && r.todo.isNew && !this.items.some(t => t.id === clean.id)) {
        this.items = [...this.items, clean];
        this.save();
        return;
      }
      if (clean) {
        this.items = this.items.map(t => (t.id === clean.id ? { ...t, ...clean, space: t.space, spaceName: t.spaceName, created: t.created } : t));
        this.save();
      }
    }
  }

  render() {
    this.takeReply();
    const t = theme();
    const here = this.activeSpace();
    const now = Date.now();
    const shown = sortTodos(this.items);
    const open = this.items.filter(i => !i.done).length;
    const stop = (_e, cx) => cx.stop_propagation();
    const listFocused = this.list.is();
    if (this.cursor !== null && !shown.some(i => i.id === this.cursor)) this.cursor = null;
    if (listFocused && this.cursor === null && shown.length) this.cursor = shown[0].id;

    const row = i => {
      const overdue = isOverdue(i, now);
      const box = div().id(`check-${i.id}`).size(20).flex_none().flex().items_center().justify_center().rounded(R(999)).cursor_pointer()
        .border_1().border_color(i.done ? t.accent : t.dim).bg(i.done ? t.accent : t.background)
        .hover(s => s.border_color(t.accent).bg(i.done ? t.accent : t.hover))
        .accessibility_label(i.done ? "Mark as not done" : "Mark as done")
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.toggle(i.id, cx); })
        .when(i.done, el => el.child(svg("mods/utility-retro-todo/todo-check.svg").size(14).text_color(t.solid_foreground)));
      const prio = PRIORITIES[i.priority];
      const meta = h_flex().gap(8).items_center().text_size(11)
        .when(Boolean(prio), el => el.child(div().h(16).px(6).flex_none().flex().items_center().rounded(R(8))
          .bg(`${prio.color}26`).text_color(prio.color).text_size(10.5).font_medium().opacity(i.done ? 0.5 : 1).child(prio.label)))
        .when(Boolean(i.deadline), el => el.child(div().text_color(overdue ? OVERDUE : t.muted).font_medium().child(`${overdue ? "Overdue · " : "Due · "}${formatDeadline(i.deadline)}`)))
        .when(Boolean(i.notes), el => el.child(div().flex_none().flex().items_center().text_color(t.dim).accessibility_label("Has notes").tooltip("Has notes").child(svg("mods/utility-retro-todo/todo-notes.svg").size(13))));
      return h_flex().id(`todo-${i.id}`).w_full().flex_none().px(12).py(8).gap(10).items_start().cursor_pointer()
        .when(i.id === this.cursor, el => el.bg(listFocused ? t.selected : t.hover))
        .hover(s => s.bg(t.hover)).on_click((_e, cx) => { this.cursor = i.id; this.openDetail(i); cx.notify(); })
        .child(box)
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().h(20).flex().items_center().text_size(12.8).truncate().text_color(i.done ? t.dim : overdue ? OVERDUE : t.foreground).when(i.done, el => el.line_through()).child(i.title))
          .when(Boolean(prio || i.deadline || i.notes), el => el.child(meta)));
    };

    const list = shown.length
      ? v_flex().id("todo-list").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").track_scroll(this.scroll).children(shown.map(row))
      : div().flex_1().flex().items_center().justify_center().text_size(12.5).text_color(t.muted)
          .child(this.items.length ? "No todos" : "No todos yet");

    return v_flex().id("todo-panel").size_full().bg(t.background).text_color(t.foreground)
      .track_focus(this.list.handle)
      .on_mouse_down("left", (_e, cx) => { this.list.focus(); settle(cx); })
      .on_key_down((e, cx) => {
        if (isTab(e)) { cx.stop_propagation(); cycle([this.addBtn, this.list], e.modifiers.shift, cx); return; }
        if (this.list.is()) this.onListKey(e, shown, cx);
      })
      .child(h_flex().h(40).px(12).gap(8).items_center().flex_none()
        .child(div().text_size(13).font_semibold().child("Todo"))
        .child(div().text_size(11.5).text_color(t.dim).child(`${open} active`))
        .child(div().flex_1())
        .child(button(div().id("todo-add").h(24).px(10).flex_none().flex().items_center().rounded(R(12)).cursor_pointer()
          .border_2().border_color(t.solid).bg(t.solid).text_color(t.solid_foreground).text_size(11.5).font_semibold()
          .accessibility_label("Add todo").hover(s => s.opacity(0.85))
          .on_click((_e, cx) => this.add()).child("+ Add"), this.addBtn, t, () => this.add())))
      .child(div().h(1).w_full().bg(t.border).flex_none())
      .child(list);
  }
}
