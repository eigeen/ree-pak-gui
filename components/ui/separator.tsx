// A separator: a hairline between two groups of content, the look (`separatorLook`) and the
// `Separator` that wears it.

import type { ViewProps } from "nsh";
import { split, View } from "nsh";

import { colors, stroke } from "../../lib/ui/theme";
import { joinClass, lookClasses, stateProps } from "../../lib/ui/look";

/**
 * Which way a separator runs: `horizontal` (across the content, between one block and the next)
 * or `vertical` (down it, between two words of a row).
 */
export type SeparatorOrientation = "horizontal" | "vertical";

/**
 * A separator's props. Besides `orientation` and `decorative`, every `nsh` view prop passes
 * through (`class`, `classList`, `style`, `accessibilityLabel`, `role`, …); `style` goes over
 * the look's.
 */
export type SeparatorProps = Omit<ViewProps, "children"> & {
  /** Default `horizontal`: across the content. `vertical` runs down it, as tall as its row.
   * @default "horizontal"
   */
  orientation?: SeparatorOrientation;
  /**
   * Default `true`: a line drawn for the eye only, hidden from screen readers. `false` exposes it
   * so they can reach it — `nsh` has no `separator` role, so it is a `group` (a boundary between
   * groups of related content); give it an `accessibilityLabel` saying what it divides.

    * @default true
   */
  decorative?: boolean;
};

/**
 * A separator, after shadcn/ui's: one point thick, in the theme's edge color, as wide as its
 * container across or as tall as its row down. It draws no text and takes no presses;
 * `orientation` is the way it runs. Decorative by default — a separator is usually a line of the
 * layout, and a screen reader should walk from one group of content to the next without stopping
 * on it; `decorative={false}` keeps it in the accessibility tree.
 */
export function Separator(props: SeparatorProps) {
  const [, rest] = split(props, ["orientation", "decorative", "class", "classList", "style"]);
  return (
    <View
      role={props.decorative === false ? "group" : undefined}
      accessible={props.decorative === false ? true : undefined}
      {...stateProps({}, { decorative: () => props.decorative !== false })}
      {...rest}
      class={joinClass(separatorLook(props.orientation).class, props.class)}
      classList={props.classList}
      style={[separatorLook(props.orientation).rest, props.style ?? null]}
    />
  );
}

// Private helpers

/**
 * A separator's look: a hairline one point thick in the theme's divider color (`colors.line`),
 * across the content as `horizontal`, as tall as its row as `vertical`, and never shrunk by a
 * tight row. The color is a class, so the app's own `class` restyles the line; the geometry stays
 * style.
 */
function separatorLook(orientation: SeparatorOrientation = "horizontal") {
  return lookClasses({
    flexShrink: 0,
    backgroundColor: colors.line,
    ...(orientation === "vertical"
      ? { width: stroke.hairline, alignSelf: "stretch" }
      : { height: stroke.hairline, alignSelf: "stretch", width: "100%" }),
  });
}
