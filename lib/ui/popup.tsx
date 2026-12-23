// The popup families' one surface and the motion they come in with: menus, popovers, a select's
// list, and the mark of a checkable menu item and the scrim behind what is modal.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, MotionSpec, StyleProp, TextStyle, ViewStyle } from "nsh";
import { createMotion, platform, reduceMotion, View } from "nsh";

import {
  colors,
  control,
  font,
  metrics,
  motion,
  rounded,
  stroke,
  surface,
  surfaceBody,
  surfaceBorderWidth,
  terminal,
  TERMINAL_COLUMN,
} from "./theme";
import { CheckMark } from "./icons";
import { lookClasses } from "./look";
import { createBlurEnter, motionClass } from "./motion";
import { hostBackdrop, SurfaceFrame } from "./surface";

/** A look drawn as classes and the style that is left: what `lookClasses` returns for a text. */
export interface DialogTextLook {
  /** The ink, as a class. */
  class: string;
  /** The type and the layout. */
  rest: TextStyle | undefined;
}

/** A card dialog's title: NSH Gallery's 17 points with a pointer, 20 on a touch screen, in the title role. */
export function dialogTitle(): DialogTextLook {
  return lookClasses({
    // density: NSH Gallery's card title, 17 with a pointer and 20 on touch; no type role has either.
    fontSize: platform.desktop ? 17 : 20,
    fontWeight: font.weight("title"),
    color: colors.foreground,
  });
}

/** A card dialog's text under its title: the body role in the muted colour. */
export function dialogText(): DialogTextLook {
  return lookClasses({
    fontSize: font.size("body"),
    lineHeight: font.lineHeight("body"),
    color: colors.mutedForeground,
  });
}

/**
 * The scrim behind what is modal (a sheet, a dialog, a menu's sheet on a
 * touch screen): the theme's `scrim`, one dimming for every overlay. Pass
 * it as the overlay's `backdropStyle`.
 */
export function backdrop(): ViewStyle {
  return { backgroundColor: colors.scrim };
}

/** The side of its trigger a popup is on. */
export type PopupSide = "top" | "bottom" | "left" | "right";

/** How a popup lines up with its trigger along that side. */
export type PopupAlign = "start" | "center" | "end";

/**
 * Where a popup sits, in Radix's and shadcn's names: `side`, `align`, `sideOffset` and
 * `collisionPadding`. `nsh/base` takes a `placement` side, an `align` and two distances, so these
 * four map onto those without changing where a popup lands.
 */
export interface PopupPositioning {
  /** The edge of the trigger that faces it (default `bottom`). */
  side?: PopupSide;
  /** How it lines up with the trigger along that edge (default `center`). */
  align?: PopupAlign;
  /** The gap between the trigger and the popup. */
  sideOffset?: number;
  /** The distance it keeps from the edges of the safe area. */
  collisionPadding?: number;
}

/** How far a popup slides out of its trigger's edge as it comes in when the theme preset specifies no offset. */
const ENTER_DISTANCE = 0;

/** The dot of a choice in a menu, and the corners that make it round: 6 points across. */
const DOT = 6;

/** Options of `popupSurface`. */
export interface PopupSurfaceOptions {
  /**
   * Draw the overlay's elevation: its shadow and Android elevation. Default `true`; `false` for a
   * palette laid inline on a page, whose shadow belongs to the container that floats it.
   */
  readonly elevation?: boolean;
  /**
   * Blur what is behind it as a plain `backdropFilter` on the style, for a popup whose view is
   * the base's own and cannot hold the exact blur's layer (`ResolvedSurface.backdrop`): a menu's or
   * a list's. Default `false`: `SurfaceFrame` (`PopIn`) and a view of ours draw that layer.
   */
  readonly filter?: boolean;
}

/**
 * The surface every anchored popup shares (menus, popovers, a select's
 * list): the floating tier, one edge, a soft shadow, the theme's `popup.corner`
 * (its `radius` unless it says otherwise) and 4 points around its rows (Design
 * Guides, "Surfaces and elevation"). A terminal shows it by its line alone: a
 * box there is its line or its fill. `{ elevation: false }` leaves the shadow
 * and Android elevation to the container that floats it.
 */
export function popupSurface(o?: PopupSurfaceOptions): ViewStyle {
  const overlay = o?.elevation === false ? surfaceBody("overlay") : surface("overlay");
  return (
    // A terminal draws a popup as its line alone, over no fill of its own.
    terminal
      ? {
          ...rounded(control("popup").corner),
          borderWidth: stroke.hairline,
          padding: POPUP_PAD,
          borderColor: overlay.style.borderColor as string | undefined,
        }
      : {
          ...rounded(control("popup").corner),
          borderWidth: surfaceBorderWidth(overlay.style.borderColor as string | undefined),
          padding: POPUP_PAD,
          ...overlay.style,
          ...(o?.filter ? hostBackdrop(overlay) : null),
        }
  );
}

/** Options of `popoverSurface`. */
export interface PopoverSurfaceOptions {
  /** Its width; unset, as wide as its content. */
  width?: number;
  /** A small note (a line or two): 12 points of padding, its rows 4 apart. */
  compact?: boolean;
}

/**
 * A popover's surface (`PopoverContent`'s panel, in press and hover modes, and a color picker's):
 * the popup surface every menu shares (`popupSurface`: `surface("overlay")`'s fill, edge and soft
 * shadow, 10-point corners), 14 points of padding with a pointer and 16 on a touch screen, its
 * rows 12 apart; `compact` narrows it to 12 and 4.
 */
export function popoverSurface(o?: PopoverSurfaceOptions): ViewStyle {
  const room: ViewStyle = terminal
    ? // The terminal's padding and gap are one character column (`metrics.control`).
      { padding: TERMINAL_COLUMN, gap: TERMINAL_COLUMN }
    : o?.compact
      ? { padding: 12, gap: 4 }
      : // density: a popover's 14-point padding with a pointer, 16 on touch, over NSH Gallery's 12-point rows.
        { padding: platform.desktop ? 14 : 16, gap: 12 };
  return { ...popupSurface(), ...room, width: o?.width };
}

/**
 * The spacing of a list's rows in a popup or a palette, from the theme in use
 * (`dimension.size.item`): `inset` from the container's edge to a row's fill,
 * `pad` from the fill's edge to its text, `bleed` above the first row and below
 * the last (a theme whose rows span the frame keeps 8 there so they clear its
 * corners). A terminal's rows span the frame, their text one Cell in. A trigger
 * whose chosen row lies over it (a select's) sets its text `inset + pad` in, so
 * title lies on title.
 */
export const itemSpacing = {
  get inset(): number {
    return terminal ? 0 : metrics.item.inset;
  },
  get pad(): number {
    return terminal ? TERMINAL_COLUMN : metrics.item.pad;
  },
  get bleed(): number {
    return terminal ? 0 : metrics.item.bleed;
  },
};

/** The least room a popup keeps around its rows: 4 points, which is also the least room a row
 * keeps above and below its own content (`rowVerticalPad`). */
const POPUP_PAD = 4;

/**
 * The room above and below a row's content, so a row can hold a line under its title
 * (`detail`) without touching the row after it: the theme's `inset` between rows — the same
 * room the list keeps at its edges — and `POPUP_PAD` for a theme that draws its rows
 * full-bleed (Material). A one-line row does not grow by it: the row's least height is the
 * taller of the two.
 */
export function rowVerticalPad(): number {
  return Math.max(itemSpacing.inset, POPUP_PAD);
}

/** A list's container padding around its rows: `inset` at the sides, `bleed` above and below,
 * which a theme whose rows span the frame keeps at 8. */
export function listPadding(): ViewStyle {
  return {
    paddingHorizontal: itemSpacing.inset,
    paddingVertical: itemSpacing.bleed,
  };
}

/** A list row's corners: concentric with its container's (the container's radius less `inset`,
 * at least 2), square when the container is or the row is full-bleed. */
export function itemRadius(): number {
  const { inset } = itemSpacing;
  const corner = control("popup").corner;
  return inset === 0 || corner === 0 ? 0 : Math.max(2, corner - inset);
}

/**
 * Where a popup grows from: the edge that faces its trigger. The keys are `PopupSide`s (the
 * measured side of the trigger on screen), so the sides stay physical.
 *
 * physical: the side is measured from the screen, not the reading direction.
 */
const origins: Record<PopupSide, string> = {
  bottom: "top",
  top: "bottom",
  left: "right",
  right: "left",
};

/**
 * How a popup comes in, driven by the active theme's `popoverEnter` preset (duration, easing,
 * optional spring, and scale) while sliding `distance` points out of its trigger's edge. Reduced
 * motion lands it at once.
 */
function popIn(side: PopupSide = "bottom", distance?: number): MotionSpec {
  const preset = motion.preset("popoverEnter");
  const resolved = distance ?? (preset.fromY !== 0 ? Math.abs(preset.fromY) : ENTER_DISTANCE);
  return motion.enterSpec("popoverEnter", { side, distance: resolved });
}

/**
 * `popIn` on a popup's own box, which `nsh/base` makes on each opening (a `Menu`'s and its
 * submenus', whose surface is that box so it stays put around the items scrolling in it): `style`
 * the theme's `popoverEnter` transition and edge origin, `starting` its first frame's look from
 * the theme's `fromScale`, `fromBlur` and `distance`. Reduced motion, and a terminal, land it at
 * once.
 */
export function popInStyles(
  side: PopupSide = "bottom",
  distance?: number,
): { style: ViewStyle; starting?: ViewStyle; ending?: ViewStyle } {
  if (terminal || reduceMotion()) return { style: {} };
  const preset = motion.preset("popoverEnter");
  const resolved = distance ?? (preset.fromY !== 0 ? Math.abs(preset.fromY) : ENTER_DISTANCE);
  const away = side === "top" || side === "left" ? resolved : -resolved;
  const slide = side === "top" || side === "bottom" ? { translateY: away } : { translateX: away };
  const blurred = preset.fromBlur > 0;
  return {
    style: {
      transformOrigin: origins[side],
      ...motion.transition(
        blurred ? "opacity, transform, filter" : "opacity, transform",
        preset.role,
        preset.spring,
      ),
    },
    starting: {
      opacity: 0,
      transform: [{ scale: preset.fromScale }, slide],
      ...(blurred ? { filter: `blur(${preset.fromBlur}px)` } : {}),
    },
    // It goes back the way it came, on the exit's own (shorter, accelerating) timing.
    ending: {
      opacity: 0,
      transform: [{ scale: preset.fromScale }, slide],
      ...motion.exitTransition("popoverEnter", "opacity, transform"),
    },
  };
}

/**
 * A popup's surface that comes in with `popIn` each time it is made: the
 * content of a `Popover`, which makes it on every opening. The look is `class` and `style` (the popup's own box keeps
 * none, so the shadow stays in register with the moving panel); `side` is
 * the trigger's side it opens on.
 */
export function PopIn(props: {
  side?: PopupSide;
  class?: string;
  /** Tailwind classes toggled on the surface. */
  classList?: Record<string, boolean | null | undefined>;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children: JSX.Element;
}) {
  const m = createMotion({ enter: popIn(props.side) });
  const blur = createBlurEnter("popoverEnter");
  blur.play();
  // Read once (`check:ui`); the frame follows `surface("overlay")` across theme switches.
  const kids = props.children;
  return (
    <SurfaceFrame
      look={surface("overlay")}
      testID={props.testID}
      class={props.class}
      classList={props.classList}
      style={[
        props.style ?? null,
        { transformOrigin: origins[props.side ?? "bottom"], ...m.style },
        blur.style,
      ]}
    >
      {kids}
    </SurfaceFrame>
  );
}

/** The indicator part a `MenuMark` goes in: a `group` whose `group-checked:` classes the mark's
 * follow (give the item `indicatorClass={menuIndicator}`). */
export const menuIndicator = "group";

/**
 * A mark's classes: it fades and grows in from 75 % as the item around it is checked and goes the
 * same way, over the theme's `motion.state` (at once with reduced motion); its `group-checked:`
 * classes follow the indicator part around it (`menuIndicator`).
 */
function menuMarkClass(): string {
  return `scale-75 items-center justify-center opacity-0 ${motionClass("all")} group-checked:scale-100 group-checked:opacity-100`;
}

/**
 * The mark of a checkable menu item, its `indicator`: a check (a setting)
 * or a dot (one choice of a group) in a box before the label, so the labels
 * of a menu stay in line. It shows the value through the indicator part
 * around it, which takes the item's state: give the item
 * `indicatorClass={menuIndicator}` (`group`), and the mark's `group-checked:`
 * classes follow the item. It fades and grows in from 75 % in
 * 150 ms as the item is checked and goes the same way, so moving a group's
 * choice crosses over from one item to the next. Reduced motion shows it at
 * once.
 */
export function MenuMark(props: { kind?: "check" | "dot"; tint: string; size?: number }) {
  const size = () => props.size ?? 16;
  return (
    <View class={menuMarkClass()} style={{ width: size(), height: size() }}>
      {props.kind === "dot" ? (
        <View
          style={{ width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: props.tint }}
        />
      ) : (
        <CheckMark size={size() - 2} weight={2.7} tint={props.tint} />
      )}
    </View>
  );
}
