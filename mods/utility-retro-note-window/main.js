import { R, framed } from "./style.js";
// One note in a centered dialog (not draggable; a click outside closes it, and close() saves): Preview (rendered Markdown) or Edit (title, toolbar, editor).
// Props: { path } for a note in ~/herdr-utility-retro/notes, or { new: true, dir } for a new one (made on first save).
// Saves itself a second after the last change, and on Save, Cmd+S, Preview and close.
// Keys (keys.json "mod:utility-retro-note-window"): bold, italic, link, toggle, save.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Editor, EditorState, TextView } from "gpui-base";
import { props, closeOverlay, theme, exec, home, readTextFile, writeTextFile, nextCommand, checking } from "herdr";
import { field as kfield, stop as kstop, release, cycle, isTab, button as kbutton, bindTabOut, tabOut, onTabOut } from "./kbd.js";
import { cleanTitle, fileName, datePrefix, titleOf, uniqueName, baseName, dirName, dayOf, formatWhen, relative, format, parseStat, continued } from "./model.js";

const AUTOSAVE_MS = 1000;
const ARM_MS = 3000;
// Toolbar groups: [action, tooltip]. Icons are mods/utility-retro-note-window/icons/<action>.svg (Lucide, ISC).
const TOOLS = [
  [["h1", "Heading 1"], ["h2", "Heading 2"]],
  [["bold", "Bold (Cmd+B)"], ["italic", "Italic (Cmd+I)"], ["strike", "Strikethrough"]],
  [["code", "Inline code"], ["codeblock", "Code block"], ["link", "Link (Cmd+K)"]],
  [["bullets", "Bullet list"], ["numbers", "Numbered list"], ["tasks", "Checklist"], ["quote", "Quote"]],
];
const TRASH = 'function run(argv){ObjC.import("Foundation");var fm=$.NSFileManager.defaultManager;var ok=fm.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(argv[0]),null,null);if(!ok)throw new Error("Could not move to Trash");return "ok"}';

export default class NoteWindow extends View {
  init(_props, cx) {
    bindTabOut(cx); // Tab in the multi-line editor moves on instead of indenting
    const p = props() ?? {};
    this.path = p.path ?? null;
    this.dir = p.dir ?? (this.path ? dirName(this.path) : `${home()}/herdr-utility-retro/notes`);
    this.mode = this.path ? "preview" : "edit";
    this.saved = { title: "", text: "" }; // what is on disk
    this.created = null;
    this.edited = null;
    this.status = "";
    this.error = "";
    this.conflict = null; // the text on disk when it changed under us
    this.armed = false;
    this.picked = "";
    this.focusOn = "";
    this.handle = cx.focus_handle();
    this.queue = Promise.resolve();
    this.tick = 0;

    // Keyboard stops (Tab order is built in order()).
    this.s = {};
    for (const k of ["preview", "edit", "save", "close", "reload", "overwrite", "delete", "copy", "findtool", "prevm", "nextm", "case", "rep", "repall", "findclose"]) this.s[k] = kstop(cx);
    this.tools = {};
    for (const group of TOOLS) for (const [action] of group) this.tools[action] = kstop(cx);
    this.f = {};

    this.titleInput = InputState.new({ value: this.path ? titleOf(baseName(this.path)) : "", placeholder: "Title" });
    this.titleInput.on("change", (_e, cx) => this.changed(cx));
    this.titleInput.on("focus", (_e, cx) => { this.focusOn = "title"; this.f.title.focused = true; cx.notify(); });
    this.titleInput.on("blur", (_e, cx) => { if (this.focusOn === "title") this.focusOn = ""; this.f.title.focused = false; cx.notify(); });
    this.titleInput.on("submit", () => this.editor.focus());
    this.editor = EditorState.new({ language: "markdown", line_numbers: false, folding: false, value: "" });
    this.editor.set_soft_wrap(true);
    this.prev = this.cur = "";
    this.editor.on("change", (_e, cx) => { this.prev = this.cur; this.cur = this.editor.value(); this.changed(cx); });
    this.editor.on("submit", (e, cx) => this.entered(e, cx));
    this.editor.on("focus", (_e, cx) => { this.focusOn = "body"; this.f.editor.focused = true; cx.notify(); });
    this.editor.on("blur", (_e, cx) => { if (this.focusOn === "body") this.focusOn = ""; this.f.editor.focused = false; cx.notify(); });
    // Find and replace bar (edit mode). Enter in Find selects the next match; Cmd+G / Shift+Cmd+G also step.
    this.findOpen = false;
    this.matchCase = false;
    this.memo = { key: "", list: [] };
    this.findInput = InputState.new({ value: "", placeholder: "Find" });
    this.replaceInput = InputState.new({ value: "", placeholder: "Replace with" });
    for (const [state, name] of [[this.findInput, "find"], [this.replaceInput, "replace"]]) {
      state.on("focus", (_e, cx) => { this.f[name].focused = true; cx.notify(); });
      state.on("blur", (_e, cx) => { this.f[name].focused = false; cx.notify(); });
    }
    this.findInput.on("change", (_e, cx) => cx.notify());
    this.findInput.on("submit", (_e, cx) => this.step(false, cx));
    this.replaceInput.on("submit", (_e, cx) => this.replaceOne(cx));
    this.f.find = kfield(this.findInput, { listen: false });
    this.f.replace = kfield(this.replaceInput, { listen: false });
    this.f.title = kfield(this.titleInput, { listen: false });
    this.f.editor = kfield(this.editor, { listen: false });

    this.load(cx);
    if (!this.path) { this.titleInput.focus(); cx.timer.after(300, () => this.titleInput.focus()); }
    else cx.timer.after(50, () => this.handle.focus());
    if (checking()) return;
    cx.spawn(async cx => { for (;;) { const c = await nextCommand(); this.command(c, cx); cx.notify(); } });
    cx.timer.every(60_000, cx => cx.notify());
  }

  async load(cx) {
    if (!this.path) return;
    const text = await readTextFile(this.path).catch(() => null);
    if (text === null) { this.error = "This note is gone."; cx.notify(); return; }
    this.loading = true;
    this.editor.set_value(text);
    this.prev = this.cur = text;
    this.loading = false;
    this.saved = { title: titleOf(baseName(this.path)), text };
    await this.stat(cx);
  }

  async stat(cx) {
    if (!this.path) return;
    const r = await exec("/usr/bin/stat", ["-f", "%B\t%m\t%N", this.path]).catch(() => null);
    const [n] = parseStat(r?.stdout ?? "");
    if (n) { this.created = n.created; this.edited = n.edited; }
    cx.notify();
  }

  title() { return this.titleInput.value(); }
  text() { return this.editor.value(); }
  dirty() {
    if (!this.path) return Boolean(this.title().trim() || this.text().trim());
    return this.text() !== this.saved.text || cleanTitle(this.title()) !== this.saved.title;
  }

  changed(cx) {
    if (this.loading) return;
    const tick = ++this.tick;
    this.status = this.dirty() ? "Edited" : this.status;
    cx.timer.after(AUTOSAVE_MS, cx => { if (tick === this.tick) this.save(cx); });
    cx.notify();
  }

  // Saves are queued so a rename and a write never overlap.
  // A context from a key, click or timer is only good until it returns, so the work runs in a
  // task of its own (an AsyncContext stays valid across awaits).
  save(cx) {
    const prev = this.queue;
    let done;
    this.queue = new Promise(r => { done = r; });
    cx.spawn(async acx => {
      await prev;
      try { await this.write(acx); } catch (e) { this.status = ""; this.error = String(e?.message ?? e); acx.notify(); }
      done();
    });
    return this.queue;
  }

  async names() {
    const r = await exec("/usr/bin/find", [this.dir, "-maxdepth", "1", "-type", "f", "-name", "*.md"]).catch(() => null);
    return new Set((r?.stdout ?? "").split("\n").filter(Boolean).map(baseName));
  }

  async write(cx) {
    if (this.deleted || this.conflict || !this.dirty() || checking()) return;
    this.status = "Saving…"; this.error = ""; cx.notify();
    const text = this.text(), title = cleanTitle(this.title());
    if (!this.path) {
      await exec("/bin/mkdir", ["-p", this.dir]);
      const name = uniqueName(fileName(title, new Date()), await this.names());
      const path = `${this.dir}/${name}`;
      await writeTextFile(path, text, null);
      this.path = path;
    } else {
      if (title !== this.saved.title) {
        const file = baseName(this.path);
        const taken = await this.names(); taken.delete(file);
        const name = uniqueName(`${datePrefix(file) ?? dayOf()} ${title}.md`, taken);
        const target = `${this.dir}/${name}`;
        if (name !== file) {
          const r = await exec("/bin/mv", ["-n", this.path, target]);
          if (r.code !== 0) throw new Error((r.stderr || "Could not rename the note").trim());
          this.path = target;
        }
      }
      if (text !== this.saved.text) {
        try { await writeTextFile(this.path, text, this.saved.text); }
        catch (e) {
          const disk = await readTextFile(this.path).catch(() => null);
          if (disk !== null && disk !== this.saved.text) { this.conflict = disk; this.status = ""; cx.notify(); return; }
          throw e;
        }
      }
    }
    this.saved = { title: titleOf(baseName(this.path)), text };
    this.status = this.dirty() ? "Edited" : "Saved";
    await this.stat(cx);
  }

  reload(cx) {
    const disk = this.conflict;
    this.conflict = null;
    this.loading = true; this.editor.set_value(disk); this.loading = false;
    this.saved = { ...this.saved, text: disk };
    this.prev = this.cur = disk;
    this.status = "Reloaded";
    cx.spawn(acx => this.stat(acx));
  }

  overwrite(cx) {
    this.saved = { ...this.saved, text: this.conflict };
    this.conflict = null;
    this.save(cx);
  }

  finish(cx) {
    if (this.closing) return;
    this.closing = true;
    const saving = this.save(cx);
    cx.spawn(async acx => {
      await saving;
      if (this.conflict) { this.closing = false; acx.notify(); return; } // leave it open to choose
      closeOverlay(props().overlay);
    });
  }

  // Everything Tab visits on screen, in order.
  order() {
    const s = this.s, edit = this.mode === "edit";
    const list = [edit && this.f.title, s.preview, s.edit, s.save, s.close];
    if (edit) { for (const group of TOOLS) for (const [action] of group) list.push(this.tools[action]); list.push(s.findtool); if (this.findOpen) list.push(this.f.find, this.f.replace, s.prevm, s.nextm, s.case, s.rep, s.repall, s.findclose); list.push(this.f.editor); }
    if (this.conflict !== null) list.push(s.reload, s.overwrite);
    if (this.path) list.push(s.delete);
    list.push(s.copy);
    return list;
  }

  // Herdr closes the window (layout switch, quit): save what is left.
  close(cx) { release([...Object.values(this.s ?? {}), ...Object.values(this.tools ?? {})]); if (!this.deleted && !this.closing && this.dirty() && !this.conflict) return this.write(cx).catch(() => null); }

  setMode(mode, cx) {
    if (mode === this.mode) return;
    if (mode === "preview") this.save(cx);
    this.mode = mode;
    this.armed = false;
    this.f.title.focused = false; this.f.editor.focused = false;
    if (mode === "edit") cx.timer.after(30, () => this.editor.focus());
    else cx.timer.after(30, () => this.handle.focus());
    cx.notify();
  }

  tool(action, cx) {
    if (this.mode !== "edit") return;
    const text = this.editor.value(), e = format(action, text, this.editor.selected_range());
    if (!e) return;
    this.editor.set_selected_range(e.range);
    this.editor.replace(e.insert);
    this.editor.set_selected_range(e.select);
    this.editor.focus();
    this.changed(cx);
  }

  // Every match of the Find text in the note: [{ start, end }]. Cached per text, query and case setting.
  matches() {
    const q = this.findInput.value(), text = this.editor.value();
    const key = `${this.matchCase ? 1 : 0}\u0000${q}\u0000${text}`;
    if (this.memo.key === key) return this.memo.list;
    const list = [];
    if (q) {
      const fold = !this.matchCase;
      const hay = fold ? text.toLowerCase() : text, needle = fold ? q.toLowerCase() : q;
      if (hay.length === text.length && needle.length === q.length) {
        for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) list.push({ start: i, end: i + needle.length });
      }
    }
    this.memo = { key, list };
    return list;
  }

  openFind(cx) {
    if (this.mode !== "edit") this.setMode("edit", cx);
    const r = this.editor.selected_range(), picked = this.editor.value().slice(r.start, r.end);
    if (picked && !picked.includes("\n")) this.findInput.set_value(picked);
    this.findOpen = true;
    cx.timer.after(30, () => { this.findInput.focus(); });
    cx.notify();
  }

  closeFind(cx) {
    this.findOpen = false;
    this.f.find.focused = false; this.f.replace.focused = false;
    cx.timer.after(30, () => this.editor.focus());
    cx.notify();
  }

  // Selects the next (or previous) match and puts the keyboard in the editor so the match shows.
  step(back, cx) {
    if (this.mode !== "edit") return;
    const list = this.matches();
    if (!list.length) { this.status = this.findInput.value() ? "No matches" : ""; cx.notify(); return; }
    const sel = this.editor.selected_range();
    let hit;
    if (back) hit = [...list].reverse().find(m => m.start < sel.start) ?? list[list.length - 1];
    else hit = list.find(m => m.start >= (sel.start === sel.end ? sel.start : sel.end)) ?? list[0];
    this.editor.set_selected_range({ start: hit.start, end: hit.end });
    this.editor.focus();
    this.status = `${list.indexOf(hit) + 1} of ${list.length}`;
    cx.notify();
  }

  replaceOne(cx) {
    if (this.mode !== "edit") return;
    const sel = this.editor.selected_range();
    if (this.matches().some(m => m.start === sel.start && m.end === sel.end)) {
      this.editor.replace(this.replaceInput.value());
      this.changed(cx);
    }
    this.step(false, cx);
  }

  replaceAll(cx) {
    if (this.mode !== "edit") return;
    const list = this.matches();
    if (!list.length) { this.status = "No matches"; cx.notify(); return; }
    const text = this.editor.value(), by = this.replaceInput.value();
    let out = "", at = 0;
    for (const m of list) { out += text.slice(at, m.start) + by; at = m.end; }
    out += text.slice(at);
    this.editor.set_selected_range({ start: 0, end: text.length });
    this.editor.replace(out);
    this.editor.set_selected_range({ start: 0, end: 0 });
    this.changed(cx);
    this.status = `Replaced ${list.length}`;
    this.editor.focus();
    cx.notify();
  }

  // Enter in a list item starts the next one (2., - , - [ ], > ); Enter on an empty item ends the list.
  entered(e, cx) {
    if (e?.shift || e?.secondary) return;
    const sel = this.editor.selected_range();
    if (sel.start !== sel.end) return;
    const edit = continued(this.prev, this.cur, sel.start);
    if (!edit) return;
    this.editor.set_selected_range(edit.range);
    this.editor.replace(edit.insert);
    this.editor.set_selected_range(edit.select);
    this.changed(cx);
  }

  // Cmd+C: the selected text (preview selection, or the editor's), else nothing.
  // The Copy button copies the selection, or the whole note when nothing is selected.
  copy(cx, whole = false) {
    let text = "";
    if (this.mode === "preview") text = this.picked ?? "";
    else { const r = this.editor.selected_range(); text = this.editor.value().slice(r.start, r.end); }
    if (!text && whole) text = this.text();
    if (!text) return;
    cx.write_to_clipboard(text);
    this.status = text === this.text() ? "Copied note" : "Copied";
    cx.notify();
  }

  command(c, cx) {
    if (c === "copy") return this.copy(cx);
    if (c === "save") return this.save(cx);
    if (c === "find") return this.findOpen && (this.f.find.focused || this.f.replace.focused) ? this.closeFind(cx) : this.openFind(cx);
    if (c === "find-next") return this.findOpen || this.findInput.value() ? this.step(false, cx) : this.openFind(cx);
    if (c === "find-prev") return this.findOpen || this.findInput.value() ? this.step(true, cx) : this.openFind(cx);
    if (c === "toggle") return this.setMode(this.mode === "edit" ? "preview" : "edit", cx);
    if (c === "bold" || c === "italic" || c === "link") return this.tool(c, cx);
  }

  remove(cx) {
    if (!this.armed) {
      this.armed = true;
      cx.timer.after(ARM_MS, cx => { this.armed = false; cx.notify(); });
      return cx.notify();
    }
    this.armed = false;
    this.tick++; // no autosave after this
    this.deleted = true; // and no save from a queued write or from close()
    cx.spawn(async cx => {
      await this.queue; // a save already running finishes before the file goes
      const r = await exec("osascript", ["-l", "JavaScript", "-e", TRASH, "--", this.path]).catch(e => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) { this.deleted = false; this.error = (r.stderr || "Could not move the note to the Trash").trim(); cx.notify(); return; }
      closeOverlay(props().overlay);
    });
  }

  render() {
    const t = theme(), now = Date.now();
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, { tip, on = false, kind = "plain", action, st }) => kbutton(h_flex().id(id).h(28).px(10).flex_none().items_center().justify_center()
      .rounded(R(7)).border_1().border_color(on ? t.accent : kind === "danger" ? t.blocked : kind === "primary" ? t.solid : t.input)
      .bg(on ? t.selected : kind === "primary" ? t.solid : kind === "danger" ? `${t.blocked}22` : t.raised)
      .text_color(kind === "primary" ? t.solid_foreground : kind === "danger" ? t.blocked : on ? t.foreground : t.muted)
      .text_size(12).font_medium().cursor_pointer().hover(s => s.bg(on ? t.selected : t.hover).text_color(kind === "primary" ? t.solid_foreground : t.foreground))
      .when(Boolean(tip), el => el.tooltip(tip))
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); action(cx); }), st, t, action).child(label);
    const edit = this.mode === "edit";
    const title = this.title().trim() || (this.path ? titleOf(baseName(this.path)) : "New note");

    const head = h_flex().h(52).px(18).gap(10).items_center().flex_none()
      .child(edit
        ? Input.new(this.titleInput).flex_1().h(34).px(10).rounded(R(8)).border_1()
            .border_color(this.focusOn === "title" ? t.accent : t.input).bg(t.background).text_size(15).font_semibold().text_color(t.foreground)
        : div().flex_1().min_w(0).text_size(16).font_semibold().truncate().child(title))
      .child(div().flex_none().text_size(11.5).text_color(this.status === "Saved" ? t.done : t.dim).child(this.status))
      .child(h_flex().flex_none().gap(0)
        .child(button("nw-preview", "Preview", { tip: "Preview (Cmd+E)", on: !edit, st: this.s.preview, action: cx => this.setMode("preview", cx) }))
        .child(button("nw-edit", "Edit", { tip: "Edit (Cmd+E)", on: edit, st: this.s.edit, action: cx => this.setMode("edit", cx) })))
      .child(button("nw-save", "Save", { tip: "Save (Cmd+S)", kind: "primary", st: this.s.save, action: cx => this.save(cx) }))
      .child(button("nw-close", "✕", { tip: "Close (Esc)", st: this.s.close, action: cx => this.finish(cx) }));

    // Groups of square icon buttons, each group one bordered strip, like a segmented control.
    // The strip's divider stays on the outer cell; the inner button carries the focus ring.
    const toolButton = ([action, tip], last) => h_flex().id(`nw-toolcell-${action}`).size(30).flex_none().items_center().justify_center()
      .when(!last, el => el.border_r_1().border_color(t.input))
      .child(kbutton(h_flex().id(`nw-tool-${action}`).size_full().items_center().justify_center().border_2().border_color("#00000000")
        .text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.accent))
        .tooltip(tip).on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); this.tool(action, cx); }), this.tools[action], t, cx => this.tool(action, cx))
        .child(svg(`mods/utility-retro-note-window/icons/${action}.svg`).size(15)));
    const toolbar = h_flex().h(46).px(18).gap(8).items_center().flex_none()
      .children(TOOLS.map((group, g) => h_flex().id(`nw-tools-${g}`).flex_none().rounded(R(6)).border_1().border_color(t.input).bg(t.raised).overflow_hidden()
        .children(group.map((tool, i) => toolButton(tool, i === group.length - 1)))))
      .child(h_flex().id("nw-find-group").flex_none().rounded(R(6)).border_1().border_color(this.findOpen ? t.accent : t.input).bg(this.findOpen ? t.selected : t.raised).overflow_hidden()
        .child(kbutton(h_flex().id("nw-tool-find").size(30).items_center().justify_center().border_2().border_color("#00000000")
          .text_color(this.findOpen ? t.accent : t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.accent))
          .tooltip("Find and replace (Cmd+F)").on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); this.findOpen ? this.closeFind(cx) : this.openFind(cx); }), this.s.findtool, t, cx => this.openFind(cx))
          .child(svg("mods/utility-retro-note-window/icons/find.svg").size(15))))
      .child(div().flex_1())
      .child(div().flex_none().text_size(11).text_color(t.dim).child("Markdown"));

    const fieldBox = (state, name, hold) => Input.new(state).flex_1().min_w(0).h(28).px(8).rounded(R(6)).border_1()
      .border_color(this.f[name].focused ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground);
    const total = this.findOpen ? this.matches().length : 0;
    const findbar = h_flex().h(40).px(18).gap(6).items_center().flex_none()
      .child(fieldBox(this.findInput, "find"))
      .child(fieldBox(this.replaceInput, "replace"))
      .child(div().flex_none().w(52).text_size(11.5).text_color(t.dim).child(this.findInput.value() ? `${total} found` : ""))
      .child(button("nw-prevm", "↑", { tip: "Previous match (Shift+Cmd+G)", st: this.s.prevm, action: cx => this.step(true, cx) }))
      .child(button("nw-nextm", "↓", { tip: "Next match (Cmd+G, Enter)", st: this.s.nextm, action: cx => this.step(false, cx) }))
      .child(button("nw-case", "Aa", { tip: this.matchCase ? "Match case: on" : "Match case: off", on: this.matchCase, st: this.s.case, action: cx => { this.matchCase = !this.matchCase; cx.notify(); } }))
      .child(button("nw-rep", "Replace", { tip: "Replace this match (Enter in the Replace field)", st: this.s.rep, action: cx => this.replaceOne(cx) }))
      .child(button("nw-repall", "All", { tip: "Replace all matches", st: this.s.repall, action: cx => this.replaceAll(cx) }))
      .child(button("nw-findclose", "✕", { tip: "Close find (Esc)", st: this.s.findclose, action: cx => this.closeFind(cx) }));

    const body = edit
      ? tabOut(div().id("nw-editor")).flex_1().min_h(0).mx(18).py(10).rounded(R(8)).border_1().overflow_hidden()
          .border_color(this.focusOn === "body" ? t.accent : t.input).bg(t.background)
          .child(Editor.new(this.editor).size_full().text_size(13.5).text_color(t.foreground))
      // A dialog, not a window: a window's press-to-move (or stopping it) breaks drag-selecting in the TextView.
      : div().id("nw-preview-box").flex_1().min_h(0).mx(18).rounded(R(8)).border_1().border_color(t.input).bg(t.background).overflow_hidden()
          .child(v_flex().id("nw-preview-scroll").size_full().px(22).py(16)
            .child(this.text().trim()
              ? TextView.markdown("nw-md", this.text()).raw_html(false).selectable(true).scrollable(true).size_full().text_size(14).text_color(t.foreground)
                  .on_selection_change(sel => { this.picked = sel?.text ?? ""; })
                  .on_link_click(url => { if (/^https?:\/\//i.test(url)) exec("/usr/bin/open", [url]).catch(() => null); })
              : div().text_size(13).text_color(t.dim).child("Empty note. Press Edit (Cmd+E) to write.")));

    const conflict = this.conflict === null ? null
      : h_flex().mx(18).mt(10).px(12).h(38).gap(8).items_center().flex_none().rounded(R(8)).border_1().border_color(t.working).bg(`${t.working}1f`)
          .child(div().flex_1().text_size(12.5).text_color(t.foreground).child("This note changed on disk while you were editing."))
          .child(button("nw-reload", "Reload", { tip: "Use the version on disk", st: this.s.reload, action: cx => this.reload(cx) }))
          .child(button("nw-overwrite", "Overwrite", { tip: "Keep your version", kind: "danger", st: this.s.overwrite, action: cx => this.overwrite(cx) }));

    const dates = this.path && this.created
      ? `Created ${formatWhen(this.created)} · Edited ${relative(this.edited, now)}`
      : "Not saved yet";
    const foot = h_flex().h(52).px(18).gap(10).items_center().flex_none()
      .when(Boolean(this.path), el => el.child(button("nw-delete", this.armed ? "Delete? Click again" : "Delete",
        { tip: this.armed ? "Click again within 3 seconds to move it to the Trash" : "Move to Trash", kind: "danger", st: this.s.delete, action: cx => this.remove(cx) })))
      .when(Boolean(this.error), el => el.child(div().min_w(0).truncate().text_size(11.5).text_color(t.blocked).child(this.error)))
      .child(div().flex_1())
      .child(button("nw-copy", "Copy", { tip: "Copy the selected text, or the whole note (Cmd+C)", st: this.s.copy, action: cx => this.copy(cx, true) }))
      .child(div().flex_none().text_size(11.5).text_color(t.dim).tooltip(this.edited ? `Edited ${formatWhen(this.edited)}` : "").child(dates));

    const content = onTabOut(v_flex().id("note-window").track_focus(this.handle).size_full().pt(4).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          cx.stop_propagation();
          if (this.findOpen && (this.f.find.focused || this.f.replace.focused)) this.closeFind(cx); else this.finish(cx);
          return;
        }
        if (e.key === "enter" && e.modifiers?.platform) { cx.stop_propagation(); this.save(cx); return; }
        if (isTab(e)) { cx.stop_propagation(); cycle(this.order(), e.modifiers.shift); cx.notify(); }
      }), (back, cx) => { cycle(this.order(), back); cx.notify(); })
      .child(head)
      .when(edit, el => el.child(toolbar))
      .when(edit && this.findOpen, el => el.child(findbar))
      .child(div().h(edit ? 0 : 6).flex_none())
      .child(body)
      .when(Boolean(conflict), el => el.child(conflict))
      .child(foot);

    // Pressing anywhere does not move the window: it stays where it opened.
    return framed(t, content);
  }
}
