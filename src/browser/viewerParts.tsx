// What the viewer shares with what it shows: the state of the file's view, the tools a view adds to the viewer's own row,
// and the keyboard.
import { effect, signal, untracked, type JSX, type ViewRef } from "nsh";

import { isFull, type FileMode, type Memory } from "../tabs";

/** A file in one of its views, with how it was left. */
export type FileViewState = { path: string; mode: FileMode; memory: Memory };

const tools = signal<{ make: () => JSX.Element } | null>(null);
export const viewerTools = () => tools();

/** Puts a view's own tools in the viewer's row while the view is there. */
export function useTools(make: () => JSX.Element) {
  effect(() => {
    const mine = { make };
    tools.set(mine);
    return () => {
      if (untracked(tools) === mine) tools.set(null);
    };
  });
}

/** The widest a menu over a view gets, and the most room it takes below its place. */
const MENU_WIDTH = 240;
const MENU_HEIGHT = 260;
export type MenuPlace = { x: number; y: number; align: "start" | "end"; side: "top" | "bottom" };
/** Where in `view` a menu opens for a place in the window: to the left of it or above where there is no room. */
export function menuPlace({ pagePosition, bounds }: NonNullable<Awaited<ReturnType<ViewRef["measure"]>>>, x: number, y: number): MenuPlace {
  const [left, top] = [x - pagePosition.x, y - pagePosition.y];
  return { x: left, y: top, align: left + MENU_WIDTH > bounds.size.width ? "end" : "start", side: top + MENU_HEIGHT > bounds.size.height ? "top" : "bottom" };
}

let host: ViewRef | null = null;
const focused = signal(false);
export const viewerHost = {
  ref: (ref: ViewRef | null | undefined) => { host = ref ?? null; },
  onFocusIn: () => focused.set(true),
  onFocusOut: () => focused.set(false),
};
export const focusViewer = () => host?.focus();
/** Single keys act on the file shown, not on the listing. */
export const viewerHasKeys = () => focused() || isFull();
