import { R, overlay } from "./style.js";
// Notes panel: the Markdown files in ~/herdr-utility-retro/notes, newest edit first, with a search box.
// A click opens the note window (utility-retro-note-window); "+ New" opens it empty.
// The window writes the files; this panel only reads them and follows ~/herdr-utility-retro/notes with watchFolder.
// Keyboard: a click or Cmd-Option-Right from the terminal (pane.go) gives the panel the keyboard. Tab moves
// "+ New" -> search -> list. Down in the search goes to the list, Enter there opens the first match. In the list
// Up/Down/Home/End move and Enter opens the note.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { theme, openOverlay, exec, home, readTextFile, watchFolder, checking, nextCommand } from "herdr";
import { stop as focusStop, field, release, cycle, isTab, isPress, listMove, button, settle } from "./kbd.js";
import { parseStat, sortNotes, matches, snippet, relative } from "./model.js";

export const WINDOW = { mod: "utility-retro-note-window", kind: "dialog", key: "utility-retro-note-window", width: 880, height: 700 };

export default class Notes extends View {
  init(_props, cx) {
    this.dir = `${home()}/herdr-utility-retro/notes`;
    this.notes = [];
    this.texts = new Map(); // path -> { edited, text }
    this.loaded = false;
    this.error = "";
    this.query = "";
    this.search = InputState.new({ value: "", placeholder: "Search notes" });
    this.search.on("change", (_e, cx) => { this.query = this.search.value(); cx.notify(); });
    this.searchField = field(this.search);
    this.list = focusStop(cx);
    this.addBtn = focusStop(cx);
    this.scroll = ScrollHandle.new();
    this.cursor = null;              // path of the note the keyboard is on
    this.scan(cx);
    if (checking()) return;
    // pane.go lands here as "focus", and so does closing the note window over it.
    cx.spawn(async cx => {
      try {
        for (;;) { if (await nextCommand() === "focus") { this.list.focus(); cx.notify(); await cx.sleep(30); cx.notify(); } }
      } catch { /* closed */ }
    });
    // Follow the folder: a change anywhere in it means read the list again.
    cx.spawn(async cx => {
      for (;;) {
        this.watch = watchFolder(this.dir);
        
        try { await this.watch; } catch { await new Promise(r => cx.timer.after(5000, r)); }
        if (this.closed) return;
        await new Promise(r => cx.timer.after(250, r)); // let a burst of writes settle
        await this.scan(cx);
      }
    });
    // Relative times ("2m ago") move on by themselves.
    cx.timer.every(60_000, cx => cx.notify());
  }

  close() { this.closed = true; this.watch?.cancel(); release([this.list, this.addBtn]); this.scroll?.release(); }

  onKey(e, shown, cx) {
    if (isTab(e)) { cx.stop_propagation(); cycle([this.addBtn, this.searchField, this.list], e.modifiers.shift, cx); return; }
    const m = e.modifiers ?? {};
    const plain = !m.platform && !m.control && !m.alt && !m.shift;
    if (this.searchField.is()) {
      if (e.key === "down" && plain && shown.length) {
        cx.stop_propagation();
        this.cursor = shown[0].path;
        this.list.focus();
        this.scroll.scroll_to_item(0);
        cx.notify();
      } else if (e.key === "enter" && plain && shown.length) {
        cx.stop_propagation();
        this.cursor = shown[0].path;
        this.open(shown[0]);
      }
      return;
    }
    if (!this.list.is()) return;
    const at = shown.findIndex(n => n.path === this.cursor);
    const to = listMove(e, at, shown.length);
    if (to !== null) {
      cx.stop_propagation();
      this.cursor = shown[to].path;
      this.scroll.scroll_to_item(to);
      cx.notify();
      return;
    }
    if (at >= 0 && isPress(e)) { cx.stop_propagation(); this.open(shown[at]); }
  }

  async scan(cx) {
    try {
      if (!checking()) await exec("/bin/mkdir", ["-p", this.dir]);
      const r = await exec("/usr/bin/find", [this.dir, "-maxdepth", "1", "-type", "f", "-name", "*.md",
        "-exec", "/usr/bin/stat", "-f", "%B\t%m\t%N", "{}", "+"], { timeout: 10000 });
      if (r.code !== 0) throw new Error((r.stderr || "Could not read ~/herdr-utility-retro/notes").trim());
      const notes = sortNotes(parseStat(r.stdout));
      // Read only what changed since the last look.
      await Promise.all(notes.map(async n => {
        const had = this.texts.get(n.path);
        if (had && had.edited === n.edited) return;
        const text = await readTextFile(n.path).catch(() => null);
        this.texts.set(n.path, { edited: n.edited, text: text ?? "" });
      }));
      const live = new Set(notes.map(n => n.path));
      for (const p of [...this.texts.keys()]) if (!live.has(p)) this.texts.delete(p);
      this.notes = notes;
      this.error = "";
    } catch (e) {
      this.error = String(e?.message ?? e);
    }
    this.loaded = true;
    cx.notify();
  }

  open(note) {
    openOverlay(overlay({ ...WINDOW, props: note ? { path: note.path } : { new: true, dir: this.dir } }));
  }

  render() {
    const t = theme();
    const now = Date.now();
    const shown = this.notes.filter(n => matches(n, this.texts.get(n.path)?.text, this.query));
    const listFocused = this.list.is();
    if (this.cursor !== null && !shown.some(n => n.path === this.cursor)) this.cursor = null;
    if (listFocused && this.cursor === null && shown.length) this.cursor = shown[0].path;

    const row = n => {
      const text = this.texts.get(n.path)?.text ?? "";
      const line = snippet(text);
      return v_flex().id(`note-${n.file}`).w_full().flex_none().px(12).py(8).gap(2).cursor_pointer()
        .when(n.path === this.cursor, el => el.bg(listFocused ? t.selected : t.hover))
        .hover(s => s.bg(t.hover)).on_click((_e, cx) => { this.cursor = n.path; cx.notify(); this.open(n); })
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).text_size(12.8).font_medium().truncate().text_color(t.foreground).child(n.title))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(relative(n.edited, now))))
        .child(div().text_size(11.5).truncate().text_color(line ? t.muted : t.dim).child(line || "Empty note"));
    };

    const empty = msg => div().flex_1().flex().items_center().justify_center().px(16).text_size(12.5).text_color(t.muted).child(msg);
    const list = this.error ? empty(this.error)
      : !this.loaded ? empty("Loading…")
      : !this.notes.length ? empty("No notes yet")
      : !shown.length ? empty("No matching notes")
      : v_flex().id("note-list").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").track_scroll(this.scroll).children(shown.map(row));

    return v_flex().id("note-panel").size_full().bg(t.background).text_color(t.foreground)
      .track_focus(this.list.handle)
      .on_mouse_down("left", (_e, cx) => { this.list.focus(); settle(cx); })
      .on_key_down((e, cx) => this.onKey(e, shown, cx))
      .child(h_flex().h(40).px(12).gap(8).items_center().flex_none()
        .child(div().text_size(13).font_semibold().child("Notes"))
        .child(div().text_size(11.5).text_color(t.dim).child(String(this.notes.length)))
        .child(div().flex_1())
        .child(button(div().id("note-add").h(24).px(10).flex_none().flex().items_center().rounded(R(12)).cursor_pointer()
          .border_2().border_color(t.solid).bg(t.solid).text_color(t.solid_foreground).text_size(11.5).font_semibold()
          .accessibility_label("New note").tooltip("New note").hover(s => s.opacity(0.85))
          .on_click(() => this.open(null)).child("+ New"), this.addBtn, t, () => this.open(null))))
      .child(div().px(12).pb(8).flex_none().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Input.new(this.search).h(30).px(8).rounded(R(8)).border_1()
          .border_color(this.query || this.searchField.is() ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
      .child(div().h(1).w_full().bg(t.border).flex_none())
      .child(list);
  }
}
