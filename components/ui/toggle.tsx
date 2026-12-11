// A toggle: the `Toggle` and its private look (`toggleLook`, `toggleSizes`), the label and glyph
// helpers it shares with apps (`toggleLabel`, `toggleGlyph`), and `ToggleGroup`, a row or column of
// them on the inset track (`toolbarTrack` in `lib/surface.tsx`).
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, TextStyle, ViewStyle } from "nsh";
import { split, Text } from "nsh";
import {
  Toggle as BaseToggle,
  ToggleGroup as BaseToggleGroup,
  type ToggleGroupProps as BaseToggleGroupProps,
  type ToggleProps as BaseToggleProps,
} from "nsh/base";

import {
  buttonCorner,
  colors,
  control,
  controlHeight,
  feedback,
  iconSize,
  rounded,
  terminal,
  font,
  stroke,
} from "../../lib/ui/theme";
import { disabledFade } from "../../lib/ui/feedback";
import { joinFieldState } from "../../lib/ui/field-state";
import { selectionHaptic } from "../../lib/ui/haptics";
import { Icon, type IconSource } from "../../lib/ui/icons";
import { inkClass, joinClass, lookClasses, weightClass } from "../../lib/ui/look";
import { buttonStateTransition, pressSink } from "../../lib/ui/motion";
import {
  PressStretchContent,
  pressStretch,
  pressStretchControl,
  pressStretchOwnsPress,
  withoutPressTransform,
} from "../../lib/ui/press-stretch";
import { baseChange, type ChangeDetails } from "../../lib/ui/state";
import { buttonMaterial, classCornerStyle, MaterialLayer, toolbarTrack } from "../../lib/ui/surface";
import { type Live, pointer, read } from "../../lib/ui/utils";

/** A toggle's size: the theme's three heights, `default` the middle (`sm` and `lg` the steps under
 * and over it). */
export type ToggleSize = "sm" | "default" | "lg";

/** A toggle's variants: `default` bare while off, `outline` on a field's edge while off. */
export type ToggleVariant = "default" | "outline";

/** Options of `toggleLook`, `toggleLabel` and `toggleGlyph` (the same object for all three). */
export interface ToggleLookOptions {
  /** Default `default`. */
  size?: Live<ToggleSize | undefined>;
  /** `default`: bare while off, a toolbar's tool. `outline`: on a field's
   * edge while off, a toggle standing on its own among buttons. */
  variant?: ToggleVariant;
  /** It carries a text label (beside its icon or alone): padded at its
   * sides rather than a square. */
  text?: boolean;
  /** For a `Button` or a popup's trigger that shows as on (what it opens
   * is open, a mode it starts is running): the on fill and its ink as
   * classes, no hover. A `Toggle` needs none of it: its `pressed` state
   * follows its `pressed`. */
  on?: Live<boolean | undefined>;
  /** No hover and no press feedback; the theme's disabled face, or dimmed
   * to 50% (`disabledFade`). */
  disabled?: Live<boolean | undefined>;
  /** More style (a flex, a width, a margin), over the look's. */
  style?: Live<ViewStyle | undefined>;
}

/** The sizes of a size: the side (the height, and the width of an icon-only toggle), the icon's and the label's size, the padding of a toggle with text. */
export interface ToggleDimensions {
  side: number;
  icon: number;
  text: number;
  pad: number;
}

/**
 * `nsh/base`'s Toggle in the look of `toggleLook`. Every base prop passes through; the style
 * props go over the look's. A string child is the label; anything else is drawn as given.
 */
export type ToggleProps = Omit<BaseToggleProps, "children" | "onChange"> & {
  /** Default `default`: bare while off. `outline`: on a field's edge while off.
   * @default "default"
   */
  variant?: ToggleVariant;
  /** Default `default`.
   * @default "default"
   */
  size?: ToggleSize;
  /**
   * It carries a text label, beside its icon or alone: padded at its sides rather than a
   * square (`toggleLook`'s `text`). A string child says so; an icon and a label drawn as
   * children say it here.
   */
  text?: boolean;
  /** An icon before the label (or alone): a lucide `IconNode`, or an image source, such as a set's
   * SVG `data:` URI. Drawn in `toggleGlyph`'s size and ink, the label's color while on. The
   * terminal draws no icon: a toggle with no label there shows its `accessibilityLabel` instead,
   * or nothing. */
  icon?: IconSource;
  /** A string is the label, in `toggleLabel`'s type; anything else is drawn as given. A string
   * label is also the toggle's name for screen readers, unless `accessibilityLabel` says otherwise. */
  children?: string | JSX.Element;
  /**
   * Runs when the toggle wants to change: a press or a controller. `details.reason` is `"none"`
   * when only `nsh/base` reported it.
   */
  onPressedChange?: (pressed: boolean, details: ChangeDetails) => void;
};

/**
 * `nsh/base`'s ToggleGroup. Every base prop passes through; `style` goes over the look's.
 * Put `Toggle`s inside; they keep their own look. Default `inset` wears `toolbarTrack`; set
 * `inset={false}` inside a `Toolbar` that already has the track.
 */
export type ToggleGroupProps = BaseToggleGroupProps & {
  /** The direction the toggles run.
   * @default "horizontal"
   */
  orientation?: "horizontal" | "vertical";
  /** Default true: the inset track. False inside a Toolbar that already has the track.
   * @default true
   */
  inset?: boolean;
};

/** A toggle of a `variant` and a `size`. `pressed` (a base prop) shows it as on. */
export function Toggle(props: ToggleProps) {
  const [, rest] = split(props, [
    "variant",
    "size",
    "text",
    "icon",
    "children",
    "style",
    "hoverStyle",
    "activeStyle",
    "focusVisibleStyle",
    "pressedStyle",
    "disabledStyle",
    "hitSlop",
    "onPressDown",
    "onPressUp",
  ]);
  const change: NonNullable<BaseToggleProps["onChange"]> = (event) => {
    if (!props.disabled && props.pressed !== event.pressed) selectionHaptic();
    props.onPressedChange?.(event.pressed, baseChange());
  };
  // Read once, here where the toggle is made: a string child is the label, which makes the look a
  // text one (`options.text`), and the kind of the children never changes (a child that changes
  // arrives as a function, drawn as given below).
  const kids = props.children;
  const options: ToggleLookOptions = {
    size: () => props.size,
    variant: props.variant,
    text: props.text ?? typeof kids === "string",
    on: () => props.pressed,
    disabled: () => props.disabled,
  };
  const look = toggleLook(options);
  const stretch = pressStretch({ compact: true });
  const content = toggleContent(props, options);
  return (
    <BaseToggle
      {...rest}
      {...pressStretchControl(stretch, props, look)}
      class={joinClass(look.class, props.class)}
      onChange={change}
      pressedStyle={[look.pressedStyle, props.pressedStyle ?? null]}
    >
      <MaterialLayer
        look={() =>
          buttonMaterial(
            props.variant === "outline" ? "outline" : "ghost",
            !!props.pressed,
            !!props.disabled,
          )
        }
        corner={() => ({ ...look.corner, ...classCornerStyle(props.class) })}
        uniforms={{ pressLight: stretch.light }}
      />
      <PressStretchContent
        stretch={stretch}
        layout={TOGGLE_CONTENT}
        host={[look.style, props.style ?? null]}
        hostClass={props.class}
      >
        {content}
      </PressStretchContent>
    </BaseToggle>
  );
}

/**
 * The track holding a row (or column) of toggles. The look is read where the style is applied,
 * not held in a variable: `toolbarTrack` reads the theme's colors and radius there (tokens are
 * values, so a look built once in the body would keep the build-time ones when the app switches
 * theme).
 */
export function ToggleGroup(props: ToggleGroupProps) {
  const [, rest] = split(props, ["disabled", "style", "orientation", "inset"]);
  const vertical = () => props.orientation === "vertical";
  // A wrapping field's `disabled` disables the group, and every toggle in it.
  const field = joinFieldState({ disabled: () => !!props.disabled });
  // The track's look as the class an app's `class` restyles and the style a class cannot say (a
  // shadow). Read where it is applied: `toolbarTrack` reads the theme's colors and radius.
  const track = () =>
    lookClasses(
      props.inset === false ? groupChrome(vertical()) : toolbarTrack({ vertical: vertical() }),
    );
  return (
    <BaseToggleGroup
      {...rest}
      class={joinClass(track().class, props.class)}
      disabled={field.disabled()}
      style={[track().rest, props.style ?? null]}
    />
  );
}

/** The tier the theme measures at: a pointer's compact padding, a touch screen's roomier one. */
/**
 * What a toggle draws: its icon (`toggleGlyph`), its string label (`toggleLabel`) or both, in the
 * row `TOGGLE_CONTENT` lays out. Custom children are drawn as given, after the icon.
 *
 * The terminal draws no icons: an icon-only toggle shows its `accessibilityLabel` there, in the
 * label's type, or nothing when it has no name.
 */
function toggleContent(props: ToggleProps, options: ToggleLookOptions) {
  // Read once, here where the content is made (the look's `options` read the props live).
  const kids = props.children;
  const icon = props.icon;
  if (terminal && icon && typeof kids !== "string") {
    return props.accessibilityLabel ? (
      <Text style={toggleLabel(options)}>{props.accessibilityLabel}</Text>
    ) : null;
  }
  const glyph = icon ? <Icon icon={icon} {...toggleGlyph(() => props.pressed, options)} /> : null;
  if (typeof kids === "string") {
    return (
      <>
        {glyph}
        <Text style={toggleLabel(options)}>{kids}</Text>
      </>
    );
  }
  return (
    <>
      {glyph}
      {kids}
    </>
  );
}

/** The row a toggle's icon and label sit in: the look's own layout, and the stretch's counter-scale's. */
const TOGGLE_CONTENT: ViewStyle = {
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "center",
  gap: 6,
};

/**
 * A toggle's sides, icon and label sizes and paddings, by size: compact with a pointer, roomier on
 * a touch screen. The side is the theme's `size.height`, the icon its `icon.size` and the label a
 * type role, all read where they are used so they follow `selectTheme`; the padding is the
 * toggle's own (no scale has a step for it).
 *
 * density: the padding is the toggle's own 8 / 10 / 12 with a pointer and 10 / 12 / 14 on touch;
 * no `metrics.control.padding` step has a second tier (`8/8`, and 6/8 in WinUI) and no
 * `metrics.density.pad` one is 8/10.
 *
 * Exported for a container that measures its tools itself (`Toolbar` budgets its folding by the
 * default side); a view that only sizes itself to a toggle reads the theme's roles instead, so it follows
 * `selectTheme`.
 */
export const toggleSizes: Record<ToggleSize, ToggleDimensions> = {
  sm: {
    get side() {
      return controlHeight.sm;
    },
    get icon() {
      return iconSize.sm;
    },
    get text() {
      return font.size("detail");
    },
    pad: pointer ? 8 : 10,
  },
  default: {
    get side() {
      return controlHeight.md;
    },
    get icon() {
      return iconSize.md;
    },
    get text() {
      return font.size("body");
    },
    pad: pointer ? 10 : 12,
  },
  lg: {
    get side() {
      return controlHeight.lg;
    },
    get icon() {
      return iconSize.lg;
    },
    get text() {
      return font.size("label");
    },
    pad: pointer ? 12 : 14,
  },
};

/**
 * A toggle's props: its classes and its states. A square the theme's middle height across (`sm`
 * and `lg` its steps under and over), padded at its sides when it carries text, its corners a
 * quarter of its side; a hit slop makes a touch target 44 points. Off, a default toggle is bare
 * and an `outline` sits on a field's edge; on (`aria-pressed:`), it takes the chosen ground
 * (`control("button").pressed.style`, the accent unless a theme says otherwise) and its ink
 * (`control("button").pressed.ink`), a fill that stands off its surface in both appearances,
 * further than the hover's whisper of the text color. Pressed it sinks by `press.compactScale`
 * (none with reduced motion). Keyboard focus: `feedback.focusRing({ offset: 1 })`. Disabled: the
 * theme's face where it replaces one, dimmed otherwise, no hover or press. The ground and the
 * label's ink and weight are classes on the toggle (`aria-pressed:` while on), so a label or an
 * icon drawn inside inherits them and an app's `class` overrides them.
 */
function toggleLook(o?: ToggleLookOptions) {
  const outline = o?.variant === "outline";
  // The hover and press looks, split in `class` and `rest` where the toggle reads them.
  const hover = (): ViewStyle | undefined => {
    if (read(o?.disabled)) return undefined;
    if (feedback.hoverOverlay > 0) {
      return read(o?.on) ? feedback.hoverStyle("primary-foreground") : feedback.hoverStyle();
    }
    return read(o?.on) ? undefined : feedback.hoverStyle();
  };
  const active = (): ViewStyle | undefined => {
    if (read(o?.disabled)) return undefined;
    const pressed =
      feedback.pressOverlay > 0
        ? feedback.press(read(o?.on) ? "primary" : "surface", {
            compact: true,
            ink: read(o?.on) ? "primary-foreground" : "foreground",
          }).activeStyle
        : pressSink({ compact: true }).activeStyle;
    return pressStretchOwnsPress() ? withoutPressTransform(pressed) : pressed;
  };
  return {
    get class(): string {
      const on = !!read(o?.on);
      const disabled = !!read(o?.disabled);
      // A theme that replaces the face of a disabled control paints its own: it wins over the
      // on fill, so the on states are left out.
      const split = disabled && feedback.disabled.replaceFace;
      const face: ViewStyle = {
        ...rounded(buttonCorner(read(o?.size) ?? "default")),
        borderWidth: stroke.control,
        ...(outline
          ? { borderColor: control("button").outlineEdge, backgroundColor: "transparent" }
          : { borderColor: "transparent" }),
      };
      const classes: (string | undefined)[] = [lookClasses(face).class];
      if (!split) classes.push(lookClasses(onFill(), "aria-pressed").class);
      // The off ink at rest, the on ink under `aria-pressed:`: an app's own `aria-pressed:text-…`,
      // written after it, restyles the label and the glyph's container while on (a tint is not
      // inherited, so `toggleGlyph` is told the colour too). One ink while disabled, where a
      // `disabled:` class does not order against the press or the selected one.
      if (disabled) {
        classes.push(inkClass(feedback.disabled.ink));
      } else {
        classes.push(inkClass(colors.mutedForeground), inkClass(onInk(), "aria-pressed"));
      }
      classes.push(weightClass(font.weight("label")));
      if (split) {
        // The theme's disabled face: an on toggle takes it whole, a bare one stays bare and an
        // outline keeps the theme's edge, as the material path does.
        const off = feedback.disabled.style;
        const replaced = on
          ? off
          : outline
            ? {
                backgroundColor: "transparent",
                borderColor: typeof off.borderColor === "string" ? off.borderColor : colors.border,
                boxShadow: "none",
              }
            : { backgroundColor: "transparent", borderColor: "transparent", boxShadow: "none" };
        classes.push(lookClasses(replaced, "disabled").class);
      }
      classes.push(lookClasses(hover(), "hover").class, lookClasses(active(), "active").class);
      classes.push(lookClasses(disabledFade(), "disabled").class);
      return classes.filter(Boolean).join(" ");
    },
    get style(): ViewStyle {
      const dims = dimensions(o);
      return {
        // The terminal sizes it to its label, which it never breaks: a
        // track too narrow for its tools wraps them instead.
        minWidth: terminal ? undefined : dims.side,
        height: terminal ? undefined : dims.side,
        flexShrink: terminal ? 0 : undefined,
        paddingHorizontal: o?.text ? dims.pad : 0,
        ...TOGGLE_CONTENT,
        ...buttonStateTransition(),
        ...read(o?.style),
      };
    },
    get corner(): ViewStyle {
      return rounded(buttonCorner(read(o?.size) ?? "default"));
    },
    get pressedStyle(): ViewStyle {
      // Only the chosen ground's depth: its fill and edge are the `aria-pressed:` classes below,
      // and a style prop would beat an app's own state class. A shadow is the one part no class draws.
      return { boxShadow: control("button").pressed.style.boxShadow ?? "none" };
    },
    get hoverStyle(): ViewStyle | undefined {
      return lookClasses(hover()).rest;
    },
    get activeStyle(): ViewStyle | undefined {
      return lookClasses(active()).rest;
    },
    get focusVisibleStyle(): ViewStyle {
      return feedback.focusRing({ offset: 1 });
    },
    get disabledStyle(): ViewStyle {
      return disabledFade();
    },
    get hitSlop(): number | undefined {
      return feedback.touchSlop(dimensions(o).side);
    },
  };
}

/**
 * The label of a `toggleLook` of the same options: the theme's `body` type role (`sm` `detail`,
 * `lg` `label`). Its ink and its weight are the toggle's classes, which the label inherits (muted
 * while off, the chosen ink while on); a view that draws its own toggle's label leaves `color` and
 * `fontWeight` unset so it follows.
 */
export function toggleLabel(o?: ToggleLookOptions): TextStyle {
  return {
    get fontSize() {
      return dimensions(o).text;
    },
  };
}

/** An icon in a `toggleLook` (`<Icon {...toggleGlyph(pressed)} />`): the theme's `icon.size` step of the size, muted while off. */
export function toggleGlyph(pressed: Live<boolean | undefined>, o?: ToggleLookOptions) {
  return {
    get size() {
      return dimensions(o).icon;
    },
    get tint() {
      return ink(pressed, o?.disabled);
    },
  };
}

// Private helpers

/** The ground a toggle wears while on (`button.pressed.face`), as the style that paints it. */
function onFill(): ViewStyle {
  return { borderColor: "transparent", ...control("button").pressed.style };
}

/** The ink of a toggle's content while on: the selected color, or the text's when the theme names none. */
const onInk = () => control("button").pressed.ink || colors.foreground;

const dimensions = (o?: ToggleLookOptions) => toggleSizes[read(o?.size) ?? "default"];

/** The ink of a toggle's glyph: the selected color while on, muted while off, disabled ink when disabled apart. */
const ink = (pressed: Live<boolean | undefined>, disabled?: Live<boolean | undefined>) => {
  if (read(disabled)) return feedback.disabled.ink;
  return read(pressed) ? onInk() : colors.mutedForeground;
};

/** Tools in a row (or column), matching `toolbarTrack`'s gap when not inset. */
function groupChrome(column?: boolean): ViewStyle {
  return {
    flexDirection: column ? "column" : "row",
    alignItems: "center",
    gap: 2,
  };
}
