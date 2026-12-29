import { R, framed } from "./style.js";
// Right-click menu for the Explorer Files panel.
// Props: { items: [{ id, label, shortcut?, disabled?, separator? }], owner, token }
// The chosen id goes back to the panel through shared("utility-retro-files.reply").
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, setShared, theme } from "herdr";

export default class FilesMenu extends View {
  init() {
    const p = props() ?? {};
    this.asked = { owner: p.owner, token: p.token };
    this.answered = false;
  }

  // Closed without a choice (Esc, a click outside): answer null so the panel stops waiting.
  close() {
    if (this.answered || !this.asked?.token) return;
    setShared("utility-retro-files.reply", { ...this.asked, result: null, at: Date.now() });
  }

  pick(id) {
    const p = props();
    this.answered = true;
    setShared("utility-retro-files.reply", { owner: p.owner, token: p.token, result: id, at: Date.now() });
    closeOverlay(p.overlay);
  }

  render() { return framed(theme(), this.renderBody()); }

  renderBody() {
    const t = theme(), p = props() ?? {};
    const col = v_flex().id("files-menu").w_full().p(4).bg(t.popover).text_color(t.foreground).text_size(12.5);
    (p.items ?? []).forEach((item, i) => {
      if (item.separator) { col.child(div().h(1).my(4).mx(6).bg(t.border)); return; }
      col.child(h_flex().id(`fm-${i}`).h(28).px(10).gap(16).items_center().rounded(R(6))
        .when(item.disabled, el => el.opacity(0.4))
        .when(!item.disabled, el => el.cursor_pointer().hover(s => s.bg(t.hover)).on_click(() => this.pick(item.id)))
        .child(div().flex_1().truncate().child(item.label))
        .when(Boolean(item.shortcut), el => el.child(div().text_size(11).text_color(t.dim).child(item.shortcut))));
    });
    return col;
  }
}
