// Keyboard helpers for the Retro panels and dialogs. Each mod keeps its own copy (mods can't import each other);
// keep the copies identical.
//
// A "stop" is one thing Tab visits: a FocusHandle on a plain element (list, button), or a text field
// (InputState / TextareaState), whose focus is tracked through its focus/blur events.

/**
 * Wraps a text field state so Tab can see and move its focus. Call once, in init.
 * Whether `on()` adds or replaces a handler isn't documented, so for a state that already has its own
 * focus/blur handlers pass `listen: false` and set `f.focused` in those handlers instead.
 */
export function field(state, { listen = true, onChange } = {}) {
  const f = { state, focused: false, focus: () => state.focus(), is: () => f.focused };
  if (listen) {
    state.on("focus", (_e, cx) => { f.focused = true; onChange?.(cx); cx.notify(); });
    state.on("blur", (_e, cx) => { f.focused = false; onChange?.(cx); cx.notify(); });
  }
  return f;
}

/** A FocusHandle as a stop. Call once, in init; release in close (`release(stops)`). */
export function stop(cx) {
  const h = cx.focus_handle();
  return { handle: h, focus: () => h.focus(), is: () => h.is_focused() };
}

/** Releases the handles of FocusHandle stops (text field stops are released with their state). */
export function release(stops) {
  for (const s of stops) try { s?.handle?.release(); } catch { /* already released */ }
}

/**
 * Moves to the next (or previous) stop among `stops` (the ones on screen, in screen order). From outside them,
 * Tab goes to the first and Shift-Tab to the last. Returns false when there is nothing to move to.
 */
export function cycle(stops, back, cx) {
  const list = stops.filter(Boolean);
  if (!list.length) return false;
  const i = list.findIndex(s => s.is());
  const to = i < 0 ? (back ? list.length - 1 : 0) : (i + (back ? -1 : 1) + list.length) % list.length;
  list[to].focus();
  if (cx) settle(cx);
  return true;
}

/**
 * Re-renders now and once more just after: a focus move lands after the current event, so a render that reads
 * `is_focused()` straight away still sees the old focus.
 */
export function settle(cx) {
  cx.notify();
  cx.timer.after(30, c => c.notify());
}

const plain = m => !m.platform && !m.control && !m.alt && !m.function;

/** Tab / Shift-Tab, with no other modifier. */
export const isTab = e => e.key === "tab" && plain(e.modifiers ?? {});

/** Enter or Space on a focused button, with no modifier. */
export const isPress = e => (e.key === "enter" || e.key === "space") && plain(e.modifiers ?? {}) && !e.modifiers?.shift;

/**
 * The new cursor for a list key (up/down/home/end/pageup/pagedown), or null when `e` isn't one.
 * `at` is the current index (-1: none yet), `n` the row count.
 */
export function listMove(e, at, n, page = 8) {
  const m = e.modifiers ?? {};
  if (!n || !plain(m) || m.shift) return null;
  const from = at < 0 ? -1 : Math.min(at, n - 1);
  switch (e.key) {
    case "down": return from < 0 ? 0 : Math.min(n - 1, from + 1);
    case "up": return from < 0 ? n - 1 : Math.max(0, from - 1);
    case "home": return 0;
    case "end": return n - 1;
    case "pagedown": return from < 0 ? 0 : Math.min(n - 1, from + page);
    case "pageup": return from < 0 ? 0 : Math.max(0, from - page);
    default: return null;
  }
}

/** The Retro focus look for a control: a 2 px accent border while it has the keyboard (native, no re-render).
 *  The element needs a border of its own for the color to show (`border_1()` / `border_2()`, transparent if
 *  it has none: `.border_color("#00000000")`). */
export const ring = (el, t, width) => el.focus(s => (width === 2 ? s.border_2() : s).border_color(t.accent));

/**
 * Makes a plain element a keyboard button: it tracks the stop's handle and shows the focus ring. Enter and Space
 * on a focused element run its own on_click (GPUI activates it), so the element must have one and nothing else
 * may handle Enter/Space for it, or it runs twice. `action` is kept for callers and only used when the element
 * has no on_click of its own (pass `withKeys: true`).
 */
export const button = (el, s, t, action, withKeys = false) => {
  const b = ring(el.track_focus(s.handle), t);
  return withKeys ? b.on_key_down((e, cx) => { if (isPress(e)) { cx.stop_propagation(); action(cx); } }) : b;
};

// Multi-line editors (Editor, Textarea) take Tab themselves: it is bound to input::Indent in their "Input" key
// context, so it never reaches on_key_down. Put the editor directly inside `tabOut(el)` and call `bindTabOut(cx)`
// once (in init): Tab / Shift-Tab there then dispatch "retro_tab_next" / "retro_tab_prev", which bubble up to
// `onTabOut(root, (back, cx) => ...)`. The binding is app-wide but only matches inside a RetroFields wrapper.
let tabOutBound = false;
export function bindTabOut(cx) {
  if (tabOutBound) return;
  tabOutBound = true;
  cx.bind_keys([
    { keystroke: "tab", action: "retro_tab_next", context: "RetroFields > Input" },
    { keystroke: "shift-tab", action: "retro_tab_prev", context: "RetroFields > Input" },
  ]);
}
export const tabOut = el => el.key_context("RetroFields");
export const onTabOut = (el, fn) => el
  .on_action("retro_tab_next", (_e, cx) => fn(false, cx))
  .on_action("retro_tab_prev", (_e, cx) => fn(true, cx));
