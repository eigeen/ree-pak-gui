// Resizable panels: the group, the panel, and the handles the group paints.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { ViewStyle } from "nsh";
import { split } from "nsh";
import {
  ResizablePanel as BasePanel,
  ResizablePanelGroup as BaseGroup,
  type ResizablePanelGroupProps as BaseGroupProps,
  type ResizablePanelProps as BasePanelProps,
} from "nsh/base";

import { colors, feedback, stroke } from "../../lib/ui/theme";
import { joinClass, lookClasses } from "../../lib/ui/look";
import { motionClass } from "../../lib/ui/motion";

/** Every prop of `nsh/base` ResizablePanelGroup, plus the handle's look. */
export type ResizablePanelGroupProps = BaseGroupProps;

/** Every prop of `nsh/base` ResizablePanel. */
export type ResizablePanelProps = BasePanelProps;

/** Panels in a row or column. Dragging a handle stays in base; this paints the hairline and thumb. */
export function ResizablePanelGroup(props: ResizablePanelGroupProps) {
  const [, rest] = split(props, [
    "class",
    "style",
    "axis",
    "handleClass",
    "handleStyle",
    "handleThumbClass",
    "handleThumbStyle",
    "handleAccessibilityLabel",
  ]);
  const axis = (): "horizontal" | "vertical" =>
    props.axis === "vertical" ? "vertical" : "horizontal";
  const look = resizableHandleLook(axis);
  return (
    <BaseGroup
      {...rest}
      axis={props.axis}
      handleAccessibilityLabel={props.handleAccessibilityLabel ?? RESIZE_HANDLE_LABEL}
      class={props.class}
      style={props.style}
      handleClass={joinClass(look.handleClass, props.handleClass)}
      handleStyle={[look.handleStyle, props.handleStyle ?? null]}
      handleThumbClass={joinClass(look.handleThumbClass, props.handleThumbClass)}
      handleThumbStyle={props.handleThumbStyle}
    />
  );
}

/** One panel. `visible={false}` is the collapsed state. */
export function ResizablePanel(props: ResizablePanelProps) {
  const [, rest] = split(props, ["class", "style"]);
  return <BasePanel {...rest} class={props.class} style={props.style} />;
}

// Shared resizable primitives. `dock-area` reads `handleThumb` and `dividerLine`.

/**
 * The thumb of a resize handle (`handleThumbClass`), as gpui-component
 * draws it: none at rest, so the hairlines stay quiet; a quiet pill grows
 * in under the pointer, and a long solid one while pressed or dragged.
 */
export const handleThumb = (): string =>
  `h-11 w-[3px] rounded-full bg-muted-foreground opacity-0 scale-y-0 ${motionClass("all")} group-hover:opacity-[${feedback.passive.restOpacity}] group-hover:scale-y-[0.45] group-active:opacity-[${feedback.passive.pressedOpacity}] group-active:scale-y-[1]`;

/**
 * A divider between panes, `Separator`'s line: `stroke.hairline` on the `thickness` axis in the
 * theme's divider color (`colors.line`). The colour is a class, so an app's `class` after it
 * reaches the line; the thickness and `flexShrink` are style. `DockArea` reads it for its handles.
 */
export function dividerLine(thickness: "width" | "height" | "flexBasis"): {
  class: string;
  style: ViewStyle;
} {
  const look = lookClasses({
    [thickness]: stroke.hairline,
    flexShrink: 0,
    backgroundColor: colors.line,
  } as ViewStyle);
  return { class: look.class, style: look.rest ?? {} };
}

/** What a resize handle announces when its group is given no label of its own. */
export const RESIZE_HANDLE_LABEL = "Resize";

// Private helpers & looks

/** A `ResizablePanelGroup`'s handles (spread it): the hairline across a
 * `horizontal` group's row, along a `vertical` one's column, and the
 * thumb. */
function resizableHandleLook(axis: () => "horizontal" | "vertical") {
  return {
    get handleClass(): string {
      const line = dividerLine(axis() === "horizontal" ? "width" : "height");
      return joinClass(axis() === "horizontal" ? "h-full" : "w-full", line.class);
    },
    get handleStyle(): ViewStyle {
      return dividerLine(axis() === "horizontal" ? "width" : "height").style;
    },
    get handleThumbClass(): string {
      return handleThumb();
    },
  };
}
