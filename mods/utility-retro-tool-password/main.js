import { R, framed } from "./style.js";
// Password Generator dialog, opened from the Tools panel (centered; a click outside or Esc closes it).
// Length 8–30 from a drop-down, switches for lowercase, uppercase, digits and special characters, and an
// optional list of characters to leave out. Every change makes a new password; Regenerate makes another.
// Randomness comes from crypto.getRandomValues (see model.js). Nothing is saved, nothing runs outside this window.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme } from "herdr";
import { SETS, LENGTHS, DEFAULT_LENGTH, AMBIGUOUS, generate, strength } from "./model.js";
import { field, stop as focusStop, release, cycle, isTab, isPress, button as kbdButton } from "./kbd.js";

export const WINDOW = { mod: "utility-retro-tool-password", kind: "dialog", width: 560, height: 470 };

const ICON = "mods/utility-retro-tool-password/icons";
const ERROR = "#ef4444";
// Fixed vertical layout (px), so the length grid can open right under its button.
const PAD = 18, HEADER = 36, RESULT_LABEL = 20, RESULT = 54, METER = 18, ROW = 42;
const OPTIONS_TOP = PAD + HEADER + 14 + RESULT_LABEL + 6 + RESULT + 8 + METER + 16;
const GRID_TOP = OPTIONS_TOP + 1 + ROW - 4;
const CELL = 40, CELL_H = 30, CELL_GAP = 4, COLS = 6;
const GRID_W = COLS * CELL + (COLS - 1) * CELL_GAP + 12; // + padding and border

export default class PasswordTool extends View {
  init(_props, cx) {
    this.options = { length: DEFAULT_LENGTH, lower: true, upper: true, digits: true, special: true, exclude: false, excludeChars: AMBIGUOUS };
    this.open = false;     // the length grid
    this.copied = false;
    this.inputFocused = false;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.excludeInput = InputState.new({ value: AMBIGUOUS, placeholder: "Characters to leave out" });
    this.excludeInput.on("change", (_e, cx) => {
      this.options.excludeChars = this.excludeInput.value();
      // Typing a list means you want it used.
      if (this.options.excludeChars) this.options.exclude = true;
      this.regenerate(cx);
    });
    // Keyboard stops, in screen order (see the Tab handler in renderBody). The text field already has focus/blur
    // handlers, so its stop does not listen by itself.
    this.fexclude = field(this.excludeInput, { listen: false });
    this.excludeInput.on("focus", (_e, cx) => { this.inputFocused = true; this.fexclude.focused = true; this.open = false; cx.notify(); });
    this.excludeInput.on("blur", (_e, cx) => { this.inputFocused = false; this.fexclude.focused = false; cx.notify(); });
    this.excludeInput.on("submit", (_e, cx) => this.regenerate(cx));
    this.stops = Object.fromEntries(["esc", "regen", "copy", "length", "exclude", ...SETS.map(x => `set-${x.id}`)].map(k => [k, focusStop(cx)]));
    this.hi = 0; // the highlighted length while the grid is open
    this.result = this.make();
  }

  make() {
    try { return generate(this.options); } catch (e) { return { error: String(e?.message ?? e) }; }
  }

  regenerate(cx) {
    this.result = this.make();
    this.copied = false;
    cx.notify();
  }

  set(key, value, cx) {
    this.options[key] = value;
    this.regenerate(cx);
  }

  copy(cx) {
    const text = this.result.password;
    if (!text) return;
    cx.write_to_clipboard(text);
    this.copied = true;
    cx.notify();
    cx.timer.after(1500, cx => { if (this.copied) { this.copied = false; cx.notify(); } });
  }

  close() {
    release(Object.values(this.stops));
    closeOverlay(props().overlay);
  }

  openGrid(cx) {
    this.open = true;
    this.hi = Math.max(0, LENGTHS.indexOf(this.options.length));
    cx.notify();
  }

  render() { return framed(theme(), this.renderBody()); }

  renderBody() {
    const t = theme();
    const stop = (_e, cx) => cx.stop_propagation();
    const o = this.options;
    const r = this.result;

    const st = this.stops;
    const button = (id, label, icon, action, tip, primary = false, disabled = false, key = id) => {
      const el = kbdButton(h_flex().id(id).h(30).px(10).gap(6).items_center().flex_none()
      .rounded(R(6)).border_1().border_color(primary ? t.accent : t.input).bg(primary ? t.accent : t.raised)
      .text_size(12).font_medium().text_color(primary ? t.accent_foreground ?? t.background : t.muted).tooltip(tip)
      .opacity(disabled ? 0.4 : 1).on_mouse_down("left", stop)
      .when(!disabled, el => el.cursor_pointer().hover(s => primary ? s.opacity(0.9) : s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }))
      .child(svg(`${ICON}/${icon}.svg`).size(13).text_color(primary ? t.accent_foreground ?? t.background : t.muted))
      .child(label), st[key], t, cx => { if (!disabled) action(cx); });
      // The primary button is accent-colored already, so its focus ring uses the text color.
      return primary ? el.focus(s => s.border_color(t.foreground)) : el;
    };

    // A square retro switch: accent track with the knob on the right when on.
    const toggle = (id, on, action, key) => h_flex().id(id).w(36).h(20).px(3).flex_none().items_center()
      .when(on, el => el.justify_end())
      .rounded(R(10)).border_1().border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).cursor_pointer()
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .track_focus(st[key].handle).focus(s => s.border_color(t.accent)) // Enter/Space click it (GPUI)
      .child(div().size(12).rounded(R(6)).bg(on ? t.accent : t.dim));

    const row = (id, title, hint, control, last = false) => h_flex().id(id).h(ROW).flex_none().px(12).gap(10).items_center()
      .when(!last, el => el.border_b(1).border_color(t.border))
      .child(div().text_size(12.5).text_color(t.foreground).child(title))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(hint))
      .child(control);

    const setRow = s => row(`pw-row-${s.id}`, s.label, s.sample, toggle(`pw-${s.id}`, o[s.id], cx => this.set(s.id, !o[s.id], cx), `set-${s.id}`))
      .cursor_pointer().hover(st => st.bg(t.hover))
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.set(s.id, !o[s.id], cx); });

    const lengthButton = h_flex().id("pw-length").w(76).h(30).px(10).items_center().justify_between().flex_none()
      .rounded(R(6)).border_1().border_color(this.open ? t.accent : t.input).bg(t.background).cursor_pointer().hover(s => s.bg(t.hover))
      .text_size(12.8).text_color(t.foreground).on_mouse_down("left", stop)
      // A click (or Enter/Space, which GPUI turns into a click on the focused button) opens the list, or picks
      // the highlighted length when it is open: the highlight starts on the current length, so a mouse click
      // on the open button still just closes it.
      .on_click((_e, cx) => { cx.stop_propagation(); if (this.open) { this.open = false; this.set("length", LENGTHS[this.hi], cx); } else this.openGrid(cx); })
      .track_focus(st.length.handle).focus(s => s.border_color(t.accent))
      .on_key_down((e, cx) => {
        // Open: arrows move; Esc (root) closes it. Enter/Space arrive as the click above.
        if (!this.open) return;
        const n = LENGTHS.length;
        const to = { up: this.hi - 1, left: this.hi - 1, down: this.hi + 1, right: this.hi + 1, home: 0, end: n - 1 }[e.key];
        if (to !== undefined && !e.modifiers?.shift) { cx.stop_propagation(); this.hi = Math.max(0, Math.min(n - 1, to)); cx.notify(); }
      })
      .child(div().child(String(o.length))).child(div().text_size(9).text_color(t.dim).child("▾"));

    const excludeControl = h_flex().gap(10).items_center().flex_none()
      .child(Input.new(this.excludeInput).w(170).h(30).px(8).rounded(R(6)).border_1()
        .border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground)
        .opacity(o.exclude ? 1 : 0.5))
      .child(toggle("pw-exclude", o.exclude, cx => this.set("exclude", !o.exclude, cx), "exclude"));

    const level = r.bits ? strength(r.bits) : null;
    const levelColor = { weak: ERROR, fair: t.working ?? "#f0a63a", strong: t.ansi2 ?? t.done, "very strong": t.ansi2 ?? t.done }[level] ?? t.dim;
    const filled = level ? { weak: 1, fair: 2, strong: 3, "very strong": 4 }[level] : 0;

    const root = v_flex().id("pw").relative().size_full().track_focus(this.handle).p(PAD).bg(t.popover).text_color(t.foreground)
      .on_mouse_down("left", (_e, cx) => { if (this.open) { this.open = false; cx.notify(); } })
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          cx.stop_propagation();
          if (this.open) { this.open = false; cx.notify(); } else this.close();
          return;
        }
        if (e.key === "enter" && e.modifiers?.platform) { cx.stop_propagation(); this.regenerate(cx); return; } // Cmd-Enter: Generate
        if (isTab(e)) {
          // Screen order: Esc, Generate another, Copy, Length, the four switches, the exclude list and its switch.
          cx.stop_propagation();
          this.open = false;
          cycle([st.esc, st.regen, r.password ? st.copy : null, st.length, ...SETS.map(x => st[`set-${x.id}`]), this.fexclude, st.exclude], e.modifiers.shift);
          cx.notify();
        }
      })
      // Header
      .child(h_flex().h(HEADER).flex_none().items_center().gap(10)
        .child(div().size(28).flex_none().flex().items_center().justify_center().rounded(R(7)).border_1().border_color(t.input).bg(t.raised)
          .child(svg(`${ICON}/key.svg`).size(15).text_color(t.accent)))
        .child(v_flex()
          .child(div().text_size(15).font_semibold().child("Password Generator"))
          .child(div().text_size(11.5).text_color(t.dim).child("Random passwords from the system's secure random source")))
        .child(div().flex_1())
        .child(kbdButton(h_flex().id("pw-esc").h(22).px(8).items_center().rounded(R(6)).border_1().border_color(t.input).bg(t.raised)
          .text_size(11).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
          .accessibility_label("Close").tooltip("Close (Esc)")
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.close(); }).child("Esc"), st.esc, t, () => this.close())))
      .child(div().h(14).flex_none())
      // Result
      .child(div().h(RESULT_LABEL).flex_none().text_size(12).font_semibold().child("Generated password"))
      .child(div().h(6).flex_none())
      .child(h_flex().id("pw-result").h(RESULT).flex_none().pl(14).pr(10).gap(8).items_center()
        .rounded(R(9)).border_1().border_color(r.error ? ERROR : t.input).bg(t.background)
        .child(div().flex_1().min_w(0).truncate().font_family("JetBrains Mono").text_size(17)
          .text_color(r.error ? t.dim : t.foreground).child(r.password ?? "—"))
        .child(button("pw-regen", "", "refresh", cx => this.regenerate(cx), "Generate another", false, false, "regen"))
        .child(button("pw-copy", this.copied ? "Copied" : "Copy", this.copied ? "check" : "copy", cx => this.copy(cx), "Copy the password", true, !r.password, "copy").w(92).justify_center()))
      .child(div().h(8).flex_none())
      .child(h_flex().h(METER).flex_none().gap(8).items_center().text_size(11.5)
        .child(h_flex().gap(3).flex_none().children([1, 2, 3, 4].map(i => div().w(22).h(6).bg(i <= filled ? levelColor : t.raised))))
        .child(div().text_color(r.error ? ERROR : levelColor).child(r.error ?? level ?? ""))
        .when(!r.error, el => el.child(div().text_color(t.dim).child(`${r.pool} characters · about ${r.bits} bits`))))
      .child(div().h(16).flex_none())
      // Options
      .child(v_flex().flex_none().rounded(R(9)).border_1().border_color(t.input).bg(t.raised).overflow_hidden()
        .child(row("pw-row-length", "Length", `${LENGTHS[0]}–${LENGTHS.at(-1)} characters`, lengthButton))
        .children(SETS.map(setRow))
        .child(row("pw-row-exclude", "Exclude", "", excludeControl, true)));

    if (this.open) {
      root.child(h_flex().id("pw-length-grid").absolute().top(GRID_TOP).right(PAD + 13).w(GRID_W).p(5).flex_wrap().gap(CELL_GAP)
        .rounded(R(8)).border_1().border_color(t.border).bg(t.popover).shadow_md()
        .on_mouse_down("left", stop)
        .children(LENGTHS.map(n => div().id(`pw-len-${n}`).w(CELL).h(CELL_H).flex().items_center().justify_center().rounded(R(5))
          .text_size(12.5).cursor_pointer()
          .bg(n === o.length ? t.selected : n === LENGTHS[this.hi] ? t.hover : "#00000000").text_color(n === o.length ? t.accent : t.foreground)
          .hover(s => s.bg(t.hover))
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); this.open = false; this.set("length", n, cx); })
          .child(String(n)))));
    }
    return root;
  }
}
