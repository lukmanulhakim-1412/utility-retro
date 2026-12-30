// One article in a centered dialog: the story as Markdown (nothing is saved), "Open in browser" and "Copy link".
// Props: { view: "reader", item: { title, link, date, author, summary, image, comments, label, source, html? } }.
// The page is fetched once when the dialog opens; a dialog closed before it lands ignores the answer.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { props, closeOverlay, theme, checking } from "herdr";
import { R, framed } from "./style.js";
import { ICON } from "./panel.js";
import { fullDate } from "./model.js";
import { extractArticle, fragmentToMarkdown } from "./extract.js";
import { getText, PAGE_ACCEPT } from "./net.js";
import { isWebUrl, hostOf } from "./text.js";
import { stop as focusStop, release, cycle, isTab, button } from "./kbd.js";

const PAGE_BYTES = 4_000_000;

export class Reader {
  init(cx) {
    const p = props() ?? {};
    const i = p.item && typeof p.item === "object" ? p.item : {};
    this.item = {
      title: String(i.title ?? ""), link: isWebUrl(i.link) ? i.link : "", date: Number(i.date) || 0,
      author: String(i.author ?? ""), summary: String(i.summary ?? ""), image: isWebUrl(i.image) ? i.image : "",
      comments: isWebUrl(i.comments) ? i.comments : "", label: String(i.label ?? ""), source: String(i.source ?? ""),
      html: typeof i.html === "string" ? i.html : "",
    };
    this.state = this.item.link ? "loading" : "failed";
    this.markdown = "";
    this.words = 0;
    this.why = "";
    this.copied = false;
    this.handle = cx.focus_handle();
    this.handle.focus();
    // Tab stops: Esc, Open in browser, Copy link, Comments (the ones shown).
    this.stops = { esc: focusStop(cx), open: focusStop(cx), copy: focusStop(cx), comments: focusStop(cx) };
    if (checking() || !this.item.link) return;
    cx.spawn(cx => this.load(cx));
  }

  close() { this.closed = true; release(Object.values(this.stops)); }

  async load(cx) {
    try {
      let r = this.item.html ? fragmentToMarkdown(this.item.html, this.item.link, this.item.title) : null;
      if (!r) {
        let page;
        try { page = await getText(this.item.link, cx, { timeout: 15_000, maxBytes: PAGE_BYTES, accept: PAGE_ACCEPT }); }
        catch (e) { this.why = String(e?.message ?? e); }
        if (this.closed) return;
        if (page) r = extractArticle(page.text, page.url || this.item.link, this.item.title);
      }
      if (this.closed) return;
      if (r) { this.markdown = r.markdown; this.words = r.words; this.state = "ready"; }
      else this.state = "failed";
      cx.notify();
    } catch {
      // Closed while loading: the context is gone with it.
    }
  }

  dismiss() { this.closed = true; closeOverlay(props().overlay); }

  copy(cx) {
    if (!this.item.link) return;
    cx.write_to_clipboard(this.item.link);
    this.copied = true;
    cx.notify();
    cx.timer.after(1500, cx => { if (this.copied && !this.closed) { this.copied = false; cx.notify(); } });
  }

  render() { return framed(theme(), this.body()); }

  body() {
    const t = theme();
    const it = this.item;
    const stop = (_e, cx) => cx.stop_propagation();
    const open = (url, cx) => { if (isWebUrl(url)) cx.open_url(url); };

    const btn = (id, label, icon, action, tip, primary = false, focus) => button(h_flex().id(id).h(30).px(10).gap(6).items_center().flex_none()
      .rounded(R(6)).border_2().border_color(primary ? t.accent : t.input).bg(primary ? t.accent : t.raised)
      .text_size(12).font_medium().text_color(primary ? t.accent_foreground ?? t.background : t.muted).tooltip(tip)
      .cursor_pointer().hover(s => primary ? s.opacity(0.9) : s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(svg(`${ICON}/${icon}.svg`).size(13).text_color(primary ? t.accent_foreground ?? t.background : t.muted))
      .child(label), focus, t, action)
      // The accent ring would not show on the accent button: it gets the foreground color instead.
      .when(primary, el => el.focus(s => s.border_color(t.foreground)));

    const meta = [it.author, it.source, fullDate(it.date), this.words ? `${Math.max(1, Math.round(this.words / 200))} min read` : ""].filter(Boolean).join(" · ");

    const box = el => div().id("news-reader-box").flex_1().min_h(0).rounded(R(8)).border_1().border_color(t.input).bg(t.background).overflow_hidden().child(el);
    const content = this.state === "ready"
      ? box(v_flex().id("news-reader-scroll").size_full().px(22).py(16)
        .child(TextView.markdown("news-reader-md", this.markdown).raw_html(false).selectable(true).scrollable(true).size_full()
          .text_size(14).text_color(t.foreground)
          .on_link_click((url, cx) => open(url, cx))))
      : this.state === "loading"
        ? box(div().size_full().flex().items_center().justify_center().text_size(12.5).text_color(t.muted).child("Loading the article…"))
        : box(v_flex().id("news-reader-fallback").size_full().px(22).py(18).gap(14).overflow_y_scrollbar()
          .when(Boolean(it.summary), el => el.child(div().text_size(14).line_height("22px").text_color(t.foreground).child(it.summary)))
          .child(div().text_size(12).text_color(t.dim).child(`The full article is not available here${this.why ? ` (${this.why})` : ""}. Open it in the browser to read it.`)));

    return v_flex().id("news-reader").relative().size_full().track_focus(this.handle).p(18).gap(12).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (isTab(e)) {
          cx.stop_propagation();
          const s = this.stops;
          cycle([s.esc, it.link ? s.open : null, it.link ? s.copy : null, it.comments ? s.comments : null], e.modifiers.shift, cx);
          return;
        }
        if (e.key === "escape") { cx.stop_propagation(); this.dismiss(); }
        else if (e.keystroke === "cmd-enter" || e.keystroke === "cmd-o") { cx.stop_propagation(); open(it.link, cx); }
      })
      // Header: source and the Esc button.
      .child(h_flex().h(26).flex_none().items_center().gap(8)
        .child(div().h(20).px(8).flex_none().flex().items_center().rounded(R(10)).bg(t.selected).text_color(t.foreground).text_size(11).font_medium().child(it.label || hostOf(it.link) || "News"))
        .when(hostOf(it.link) !== (it.label || "").toLowerCase(), el => el.child(div().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(hostOf(it.link))))
        .child(div().flex_1())
        .child(button(h_flex().id("news-reader-esc").h(22).px(8).items_center().rounded(R(6)).border_1().border_color(t.input).bg(t.raised)
          .text_size(11).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
          .accessibility_label("Close").tooltip("Close (Esc)")
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.dismiss(); }).child("Esc"), this.stops.esc, t, () => this.dismiss())))
      .child(div().flex_none().text_size(19).font_semibold().line_height("26px").child(it.title || "(untitled)"))
      .when(Boolean(meta), el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(meta)))
      .child(h_flex().flex_none().gap(8).items_center()
        .when(Boolean(it.link), el => el
          .child(btn("news-open", "Open in browser", "external", cx => open(it.link, cx), "Open the article in the browser (Cmd+Enter)", true, this.stops.open))
          .child(btn("news-copy", this.copied ? "Copied" : "Copy link", this.copied ? "check" : "copy", cx => this.copy(cx), "Copy the article link", false, this.stops.copy)))
        .when(Boolean(it.comments), el => el.child(btn("news-comments", "Comments", "comments", cx => open(it.comments, cx), "Open the discussion in the browser", false, this.stops.comments))))
      .child(content);
  }
}
