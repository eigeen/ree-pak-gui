// The window's own parts: the bar across its top, which moves the window, the sheet of paper the content lies on, and
// the panel of a dialog over them.
import { View, type JSX, type ViewStyle } from "nsh";
import { currentWindow } from "nsh/desktop";

import { surfaceShadow } from "@/lib/ui/theme";

/** The bar's height where the system draws the title bar itself. */
const TOP_BAR = 48;

/** The top of the window. It moves the window wherever none of its `Controls` is, and leaves the system's window
 * buttons their room. */
export function TopBar(props: { children?: JSX.Element }) {
  const win = currentWindow();
  return (
    <View
      desktop={{ windowDrag: true }}
      class="flex-row items-center"
      style={{ height: win.titleBar().height || TOP_BAR, paddingEnd: Math.max(8, win.titleBar().right) }}
    >
      {props.children}
    </View>
  );
}

/** A part of the top bar that takes presses instead of moving the window. */
export function Controls(props: { class?: string; children: JSX.Element }) {
  return (
    <View desktop={{ windowDrag: false }} class={`flex-row items-center ${props.class ?? ""}`}>
      {props.children}
    </View>
  );
}

/** The sheet the content lies on, set off from the frame by its colour and a soft shadow. */
export function Paper(props: { class?: string; children: JSX.Element }) {
  return <View class={`flex-1 overflow-hidden rounded-xl bg-background shadow-sm ${props.class ?? ""}`}>{props.children}</View>;
}

/** A dialog's panel; its size is the dialog's. */
export const DIALOG = "m-auto max-w-[90%] overflow-hidden rounded-xl bg-popover";
export const dialogShadow = (): ViewStyle => ({ boxShadow: surfaceShadow("modal") });
/** What dims behind a dialog. */
export const VEIL = "bg-black/30";
