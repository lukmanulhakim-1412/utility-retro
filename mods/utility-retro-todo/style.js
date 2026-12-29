import { layoutOptions } from "herdr";
import { div } from "gpui-kit";
// Square corners in layouts that turn on "retro_corners" (the Retro layout); other layouts keep their radius.
export const R = n => layoutOptions().retro_corners === true ? 0 : n;

// Retro layout: the overlay has no frame of its own (it would be rounded with a blur shadow), so the mod draws a square one.
export const retro = () => layoutOptions().retro_corners === true;
export const frameProps = () => (retro() ? { frame: "none" } : {});
export const framed = (t, el) => (retro()
  ? div().size_full().bg(t.popover).border_2().border_color(t.border).child(el)
  : el);
