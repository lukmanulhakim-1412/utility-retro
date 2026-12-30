import { layoutOptions } from "herdr";
// Square corners in layouts that turn on "retro_corners" (the Retro layout); other layouts keep their radius.
export const R = n => layoutOptions().retro_corners === true ? 0 : n;

// Local edit (Retro): the dashboard and the limits dialog open without Herdr's frame (mod.json overlay
// "frame": "none"), and draw this one: square with the layout's stepped hard shadow in Retro, Herdr's
// usual rounded border elsewhere.
import { div } from "gpui-kit";
export const retro = () => layoutOptions().retro_corners === true;
export const SHADOW = 6, SHADOW_LIGHT = "#a8b520", SHADOW_DARK = "#5c6412";
export const framed = (t, el) => {
  if (!retro()) return div().size_full().flex().flex_col().rounded(10).border_1().border_color(t.border).bg(t.popover).overflow_hidden().child(el);
  const half = SHADOW / 2;
  return div().relative().size_full().flex().flex_col().pr(SHADOW).pb(SHADOW)
    .child(div().absolute().top(SHADOW).left(SHADOW).right(0).bottom(0).bg(SHADOW_DARK))
    .child(div().absolute().top(half).left(half).right(half).bottom(half).bg(SHADOW_LIGHT))
    .child(div().relative().flex_1().min_h(0).flex().flex_col().bg(t.popover).border_2().border_color(t.border).overflow_hidden().child(el));
};
