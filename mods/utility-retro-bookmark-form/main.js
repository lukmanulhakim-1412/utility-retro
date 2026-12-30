import { R, framed } from "./style.js";
// Form window for the Bookmarks panel. Props: { mode: "tool" | "settings", tool?, categories, profiles, preset?, owner }.
// "tool": name, link, browser, profile, category. "settings": categories (add, rename, delete, reorder) and browser profiles (name + folder).
// The answer goes back through shared("utility-retro-bookmark.reply"); Esc and Close send nothing.
// Reads each Chromium browser's "Local State" file (outside this folder) to list its profiles.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, setShared, theme, readTextFile, home, checking } from "herdr";
import { BROWSERS, BROWSER_IDS, newId, normalizeUrl, validateTool, parseLocalState, moveItem } from "./model.js";
import { field as kfield, stop as kstop, release, cycle, isTab, button as kbutton } from "./kbd.js";

const PAD = 18, ITEM_H = 28, LIST_MAX = 168, GAP = 12;
// Fixed vertical layout (px): header, then rows of label (30) + control (36).
const ROW = 66, TOP = PAD + 28;
const LIST_AT = { browser: TOP + 2 * ROW + 68, profile: TOP + 2 * ROW + 68, category: TOP + 3 * ROW + 68 };
const COL_W = 200, COL2 = PAD + COL_W + GAP, WIDE = 460 - 2 * PAD;
const LEFT = { browser: PAD, profile: COL2, category: PAD };
const WIDTH = { browser: COL_W, profile: WIDE - COL_W - GAP, category: COL_W };

export default class ToolsForm extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.mode = p.mode === "settings" ? "settings" : "tool";
    this.savedProfiles = Array.isArray(p.profiles) ? p.profiles : [];
    this.categories = Array.isArray(p.categories) ? p.categories : [];
    this.error = "";
    this.openField = null;
    this.listScroll = 0;
    this.confirming = null;
    this.detected = {};
    this.hi = 0; // highlighted row of the open list
    this.s = {};
    for (const k of this.mode === "tool" ? ["browser", "profile", "category", "close", "save"] : ["tabCat", "tabProf", "catAdd", "profAdd", "close", "save"]) this.s[k] = kstop(cx);
    if (this.mode === "tool") this.initTool(p, cx); else this.initSettings(cx);
  }

  close() {
    const all = [...Object.values(this.s ?? {})];
    for (const r of [...(this.rows ?? []), ...(this.profileRows ?? [])]) all.push(...Object.values(r.stops ?? {}));
    release(all);
  }

  // ----- keyboard -----
  // Everything Tab visits on screen, in order.
  order() {
    const s = this.s;
    if (this.mode === "tool") {
      const pm = this.profileMode();
      return [this.f.name, this.f.url, s.browser, pm === "dropdown" ? s.profile : pm === "input" ? this.f.profile : null, s.category, s.close, s.save];
    }
    const list = [s.tabCat, s.tabProf];
    if (this.tab === "categories") {
      this.rows.forEach((r, i) => list.push(r.f, i > 0 && r.stops.up, i < this.rows.length - 1 && r.stops.down, r.stops.del));
      list.push(this.addF, s.catAdd);
    } else {
      this.profileRows.forEach(r => list.push(r.fName, r.fDir, r.stops.br, r.stops.del));
      list.push(s.profAdd);
    }
    list.push(s.close, s.save);
    return list;
  }

  listKey(e, cx) {
    const n = this.options(this.openField).length, k = e.key, m = e.modifiers ?? {};
    if (m.platform || m.control || m.alt) return false;
    let hi = this.hi;
    if (k === "down") hi = Math.min(n - 1, hi + 1);
    else if (k === "up") hi = Math.max(0, hi - 1);
    else if (k === "home") hi = 0;
    else if (k === "end") hi = n - 1;
    else if (k === "pagedown") hi = Math.min(n - 1, hi + 6);
    else if (k === "pageup") hi = Math.max(0, hi - 6);
    else return false;
    this.hi = Math.max(0, hi);
    const total = n * ITEM_H, view = Math.min(total, LIST_MAX), top = this.hi * ITEM_H;
    if (top < this.listScroll) this.listScroll = top;
    else if (top + ITEM_H > this.listScroll + view) this.listScroll = top + ITEM_H - view;
    cx.notify();
    return true;
  }

  onKey(e, cx) {
    const m = e.modifiers ?? {};
    if (e.key === "enter" && m.platform) { cx.stop_propagation(); if (this.mode === "tool") this.saveTool(cx); else this.saveSettings(cx); return; }
    if (isTab(e)) {
      cx.stop_propagation();
      this.openField = null;
      cycle(this.order(), m.shift); cx.notify();
      return;
    }
    if (this.openField) {
      if (this.listKey(e, cx)) { cx.stop_propagation(); return; }
      if (e.key === "escape") { cx.stop_propagation(); const f = this.openField; this.openField = null; this.s[f]?.focus(); cx.notify(); return; }
    }
    // Settings tabs (a choice group): Left/Right change the choice while one has the keyboard.
    if (this.mode === "settings" && (e.key === "left" || e.key === "right") && !m.platform && !m.control && !m.alt && !m.shift
      && (this.s.tabCat.is() || this.s.tabProf.is())) {
      cx.stop_propagation();
      this.tab = e.key === "left" ? "categories" : "profiles";
      this.error = "";
      (this.tab === "categories" ? this.s.tabCat : this.s.tabProf).focus();
      cx.notify();
    }
  }

  // ----- tool form -----
  initTool(p, cx) {
    const tool = p.tool ?? null;
    this.tool = tool;
    this.browser = tool?.browser ?? "brave";
    this.profile = tool?.profile ?? "";
    this.profileName = tool?.profileName ?? "";
    this.category = tool ? (this.categories.includes(tool.category) ? tool.category : "") : (this.categories.includes(p.preset) ? p.preset : "");
    this.focus = "name";

    this.nameInput = InputState.new({ value: tool?.name ?? "", placeholder: "e.g. AWS Console" });
    this.nameInput.on("change", () => { this.error = ""; });
    this.f = {};
    this.nameInput.on("focus", (_e, cx) => { this.focus = "name"; this.openField = null; this.f.name.focused = true; cx.notify(); });
    this.nameInput.on("blur", (_e, cx) => { this.f.name.focused = false; cx.notify(); });
    this.nameInput.on("submit", (_e, cx) => this.saveTool(cx));
    this.urlInput = InputState.new({ value: tool?.url ?? "", placeholder: "https://…" });
    this.urlInput.on("change", () => { this.error = ""; });
    this.urlInput.on("focus", (_e, cx) => { this.focus = "url"; this.openField = null; this.f.url.focused = true; cx.notify(); });
    this.urlInput.on("blur", (_e, cx) => { this.f.url.focused = false; cx.notify(); });
    this.urlInput.on("submit", (_e, cx) => this.saveTool(cx));
    this.profileInput = InputState.new({ value: this.profile, placeholder: this.browser === "firefox" ? "Profile name" : "Folder, e.g. Profile 1" });
    this.profileInput.on("change", (_e, cx) => { this.profile = this.profileInput.value(); this.profileName = ""; });
    this.profileInput.on("focus", (_e, cx) => { this.focus = "profile"; this.openField = null; this.f.profile.focused = true; cx.notify(); });
    this.profileInput.on("blur", (_e, cx) => { this.f.profile.focused = false; cx.notify(); });
    this.profileInput.on("submit", (_e, cx) => this.saveTool(cx));

    this.f.name = kfield(this.nameInput, { listen: false });
    this.f.url = kfield(this.urlInput, { listen: false });
    this.f.profile = kfield(this.profileInput, { listen: false });

    this.nameInput.focus();
    cx.timer.after(600, () => this.nameInput.focus());
    this.detect(cx);
  }

  // Lists the profiles of each Chromium browser from its "Local State" file. Without it the profile is typed by hand.
  async detect(cx) {
    if (checking()) return;
    for (const id of BROWSER_IDS) {
      const b = BROWSERS[id];
      if (b.profiles !== "chromium") continue;
      const text = await readTextFile(`${home()}/${b.state}`).catch(() => null);
      this.detected[id] = text ? parseLocalState(text) : [];
    }
    cx.notify();
  }

  // Saved profiles (Settings) first, then any the browser itself lists that are not saved yet.
  profileList() {
    const saved = this.savedProfiles.filter(p => p.browser === this.browser).map(p => ({ dir: p.dir, name: p.name }));
    const extra = (this.detected[this.browser] ?? []).filter(d => !saved.some(s => s.dir === d.dir));
    return [...saved, ...extra];
  }
  profileMode() {
    const b = BROWSERS[this.browser];
    if (b.profiles === "chromium" || b.profiles === "firefox") return this.profileList().length ? "dropdown" : "input";
    return "none";
  }

  options(field) {
    if (field === "browser") return BROWSER_IDS.map(id => ({ value: id, label: BROWSERS[id].label }));
    if (field === "profile") return [{ value: "", label: "Default profile" }, ...this.profileList().map(p => ({ value: p.dir, label: p.name, name: p.name })),
      ...(this.profile && !this.profileList().some(p => p.dir === this.profile) ? [{ value: this.profile, label: this.profile, name: "" }] : [])];
    return [{ value: "", label: "No category" }, ...this.categories.map(c => ({ value: c, label: c }))];
  }

  current(field) { return field === "browser" ? this.browser : field === "profile" ? this.profile : this.category; }

  choose(field, option, cx) {
    if (field === "browser") {
      if (option.value !== this.browser) {
        this.browser = option.value; this.profile = ""; this.profileName = "";
        this.profileInput.set_value("");
      }
    } else if (field === "profile") { this.profile = option.value; this.profileName = option.value ? option.name ?? "" : ""; }
    else this.category = option.value;
    this.openField = null;
    this.error = "";
    this.s[field]?.focus();
    cx.notify();
  }

  toggle(field, cx) {
    this.openField = this.openField === field ? null : field;
    if (this.openField) this.s[field]?.focus();
    const list = this.options(field);
    const at = list.findIndex(o => o.value === this.current(field));
    this.hi = Math.max(0, at);
    this.listScroll = at > 3 ? Math.min((at - 3) * ITEM_H, Math.max(0, list.length * ITEM_H + 8 - LIST_MAX)) : 0;
    cx.notify();
  }

  reply(payload) {
    const p = props();
    setShared("utility-retro-bookmark.reply", { owner: p.owner, at: Date.now(), ...payload });
    closeOverlay(p.overlay);
  }

  saveTool(cx) {
    const tool = {
      id: this.tool?.id ?? newId(), name: this.nameInput.value().trim(), url: normalizeUrl(this.urlInput.value()) || this.urlInput.value().trim(),
      browser: this.browser, profile: this.profileMode() === "none" ? "" : this.profile.trim(), profileName: this.profileName, category: this.category,
    };
    const err = validateTool(tool, this.categories);
    if (err) { this.error = err; return cx.notify(); }
    this.reply({ action: "save", tool });
  }

  // ----- settings: categories and profiles -----
  initSettings(cx) {
    this.tab = "categories";
    const make = (value, orig, cx) => {
      const input = InputState.new({ value, placeholder: "Category name" });
      input.on("change", () => { this.error = ""; });
      return { orig, input, f: kfield(input), stops: { up: kstop(cx), down: kstop(cx), del: kstop(cx) } };
    };
    this.makeRow = make;
    this.rows = this.categories.map(c => make(c, c, cx));
    this.makeProfile = (p, cx) => {
      const name = InputState.new({ value: p?.name ?? "", placeholder: "Name, e.g. Work" });
      const dir = InputState.new({ value: p?.dir ?? "", placeholder: "Folder" });
      name.on("change", () => { this.error = ""; });
      dir.on("change", () => { this.error = ""; });
      return { name, dir, browser: p?.browser ?? "brave", fName: kfield(name), fDir: kfield(dir), stops: { br: kstop(cx), del: kstop(cx) } };
    };
    this.profileRows = this.savedProfiles.map(p => this.makeProfile(p, cx));
    this.addInput = InputState.new({ value: "", placeholder: "New category" });
    this.addF = kfield(this.addInput);
    this.addInput.on("submit", (_e, cx) => this.addRow(cx));
    this.addInput.focus();
    cx.timer.after(600, () => this.addInput.focus());
  }

  addRow(cx) {
    const name = this.addInput.value().trim();
    if (!name) return;
    if (this.rows.some(r => r.input.value().trim().toLowerCase() === name.toLowerCase())) { this.error = `"${name}" already exists`; return cx.notify(); }
    this.rows.push(this.makeRow(name, null, cx));
    this.addInput.set_value("");
    this.error = "";
    cx.notify();
  }

  moveRow(i, delta, cx) { this.rows = moveItem(this.rows, i, delta); cx.notify(); }

  askRemoveRow(row, cx) {
    if (this.confirming === row) {
      this.rows = this.rows.filter(r => r !== row);
      this.profileRows = this.profileRows.filter(r => r !== row);
      release(Object.values(row.stops ?? {}));
      this.confirming = null; cx.notify(); return;
    }
    this.confirming = row;
    cx.notify();
    cx.timer.after(3000, cx => { if (this.confirming === row) { this.confirming = null; cx.notify(); } });
  }

  addProfileRow(cx) { this.profileRows.push(this.makeProfile(null, cx)); this.error = ""; cx.notify(); }

  cycleBrowser(row, cx) {
    const order = ["brave", "chrome", "firefox"];
    row.browser = order[(order.indexOf(row.browser) + 1) % order.length];
    cx.notify();
  }

  saveSettings(cx) {
    const names = this.rows.map(r => r.input.value().trim());
    if (names.some(n => !n)) { this.tab = "categories"; this.error = "A category name can't be empty"; return cx.notify(); }
    if (new Set(names.map(n => n.toLowerCase())).size !== names.length) { this.tab = "categories"; this.error = "Category names must be different"; return cx.notify(); }
    const profiles = this.profileRows.map(r => ({ name: r.name.value().trim(), dir: r.dir.value().trim(), browser: r.browser }));
    if (profiles.some(p => !p.name || !p.dir)) { this.tab = "profiles"; this.error = "Every profile needs a name and a folder"; return cx.notify(); }
    if (profiles.some(p => p.dir.startsWith("-"))) { this.tab = "profiles"; this.error = "A folder can't start with \"-\""; return cx.notify(); }
    if (new Set(profiles.map(p => `${p.browser}/${p.dir}`)).size !== profiles.length) { this.tab = "profiles"; this.error = "Two profiles share the same browser and folder"; return cx.notify(); }
    const renames = this.rows.map((r, i) => ({ from: r.orig, to: names[i] })).filter(r => r.from && r.from !== r.to);
    this.reply({ action: "settings", categories: names, renames, profiles });
  }

  // ----- drawing -----
  // One option list. The wheel moves it by hand, and a slim thumb shows where it is.
  scrollList(t, field, options, stop) {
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
          .text_color(o.value === "" ? t.dim : t.foreground).text_size(12.5).on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); this.choose(field, o, cx); }).child(div().truncate().child(o.label)))))
      .when(max > 0, el => el.child(div().absolute().right(0).top(top).w(3).h(thumb).bg(t.dim)));
  }

  render() { return framed(theme(), this.mode === "tool" ? this.renderTool() : this.renderSettings()); }

  buttons(t, stop, saveLabel, onSave) {
    const button = (id, text, primary, action, st) => kbutton(h_flex().id(id).h(32).px(14).items_center().rounded(R(8)).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer().hover(s => s.opacity(0.88))
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); action(cx); }), st, t, action).child(text);
    return h_flex().pt(12).gap(8)
      .child(div().flex_1())
      .child(button("tf-close", "Close", false, () => closeOverlay(props().overlay), this.s.close))
      .child(button("tf-save", saveLabel, true, onSave, this.s.save));
  }

  header(t, stop, title) {
    return h_flex().h(28).items_center()
      .child(div().flex_1().text_size(15).font_semibold().child(title))
      .child(h_flex().id("tf-esc").h(22).px(8).items_center().rounded(R(6)).border_1().border_color(t.input).bg(t.raised)
        .text_size(11).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
        .accessibility_label("Close").tooltip("Close (Esc)").on_mouse_down("left", stop)
        .on_click((_e, cx) => { cx.stop_propagation(); closeOverlay(props().overlay); }).child("Esc"));
  }

  renderTool() {
    const t = theme();
    const stop = (_e, cx) => cx.stop_propagation();
    const field = (label, control) => v_flex().h(ROW).flex_none()
      .child(div().h(30).flex().items_end().pb(4).text_size(11.5).text_color(t.muted).child(label)).child(control);
    const input = (state, name) => Input.new(state).w_full().h(36).px(10).rounded(R(9)).border_1()
      .border_color(this.focus === name ? t.accent : t.input).bg(t.background).text_size(12.8).text_color(t.foreground);
    const pick = (key, cx) => {
      if (this.openField !== key) return this.toggle(key, cx);
      const o = this.options(key)[this.hi];
      if (o) this.choose(key, o, cx); else this.toggle(key, cx);
    };
    const dropdown = (key, text, empty) => kbutton(h_flex().id(`dd-${key}`).w(WIDTH[key]).h(36).px(10).items_center().gap(2)
      .rounded(R(9)).border_1().border_color(this.openField === key ? t.accent : t.input).bg(t.background).cursor_pointer().hover(s => s.bg(t.hover))
      .text_size(12.8).text_color(empty ? t.dim : t.foreground).on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); this.toggle(key, cx); })
      .child(div().flex_1().min_w(0).truncate().child(text)).child(div().text_size(9).text_color(t.dim).child("▾")), this.s[key], t, cx => pick(key, cx));

    const mode = this.profileMode();
    const known = this.profileList().find(p => p.dir === this.profile);
    const profileText = this.profile ? (known ? known.name : this.profile) : "Default profile";
    const profileControl = mode === "dropdown" ? dropdown("profile", profileText, !this.profile)
      : mode === "input" ? div().w(WIDTH.profile).child(input(this.profileInput, "profile"))
      : div().w(WIDTH.profile).h(36).px(10).flex().items_center().rounded(R(9)).border_1().border_color(t.border).text_size(12.8).text_color(t.dim).child("Not supported");

    const root = v_flex().id("tools-form").relative().size_full().p(PAD).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); if (this.openField) { this.openField = null; cx.notify(); } })
      .child(this.header(t, stop, this.tool ? "Edit tool" : "Add tool"))
      .child(field("Name", input(this.nameInput, "name")))
      .child(field("Link", input(this.urlInput, "url")))
      .child(h_flex().gap(GAP).h(ROW).flex_none()
        .child(v_flex().w(COL_W).child(div().h(30).flex().items_end().pb(4).text_size(11.5).text_color(t.muted).child("Browser")).child(dropdown("browser", BROWSERS[this.browser].label, false)))
        .child(v_flex().w(WIDTH.profile).child(div().h(30).flex().items_end().pb(4).text_size(11.5).text_color(t.muted).child("Profile")).child(profileControl)))
      .child(h_flex().gap(GAP).h(ROW).flex_none()
        .child(v_flex().w(COL_W).child(div().h(30).flex().items_end().pb(4).text_size(11.5).text_color(t.muted).child("Category")).child(dropdown("category", this.category || "No category", !this.category)))
        .child(div().w(WIDTH.profile).h(ROW).pt(30).text_size(10.5).text_color(t.dim)
          .child(mode === "input" ? "No saved profiles. Add them in Settings (the sliders icon), then pick them by name." : "")))
      .child(div().flex_1())
      .when(Boolean(this.error), el => el.child(div().pb(4).text_size(11.5).text_color("#ef4444").child(this.error)))
      .child(this.buttons(t, stop, "Save", cx => this.saveTool(cx)));

    if (this.openField) {
      const f = this.openField;
      root.child(v_flex().id(`list-${f}`).absolute().top(LIST_AT[f]).left(LEFT[f]).w(WIDTH[f]).p(4)
        .rounded(R(9)).border_1().border_color(t.border).bg(t.popover).shadow_md()
        .on_mouse_down("left", stop).child(this.scrollList(t, f, this.options(f), stop)));
    }
    return root;
  }

  renderSettings() {
    const t = theme();
    const stop = (_e, cx) => cx.stop_propagation();
    const small = (id, text, label, action, danger, disabled, st) => div().id(id).h(32).min_w(32).px(text.length > 2 ? 10 : 0).flex_none().flex().items_center().justify_center()
      .rounded(R(8)).border_1().border_color(danger ? "#ef4444" : t.input).bg(danger ? "#ef4444" : t.raised)
      .text_size(12).font_medium().text_color(danger ? t.solid_foreground : t.muted).opacity(disabled ? 0.35 : 1)
      .accessibility_label(label).tooltip(label).on_mouse_down("left", stop)
      .when(!disabled, el => kbutton(el.cursor_pointer().hover(s => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); action(cx); }), st, t, action))
      .child(text);
    const field = (state, f) => Input.new(state).w_full().h(32).px(10).rounded(R(8)).border_1().border_color(f?.is() ? t.accent : t.input).bg(t.background).text_size(12.8).text_color(t.foreground);
    const del = (id, r) => {
      const armed = this.confirming === r;
      return small(id, armed ? "Delete?" : "✕", armed ? "Click again to delete" : "Delete", cx => this.askRemoveRow(r, cx), armed, false, r.stops.del);
    };
    const catRow = (r, i) => h_flex().id(`cat-${i}`).gap(6).items_center().flex_none()
      .child(div().flex_1().min_w(0).child(field(r.input, r.f)))
      .child(small(`cat-up-${i}`, "↑", "Move up", cx => this.moveRow(i, -1, cx), false, i === 0, r.stops.up))
      .child(small(`cat-down-${i}`, "↓", "Move down", cx => this.moveRow(i, 1, cx), false, i === this.rows.length - 1, r.stops.down))
      .child(del(`cat-del-${i}`, r));
    const profRow = (r, i) => h_flex().id(`prof-${i}`).gap(6).items_center().flex_none()
      .child(div().flex_1().min_w(0).child(field(r.name, r.fName)))
      .child(div().w(120).flex_none().child(field(r.dir, r.fDir)))
      .child(small(`prof-br-${i}`, BROWSERS[r.browser].label, "Change browser", cx => this.cycleBrowser(r, cx), false, false, r.stops.br))
      .child(del(`prof-del-${i}`, r));
    const tab = (key, label, st) => kbutton(div().id(`st-${key}`).h(26).px(12).flex_none().flex().items_center().rounded(R(13)).cursor_pointer()
      .border_1().border_color(this.tab === key ? t.accent : t.border).bg(this.tab === key ? t.selected : "#00000000")
      .text_size(11.5).font_medium().text_color(this.tab === key ? t.foreground : t.muted).hover(s => s.bg(t.hover))
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.tab = key; this.error = ""; cx.notify(); }), st, t, cx => { this.tab = key; this.error = ""; cx.notify(); }).child(label);
    const cats = this.tab === "categories";
    return v_flex().id("tools-settings").relative().size_full().p(PAD).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .on_mouse_down("left", stop)
      .child(this.header(t, stop, "Settings"))
      .child(h_flex().pt(6).gap(6).flex_none().child(tab("categories", "Categories", this.s.tabCat)).child(tab("profiles", "Profiles", this.s.tabProf)))
      .child(div().pt(8).pb(8).text_size(11.5).text_color(t.muted).child(cats
        ? "Deleting a category keeps its bookmarks; they just lose the category."
        : "Name is what you pick in the tool form. Folder is the browser's profile folder (see brave://version, Profile Path)."))
      .child(v_flex().id("st-list").flex_1().min_h(0).gap(6).overflow_y_scrollbar().mode("hover")
        .children(cats ? this.rows.map(catRow) : this.profileRows.map(profRow)))
      .child(h_flex().pt(10).gap(6).items_center().flex_none()
        .when(cats, el => el.child(div().flex_1().min_w(0).child(Input.new(this.addInput).w_full().h(32).px(10).rounded(R(8)).border_1().border_color(t.accent).bg(t.background).text_size(12.8).text_color(t.foreground)))
          .child(small("cat-add", "+ Add", "Add category", cx => this.addRow(cx), false, false, this.s.catAdd)))
        .when(!cats, el => el.child(small("prof-add", "+ Add profile", "Add profile", cx => this.addProfileRow(cx), false, false, this.s.profAdd))))
      .when(Boolean(this.error), el => el.child(div().pt(6).text_size(11.5).text_color("#ef4444").child(this.error)))
      .child(this.buttons(t, stop, "Save", cx => this.saveSettings(cx)));
  }
}
