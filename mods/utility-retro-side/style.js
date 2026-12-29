import { layoutOptions } from "herdr";
// Square corners in layouts that turn on "retro_corners" (the Retro layout); other layouts keep their radius.
export const R = n => layoutOptions().retro_corners === true ? 0 : n;
export const retro = () => layoutOptions().retro_corners === true;

// Retro: pixel-art icons (mods/utility-retro-side/px/, 16x16, one color) in place of the rounded line icons.
const PIXEL = new Set(["branch", "check", "chevron-down", "chevron-left", "chevron-right", "circle-check", "clock", "git-branch", "layers", "monitor", "plus", "server", "settings", "sidebar", "spinner", "square-pen", "x"]);
export const iconPath = name => (retro() && PIXEL.has(name) ? `mods/utility-retro-side/px/${name}.svg` : `mods/workspace-chrome/${name}.svg`);
