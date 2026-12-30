import { R, framed } from "./style.js";
// Text Analyzer & Utilities dialog, opened from the Tools panel (centered, not draggable; a click outside or Esc closes it).
// Buttons rewrite the text below: line breaks (LF / CRLF), 14 case styles and 6 line sorts.
// The header counts characters, words, lines, sentences and UTF-8 bytes. "Show original text" puts the text from
// before the first button press beside the result (typing in the text makes the current text the new original).
// Paste and Open file replace the text; Open reads only the file chosen (up to 1 MiB of UTF-8 text).
// Save asks for a file name with the macOS save dialog (osascript) and writes only that file.
// The editor always holds "\n"; with CRLF chosen, Copy and Save write "\r\n".
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { props, closeOverlay, theme, pickFiles, readTextFile, writeTextFile, exec, checking } from "herdr";
import { CASES, SORTS, analyze, normalize, withEol } from "./model.js";
import { field, stop as focusStop, release, cycle, isTab, isPress, ring, bindTabOut, tabOut, onTabOut } from "./kbd.js";

const PAD = 18;
const FONT = "JetBrains Mono", SIZE = 12.5;
const ICON = "mods/utility-retro-tool-text-analyzer/icons";
const ERROR = "#ef4444";
const fmt = n => n.toLocaleString("en-US");

export default class TextAnalyzer extends View {
  init(_props, cx) {
    bindTabOut(cx); // Tab in the multi-line editor moves on instead of indenting
    this.handle = cx.focus_handle();
    const editor = readonly => EditorState.new({ language: "text", line_numbers: true, folding: false, soft_wrap: true,
      readonly, value: "", font_family: FONT, font_size: SIZE });
    this.text = editor(false);
    this.originalView = editor(true);
    this.text.on("change", (_e, cx) => this.edited(cx));
    this.eol = "lf";
    this.original = null; // the text before the first button press, until the person types
    this.showOriginal = false;
    this.lastSet = null;
    this.notice = { text: "", error: false };
    this.copied = false;
    this.focused = false;
    // Keyboard stops (Tab order is built in renderBody, in screen order).
    this.ftext = field(this.text);
    this.forig = field(this.originalView);
    const keys = ["esc", "lf", "crlf", ...CASES.map(c => `case-${c.id}`), ...SORTS.map(c => `sort-${c.id}`),
      "original", "paste", "open", "clear", "save", "copy"];
    this.stops = Object.fromEntries(keys.map(k => [k, focusStop(cx)]));
  }

  close() {
    release(Object.values(this.stops));
    closeOverlay(props().overlay);
  }

  // A change we didn't make ourselves is the person typing: the current text becomes the new original.
  edited(cx) {
    if (this.text.value() !== this.lastSet && this.original !== null) {
      this.original = null;
      this.showOriginal = false;
    }
    cx.notify();
  }

  setText(value) {
    this.lastSet = value;
    this.text.set_value(value);
  }

  apply(fn, cx) {
    const before = this.text.value(), after = fn(before);
    if (after === before) return this.say("Nothing to change", cx);
    if (this.original === null) { this.original = before; this.originalView.set_value(before); }
    this.setText(after);
    cx.notify();
  }

  setEol(eol, cx) {
    if (eol === this.eol) return;
    this.eol = eol;
    this.say(eol === "crlf" ? "Line breaks are CRLF (\\r\\n) on Copy and Save" : "Line breaks are LF (\\n) on Copy and Save", cx, false);
  }

  // Text from outside: "\r\n" leaves the editor and becomes the CRLF choice. It starts a new original.
  load(raw, cx) {
    const { text, crlf } = normalize(raw);
    this.eol = crlf ? "crlf" : "lf";
    this.original = null;
    this.showOriginal = false;
    this.setText(text);
    this.text.focus();
    cx.notify();
  }

  say(text, cx, error = true) {
    this.notice = { text, error };
    cx.notify();
    cx.timer.after(3000, cx => { if (this.notice.text === text) { this.notice = { text: "", error: false }; cx.notify(); } });
  }

  paste(cx) {
    const text = cx.read_from_clipboard();
    if (text === undefined || text === "") return this.say("The clipboard has no text", cx);
    this.load(text, cx);
  }

  clear(cx) { this.load("", cx); }

  open(cx) {
    if (checking()) return;
    cx.spawn(async cx => {
      const files = await pickFiles({ prompt: "Open" }).catch(() => null);
      if (!files?.length) return;
      const text = await readTextFile(files[0]).catch(() => null);
      if (text === null) return this.say(`Could not read ${files[0].split("/").pop()} (not UTF-8 text, or larger than 1 MiB)`, cx);
      this.load(text, cx);
    });
  }

  copy(cx) {
    const text = this.text.value();
    if (!text) return;
    cx.write_to_clipboard(withEol(text, this.eol));
    this.copied = true;
    cx.notify();
    cx.timer.after(1500, cx => { this.copied = false; cx.notify(); });
  }

  save(cx) {
    if (checking()) return;
    const text = withEol(this.text.value(), this.eol);
    cx.spawn(async cx => {
      // The macOS save dialog asks before replacing a file; the path comes back as a value, never run.
      const r = await exec("osascript", ["-e", 'POSIX path of (choose file name with prompt "Save text as" default name "text.txt")'],
        { timeout: 600000 }).catch(() => null);
      if (!r || r.code !== 0) return; // cancelled
      const path = r.stdout.trim();
      if (!path) return;
      try {
        const current = await readTextFile(path).catch(() => { throw new Error("The file there is not UTF-8 text or is larger than 1 MiB"); });
        await writeTextFile(path, text, current);
        this.say(`Saved ${path.split("/").pop()}`, cx, false);
      } catch (e) {
        this.say(`Could not save: ${String(e?.message ?? e)}`, cx);
      }
    });
  }

  render() { return framed(theme(), this.renderBody()); }

  renderBody() {
    const t = theme();
    if (!this.focused) { this.focused = true; this.text.focus(); }
    const stop = (_e, cx) => cx.stop_propagation();
    const press = action => el => el.on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); action(cx); });

    const st = this.stops;
    // Keyboard: the button takes a Tab stop and shows the focus ring; Enter or Space click it (GPUI activates a
    // focused element's on_click, so they are not handled here). `onKey(e, cx)` may handle other keys.
    const kb = (el, key, action, onKey) => ring(el.track_focus(st[key].handle), t).on_key_down((e, cx) => {
      if (onKey?.(e, cx)) cx.stop_propagation();
    });
    const plain = (id, label, action, { on = false, icon = null, tip = null, disabled = false } = {}) => h_flex().id(id).h(28).px(11).gap(6)
      .flex_none().items_center().rounded(R(6)).border_1().text_size(12.5)
      .border_color(on ? t.solid : t.input).bg(on ? t.solid : t.raised).text_color(on ? t.solid_foreground : t.foreground)
      .when(disabled, el => el.opacity(0.4))
      .when(!disabled, el => press(action)(el.cursor_pointer().hover(s => on ? s : s.bg(t.hover))))
      .when(Boolean(tip), el => el.tooltip(tip).accessibility_label(tip))
      .when(Boolean(icon), el => el.child(svg(`${ICON}/${icon}.svg`).size(14).text_color(on ? t.solid_foreground : t.muted)))
      .when(Boolean(label), el => el.child(label));
    const button = (id, label, action, opts = {}) => kb(plain(id, label, action, opts), opts.key ?? id.replace(/^ta-/, ""), cx => { if (!opts.disabled) action(cx); }, opts.onKey);
    // Left/Right pick the other line break and keep the keyboard on the pair.
    const eolKeys = (e, cx) => {
      if (e.key !== "left" && e.key !== "right") return false;
      const to = e.key === "left" ? "lf" : "crlf";
      this.setEol(to, cx);
      st[to].focus();
      return true;
    };
    const iconButton = (id, icon, tip, action, opts = {}) => button(id, null, action, { icon, tip, ...opts }).w(30).px(0).justify_center();
    const section = (title, buttons) => v_flex().gap(7).flex_none()
      .child(div().text_size(12.5).font_semibold().child(title))
      .child(h_flex().flex_wrap().gap(7).children(buttons));
    const divider = () => div().w(1).h(22).mx(2).flex_none().bg(t.border);

    const empty = this.text.value() === "";
    // Counted again only when the text or the line break changes, not on every render.
    const value = this.text.value();
    if (this.counted?.value !== value || this.counted?.eol !== this.eol) this.counted = { value, eol: this.eol, s: analyze(value, this.eol) };
    const s = this.counted.s;
    const stat = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
    const stats = [stat(s.characters, "char", "chars"), stat(s.words, "word", "words"), stat(s.lines, "line", "lines"),
      stat(s.sentences, "sentence", "sentences"), stat(s.bytes, "byte", "bytes")].join(" · ");
    const hasOriginal = this.original !== null;
    const showing = this.showOriginal && hasOriginal;

    const box = (id, state, title) => v_flex().flex_1().min_w(0).h_full().gap(6)
      .when(Boolean(title), el => el.child(div().h(18).text_size(11.5).text_color(t.dim).child(title)))
      .child(tabOut(div().id(id)).flex_1().min_h(0).py(8).pr(4).rounded(R(9)).border_1().border_color((state === this.text ? this.ftext : this.forig).is() ? t.accent : t.input)
        .bg(state === this.text ? t.background : t.raised).overflow_hidden()
        .child(Editor.new(state).size_full().text_color(t.foreground)));

    const tabTo = back => {
      const on = (k, yes = true) => yes ? st[k] : null;
      cycle([st.esc, st.lf, st.crlf,
        ...CASES.map(c => on(`case-${c.id}`, !empty)), ...SORTS.map(c => on(`sort-${c.id}`, !empty)),
        on("original", hasOriginal), st.paste, st.open, st.clear, on("save", !empty), on("copy", !empty),
        showing ? this.forig : null, this.ftext], back);
    };
    return onTabOut(v_flex().id("ta").size_full().track_focus(this.handle).p(PAD).gap(14).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); return; }
        if (isTab(e)) {
          // Screen order: Esc, the line-break pair, case buttons, sort buttons, the toolbar over the text
          // (disabled buttons are skipped), then the original text (when shown) and the text.
          cx.stop_propagation();
          tabTo(e.modifiers.shift);
          cx.notify();
        }
      }), (back, cx) => { tabTo(back); cx.notify(); })
      .child(h_flex().items_center().gap(10).flex_none()
        .child(div().size(28).flex_none().flex().items_center().justify_center().rounded(R(7)).border_1().border_color(t.input).bg(t.raised)
          .child(svg(`${ICON}/case.svg`).size(15).text_color(t.accent)))
        .child(v_flex()
          .child(div().text_size(15).font_semibold().child("Text Analyzer & Utilities"))
          .child(div().text_size(11.5).text_color(t.dim).child("Convert line breaks and case, sort lines, count text")))
        .child(div().flex_1())
        .child(kb(h_flex().id("ta-esc").h(22).px(8).items_center().rounded(R(6)).border_1().border_color(t.input).bg(t.raised)
          .text_size(11).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
          .accessibility_label("Close").tooltip("Close (Esc)")
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.close(); }).child("Esc"), "esc", () => this.close())))
      .child(section("Convert line break", [
        button("ta-lf", "LF (\\n)", cx => this.setEol("lf", cx), { on: this.eol === "lf", tip: "Unix line breaks on Copy and Save", onKey: eolKeys }),
        button("ta-crlf", "CRLF (\\r\\n)", cx => this.setEol("crlf", cx), { on: this.eol === "crlf", tip: "Windows line breaks on Copy and Save", onKey: eolKeys }),
      ]))
      .child(section("Convert case", CASES.map(c => button(`ta-case-${c.id}`, c.label, cx => this.apply(c.run, cx), { disabled: empty, key: `case-${c.id}` }))))
      .child(section("Sort lines", SORTS.map(c => button(`ta-sort-${c.id}`, c.label, cx => this.apply(t => c.run(t), cx), { disabled: empty, key: `sort-${c.id}` }))))
      .child(v_flex().flex_1().min_h(0).gap(8)
        .child(h_flex().h(30).gap(7).items_center().flex_none()
          .child(div().text_size(12.5).font_semibold().child("Text"))
          .child(div().flex_1())
          .when(Boolean(this.notice.text), e => e.child(div().min_w(0).truncate().text_size(11.5)
            .text_color(this.notice.error ? ERROR : t.ansi2).child(this.notice.text)))
          .child(button("ta-original", showing ? "Hide original text" : "Show original text", cx => { this.showOriginal = !this.showOriginal; cx.notify(); },
            { icon: "eye", on: showing, disabled: !hasOriginal, tip: hasOriginal ? "The text before the buttons changed it" : "Press a button first" }))
          .child(divider())
          .child(button("ta-paste", "Paste", cx => this.paste(cx), { icon: "paste", tip: "Replace the text with the clipboard" }))
          .child(iconButton("ta-open", "file", "Open a file", cx => this.open(cx)))
          .child(iconButton("ta-clear", "x", "Clear", cx => this.clear(cx)))
          .child(divider())
          .child(iconButton("ta-save", "save", "Save to a file", cx => this.save(cx), { disabled: empty }))
          .child(button("ta-copy", this.copied ? "Copied" : "Copy", cx => this.copy(cx), { icon: this.copied ? "check" : "copy", disabled: empty, tip: "Copy the text" })))
        .child(h_flex().flex_1().min_h(0).gap(12).items_stretch()
          .when(showing, el => el.child(box("ta-original-box", this.originalView, "Original text")))
          .child(box("ta-text-box", this.text, showing ? "Result" : null)))
        .child(h_flex().h(16).gap(8).flex_none().items_center().text_size(11).text_color(t.dim)
          .child(div().min_w(0).truncate().child(stats))
          .child(div().flex_1())
          .child(div().flex_none().child(this.eol === "crlf" ? "CRLF" : "LF"))));
  }
}
