import { layoutOptions } from "herdr";
// Square corners in layouts that turn on "retro_corners" (the Retro layout); other layouts keep their radius.
export const R = n => layoutOptions().retro_corners === true ? 0 : n;
export const retro = () => layoutOptions().retro_corners === true;

// Retro: pixel-art icons (mods/utility-retro-side/px/, 16x16, one color) in place of the rounded line icons.
const PIXEL = new Set(["branch", "check", "chevron-down", "chevron-left", "chevron-right", "circle-check", "clock", "git-branch", "layers", "monitor", "plus", "server", "sidebar", "spinner", "square-pen", "x"]);
export const iconPath = name => (retro() && PIXEL.has(name) ? `mods/utility-retro-side/px/${name}.svg` : `mods/workspace-chrome/${name}.svg`);
// Pixel icons are drawn on a 16 px grid: shown at exactly 16 px (2 screen pixels per art pixel on Retina)
// they stay crisp; any other size blurs them.
export const iconSize = (n, name) => (retro() && (name === undefined || PIXEL.has(name)) ? 16 : n);
