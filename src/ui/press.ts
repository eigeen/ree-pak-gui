// Hover and press feedback of the app's own controls, on the theme's 100 ms state timing: fills fade, and a button
// sinks a little while pressed. Rows and cards only fade: a whole row moving under the pointer reads as a jump.
import { motionClass } from "@/lib/ui/motion";

/** A row's or a card's fill fades between rest, hover and press. */
export const fades = () => motionClass("colors");

/** A button's fill fades, and the button sinks a little while pressed. */
export const sinks = () => `${motionClass("all")} active:scale-95`;
