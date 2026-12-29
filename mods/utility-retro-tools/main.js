import { R, overlay } from "./style.js";
// Tools panel: DevOps tools. Each row opens that tool as a dialog (a mod of its own): centered, not draggable,
// and a click outside closes it.
// Add a tool: one entry in TOOLS, its mod folder `utility-retro-tool-<id>`, and its icon here.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, openOverlay } from "herdr";

export const TOOLS = [
  { id: "base64", name: "Base64", about: "Encode and decode text", icon: "mods/utility-retro-tools/base64.svg",
    window: { width: 820, height: 540 } },
  { id: "text-comparer", name: "Text Comparer", about: "See what differs between two texts", icon: "mods/utility-retro-tools/text-comparer.svg",
    window: { width: 0.9, height: 0.92 } },
  { id: "text-analyzer", name: "Text Analyzer & Utilities", about: "Convert case and line breaks, sort lines, count text", icon: "mods/utility-retro-tools/text-analyzer.svg",
    window: { width: 0.8, height: 0.92 } },
  { id: "password", name: "Password Generator", about: "Random passwords, 8 to 30 characters", icon: "mods/utility-retro-tools/password.svg",
    window: { width: 560, height: 470 } },
];

export default class Tools extends View {
  open(tool) {
    const mod = `utility-retro-tool-${tool.id}`;
    openOverlay(overlay({ mod, kind: "dialog", ...tool.window, props: {} }));
  }

  render() {
    const t = theme();
    const row = tool => h_flex().id(`tool-${tool.id}`).h(52).px(12).gap(10).items_center().cursor_pointer()
      .border_b_1().border_color(t.border)
      .hover(s => s.bg(t.hover)).on_click(() => this.open(tool))
      .child(div().size(32).flex_none().flex().items_center().justify_center().rounded(R(8)).border_1().border_color(t.input).bg(t.raised)
        .child(svg(tool.icon).size(16).text_color(t.accent)))
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(12.8).font_medium().truncate().child(tool.name))
        .child(div().text_size(11.5).text_color(t.dim).truncate().child(tool.about)))
      .child(div().text_size(13).text_color(t.dim).child("›"));

    return v_flex().size_full().bg(t.background).text_color(t.foreground)
      .child(h_flex().h(40).px(12).gap(8).items_center().flex_none()
        .child(div().text_size(13).font_semibold().child("Tools"))
        .child(div().text_size(11.5).text_color(t.dim).child("DevOps"))
        .child(div().flex_1())
        .child(div().text_size(11.5).text_color(t.dim).child(`${TOOLS.length} ${TOOLS.length === 1 ? "tool" : "tools"}`)))
      .child(div().h(1).w_full().bg(t.border).flex_none())
      .child(v_flex().id("tools-list").flex_1().min_h(0).overflow_y_scroll().children(TOOLS.map(row)));
  }
}
