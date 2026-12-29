import { layoutOptions } from "herdr";
// Square corners in layouts that turn on "retro_corners" (the Retro layout); other layouts keep their radius.
export const R = n => layoutOptions().retro_corners === true ? 0 : n;
export const retro = () => layoutOptions().retro_corners === true;
