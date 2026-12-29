import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, layout, layoutOptions, run, theme, window as win } from "herdr";

// A seven-segment clock for the sidebar: 12-hour time, seconds, AM/PM and the date, for when
// the window is full screen and the menu bar clock is gone.

// Segments lit for each digit: a top, b top right, c bottom right, d bottom, e bottom left,
// f top left, g middle.
const DIGITS = ["abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc", "abcdefg", "abcdfg"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// A theme color with alpha, for the unlit segments.
const faint = (c, a = "22") => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c + a : c;

function findNode(n, id) {
  if (!n || typeof n !== "object") return null;
  if (n.id === id) return n;
  for (const c of n.children ?? []) {
    const r = findNode(c, id);
    if (r) return r;
  }
  return null;
}

// One digit (or a blank, d = null) w wide, h tall, segments s thick.
function digit(d, w, h, s, on, off) {
  const lit = d === null ? "" : DIGITS[d];
  const half = Math.floor(h / 2);
  const g = 1; // the gap between two segments
  const low = half - Math.floor(s / 2) + s + g; // where the lower side segments start
  const seg = (name, x, y, sw, sh) => div().absolute().left(x).top(y).w(sw).h(sh).bg(lit.includes(name) ? on : off);
  return div().relative().w(w).h(h).flex_none()
    .child(seg("a", s + g, 0, w - 2 * (s + g), s))
    .child(seg("f", 0, s + g, s, half - Math.floor(s / 2) - s - 2 * g))
    .child(seg("b", w - s, s + g, s, half - Math.floor(s / 2) - s - 2 * g))
    .child(seg("g", s + g, half - Math.floor(s / 2), w - 2 * (s + g), s))
    .child(seg("e", 0, low, s, h - s - g - low))
    .child(seg("c", w - s, low, s, h - s - g - low))
    .child(seg("d", s + g, h - s, w - 2 * (s + g), s));
}

function colon(h, s, on, off, lit) {
  const dot = (y) => div().absolute().left(0).top(y).w(s).h(s).bg(lit ? on : off);
  return div().relative().w(s).h(h).flex_none().child(dot(Math.round(h * 0.28))).child(dot(Math.round(h * 0.66)));
}

export default class Clock extends View {
  init(_props, cx) {
    this.now = new Date();
    if (checking()) return;
    // Tick on the second, so the seconds change when the system clock's do.
    const tick = (cx) => {
      this.now = new Date();
      // Skip the redraw while the window is minimized or hidden; the next visible tick catches up.
      // Also skip it while the Clock option hides this block (Small or Off).
      if (win()?.visible !== false && (layoutOptions().clock ?? "big") === "big") cx.notify();
      cx.timer.after(1000 - (Date.now() % 1000) + 5, tick);
    };
    cx.timer.after(1000 - (Date.now() % 1000) + 5, tick);
  }

  fit(narrow) {
    if (checking() || this.fitted === narrow) return;
    this.fitted = narrow;
    run("layout.resize", { id: "clock", px: narrow ? 112 : 76 });
  }

  narrow() {
    const side = findNode(layout(), "sidebar");
    return Boolean(side?.hidden) || (side?.size?.px ?? 268) < 160;
  }

  render() {
    const t = theme();
    const on = t.accent ?? t.foreground, off = faint(t.border ?? t.dim, "40");
    const n = this.now;
    const h24 = n.getHours(), h12 = h24 % 12 || 12, m = n.getMinutes(), sec = n.getSeconds();
    const pm = h24 >= 12, blink = sec % 2 === 0;
    const date = `${DAYS[n.getDay()]}, ${n.getDate()} ${MONTHS[n.getMonth()]} ${n.getFullYear()}`;
    const tip = `${date} · ${n.toLocaleTimeString()}`;
    const root = v_flex().id("clock").size_full().justify_center().tooltip(tip);

    const narrow = this.narrow();
    this.fit(narrow);
    if (narrow) {
      // The folded rail: hours over a blinking dot pair over minutes, then AM/PM and the day.
      const W = 14, H = 24, S = 3;
      const pair = (v, blank) => h_flex().gap(3).justify_center()
        .child(digit(blank && v < 10 ? null : Math.floor(v / 10), W, H, S, on, off)).child(digit(v % 10, W, H, S, on, off));
      const dot = () => div().w(S).h(S).bg(blink ? on : off);
      return root.items_center().gap(4)
        .child(pair(h12, true))
        .child(h_flex().gap(4).child(dot()).child(dot()))
        .child(pair(m, false))
        .child(div().mt(2).text_size(11).line_height(1).text_color(on).child(pm ? "PM" : "AM"))
        .child(div().text_size(10).line_height(1).text_color(t.muted ?? t.dim).child(`${n.getDate()} ${MONTHS[n.getMonth()]}`));
    }

    const W = 22, H = 36, S = 3;
    const small = (v) => h_flex().gap(2).child(digit(Math.floor(v / 10), 14, 18, 2, on, off)).child(digit(v % 10, 14, 18, 2, on, off));
    const time = h_flex().items_end().gap(4)
      .child(digit(h12 < 10 ? null : 1, W, H, S, on, off))
      .child(digit(h12 % 10, W, H, S, on, off))
      .child(colon(H, S, on, off, blink))
      .child(digit(Math.floor(m / 10), W, H, S, on, off))
      .child(digit(m % 10, W, H, S, on, off))
      .child(div().relative().w(30).h(H).ml(5).flex_none()
        .child(div().absolute().left(0).top(0).w(30).h(12).flex().justify_center().text_size(12).line_height(1).text_color(on).child(pm ? "PM" : "AM"))
        .child(div().absolute().left(0).top(H - 18).child(small(sec))));
    return root.items_center().gap(7)
      .child(time)
      .child(div().text_size(12).text_color(t.muted ?? t.dim).child(date));
  }
}
