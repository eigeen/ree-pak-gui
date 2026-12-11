// How a field's well draws: the recipe, the classes and `fieldLook` every field control reads, its
// text and multiline sizes, and the time field's well.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { InputStyle, KeyboardAppearance, ViewStyle } from "nsh";
import { reduceMotion } from "nsh";

import {
  colors,
  control,
  isDark,
  controlHeight,
  feedback,
  font,
  motion,
  rounded,
  shape,
  stroke,
  terminal,
  TERMINAL_COLUMN,
  TERMINAL_ROW,
} from "./theme";
import { disabledClass, disabledFace, disabledFade } from "./feedback";
import {
  type EdgeFocus,
  wellEdgeClasses,
  fieldCornerClass,
  fieldCorners,
  fieldDrawn,
  fieldEdgeClass,
  fieldEdgeThickness,
  fieldEdgeWidths,
  fieldFocusEdge,
  fieldFocusFace,
  fieldFocusTone,
  fieldHasUniformEdge,
  fieldRestEdge,
  fieldRing,
  fieldShade,
} from "./field-edge";
import { inkClass, lookClasses } from "./look";
import { cssMotion } from "./motion";
import { type Live, pointer, read } from "./utils";

/**
 * A field's fade while it cannot be used, as a class: none where the theme turns the box over to
 * its disabled brushes (`feedback.disabled.replaceFace`), where the box itself is the mark.
 */
export function fieldDisabledClass(): string {
  return feedback.disabled.replaceFace ? "" : disabledClass();
}

/** Whether a picker's trigger rests as a standard button (`field.trigger`); a terminal keeps its box. */
export function triggerIsButton(): boolean {
  return !terminal && control("field").trigger === "button";
}

/**
 * The standard button's resting box, for a trigger that rests as one: the outline button's face
 * and edge (`button.outline`) and the control's corners. `off` is the theme's disabled box, where
 * it states one: it takes the face's and the edge's place.
 */
export function buttonTriggerFace(off?: ViewStyle | null): ViewStyle {
  const { face, edge } = control("button").outline;
  return {
    borderWidth: stroke.control,
    ...rounded(shape.control),
    ...(off ?? { backgroundColor: face ?? "transparent", ...edge }),
  };
}

/** One color on every side of a button trigger, over an edge that carries a bevel line: the line goes. */
export function buttonTriggerEdge(color: string): ViewStyle {
  return { borderColor: color, boxShadow: "none" };
}

// `fieldLook` is the well; the recipe is `control("field")`.

/**
 * A text field's sizes, shared by every single-line field and picker
 * trigger (an input, a number input, a select, a combobox, a palette's
 * trigger): the theme's middle control height (`controlHeight.md`, 28 with a
 * pointer and 40 on a touch screen, 32 / 44 in Apple's metrics), text 14 and 10
 * points in from its edges with a pointer (shadcn's `text-sm`), text 15 and 14 in
 * on a touch screen. In the terminal a field is three rows (its border's and the
 * text's), the text one Cell inside the border's own column.
 */
export const fieldSize = terminal
  ? // The terminal's text is the character grid's size, not a type role's.
    { height: 3 * TERMINAL_ROW, font: 13, pad: 2 * TERMINAL_COLUMN - 1 }
  : {
      /** The theme's middle control height, the one a `Button` of the default size draws. */
      get height() {
        return controlHeight.md;
      },
      /** The `label` role: 14 with a pointer, 15 on a touch screen. */
      get font() {
        return font.size("label");
      },
      // density: NSH Gallery's field text, 10 points in with a pointer and 14 on touch; no
      // `metrics.control` padding is 10/14.
      pad: pointer ? 10 : 14,
    };

/** A field's variants: `default` the field's fill and edge, `ghost` neither until the keys are in it. */
export type InputVariant = "default" | "ghost";

/** Options of `fieldLook` and `inputLook`. */
export interface FieldLookOptions {
  /**
   * `default`: the field's fill and edge. `ghost`: nothing at rest — no fill, no edge — with
   * the text and the placeholder as they are and the focus ring kept (a search field, a title
   * that turns into a field); disabled and invalid still show.
   */
  variant?: Live<InputVariant | undefined>;
  /** Edged in the danger tone, its focus edge too. */
  invalid?: Live<boolean>;
  /** Read-only: lies flat (no recess) on a quieter edge. */
  readOnly?: Live<boolean>;
  /** Disabled: flat on the quieter edge, as read-only; `disabledStyle` dims it. */
  disabled?: Live<boolean>;
  /** Focused: locks the focus ground and edge/ring and suppresses the hover. */
  focused?: Live<boolean>;
  /**
   * A control inside the well has the keys: no hover where the theme states a hover ground, since
   * nsh ranks a view's hover over its focus-within and the hover would cover the focused ground.
   */
  hasKeys?: Live<boolean>;
  /** Several lines: the content starts at the top, in a box at least one line tall. */
  multiline?: Live<boolean>;
  /**
   * The state the well's edge answers: `focus` where the well itself takes the keys (a lone input,
   * a date field), `focus-within` (the default) around the control that has them (a group, a
   * number field's frame).
   */
  focusState?: EdgeFocus;
  /** Layout over the look (a width, a height, a margin; on an input its text too), or a function reading it. */
  style?: Live<InputStyle>;
}

/** Resolved boolean state flags of `FieldLookOptions`. */
function fieldFlags(o: FieldLookOptions | undefined) {
  const invalid = !!read(o?.invalid);
  const ghost = (read(o?.variant) ?? "default") === "ghost";
  const disabled = !!read(o?.disabled);
  const readOnly = !!read(o?.readOnly);
  const flat = readOnly || disabled;
  const focused = !!read(o?.focused);
  return { invalid, ghost, disabled, flat, focused };
}

/**
 * A field's edge in terminal mode: the danger tone while invalid, the line while read-only or
 * disabled, and transparent while `ghost` or painted by `field.disabled.face`.
 */
function fieldEdge(o: FieldLookOptions | undefined): string {
  const { invalid, ghost, disabled, flat } = fieldFlags(o);
  if (invalid) return wellEdgeClasses({ rest: "border-destructive", invalid });
  if (ghost) return wellEdgeClasses({ rest: "border-transparent" });
  if (disabled && feedback.disabled.replaceFace) {
    return wellEdgeClasses({ rest: "border-transparent" });
  }
  return flat
    ? wellEdgeClasses({ rest: "border-line" })
    : wellEdgeClasses({ rest: "border-input", hover: true });
}

/**
 * The shadow of the surface a resting field lies in (`field.shade`), as a button's and a choice's
 * shade: the fill is the field's own `field.face`, and its edges stay the field's. Nothing where
 * the theme states `"none"` or the surface has no shadow.
 */
export function insetShade(): ViewStyle {
  const { shadow } = control("field");
  return shadow === "none" ? {} : { boxShadow: shadow };
}

/** A field with the keys: the theme's focus ground (a ghost field keeps none) and focus edge. */
function fieldFocus(o: FieldLookOptions | undefined): ViewStyle {
  const { invalid, ghost } = fieldFlags(o);
  const field = fieldDrawn(control("field"));
  const tone = fieldFocusTone(field, invalid);
  if (terminal) return { borderColor: tone };
  return { ...(ghost ? {} : fieldFocusFace(field)), ...fieldFocusEdge(field, tone) };
}

/**
 * The well's frame without its row layout or the caller's style: corners, edge, face, rest edge,
 * focus ring and inset shade. `fieldLook` adds the row; `inputLook` spreads this under the text.
 */
export function fieldFrame(o: FieldLookOptions | undefined): ViewStyle {
  const { invalid, ghost, disabled, flat, focused } = fieldFlags(o);
  const field = fieldDrawn(control("field"));
  // A theme that states the ground a field that cannot be used turns over to draws the whole box in
  // it (edge and all) rather than fading it, as WinUI's disabled brushes do.
  const off = !ghost && disabled ? disabledFace() : null;
  const face = ghost ? { backgroundColor: "transparent" } : { backgroundColor: field.face };
  // Recessed while editable; a read-only, disabled or ghost field lies flat. Under the focus,
  // whose ring or line takes the shadow over.
  const shade = off || flat || ghost ? undefined : field.shadow;
  const restEdge: ViewStyle =
    field.width === 0 || off
      ? fieldShade(shade)
      : invalid
        ? { borderColor: colors.destructive, ...fieldShade(shade) }
        : ghost
          ? { borderColor: "transparent" }
          : flat
            ? { borderColor: colors.line }
            : fieldRestEdge(field, shade);
  const tone = fieldFocusTone(field, invalid);
  const ringInit: ViewStyle = terminal
    ? {}
    : field.focusLine
      ? { outlineStyle: "none", outlineWidth: 0 }
      : focused
        ? {}
        : invalid && field.width === 0
          ? fieldFocusEdge(field, tone)
          : fieldRing(tone);
  return {
    ...fieldCorners(field),
    ...fieldEdgeWidths(field),
    ...(off ?? face),
    ...restEdge,
    ...ringInit,
    transitionProperty: reduceMotion()
      ? "none"
      : field.hoverFace || field.focusFace
        ? "border-color, background-color, opacity"
        : "border-color, opacity",
    ...cssMotion(motion.state),
  };
}

/**
 * The well around a field's input (and its prefix, suffix, icons): `class` and `style` on the
 * view holding them, the states in the class string: the face, edge, corners and edge widths at
 * rest, the theme's focus ground and edge under `focusState`, the fade under `disabled` (no fade
 * where the theme turns the box over to its disabled brushes), and the app's `class` after them
 * overrides all three.
 *
 * The hover fill and edge are `hover:` classes, so an app's `class` restyles them too. `style` keeps
 * only what a class cannot say: the shade the
 * field lies in, the ring's own outline (a nearly transparent outline at rest, lit under
 * `focusStyle`/`focusWithinStyle`), the transition, layout and the caller's `style`.
 */
export function fieldLook(o?: FieldLookOptions) {
  const state: EdgeFocus = o?.focusState ?? "focus-within";
  // The focus edge's remainder: the same style whether the ring follows the field or what is in it.
  const focusRest = (): ViewStyle =>
    terminal ? fieldFocus(o) : (lookClasses(fieldFocus(o), state).rest ?? {});
  // The hover fill and edge: none while the field has the keys, is invalid, ghost, disabled or flat.
  const hover = (): ViewStyle | undefined => {
    const { invalid, ghost, disabled, flat, focused } = fieldFlags(o);
    if (focused || invalid || ghost || disabled || flat) return undefined;
    const field = fieldDrawn(control("field"));
    const { hoverFace } = field;
    if (hoverFace && read(o?.hasKeys)) return undefined;
    const edge = fieldHasUniformEdge(field) ? { borderColor: colors.mutedForeground } : undefined;
    if (!hoverFace) return edge;
    return { backgroundColor: hoverFace, ...edge };
  };
  return {
    get class(): string {
      const frame = terminal ? fieldEdge(o) : lookClasses(fieldFrame(o)).class;
      // In the terminal the edge classes (`fieldEdge`) already carry the focus edge and its line.
      const focus = terminal ? "" : lookClasses(fieldFocus(o), state).class;
      return [frame, lookClasses(hover(), "hover").class, focus, fieldDisabledClass()]
        .filter(Boolean)
        .join(" ");
    },
    get style(): InputStyle {
      return {
        flexDirection: "row",
        alignItems: read(o?.multiline) ? "flex-start" : "center",
        ...(terminal ? fieldFrame(o) : lookClasses(fieldFrame(o)).rest),
        ...read(o?.style),
      };
    },
    get hoverStyle(): ViewStyle | undefined {
      return lookClasses(hover()).rest;
    },
    get focusStyle(): ViewStyle {
      return focusRest();
    },
    get focusWithinStyle(): ViewStyle {
      return focusRest();
    },
    get disabledStyle(): ViewStyle {
      // A box drawn over to the disabled brushes dims nothing: its fill and its ink are the theme's.
      return lookClasses(disabledFade(), "disabled").rest ?? {};
    },
  };
}

/** Options of `fieldText`. */
export interface FieldTextOptions {
  /** Several lines: a least height and the padding above and below instead of a set height. */
  multiline?: boolean;
  /** Inside a `fieldLook` well, whose 1-point edge is part of the field's height: the text is that much shorter, so the
   * whole field is as tall as a lone input, a select or a number input. */
  inWell?: boolean;
  /** Disabled: takes the ink of the theme's disabled field, where it states one. */
  disabled?: boolean;
}

/**
 * The look of a software keyboard over a field: the theme's appearance, so a light app never raises
 * a dark keyboard. Read where the field is drawn, so a theme switch (or the system's light and
 * dark) redraws it. iOS only: Android's keyboards follow the system's theme, and the desktops show
 * none.
 */
export function keyboardAppearance(): KeyboardAppearance {
  return isDark() ? "dark" : "light";
}

/**
 * A field's text colour as a class (`text-[…]`), for a host that draws its own text: the field's
 * foreground, or the ink of the theme's disabled box where the theme draws one (a disabled field
 * drawn over to that box takes its ink, not a fade). Kept out of `fieldText`'s style so an app's
 * `class` after it restyles the ink.
 */
export function fieldTextClass(o?: FieldTextOptions): string {
  const ink = o?.disabled && feedback.disabled.replaceFace ? feedback.disabled.ink : null;
  return inkClass(ink ?? colors.foreground);
}

/**
 * An input's text in a field: the field's size and padding, the placeholder in the muted colour
 * (shadcn's `muted-foreground`), the caret and selection in the accent. Call it where the style is
 * read, so it follows the theme. The ink is `fieldTextClass`, a class on the same node.
 */
export function fieldText(o?: FieldTextOptions): InputStyle {
  const field = fieldDrawn(control("field"));
  // The well's edge above and below (0, 1, or 2 points depending on the theme's edges).
  const edge = o?.inWell && !terminal ? fieldEdgeThickness(field) : 0;
  const box = terminal
    ? o?.multiline
      ? {
          minHeight: 3 * TERMINAL_ROW,
          paddingTop: TERMINAL_ROW - 1,
          paddingBottom: TERMINAL_ROW - 1,
        }
      : { height: 3 * TERMINAL_ROW }
    : o?.multiline
      ? pointer
        ? {
            minHeight: fieldSize.height - edge,
            // density: NSH Gallery's multiline room, 7 points above and below with a pointer (a
            // field's text sits 10 in).
            paddingTop: 7 - edge / 2,
            paddingBottom: 7 - edge / 2,
          }
        : {
            minHeight: fieldSize.height - edge,
            // density: 13 points above and below on touch, under a field's 14-point text room.
            paddingTop: 13 - edge / 2,
            paddingBottom: 13 - edge / 2,
          }
      : { height: fieldSize.height - edge };
  return {
    flex: 1,
    paddingHorizontal: fieldSize.pad,
    fontSize: fieldSize.font,
    placeholderColor: colors.mutedForeground,
    caretColor: colors.primary,
    selectionColor: colors.primary,
    // The text starts where the writing direction does: a right-to-left app types from the right.
    // The hosts align a field's text to the left unless told otherwise.
    textAlign: "start",
    ...box,
  };
}

/**
 * A time field's well, the same one in `TimeField` and in the date picker's time row: a number input's frame, the
 * field's segments inside. Its corners and edge are the theme's, so read it where it is used: the theme changes at
 * runtime. The ground is `timeFieldStyle`, which a class cannot name (`field.face` depends on the mode and the
 * token expression).
 */
export function timeFieldClass(): string {
  const field = control("field");
  return [
    // density: NSH Gallery's time well, 32 points high and 8 in with a pointer, 44 and 12 on touch;
    // the terminal's is one character row, two columns in.
    terminal ? "h-4 px-2" : pointer ? "h-8 px-2" : "h-11 px-3",
    fieldCornerClass(field),
    "items-center",
    fieldEdgeClass(field),
    wellEdgeClasses({ rest: "border-input", hover: true, hoverVariant: "enabled:hover" }),
  ].join(" ");
}

/**
 * The ground of a time field's well, for `nsh/base`'s `timeFieldStyle`: the theme's resolved `field.face`, which a
 * class cannot name. It is the only style key, so the well's state classes (`timeFieldClass`) keep their hover,
 * focus edge and ring.
 */
export function timeFieldStyle(): ViewStyle {
  return { backgroundColor: fieldDrawn(control("field")).face };
}
