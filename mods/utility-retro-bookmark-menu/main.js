import { R, framed } from "./style.js";
// Menu for the Bookmarks panel.
// Props: { items: [{ id, label, disabled?, separator? }], owner, token }
// The chosen id goes back to the panel through shared("utility-retro-bookmark.reply").
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, setShared, theme } from "herdr";
import { isTab, isPress } from "./kbd.js";

export default class ToolsMenu extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.handle = cx.focus_handle();
    this.cur = -1; // keyboard cursor: index into items, -1 until a key moves it
    this.handle.focus();
    cx.timer.after(50, () => this.handle.focus());
    this.asked = { owner: p.owner, token: p.token };
    this.answered = false;
  }

  // Closed without a choice (Esc, a click outside): answer null so the panel stops waiting.
  close() {
    try { this.handle?.release(); } catch { /* already released */ }
    if (this.answered || !this.asked?.token) return;
    setShared("utility-retro-bookmark.reply", { ...this.asked, action: "menu", result: null, at: Date.now() });
  }

  pick(id) {
    const p = props();
    this.answered = true;
    setShared("utility-retro-bookmark.reply", { owner: p.owner, token: p.token, action: "menu", result: id, at: Date.now() });
    closeOverlay(p.overlay);
  }

  // Index of the next enabled item from `from` in direction `dir` (wraps), or -1.
  step(from, dir) {
    const items = props()?.items ?? [], n = items.length;
    for (let k = 1; k <= n; k++) {
      const i = ((from + dir * k) % n + n) % n;
      if (!items[i].separator && !items[i].disabled) return i;
    }
    return -1;
  }

  key(e, cx) {
    const items = props()?.items ?? [], m = e.modifiers ?? {};
    if (m.platform || m.control || m.alt) return;
    let to = null;
    if (e.key === "down" || (isTab(e) && !m.shift)) to = this.step(this.cur < 0 ? -1 : this.cur, 1);
    else if (e.key === "up" || (isTab(e) && m.shift)) to = this.step(this.cur < 0 ? 0 : this.cur, -1);
    else if (e.key === "home") to = this.step(-1, 1);
    else if (e.key === "end") to = this.step(items.length, -1);
    else if (isPress(e) && this.cur >= 0 && items[this.cur]) { cx.stop_propagation(); this.pick(items[this.cur].id); return; }
    else return;
    cx.stop_propagation();
    if (to !== null && to >= 0) { this.cur = to; cx.notify(); }
  }

  render() { return framed(theme(), this.renderBody()); }

  renderBody() {
    const t = theme(), p = props() ?? {};
    const col = v_flex().id("tools-menu").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx)).w_full().p(4).bg(t.popover).text_color(t.foreground).text_size(12.5);
    (p.items ?? []).forEach((item, i) => {
      if (item.separator) { col.child(div().h(1).my(4).mx(6).bg(t.border)); return; }
      col.child(h_flex().id(`tm-${i}`).h(28).px(10).items_center().rounded(R(6))
        .border_2().border_color(i === this.cur ? t.accent : "#00000000")
        .when(i === this.cur, el => el.bg(t.hover))
        .when(item.disabled, el => el.opacity(0.4))
        .when(!item.disabled, el => el.cursor_pointer().hover(s => s.bg(t.hover)).on_click(() => this.pick(item.id)))
        .text_color(item.id === "delete" ? "#ef4444" : t.foreground)
        .child(div().flex_1().truncate().child(item.label)));
    });
    return col;
  }
}
