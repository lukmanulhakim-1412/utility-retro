import { R, framed } from "./style.js";
// Dialogs for the Explorer Files panel: a name prompt, a confirm, and a choice.
// Props: { kind: "prompt" | "confirm" | "choice", title, detail?, value?, choices?, confirmLabel?, owner, token }
// The answer goes back to the panel through shared("utility-retro-files.reply"). Closing it any other way
// (Esc, Cancel, a click outside) answers null from close(), so the panel never waits forever.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, setShared, theme } from "herdr";

export default class FilesDialog extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.asked = { owner: p.owner, token: p.token };
    this.answered = false;
    this.handle = cx.focus_handle();
    if (p.kind === "prompt") {
      this.text = p.value ?? "";
      this.input = InputState.new({ value: this.text });
      const stem = this.text.lastIndexOf(".");
      const end = p.selectStem && stem > 0 ? stem : this.text.length;
      if (this.text) this.input.set_selected_range({ start: 0, end });
      this.input.on("change", (_e, cx) => { this.text = this.input.value(); cx.notify(); });
      this.input.on("submit", () => this.answer(this.text));
      this.inputFocused = true;
      this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
      this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
      this.input.focus();
      cx.timer.after(600, () => this.input.focus());
    } else {
      this.handle.focus();
    }
  }

  answer(result) {
    const p = props();
    this.answered = true;
    setShared("utility-retro-files.reply", { owner: p.owner, token: p.token, result, at: Date.now() });
    closeOverlay(p.overlay);
  }

  close() {
    if (this.answered || !this.asked?.token) return;
    setShared("utility-retro-files.reply", { ...this.asked, result: null, at: Date.now() });
  }

  render() { return framed(theme(), this.renderBody()); }

  renderBody() {
    const t = theme(), p = props() ?? {};
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(R(8))
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover(s => s.opacity(0.88)).on_click(action).child(text);
    const buttons = h_flex().pt(18).gap(8).justify_end().child(button("fd-cancel", "Cancel", false, () => closeOverlay(p.overlay)));
    if (p.kind === "prompt") buttons.child(button("fd-ok", p.confirmLabel ?? "OK", true, () => this.answer(this.text)));
    else if (p.kind === "choice") for (const c of p.choices ?? []) buttons.child(button(`fd-${c.value}`, c.label, c.primary === true, () => this.answer(c.value)));
    else buttons.child(button("fd-ok", p.confirmLabel ?? "Confirm", true, () => this.answer(true)));
    const root = v_flex().id("files-dialog").track_focus(this.handle).w_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); }
        else if (e.key === "enter" && p.kind === "confirm") { this.answer(true); cx.stop_propagation(); }
      })
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child(p.title ?? ""))
        .child(div().text_size(11).text_color(t.dim).child("Esc")));
    if (p.detail) root.child(div().pt(10).max_h(180).overflow_y_scrollbar().text_size(12.5).text_color(t.muted).child(p.detail));
    if (p.kind === "prompt") {
      root.child(div().pt(14))
        .child(Input.new(this.input).h(36).px(10).rounded(R(9)).border_1().border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_size(12.8).text_color(t.foreground));
    }
    return root.child(buttons);
  }
}
