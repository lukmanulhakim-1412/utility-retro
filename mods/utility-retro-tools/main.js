import { R } from "./style.js";
// Tools panel: DevOps tools. A placeholder for now: the header and an empty list.
// The content comes later; keep the panel shell (header 40 px, divider, list) like Notes and Todo.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme } from "herdr";

export default class Tools extends View {
  render() {
    const t = theme();
    return v_flex().size_full().bg(t.background).text_color(t.foreground)
      .child(h_flex().h(40).px(12).gap(8).items_center().flex_none()
        .child(div().text_size(13).font_semibold().child("Tools"))
        .child(div().text_size(11.5).text_color(t.dim).child("DevOps")))
      .child(div().h(1).w_full().bg(t.border).flex_none())
      .child(v_flex().flex_1().items_center().justify_center().gap(10).px(16)
        .child(div().size(44).flex().items_center().justify_center().rounded(R(10)).border_1().border_color(t.input).bg(t.raised)
          .child(svg("mods/utility-retro-tools/tools.svg").size(22).text_color(t.accent)))
        .child(div().text_size(12.5).text_color(t.muted).child("DevOps tools are coming"))
        .child(div().text_size(11.5).text_color(t.dim).child("Nothing here yet.")));
  }
}
