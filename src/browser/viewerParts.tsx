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
