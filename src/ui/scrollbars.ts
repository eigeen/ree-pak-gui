// The look of every scroll bar: a thin line, always there where the content does not fit. It widens as the pointer
// comes near, and stays wide for as long as it is held, wherever the pointer goes.
import type { ScrollbarTheme } from "nsh/base";

/** How much of a view's edge a bar takes. */
export const SCROLLBAR_SIZE = 12;

// Sizes change at once, so the thumb widens by its scale.
const THUMB = "rounded-full bg-subtle/50 group-hover:bg-subtle group-active:bg-subtle active:bg-subtle transition-all duration-150 ease-out motion-reduce:transition-none";

export const VERTICAL_BAR = { class: "absolute inset-y-0 end-0 w-3 items-end pe-0.5 py-0.5", thumbClass: `${THUMB} w-2 origin-right scale-x-25 group-hover:scale-x-100 group-active:scale-x-100 active:scale-x-100` };

export const scrollbars: ScrollbarTheme = {
  mode: "always",
  minThumbLength: 32,
  vertical: VERTICAL_BAR,
  horizontal: { class: "absolute inset-x-0 bottom-0 h-3 items-end pb-0.5 px-0.5", thumbClass: `${THUMB} h-2 origin-bottom scale-y-25 group-hover:scale-y-100 group-active:scale-y-100 active:scale-y-100` },
};
