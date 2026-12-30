import { R, framed } from "./style.js";
// Text Comparer dialog, opened from the Tools panel (centered, not draggable; a click outside or Esc closes it).
// Top: "Original text" and "Modified text" editors, each with Paste, Open file and Clear.
// Bottom: "Difference", side by side: removed lines red on the left, added lines green on the right,
// changed words marked stronger. The expand button hides the editors so the difference fills the dialog.
// Open file shows the system file picker and reads only the file chosen (up to 1 MiB of UTF-8 text).
// Nothing is saved.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, Scrollbar, v_virtual_list, VirtualListScrollHandle } from "gpui-base";
import { props, closeOverlay, theme, pickFiles, readTextFile, checking } from "herdr";
import { compare, wrapRows } from "./model.js";
import { field, stop as focusStop, release, cycle, isTab, button as kbdButton, bindTabOut, tabOut, onTabOut } from "./kbd.js";

const PAD = 18, GAP = 14;
const FONT = "JetBrains Mono", SIZE = 12.5, CHAR = SIZE * (7.23 / 12), ROW = 20, NUMBER = 46;
const ICON = "mods/utility-retro-tool-text-comparer/icons";
const ERROR = "#ef4444";
const hard = text => text.replace(/ /g, "\u00a0");

export default class TextComparer extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    bindTabOut(cx);
    this.scroll = VirtualListScrollHandle.new();
    const editor = () => EditorState.new({ language: "text", line_numbers: true, folding: false, soft_wrap: false, value: "", font_family: FONT, font_size: SIZE });
    this.left = editor();
    this.right = editor();
    this.left.on("change", (_e, cx) => this.changed(cx));
    this.right.on("change", (_e, cx) => this.changed(cx));
    this.result = compare("", "");
    this.visual = [];
    this.columns = 0;
    this.expanded = false;
    this.notice = "";
    this.focused = false;
    this.pending = 0;
    // Keyboard stops (Tab order is built in renderBody, in screen order).
    this.fleft = field(this.left);
    this.fright = field(this.right);
    this.stops = Object.fromEntries(["esc", "tc-a-paste", "tc-a-open", "tc-a-clear", "tc-b-paste", "tc-b-open", "tc-b-clear", "tc-expand"]
      .map(k => [k, focusStop(cx)]));
  }

  close() {
    release(Object.values(this.stops));
    closeOverlay(props().overlay);
  }

  // Compare again a moment after the typing stops, so a long text does not slow every key.
  changed(cx) {
    const ticket = ++this.pending;
    cx.timer.after(150, cx => {
      if (ticket !== this.pending) return;
      this.result = compare(this.left.value(), this.right.value());
      this.rewrap();
      cx.notify();
    });
  }

  rewrap() { this.visual = this.columns ? wrapRows(this.result.rows, this.columns) : []; }

  // The diff box reports its width; each side gets half, minus the line numbers.
  sized(size, cx) {
    const half = (size.width - 1) / 2 - NUMBER - 12;
    const columns = Math.max(8, Math.floor(half / CHAR));
    if (columns === this.columns) return;
    this.columns = columns;
    this.rewrap();
    cx.notify();
  }

  say(text, cx) {
    this.notice = text;
    cx.notify();
    cx.timer.after(3000, cx => { if (this.notice === text) { this.notice = ""; cx.notify(); } });
  }

  paste(state, cx) {
    const text = cx.read_from_clipboard();
    if (text === undefined || text === "") return this.say("The clipboard has no text", cx);
    state.set_value(text);
    state.focus();
    this.changed(cx);
  }

  clear(state, cx) { state.set_value(""); state.focus(); this.changed(cx); }

  open(state, cx) {
    if (checking()) return;
    cx.spawn(async cx => {
      const files = await pickFiles({ prompt: "Compare" }).catch(() => null);
      if (!files?.length) return;
      const text = await readTextFile(files[0]).catch(() => null);
      if (text === null) return this.say(`Could not read ${files[0].split("/").pop()} (not UTF-8 text, or larger than 1 MiB)`, cx);
      state.set_value(text);
      this.changed(cx);
      cx.notify();
    });
  }

  render() { return framed(theme(), this.renderBody()); }

  renderBody() {
    const t = theme();
    if (!this.focused) { this.focused = true; this.left.focus(); }
    const stop = (_e, cx) => cx.stop_propagation();

    const st = this.stops;
    const iconButton = (id, icon, tip, action) => kbdButton(div().id(id).size(28).flex_none().flex().items_center().justify_center()
      .rounded(R(6)).border_1().border_color(t.input).bg(t.raised).cursor_pointer().text_color(t.muted)
      .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).accessibility_label(tip)
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(svg(`${ICON}/${icon}.svg`).size(14)), st[id], t, action);

    const input = (id, title, state) => v_flex().flex_1().min_w(0).h_full().gap(6)
      .child(h_flex().h(28).gap(6).items_center()
        .child(div().flex_1().text_size(12.5).font_semibold().child(title))
        .child(iconButton(`${id}-paste`, "paste", "Paste from the clipboard", cx => this.paste(state, cx)))
        .child(iconButton(`${id}-open`, "file", "Open a file", cx => this.open(state, cx)))
        .child(iconButton(`${id}-clear`, "x", "Clear", cx => this.clear(state, cx))))
      .child(tabOut(div().id(`${id}-box`)).flex_1().min_h(0).py(8).pr(4).rounded(R(9)).border_1().border_color((state === this.left ? this.fleft : this.fright).is() ? t.accent : t.input).bg(t.background).overflow_hidden()
        .child(Editor.new(state).size_full().text_color(t.foreground)));

    const s = this.result.stats;
    const empty = !this.left.value() && !this.right.value();
    const same = !empty && !s.added && !s.removed && !s.changed;
    const chip = (text, color) => div().px(6).h(20).flex().items_center().rounded(R(4)).bg(color + "26").text_color(color).text_size(11).font_medium().child(text);
    const summary = h_flex().gap(6).items_center()
      .when(empty, e => e.child(div().text_size(11.5).text_color(t.dim).child("Type, paste or open two texts to compare")))
      .when(same, e => e.child(chip("Identical", t.ansi2)))
      .when(s.changed > 0, e => e.child(chip(`~${s.changed} changed`, t.ansi3)))
      .when(s.removed > 0, e => e.child(chip(`−${s.removed} removed`, t.ansi1)))
      .when(s.added > 0, e => e.child(chip(`+${s.added} added`, t.ansi2)));

    // Screen order: Esc, the three buttons of each text, both texts (hidden when only the difference shows),
    // then the expand button.
    const tabTo = (back, cx) => {
      const top = !this.expanded;
      cycle([st.esc,
        ...(top ? [st["tc-a-paste"], st["tc-a-open"], st["tc-a-clear"], st["tc-b-paste"], st["tc-b-open"], st["tc-b-clear"], this.fleft, this.fright] : []),
        st["tc-expand"]], back);
      cx.notify();
    };
    return onTabOut(v_flex().id("tc").size_full().track_focus(this.handle).p(PAD).gap(GAP).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); return; }
        if (isTab(e)) { cx.stop_propagation(); tabTo(e.modifiers.shift, cx); }
      }), (back, cx) => tabTo(back, cx))
      .child(h_flex().items_center().gap(10).flex_none()
        .child(div().size(28).flex_none().flex().items_center().justify_center().rounded(R(7)).border_1().border_color(t.input).bg(t.raised)
          .child(svg(`${ICON}/diff.svg`).size(15).text_color(t.accent)))
        .child(v_flex()
          .child(div().text_size(15).font_semibold().child("Text Comparer"))
          .child(div().text_size(11.5).text_color(t.dim).child("Compare two texts line by line")))
        .child(div().flex_1())
        .child(kbdButton(h_flex().id("tc-esc").h(22).px(8).items_center().rounded(R(6)).border_1().border_color(t.input).bg(t.raised)
          .text_size(11).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
          .accessibility_label("Close").tooltip("Close (Esc)")
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.close(); }).child("Esc"), st.esc, t, () => this.close())))
      .when(!this.expanded, e => e.child(h_flex().h(230).flex_none().items_stretch().gap(GAP)
        .child(input("tc-a", "Original text", this.left))
        .child(input("tc-b", "Modified text", this.right))))
      .child(v_flex().flex_1().min_h(0).gap(6)
        .child(h_flex().h(28).gap(10).items_center().flex_none()
          .child(div().text_size(12.5).font_semibold().child("Difference"))
          .child(summary)
          .child(div().flex_1())
          .when(Boolean(this.notice), e => e.child(div().text_size(11.5).text_color(ERROR).child(this.notice)))
          .child(iconButton("tc-expand", this.expanded ? "minimize" : "maximize", this.expanded ? "Show the texts again" : "Show only the difference",
            cx => { this.expanded = !this.expanded; cx.notify(); })))
        .child(this.diff(t)));
  }

  diff(t) {
    const box = div().id("tc-diff").relative().flex_1().min_h(0).rounded(R(9)).border_1().border_color(t.input).bg(t.background).overflow_hidden()
      .on_size_change((size, cx) => this.sized(size, cx));
    if (this.result.tooLong) return box.child(this.message(t, "Too long to compare: more than 20,000 lines or 2 million characters on one side"));
    if (!this.result.rows.length) return box.child(this.message(t, "The difference shows here"));
    const rows = this.visual;
    const red = t.ansi1, green = t.ansi2;
    const tint = kind => kind === "del" ? red + "22" : kind === "add" ? green + "22" : null;
    const strong = kind => (kind === "del" ? red : green) + "66";
    const text = side => {
      const line = side.text;
      if (!side.marks?.length || side.kind === "same") return div().flex_none().whitespace_nowrap().child(hard(line) || " ");
      const parts = [];
      let at = 0;
      for (const [s, e] of side.marks) {
        if (s > at) parts.push({ text: line.slice(at, s) });
        parts.push({ text: line.slice(s, e), marked: true });
        at = e;
      }
      if (at < line.length) parts.push({ text: line.slice(at) });
      return h_flex().flex_none().children(parts.map(p => div().flex_none().whitespace_nowrap()
        .when(Boolean(p.marked), e => e.bg(strong(side.kind)).rounded(R(2))).child(hard(p.text))));
    };
    const half = side => {
      const el = h_flex().flex_1().flex_basis(0).min_w(0).h_full().items_center().overflow_hidden();
      if (!side) return el.bg(t.raised);
      const bg = tint(side.kind);
      const sign = side.n === null ? "" : side.kind === "del" ? "−" : side.kind === "add" ? "+" : "";
      return el.when(Boolean(bg), e => e.bg(bg))
        .child(div().w(NUMBER).flex_none().pr(8).text_right().text_color(t.muted).child(side.n === null ? "" : String(side.n)))
        .child(div().w(12).flex_none().text_color(side.kind === "del" ? red : green).child(sign))
        .child(text(side));
    };
    const list = v_virtual_list("tc-rows", rows.length, ROW, i => String(i), range => {
      const out = [];
      for (let i = range.start; i < range.end; i++) {
        const r = rows[i];
        out.push(h_flex().w_full().h(ROW).flex_none()
          .child(half(r.left)).child(div().w(1).h_full().flex_none().bg(t.border)).child(half(r.right)));
      }
      return out;
    }).track_scroll(this.scroll).size_full();
    return box.font_family(FONT).text_size(SIZE)
      .child(list)
      .child(Scrollbar.vertical("tc-rows").viewport_from_layout().absolute().inset_0());
  }

  message(t, text) {
    return div().size_full().flex().items_center().justify_center().text_size(12).text_color(t.dim).child(text);
  }
}
