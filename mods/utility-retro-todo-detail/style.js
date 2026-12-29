import { layoutOptions } from "herdr";
import { div } from "gpui-kit";
// Square corners in layouts that turn on "retro_corners" (the Retro layout); other layouts keep their radius.
export const R = n => layoutOptions().retro_corners === true ? 0 : n;

// Retro layout: the overlay has no frame of its own (it would be rounded with a blur shadow), so the mod draws a
// square one with the same stepped hard shadow as the layout's panels: 3 px lime, then 3 px dark, right and down.
export const retro = () => layoutOptions().retro_corners === true;
export const SHADOW = 6, SHADOW_LIGHT = "#a8b520", SHADOW_DARK = "#5c6412";
export const frameProps = () => (retro() ? { frame: "none" } : {});

// Options for openOverlay: in Retro, no Herdr frame, and SHADOW px more room (pixel sizes only) so the mod's
// content keeps the size asked for and the shadow fits beside it.
const grow = n => (typeof n === "number" && n > 1 ? n + SHADOW : n);
export const overlay = o => (retro() ? { ...o, frame: "none", width: grow(o.width), height: grow(o.height) } : o);

// The frame around an overlay mod's content (opened with overlay(...)): border, background and the shadow.
export const framed = (t, el) => {
  if (!retro()) return el;
  const half = SHADOW / 2;
  return div().relative().size_full()
    .child(div().absolute().top(SHADOW).left(SHADOW).right(0).bottom(0).bg(SHADOW_DARK))
    .child(div().absolute().top(half).left(half).right(half).bottom(half).bg(SHADOW_LIGHT))
    .child(div().absolute().top(0).left(0).right(SHADOW).bottom(SHADOW).bg(t.popover).border_2().border_color(t.border).overflow_hidden().child(el));
};
