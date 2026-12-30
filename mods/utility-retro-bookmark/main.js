import { R, overlay } from "./style.js";
// Bookmarks panel: links to the sites you use, each opened in a chosen browser and profile.
// Only this panel writes storage: ~/herdr-utility-retro/bookmarks.json (see store.js).
// The form window answers through shared("utility-retro-bookmark.reply").
// Runs /usr/bin/open (exec) with the link as one argument; nothing is joined into a shell string.
// Keyboard: a click or Cmd-Option-Right from the terminal (pane.go) gives the panel the keyboard. Tab moves
// Settings -> "+ Add" -> category chips (Left/Right pick) -> list. In the list Up/Down/Home/End move, Enter opens
// the link, Shift-Enter edits it, Delete arms delete and Enter (or Delete again) confirms, Esc cancels.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { theme, openOverlay, shared, setShared, exec, notify, readTextFile, home, nextCommand, checking } from "herdr";
import { stop as focusStop, release, cycle, isTab, isPress, listMove, button, ring, settle } from "./kbd.js";
import { JsonFile } from "./store.js";
import { BROWSERS, buildOpenArgs, buildDirectLaunch, pickProfileDir, parseLocalState, cleanData, defaultData, domainOf, filterTools, saveTool, removeTool, applyCategories, applyProfiles, profileLabel } from "./model.js";


export default class Tools extends View {
  init(_props, cx) {
    this.id = `tools-${Math.random().toString(36).slice(2)}`;
    this.data = defaultData();
    this.loaded = false;
    this.file = new JsonFile("bookmarks.json", "data");
    const take = (v, err) => {
      if (err) { notify({ title: "Bookmarks", body: err.message, level: "warning", timeout: 8000 }); return; }
      // The old localStorage copy held the data as a JSON string.
      const d = typeof v === "string" ? JSON.parse(v) : v;
      this.data = d && typeof d === "object" ? cleanData(d) : defaultData();
    };
    cx.spawn(async cx => {
      try { take(await this.file.load()); } catch (e) { take(undefined, e); }
      this.loaded = true;
      if (this.file.migrating) this.save();
      cx.notify();
    });
    this.file.follow(cx, take, () => this.closed);
    this.filter = "all";
    this.confirming = null;
    this.replies = new Map();
    this.list = focusStop(cx);
    this.gear = focusStop(cx);
    this.addBtn = focusStop(cx);
    this.chips = focusStop(cx);
    this.scroll = ScrollHandle.new();
    this.cursor = null;              // id of the bookmark the keyboard is on
    if (checking()) return;
    // pane.go lands here as "focus", and so does closing a window or menu over it.
    cx.spawn(async cx => {
      try {
        for (;;) { if (await nextCommand() === "focus") { this.list.focus(); cx.notify(); await cx.sleep(30); cx.notify(); } }
      } catch { /* closed */ }
    });
  }

  save() { this.file.save(this.data); }

  close() { this.closed = true; this.file.stop(); release([this.list, this.gear, this.addBtn, this.chips]); this.scroll?.release(); }

  onListKey(e, shown, cx) {
    const at = shown.findIndex(i => i.id === this.cursor);
    const to = listMove(e, at, shown.length);
    if (to !== null) {
      cx.stop_propagation();
      if (this.confirming) this.confirming = null;
      this.cursor = shown[to].id;
      this.scroll.scroll_to_item(to);
      cx.notify();
      return;
    }
    if (at < 0) return;
    const tool = shown[at], m = e.modifiers ?? {};
    const plain = !m.platform && !m.control && !m.alt;
    if (e.key === "escape" && this.confirming) { cx.stop_propagation(); this.confirming = null; cx.notify(); return; }
    if ((e.key === "delete" || e.key === "backspace") && plain && !m.shift) {
      cx.stop_propagation();
      if (this.confirming === tool.id) this.remove(tool.id, cx); else this.arm(tool.id, cx);
      return;
    }
    // The ⋯ menu only holds Edit and Delete, and a popup opens at the pointer: from the keyboard, Shift-Enter edits
    // and Delete deletes.
    if (e.key === "enter" && plain && m.shift) { cx.stop_propagation(); this.edit(tool); return; }
    if (e.key === "enter" && plain) {
      cx.stop_propagation();
      if (this.confirming === tool.id) this.remove(tool.id, cx); else this.open(tool);
    }
  }

  onChipKey(e, cx) {
    const m = e.modifiers ?? {};
    if ((e.key !== "left" && e.key !== "right") || m.platform || m.control || m.alt || m.shift) return;
    cx.stop_propagation();
    const keys = ["all", ...this.data.categories];
    const i = Math.max(0, keys.indexOf(this.filter));
    this.filter = keys[(i + (e.key === "right" ? 1 : -1) + keys.length) % keys.length];
    cx.notify();
  }

  async open(original) {
    let tool = original;
    const b = BROWSERS[tool.browser];
    if (b?.profiles === "chromium" && tool.profile) {
      // A display name such as "Work" is mapped to its folder ("Profile 1") when the browser's profile list is readable.
      const text = await readTextFile(`${home()}/${b.state}`).catch(() => null);
      if (text) tool = { ...tool, profile: pickProfileDir(parseLocalState(text), tool.profile) };
    }
    const args = buildOpenArgs(tool);
    if (!args) { notify({ title: "Bookmarks", body: `"${tool.name}" has no valid link.`, level: "warning" }); return; }
    const direct = buildDirectLaunch(tool);
    if (direct) {
      // Already running: let the running browser open a tab in that profile's window, then bring it forward.
      const up = await exec("/usr/bin/pgrep", ["-x", direct.app]).catch(() => ({ code: 1 }));
      if (up.code === 0) {
        await exec(direct.bin, direct.args, { timeout: 8000 }).catch(() => null);
        await exec("/usr/bin/open", ["-a", direct.app]).catch(() => null);
        return;
      }
    }
    const r = await exec("/usr/bin/open", args).catch(e => ({ code: -1, stderr: String(e) }));
    if (r.code !== 0) notify({ title: "Bookmarks", body: `Could not open ${tool.name}: ${String(r.stderr ?? "").trim().slice(0, 120)}`, level: "error", timeout: 8000 });
  }

  openForm(props) {
    openOverlay(overlay({ mod: "utility-retro-bookmark-form", kind: "window", key: "utility-retro-bookmark-form", width: 460, height: 480, props: { ...props, owner: this.id } }));
  }

  add() { this.openForm({ mode: "tool", tool: null, categories: this.data.categories, profiles: this.data.profiles, preset: this.filter === "all" ? "" : this.filter }); }
  edit(tool) { this.openForm({ mode: "tool", tool, categories: this.data.categories, profiles: this.data.profiles }); }
  settings() { this.openForm({ mode: "settings", categories: this.data.categories, profiles: this.data.profiles }); }

  remove(id, cx) {
    this.data = removeTool(this.data, id);
    this.confirming = null;
    this.save();
    cx.notify();
  }

  // Delete from the menu arms the row: a red "Delete?" button shows for 3 s, and clicking it deletes.
  arm(id, cx) {
    this.confirming = id;
    cx.notify();
    cx.timer.after(3000, cx => { if (this.confirming === id) { this.confirming = null; cx.notify(); } });
  }

  // Three-dot menu: Edit / Delete. The popup is opened now, while this event's context is valid.
  contextMenu(tool, e, cx) {
    const items = [{ id: "edit", label: "Edit" }, { separator: true }, { id: "delete", label: "Delete" }];
    const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const answer = new Promise(resolve => this.replies.set(token, resolve));
    openOverlay(overlay({ mod: "utility-retro-bookmark-menu", kind: "popup", width: 160, height: 8 + 28 + 9 + 28, at: e?.position ?? "pointer",
      props: { items, owner: this.id, token } }));
    cx.spawn(async cx => {
      const id = await answer;
      if (id === "edit") this.edit(tool);
      else if (id === "delete") this.arm(tool.id, cx);
    });
  }

  // The form window leaves its answer in shared state; take it if it is ours.
  takeReply() {
    const r = shared("utility-retro-bookmark.reply");
    if (!this.loaded || !r || r.owner !== this.id) return;
    setShared("utility-retro-bookmark.reply", null);
    if (r.action === "menu") {
      const done = this.replies.get(r.token);
      this.replies.delete(r.token);
      done?.(r.result);
    } else if (r.action === "save" && r.tool) {
      this.data = saveTool(this.data, r.tool);
      this.save();
    } else if (r.action === "settings" && Array.isArray(r.categories)) {
      this.data = applyProfiles(this.data, r.profiles ?? this.data.profiles);
      this.data = applyCategories(this.data, r.categories, r.renames ?? []);
      if (this.filter !== "all" && !this.data.categories.includes(this.filter)) this.filter = "all";
      this.save();
    }
  }

  render() {
    this.takeReply();
    const t = theme();
    const stop = (_e, cx) => cx.stop_propagation();
    if (this.filter !== "all" && !this.data.categories.includes(this.filter)) this.filter = "all";
    const shown = filterTools(this.data.tools, this.filter);
    const listFocused = this.list.is();
    if (this.cursor !== null && !shown.some(i => i.id === this.cursor)) this.cursor = null;
    if (listFocused && this.cursor === null && shown.length) this.cursor = shown[0].id;

    // The chip row is one Tab stop: its handle sits on the chosen chip, so the ring shows there.
    const chip = (key, label) => {
      const on = this.filter === key;
      return div().id(`tools-chip-${key}`).h(24).px(10).flex_none().flex().items_center().rounded(R(12)).cursor_pointer()
        .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : "#00000000")
        .when(on, el => ring(el.track_focus(this.chips.handle), t, 2))
        .text_size(11.5).text_color(on ? t.foreground : t.muted).font_medium()
        .hover(s => s.bg(t.hover)).on_click((_e, cx) => { this.filter = key; cx.notify(); }).child(label);
    };

    const iconButton = (id, icon, label, onClick, danger, focus) => button(div().id(id).size(28).flex_none().flex().items_center().justify_center()
      .rounded(R(8)).cursor_pointer().text_color(t.muted).border_2().border_color("#00000000")
      .hover(s => danger ? s.bg("#ef444426").text_color("#ef4444") : s.bg(t.hover).text_color(t.foreground))
      .accessibility_label(label).tooltip(label).on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }).child(svg(icon).size(14)), focus, t, cx => onClick(cx));

    const row = i => {
      const armed = this.confirming === i.id;
      const b = BROWSERS[i.browser] ?? BROWSERS.default;
      const pl = profileLabel(this.data, i), badge = pl ? `${b.label} · ${pl}` : b.label;
      return h_flex().id(`tool-${i.id}`).w_full().flex_none().px(12).py(8).gap(8).items_center().cursor_pointer()
        .when(i.id === this.cursor, el => el.bg(listFocused ? t.selected : t.hover))
        .hover(s => s.bg(t.hover)).on_click((_e, cx) => { this.cursor = i.id; cx.notify(); this.open(i); })
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().h(20).flex().items_center().text_size(12.8).truncate().text_color(t.foreground).child(i.name))
          .child(h_flex().gap(8).items_center().min_w(0).text_size(11)
            .child(div().min_w(0).truncate().text_color(t.muted).child(domainOf(i.url)))
            .child(div().h(16).px(6).flex_none().flex().items_center().rounded(R(8)).bg(t.selected).text_color(t.dim).text_size(10.5).child(badge))))
        .when(armed, el => el.child(div().id(`del-${i.id}`).h(28).px(10).flex_none().flex().items_center().justify_center().rounded(R(8)).cursor_pointer()
          .text_size(11.5).font_medium().text_color(t.solid_foreground).bg("#ef4444").hover(s => s.opacity(0.9))
          .accessibility_label("Confirm delete").tooltip("Click to delete")
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.remove(i.id, cx); })
          .child("Delete?")))
        .when(!armed, el => el.child(div().id(`more-${i.id}`).size(28).flex_none().flex().items_center().justify_center()
          .rounded(R(8)).cursor_pointer().text_color(t.muted).text_size(16).font_semibold()
          .hover(s => s.bg(t.selected).text_color(t.foreground))
          .accessibility_label("More").tooltip("More")
          .on_mouse_down("left", stop).on_click((e, cx) => { cx.stop_propagation(); this.contextMenu(i, e, cx); })
          .child("\u22EF")));
    };

    const list = shown.length
      ? v_flex().id("tools-list").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").track_scroll(this.scroll).children(shown.map(row))
      : div().flex_1().flex().items_center().justify_center().text_size(12.5).text_color(t.muted)
          .child(this.data.tools.length ? "No bookmarks in this category" : "No bookmarks yet");

    return v_flex().id("bookmark-panel").size_full().bg(t.background).text_color(t.foreground)
      .track_focus(this.list.handle)
      .on_mouse_down("left", (_e, cx) => { this.list.focus(); settle(cx); })
      .on_key_down((e, cx) => {
        if (isTab(e)) { cx.stop_propagation(); this.confirming = null; cycle([this.gear, this.addBtn, this.chips, this.list], e.modifiers.shift, cx); return; }
        if (this.chips.is()) this.onChipKey(e, cx);
        else if (this.list.is()) this.onListKey(e, shown, cx);
      })
      .child(h_flex().h(40).px(12).gap(8).items_center().flex_none()
        .child(div().text_size(13).font_semibold().child("Bookmarks"))
        .child(div().text_size(11.5).text_color(t.dim).child(`${this.data.tools.length} links`))
        .child(div().flex_1())
        .child(iconButton("tools-categories", "mods/utility-retro-bookmark/bookmark-gear.svg", "Settings", () => this.settings(), false, this.gear))
        .child(button(div().id("tools-add").h(24).px(10).flex_none().flex().items_center().rounded(R(12)).cursor_pointer()
          .border_2().border_color(t.solid).bg(t.solid).text_color(t.solid_foreground).text_size(11.5).font_semibold()
          .accessibility_label("Add tool").hover(s => s.opacity(0.85))
          .on_click(() => this.add()).child("+ Add"), this.addBtn, t, () => this.add())))
      .child(h_flex().px(12).pb(8).gap(6).flex_wrap().flex_none()
        .child(chip("all", "All")).children(this.data.categories.map(c => chip(c, c))))
      .child(div().h(1).w_full().bg(t.border).flex_none())
      .child(list);
  }
}
