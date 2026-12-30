import { R, framed } from "./style.js";
// Base64 dialog, opened from the Tools panel (centered, not draggable; a click outside or Esc closes it).
// A switch picks Encode or Decode; the left column is what you type, the right column the result
// (read-only, selectable). Both columns have Copy; the input also has Paste and Clear.
// Switching the mode moves the current result into the left column, so encode -> decode round-trips.
// Nothing is saved and nothing runs outside this window.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { props, closeOverlay, theme } from "herdr";
import { encode, decode } from "./model.js";
import { field, stop as focusStop, release, cycle, isTab, isPress, ring, button as kbdButton, bindTabOut, tabOut, onTabOut } from "./kbd.js";

export const WINDOW = { mod: "utility-retro-tool-base64", kind: "dialog", width: 820, height: 540 };

const PAD = 18, GAP = 12;
const COLUMN = (WINDOW.width - 2 * PAD - GAP) / 2; // outer width of one column
const ICON = "mods/utility-retro-tool-base64/icons";
const ERROR = "#ef4444";

export default class Base64Tool extends View {
  init(_props, cx) {
    bindTabOut(cx); // Tab in the multi-line editor moves on instead of indenting
    this.mode = "encode";
    this.error = "";
    this.notice = "";
    this.copied = null; // "in" | "out" for a moment after Copy
    this.handle = cx.focus_handle();
    this.input = EditorState.new({ language: "text", line_numbers: false, folding: false, soft_wrap: true, value: "" });
    this.output = EditorState.new({ language: "text", line_numbers: false, folding: false, soft_wrap: true, readonly: true, value: "" });
    this.input.on("change", (_e, cx) => { this.update(); cx.notify(); });
    this.focused = false;
    // Keyboard stops: Tab visits them in screen order (see the key handler in renderBody).
    this.fin = field(this.input);
    this.fout = field(this.output);
    this.stops = Object.fromEntries(["esc", "encode", "decode", "clear", "paste", "copyIn", "copyOut"].map(k => [k, focusStop(cx)]));
  }

  close() {
    release(Object.values(this.stops));
    closeOverlay(props().overlay);
  }

  update() {
    const text = this.input.value();
    if (this.mode === "encode") { this.error = ""; this.output.set_value(encode(text)); return; }
    const r = decode(text);
    this.error = r.error ?? "";
    this.output.set_value(r.error ? "" : r.text);
  }

  setMode(mode, cx, refocus = true) {
    if (mode === this.mode) return;
    const result = this.error ? this.input.value() : this.output.value();
    this.mode = mode;
    this.input.set_value(result);
    this.update();
    if (refocus) this.input.focus();
    cx.notify();
  }

  paste(cx) {
    const text = cx.read_from_clipboard();
    if (text === undefined || text === "") { this.notice = "The clipboard has no text"; this.flash(cx); return; }
    this.input.set_value(text);
    this.update();
    this.input.focus();
    cx.notify();
  }

  flash(cx) {
    cx.notify();
    const n = this.notice;
    cx.timer.after(2000, cx => { if (this.notice === n) { this.notice = ""; cx.notify(); } });
  }

  copy(which, cx) {
    const text = (which === "in" ? this.input : this.output).value();
    if (!text) return;
    cx.write_to_clipboard(text);
    this.copied = which;
    cx.notify();
    cx.timer.after(1500, cx => { if (this.copied === which) { this.copied = null; cx.notify(); } });
  }

  clear(cx) { this.input.set_value(""); this.update(); this.input.focus(); cx.notify(); }

  render() { return framed(theme(), this.renderBody()); }

  renderBody() {
    const t = theme();
    if (!this.focused) { this.focused = true; this.input.focus(); }
    const stop = (_e, cx) => cx.stop_propagation();
    const encoding = this.mode === "encode";

    const st = this.stops;
    const small = (id, label, icon, action, tip, key) => kbdButton(h_flex().id(id).h(24).px(8).gap(5).items_center().flex_none()
      .rounded(R(6)).border_1().border_color(t.input).bg(t.raised).text_size(11.5).text_color(t.muted).cursor_pointer()
      .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .when(Boolean(icon), el => el.child(svg(`${ICON}/${icon}.svg`).size(12).text_color(t.muted)))
      .child(label), st[key], t, action);

    const segment = (mode, label) => {
      const on = this.mode === mode;
      return ring(div().id(`b64-${mode}`).h(28).px(16).flex().items_center().cursor_pointer().border_2().border_color("#00000000")
        .bg(on ? t.solid : "#00000000").text_color(on ? t.solid_foreground : t.muted).text_size(12.5).font_medium()
        .hover(s => on ? s : s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.setMode(mode, cx); })
        .track_focus(st[mode].handle)
        .child(label), t)
        .on_key_down((e, cx) => {
          // One handler: Left/Right pick the other choice (keyboard stays on the segments), Enter/Space picks this one.
          if (e.key === "left" || e.key === "right") {
            cx.stop_propagation();
            const to = e.key === "left" ? "encode" : "decode";
            this.setMode(to, cx, false);
            st[to].focus();
          } // Enter/Space click the focused segment (GPUI), which runs on_click.
        });
    };

    const count = s => {
      const n = [...s].length;
      return `${n.toLocaleString("en-US")} ${n === 1 ? "char" : "chars"}`;
    };

    const column = (which, title, state, extra) => {
      const copied = this.copied === which;
      return v_flex().w(COLUMN).flex_none().h_full().min_h(0).gap(6)
        .child(h_flex().h(24).gap(8).items_center()
          .child(div().text_size(12).font_semibold().child(title))
          .child(div().text_size(11).text_color(t.dim).child(count(state.value())))
          .child(div().flex_1())
          .children(extra)
          .child(small(`b64-copy-${which}`, copied ? "Copied" : "Copy", copied ? "check" : "copy", cx => this.copy(which, cx), `Copy the ${title.toLowerCase()}`, which === "in" ? "copyIn" : "copyOut")))
        .child(tabOut(div().id(`b64-box-${which}`)).flex_1().min_h(0).py(10).pl(4).pr(4).rounded(R(9)).border_1().overflow_hidden()
          .border_color(which === "out" && this.error ? ERROR : (which === "in" ? this.fin : this.fout).is() ? t.accent : t.input).bg(which === "out" ? t.raised : t.background)
          .child(Editor.new(state).size_full().text_size(12.8).text_color(t.foreground)));
    };

    const tabTo = back => cycle([st.esc, st.encode, st.decode, st.clear, st.paste, st.copyIn, st.copyOut, this.fin, this.fout], back);
    return onTabOut(v_flex().id("b64").size_full().track_focus(this.handle).p(PAD).gap(14).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); return; }
        if (isTab(e)) {
          // Screen order: Esc, Encode, Decode, the three buttons of the left column, Copy of the right, then both texts.
          cx.stop_propagation();
          tabTo(e.modifiers.shift);
          cx.notify();
        }
      }), (back, cx) => { tabTo(back); cx.notify(); })
      .child(h_flex().items_center().gap(10)
        .child(div().size(28).flex_none().flex().items_center().justify_center().rounded(R(7)).border_1().border_color(t.input).bg(t.raised)
          .child(svg(`${ICON}/binary.svg`).size(15).text_color(t.accent)))
        .child(v_flex()
          .child(div().text_size(15).font_semibold().child("Base64"))
          .child(div().text_size(11.5).text_color(t.dim).child("Encode and decode text (UTF-8)")))
        .child(div().flex_1())
        .child(kbdButton(h_flex().id("b64-esc").h(22).px(8).items_center().rounded(R(6)).border_1().border_color(t.input).bg(t.raised)
          .text_size(11).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
          .accessibility_label("Close").tooltip("Close (Esc)")
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.close(); }).child("Esc"), st.esc, t, () => this.close())))
      .child(h_flex().items_center().gap(10)
        .child(h_flex().flex_none().rounded(R(8)).border_1().border_color(t.input).overflow_hidden()
          .child(segment("encode", "Encode")).child(div().w(1).h(28).bg(t.input)).child(segment("decode", "Decode")))
        .child(div().text_size(11.5).text_color(t.dim)
          .child(encoding ? "Text → Base64" : "Base64 → Text · standard or URL-safe, padding optional")))
      .child(h_flex().flex_1().min_h(0).items_stretch().gap(GAP)
        .child(column("in", encoding ? "Text" : "Base64", this.input, [small("b64-clear", "Clear", null, cx => this.clear(cx), "Clear the input", "clear"),
          small("b64-paste", "Paste", "paste", cx => this.paste(cx), `Paste ${encoding ? "text to encode" : "Base64 to decode"}`, "paste")]))
        .child(column("out", encoding ? "Base64" : "Text", this.output, [])))
      .child(div().h(16).text_size(11.5).text_color(this.error ? ERROR : t.muted).child(this.error || this.notice || ""));
  }
}
