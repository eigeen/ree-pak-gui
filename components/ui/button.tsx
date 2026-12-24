// A button: the look (`buttonLook` and its companions) and the `Button` that wears it.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, TextStyle, ViewProps, ViewStyle } from "nsh";
import {
  computed,
  createAnimatedValue,
  effect,
  reduceMotion,
  signal,
  split,
  token,
  View,
} from "nsh";
import { Button as BaseButton, type ButtonProps as BaseButtonProps } from "nsh/base";

import {
  alpha,
  animate,
  buttonCorner,
  colors,
  control,
  controlHeight,
  feedback,
  font,
  iconSize,
  motion,
  rounded,
  stroke,
  surface,
  surfaceHasEdgeLine,
  terminal,
  TERMINAL_COLUMN,
  tints,
  type ResolvedSurface,
} from "../../lib/ui/theme";
import type { AnyColorKey } from "../../lib/ui/theme";
import { disabledFade } from "../../lib/ui/feedback";
import { Icon, IconLabel, type IconSource } from "../../lib/ui/icons";
import { inkClass, joinClass, lookClasses, tintClass, stateProps, weightClass } from "../../lib/ui/look";
import { buttonStateTransition } from "../../lib/ui/motion";
import {
  type PressStretchLook,
  PressStretchContent,
  pressStretch,
  pressStretchControl,
  pressStretchOwnsPress,
  withoutPressTransform,
} from "../../lib/ui/press-stretch";
import { buttonMaterial, classCornerStyle, MaterialLayer } from "../../lib/ui/surface";
import { AsText, type Live, pointer, read } from "../../lib/ui/utils";
import { Spinner } from "./spinner";

// Public components

/**
 * `nsh/base`'s Button in the look of `buttonLook`. Every base prop passes through; the style
 * props (`style`, `selectedStyle`, `hoverStyle`, `activeStyle`, `focusVisibleStyle`,
 * `disabledStyle`, `expandedStyle`) go over the look's.
 */
export type ButtonProps = Omit<BaseButtonProps, "children" | "busy"> & {
  /** Default `default`, the citrus fill: the main action.
   * @default "default"
   */
  variant?: ButtonVariant;
  /** Default `default`.
   * @default "default"
   */
  size?: ButtonSize;
  /**
   * The icon before the label (a lucide `IconNode`, such as `Plus`, or an image source, such as a
   * set's SVG `data:` URI), sized and tinted by the variant, the size and the state
   * (`buttonGlyph`). The terminal draws none.
   * @note (`IconNode` or an image source)
   */
  icon?: IconSource;
  /** Work started by it is going on: a spinner in the icon's place, no presses, not dimmed.
   * @default false
   */
  pending?: boolean;
  /**
   * Each string among the children is the label, in `buttonLabel`'s type (an icon before it
   * stays an icon); anything else is drawn as given. What the button draws is its name for
   * screen readers, which `accessibilityLabel` says when the app gives one.
   */
  children?: string | JSX.Element;
};

/**
 * A button of a `variant` and a `size`. `selected` (a base prop) shows it as chosen. Its width
 * follows the label at once: a layout animation would move every frame of the update, app-wide,
 * so the motion stays on the leading glyph.
 */
export function Button(props: ButtonProps) {
  const [, rest] = split(props, [
    ...STYLE_KEYS,
    "variant",
    "size",
    "icon",
    "pending",
    "children",
    "onPress",
    "onPressDown",
    "onPressUp",
  ]);
  const variant = () => props.variant ?? "default";
  // `expanded` is the base's: the popup this button opens is shown. On a quiet variant
  // (`secondary`, `outline`, `ghost`) it keeps the hover fill until the popup closes (shadcn's
  // `aria-expanded:`); other variants keep their rest look.
  const trigger = props.expanded != null;
  const isOpen = () => trigger && Boolean(props.expanded);
  const pressing = signal(false);
  const stretch = pressStretch();
  const options: ButtonLookOptions = {
    size: () => props.size,
    selected: () => props.selected,
    disabled: () => props.disabled,
    pending: () => props.pending,
    pressed: pressing,
    expanded: () => isOpen(),
  };
  const look = buttonLook(variant, options);
  const glyph = buttonGlyph(variant, options);
  const grow = growOn(() => (props.pending ? "pending" : props.icon));
  // Read once, here where the button is made: the icon and the label are the content the
  // stretch counter-scales, drawn bare or inside the counter-scale as the theme asks.
  const content = (
    <>
      <If when={props.pending || (props.icon && !terminal)}>
        <View style={grow}>
          <If
            when={props.pending}
            else={<Icon icon={props.icon!} {...glyph} class={tintClass(props.class)} />}
          >
            <Spinner diameter={glyph.size} tint={glyph.tint} />
          </If>
        </View>
      </If>
      <AsText style={buttonLabel(options)}>{props.children}</AsText>
    </>
  );
  return (
    <BaseButton
      {...rest}
      {...pressStretchControl(stretch, props, look, {
        pressable: () => !props.pending,
        pressing: (on) => pressing.set(on),
      })}
      class={joinClass(look.class, props.class)}
      selectedStyle={[look.selectedStyle, props.selectedStyle ?? null]}
      busy={props.pending}
      // Busy, it keeps its focus and its look and takes no second press.
      onPress={() => !props.pending && props.onPress?.()}
    >
      <MaterialLayer
        look={() => buttonMaterial(variant(), !!props.selected, !!props.disabled)}
        corner={() => ({ ...look.corner, ...classCornerStyle(props.class) })}
        uniforms={{ pressLight: stretch.light }}
      />
      <PressStretchContent
        stretch={stretch}
        layout={BUTTON_CONTENT}
        host={[look.style, props.style ?? null]}
        hostClass={props.class}
      >
        {content}
      </PressStretchContent>
    </BaseButton>
  );
}

/**
 * An icon-only button in the look of `iconButtonLook`. Every base prop passes through; the style
 * props go over the look's. `icon` draws a lucide node sized and tinted by the look
 * (`iconButtonGlyph`); for anything else, pass it as `children` and spread `iconButtonGlyph` on it.
 */
export type IconButtonProps = Omit<BaseButtonProps, "children" | "accessibilityLabel" | "busy"> & {
  /** Default `ghost`: bare until the pointer is over it; `secondary`: raised; `outline`: bare with a `border` edge; `destructive`: a dangerous action's.
   * @default "ghost"
   */
  variant?: IconButtonVariant;
  /** Default `default`: 28 points across with a pointer, 40 on a touch screen (`xs` 20, `sm` 24, `lg` 32 with a pointer).
   * @default "default"
   */
  size?: IconButtonSize;
  /**
   * What screen readers say. Required: an icon alone has no text to name it, so there is no
   * name to derive.
   * @note (required: an icon names nothing)
   */
  accessibilityLabel: string;
  /**
   * The icon (a lucide `IconNode`, or an image source, such as a set's SVG `data:` URI), in
   * `iconButtonGlyph`'s size and tint: `button.pressed.ink` while selected, the danger tone as
   * `destructive`. In the terminal, which draws no icons, `accessibilityLabel` is its text.
   * @note (`IconNode` or an image source)
   */
  icon?: IconSource;
  /** Drawn after `icon`, as given: an icon of your own, a badge. */
  children?: JSX.Element;
};

/** A square icon button. `selected` (a base prop) shows it as chosen. */
export function IconButton(props: IconButtonProps) {
  const [, rest] = split(props, [
    ...STYLE_KEYS,
    "variant",
    "size",
    "icon",
    "children",
    "onPressDown",
    "onPressUp",
  ]);
  const options: IconButtonLookOptions = {
    selected: () => props.selected,
    variant: () => props.variant,
    size: () => props.size,
    disabled: () => props.disabled,
  };
  const look = iconButtonLook(options);
  const glyph = iconButtonGlyph(options);
  const material = () =>
    buttonMaterial(props.variant ?? "ghost", !!props.selected, !!props.disabled);
  return stretchButton(props, rest, look, glyph, material);
}

/**
 * A round icon button in the look of `roundButtonLook`. Every base prop passes through; the style
 * props go over the look's. `icon` draws a lucide node sized and tinted by the look
 * (`roundButtonGlyph`); pass an icon as `children` for anything custom (such as `fill`).
 */
export type RoundButtonProps = Omit<BaseButtonProps, "children" | "accessibilityLabel" | "busy"> & {
  /** Default `default`, the citrus fill; `secondary` raised.
   * @default "default"
   */
  variant?: RoundButtonVariant;
  /** Default `default`: the diameter is a button's height at that size (28 with a pointer, 40 on a touch screen).
   * @default "default"
   */
  size?: ButtonSize;
  /** The diameter in points, over the scale. */
  diameter?: number;
  /**
   * The icon (a lucide `IconNode`, or an image source, such as a set's SVG `data:` URI), in
   * `roundButtonGlyph`'s size and tint. In the terminal, which draws no icons,
   * `accessibilityLabel` is its text.
   * @note (`IconNode` or an image source)
   */
  icon?: IconSource;
  /**
   * What screen readers say. Required: an icon alone has no text to name it, so there is no
   * name to derive.
   * @note (required: an icon names nothing)
   */
  accessibilityLabel: string;
  /** Drawn after `icon`, as given: a filled icon (`<Icon fill ... />`) or custom glyph. */
  children?: JSX.Element;
};

/** A round icon button of a `variant`, a `size` or a `diameter`. */
export function RoundButton(props: RoundButtonProps) {
  const [, rest] = split(props, [
    ...STYLE_KEYS,
    "variant",
    "size",
    "diameter",
    "icon",
    "children",
    "onPressDown",
    "onPressUp",
  ]);
  const variant = () => props.variant ?? "default";
  const options: RoundButtonLookOptions = {
    size: () => props.size,
    diameter: () => props.diameter,
    disabled: () => props.disabled,
  };
  const look = roundButtonLook(variant, options);
  const glyph = roundButtonGlyph(variant, options);
  const material = () => buttonMaterial(variant(), false, !!props.disabled);
  return stretchButton(props, rest, look, glyph, material);
}

/**
 * The props of a popup's trigger part (`MenuTrigger`, `PopoverTrigger`): a button's, with
 * `size="icon"` for a square one and a string child as its label.
 */
type PopupTrigger = Omit<ButtonProps, "children" | "size"> & {
  size?: ButtonSize | "icon";
  children?: string | JSX.Element;
};

/**
 * The element a popup's trigger part hands `nsh/base`, built once where the part is made and
 * placed by the popup without building it again on every layout. A single element is the trigger
 * itself — `nsh/base` hands its press, focus and open state to that element, and its own look,
 * test id and name stay — so no view goes between them. Which host it is follows the props: the
 * `If`s pick the square button (`size="icon"`), the button of a string child or an `icon`, or the
 * element child, so a `size` or an `icon` that arrives later draws the other host. Everything
 * else is a JSX attribute or the spread's getter, read where the button draws it, so it too
 * follows. Only the child's kind is read once, and a child's kind never changes (one that does
 * arrives as a function, drawn as given). `open` is the popup's open state, the button's
 * `expanded` fill.
 */
export function popupTriggerButton(props: PopupTrigger, open: () => boolean) {
  const kids = props.children;
  // `size` is the trigger's (it adds `"icon"`); the buttons below narrow it to a button's.
  const button = props as Omit<PopupTrigger, "size"> & { size?: ButtonSize };
  return (
    <If
      when={props.size === "icon"}
      else={
        <If when={typeof kids === "string" || props.icon != null} else={kids ?? <View />}>
          <Button {...button} variant={props.variant ?? "secondary"} expanded={open()} />
        </If>
      }
    >
      <Button
        {...button}
        variant={props.variant ?? "secondary"}
        size="default"
        accessibilityLabel={
          props.accessibilityLabel ?? (typeof kids === "string" ? kids : undefined)
        }
        expanded={Boolean(props.selected) || open()}
        style={[{ width: controlHeight.md, paddingHorizontal: 0 }, props.style ?? null]}
      />
    </If>
  );
}

/**
 * What a trigger's action takes: a string child wears the button, anything else presses where it
 * is. Every other view prop (`testID`, `class`, state styles, …) lands on the node it draws.
 */
export type ActionProps = Omit<
  ViewProps,
  | "children"
  | "onPress"
  | "onPressDown"
  | "onPressUp"
  | "accessibilityLabel"
  | "accessibilityHint"
  | "role"
> & {
  children?: string | JSX.Element;
  /** What screen readers call it, as a button's `accessibilityLabel` (`null` says nothing, as the base's). */
  accessibilityLabel?: string | null;
  /** What activating it does, for screen readers (`null` says nothing, as the base's). */
  accessibilityHint?: string | null;
  /** What it is for screen readers (`null` says nothing, as the base's). */
  role?: ViewProps["role"] | null;
  /** The button's variant, for a string child (default `secondary`).
   * @default "secondary"
   */
  variant?: ButtonVariant;
  disabled?: boolean;
  /** Runs when it is pressed; a disabled one does not. */
  onPress: () => void;
};

/**
 * A trigger's action: a string presses as a `Button` of its variant; anything else (an icon, a
 * glyph of its own) presses where it lies, in a view a screen reader still calls a button and the
 * keyboard still rings.
 */
export function Action(props: ActionProps) {
  const [own, rest] = split(props, [
    "children",
    "variant",
    "disabled",
    "onPress",
    "accessibilityLabel",
    "accessibilityHint",
    "role",
    "focusVisibleStyle",
  ]);
  return (
    <>
      {(() => {
        // Read once, here where the action is drawn (`marker.tsx` reads in the same shape): a
        // string wears a `Button`, anything else presses where it lies.
        const kids = own.children;
        if (typeof kids === "string") {
          return (
            <Button
              {...rest}
              variant={own.variant ?? "secondary"}
              disabled={own.disabled}
              accessibilityLabel={own.accessibilityLabel ?? undefined}
              accessibilityHint={own.accessibilityHint ?? undefined}
              role={own.role ?? undefined}
              focusVisibleStyle={own.focusVisibleStyle}
              onPress={own.onPress}
            >
              {kids}
            </Button>
          );
        }
        return (
          <View
            {...rest}
            accessible
            accessibilityLabel={own.accessibilityLabel ?? undefined}
            accessibilityHint={own.accessibilityHint ?? undefined}
            role={own.role ?? "button"}
            {...stateProps(() => ({ disabled: own.disabled }))}
            focusVisibleStyle={[feedback.focusRing(), own.focusVisibleStyle ?? null]}
            onPress={own.disabled ? undefined : own.onPress}
          >
            {kids}
          </View>
        );
      })()}
    </>
  );
}

// Shared button primitives
// Cross-file looks and the sizes they read.

/**
 * `default`: the citrus fill, the one main action of a decision area.
 * `secondary`: a raised neutral, the ordinary visible action. `outline`:
 * bare with a `border` edge and no shadow, a quiet secondary action.
 * `ghost`: bare until the pointer is over it, a quiet toolbar or inline
 * action. `destructive`: a destructive action, the danger tone's tint,
 * edge and text, as quiet as `secondary`. shadcn's `link` is not a look
 * of this library yet, so it is not a value here.
 */
export type ButtonVariant = "default" | "secondary" | "outline" | "ghost" | "destructive";

/** A button's size: 24 / 28 / 34 points with a pointer, 36 / 40 / 48 on a touch screen. */
export type ButtonSize = "sm" | "default" | "lg";

/** Options of `buttonLook`, `buttonLabel` and `buttonGlyph` (the same object for all three). */
export interface ButtonLookOptions {
  /** Default `default`. */
  size?: Live<ButtonSize | undefined>;
  /** Shown as chosen: what it opens is open (a menu's or a popover's
   * trigger), or it is the current one of a few. A raised button takes the
   * `on` fill, a ghost the neutral `accent` fill, a filled one its
   * pressed shade; no hover while selected. */
  selected?: Live<boolean | undefined>;
  /** No hover and no press feedback; dimmed to half (`disabledStyle`, shadcn's). */
  disabled?: Live<boolean | undefined>;
  /** Work started by it is going on: no hover and no press feedback, not dimmed. */
  pending?: Live<boolean | undefined>;
  /** Actively pressed down (managed by `Button` so pressed ink stays reactive). */
  pressed?: Live<boolean | undefined>;
  /** The anchored popup this button opens is shown: a quiet variant takes its hover fill. */
  expanded?: Live<boolean | undefined>;
  /** More style (a flex, a width, a margin), over the look's. */
  style?: Live<ViewStyle | undefined>;
}

/** The sizes of a size: the height, the label's and the icon's size, the horizontal padding. */
export interface ButtonDimensions {
  height: number;
  font: number;
  icon: number;
  pad: number;
}

/** The row a button's icon and label sit in: the look's own layout, and the stretch's counter-scale's. */
const BUTTON_CONTENT: ViewStyle = {
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "center",
  // density: the button's own icon-to-label gap, 6 with a pointer and 8 on touch; no `metrics.control.gap`
  // step is 6/8 (it is 8/8, 8/12 in WinUI).
  gap: pointer ? 6 : 8,
};

/** The column an icon-only button's glyph sits in; the stretch's counter-scale wraps it. */
const ICON_CONTENT: ViewStyle = { alignItems: "center", justifyContent: "center" };

/**
 * A button's heights, label and icon sizes and paddings, by size: compact with a pointer, roomier
 * on a touch screen. The height is the theme's `size.height` and the icon its `icon.size` (read
 * where they are used, so they follow `selectTheme`); the label size and the padding are the
 * button's own (no type role has the 12 / 13 / 14 of a button's steps).
 *
 * density: the label is the button's own 12 / 13 / 14 with a pointer and 14 / 15 / 17 on touch —
 * no type role has either tier's numbers (`caption` is 11/12, `detail` 12/13, `body` 13/15,
 * `label` 14/15) — and so is the padding, marked at each step.
 */
const buttonSizes: Record<ButtonSize, ButtonDimensions> = {
  sm: {
    get height() {
      return controlHeight.sm;
    },
    font: pointer ? 12 : 14,
    get icon() {
      return iconSize.sm;
    },
    // density: the button's own side padding, 8 with a pointer and 12 on touch; no `metrics` step
    // is 8/12 (`control.padding` is 8/8).
    pad: pointer ? 8 : 12,
  },
  default: {
    get height() {
      return controlHeight.md;
    },
    font: pointer ? 13 : 15,
    get icon() {
      return iconSize.md;
    },
    // density: the button's own side padding, 12 with a pointer and 16 on touch.
    pad: pointer ? 12 : 16,
  },
  lg: {
    get height() {
      return controlHeight.lg;
    },
    font: pointer ? 14 : 17,
    get icon() {
      return iconSize.lg;
    },
    // density: the button's own side padding, 16 with a pointer and 20 on touch.
    pad: pointer ? 16 : 20,
  },
};

/**
 * A button's props (spread them: `<Button {...buttonLook("default")}>`, or
 * on a `View` with `onPress`): its style and its states. One row, its label
 * centered, `shape.button` with continuous corners; 28 points tall with a
 * pointer, 40 on a touch screen (`sm` 24 / 36, `lg` 34 / 48), a hit
 * slop making a touch target 44 points. That height is a least one: a label the user's text size
 * grows takes the button past it, so the glyphs are never cut. Under the pointer a raised button
 * lightens, a ghost gets a whisper of the text color, a filled one a touch
 * of transparency; pressed it sinks by the theme's `press.scale` (none with reduced motion) and
 * shades (a raised button's inner shade, a filled one dims). Keyboard
 * focus: `feedback.focusRing()`. Disabled: half opacity, no hover or press (a filled one on the secondary surface, dimmed with its label). Pair it with
 * `buttonLabel` for the label and `buttonGlyph` for an icon. Its fill, edge, corner, ink, weight and opacity in every
 * state are `class` (under NSH's state variants), so an app's `class` overrides them — `selected:bg-primary` on a chosen
 * button, `text-primary` on its label; the rest is style.
 */
export function buttonLook(variant: Live<ButtonVariant> = "secondary", o?: ButtonLookOptions) {
  return lookAsClasses(
    buttonStyles(variant, o),
    () => rounded(buttonCorner(read(o?.size) ?? "default")),
    () => read(o?.style),
    () => buttonClasses(variant, o),
  );
}

/**
 * The label's ink and weight as classes on the button (`text-*`, `selected:` and `active:` ink,
 * `font-*`), the states an app restyles with a `class` of its own; and the fill an open trigger
 * wears, on `aria-expanded:`. The label itself is a `Text` with no colour: it inherits these.
 */
function buttonClasses(
  variant: Live<ButtonVariant>,
  o?: ButtonLookOptions,
): (string | undefined)[] {
  const weight = weightClass(font.weight("label"));
  const v = read(variant) ?? "secondary";
  const open = openFill(o, v);
  // One ink while disabled: it must beat the selected and the pressed ink, and two state classes
  // do not order against each other (a theme that replaces the face dims the content only).
  if (read(o?.disabled)) return [inkClass(feedback.disabled.ink), weight, open];
  return [
    inkClass(buttonInkAt(v, "rest")),
    inkClass(buttonInkAt(v, "selected"), "selected"),
    inkClass(buttonInkAt(v, "active"), "active"),
    weight,
    open,
  ];
}

/**
 * The fill of an open trigger, as `aria-expanded:` classes: shadcn styles only `outline`, `ghost`
 * and `secondary` with it, so a filled or destructive button keeps its rest look. The shade such a
 * fill adds is the rest face's already, so only the classes are taken.
 */
function openFill(o: ButtonLookOptions | undefined, variant: ButtonVariant | undefined) {
  if (read(o?.disabled) || read(o?.pending) || read(o?.selected) || !read(o?.expanded)) {
    return undefined;
  }
  if (variant !== "outline" && variant !== "ghost" && variant !== "secondary") return undefined;
  return lookClasses(hoverFill(variant), "aria-expanded").class || undefined;
}

/** `buttonLook`'s states as styles, before the fill, edge, corner, ink and opacity become classes. */
function buttonStyles(variant: Live<ButtonVariant> = "secondary", o?: ButtonLookOptions) {
  const v = () => read(variant) ?? "secondary";
  const idle = () => !!read(o?.disabled) || !!read(o?.pending);
  return {
    get style(): ViewStyle {
      const dims = dimensions(o);
      const variant = v();
      return {
        // The least height is the size's: a label the user's text size grows takes the button past it.
        minHeight: dims.height,
        paddingHorizontal: terminal ? TERMINAL_COLUMN : dims.pad,
        ...rounded(buttonCorner(read(o?.size) ?? "default")),
        borderWidth: stroke.control,
        ...BUTTON_CONTENT,
        ...restFace(variant),
        ...buttonStateTransition(),
      };
    },
    /**
     * The face while chosen, as `selected:` classes (the theme's `button.pressed.*` ground, a
     * filled button's dimmed fill, a destructive one's tinted ground); its shade is the part no
     * class draws, worn while `selected` as `selectedStyle`.
     */
    get selectedStyle(): ViewStyle | undefined {
      const variant = v();
      // A disabled filled button turns over to the secondary face whole, and a theme that
      // replaces a disabled face paints its own: either wins over the chosen one.
      if (read(o?.disabled) && (feedback.disabled.replaceFace || filled(variant))) {
        return undefined;
      }
      if (filled(variant)) {
        return { ...surface("primary").style, opacity: feedback.selectedFaceOpacity };
      }
      if (variant === "destructive") {
        const look = control("button").destructive;
        return {
          boxShadow: look.style.boxShadow,
          backgroundColor: alpha(colors.destructive, feedback.selectedDestructiveTint),
          backgroundImage: "none",
          borderColor: look.edge ?? "transparent",
        };
      }
      return control("button").pressed.style;
    },
    get hoverStyle(): ViewStyle | undefined {
      if (idle() || read(o?.selected)) return undefined;
      return hoverFill(v());
    },
    get activeStyle(): ViewStyle | undefined {
      if (idle()) return undefined;
      const variant = v();
      const pressed =
        variant === "outline"
          ? outlinePress()
          : (() => {
              const intent = filled(variant)
                ? "primary"
                : variant === "destructive"
                  ? "destructive"
                  : "surface";
              const style = feedback.press(intent, { ink: buttonInk(variant) }).activeStyle;
              return intent === "surface" ? stateShade(style) : style;
            })();
      return pressStretchOwnsPress() ? withoutPressTransform(pressed) : pressed;
    },
    get focusVisibleStyle(): ViewStyle {
      return feedback.focusRing();
    },
    /** The face a disabled button turns over to, the theme's where it replaces one: `disabled:` classes. */
    get disabledStyle(): ViewStyle {
      return { ...disabledFace(v()), ...disabledFade() };
    },
    get hitSlop(): number | undefined {
      return feedback.touchSlop(dimensions(o).height);
    },
  };
}

/**
 * The label of a `buttonLook` of the same options: 13 points with a pointer, 15 on a touch screen
 * (`sm` 12 / 14, `lg` 14 / 17). Its ink and its weight are the button's classes, which the label
 * inherits: `<Button class="text-primary font-bold">` restyles it.
 */
export function buttonLabel(o?: ButtonLookOptions): TextStyle {
  return {
    get fontSize() {
      return dimensions(o).font * font.scale();
    },
  };
}

/** An icon beside the label of a `buttonLook` (`<Icon {...buttonGlyph(..)} />`): its size and color. */
export function buttonGlyph(variant: Live<ButtonVariant> = "secondary", o?: ButtonLookOptions) {
  return {
    get size() {
      return dimensions(o).icon;
    },
    get tint() {
      return ink(variant, o);
    },
  };
}

/** An icon-only button's variants: `ghost` bare until the pointer is over it, `secondary` raised, `outline` bare with a `border` edge, `destructive` a dangerous action's. */
export type IconButtonVariant = "ghost" | "secondary" | "outline" | "destructive";

/**
 * An icon-only button's size: the theme's three control heights, `default` the middle (`sm` and
 * `lg` the steps under and over it, so an icon button and a `Button` of the same size stand the
 * same height), and `xs` 4 points under `sm` for a tighter row. shadcn's `icon-xs` … `icon-lg`.
 */
export type IconButtonSize = "xs" | "sm" | "default" | "lg";

/** Options of `iconButtonLook` and `iconButtonGlyph`. */
export interface IconButtonLookOptions {
  /** Chosen (a favorite, a shown sidebar): the theme's `button.pressed.*` ground and ink, no hover. */
  selected?: Live<boolean | undefined>;
  /** `ghost` (default): bare until the pointer is over it; `secondary`: raised; `outline`: bare with a `border` edge; `destructive`: its icon in the danger tone, the tone's tint under the pointer. Read where the look is applied, so a variant the app changes follows. */
  variant?: Live<IconButtonVariant | undefined>;
  /** Default `default`: 28 points across with a pointer, 40 on a touch screen (`xs` … `lg` a step either side). */
  size?: Live<IconButtonSize | undefined>;
  /** No hover and no press feedback; dimmed to half. */
  disabled?: Live<boolean | undefined>;
}

/**
 * An icon-only button's props (spread them on a `Button` or a `View` with
 * `onPress`): a square of the theme's `controlHeight.md` (28 with a pointer,
 * 40 on a touch screen, 44 in Apple's metrics; a hit slop makes 44),
 * `buttonCorner(size)`; `size` reads the control heights (20 / 24 / 28 / 32
 * with a pointer). A ghost by default, raised as
 * `secondary`, the danger tone's under the pointer as `destructive`; `selected`
 * takes the theme's `button.pressed.*` look. Pressed it sinks by `press.compactScale` (none with reduced
 * motion). The terminal sizes it to its label.
 */
export function iconButtonLook(o: IconButtonLookOptions = {}) {
  return lookAsClasses(
    iconButtonStyles(o),
    () => rounded(iconButtonCorner(o)),
    undefined,
    () => iconButtonClasses(o),
  );
}

/**
 * An icon button's ink as classes on the button: the glyph is told its tint (`iconButtonGlyph`), and
 * text or a `children` of the app's drawn in it inherits these. One ink while disabled, as a
 * `disabled:` class does not order against the chosen one's.
 */
function iconButtonClasses(o: IconButtonLookOptions): (string | undefined)[] {
  if (read(o.disabled)) return [inkClass(feedback.disabled.ink)];
  return [inkClass(iconButtonInk(o)), inkClass(iconButtonInk(o, true), "selected")];
}

/** The ink of an icon button's content: the chosen ink while `selected`, else the variant's. */
function iconButtonInk(o: IconButtonLookOptions, selected = false): string {
  if (selected) return control("button").pressed.ink;
  if (read(o.variant) === "destructive") return colors.destructive;
  if (read(o.variant) === "secondary") return control("button").secondary.ink;
  return read(o.variant) === "outline" ? colors.foreground : colors.mutedForeground;
}

/** `iconButtonLook`'s states as styles, before the fill, edge, corner, ink and opacity become classes. */
function iconButtonStyles(o: IconButtonLookOptions = {}) {
  const raised = () => read(o.variant) === "secondary";
  const outline = () => read(o.variant) === "outline";
  const destructive = () => read(o.variant) === "destructive";
  return {
    get style(): ViewStyle {
      const side = iconButtonDimensions(o).side;
      return {
        width: terminal ? undefined : side,
        height: terminal ? undefined : side,
        alignItems: "center",
        justifyContent: "center",
        ...rounded(iconButtonCorner(o)),
        borderWidth: stroke.control,
        ...(outline()
          ? outlineStyle()
          : { borderColor: "transparent", backgroundColor: ghostFill() }),
        ...(raised() ? secondaryStyle() : {}),
        ...buttonStateTransition(),
      };
    },
    /** The chosen ground as `selected:` classes: the theme's `button.pressed.*`, bare of the varied face's edge and shade. */
    get selectedStyle(): ViewStyle | undefined {
      // A theme that replaces a disabled face paints its own: it wins over the chosen ground.
      if (read(o.disabled) && feedback.disabled.replaceFace) return undefined;
      return { borderColor: "transparent", boxShadow: "none", ...control("button").pressed.style };
    },
    get hoverStyle(): ViewStyle | undefined {
      if (read(o.selected) || read(o.disabled)) return undefined;
      if (feedback.hoverOverlay > 0) {
        return feedback.hoverStyle(
          destructive() ? "destructive" : raised() ? "primary-foreground" : "foreground",
        );
      }
      return destructive()
        ? { backgroundColor: tints.destructive }
        : raised() || (outline() && control("button").outline.face)
          ? secondaryHoverStyle()
          : feedback.hoverStyle();
    },
    get activeStyle(): ViewStyle | undefined {
      if (read(o.disabled)) return undefined;
      const selected = !!read(o.selected);
      const intent = selected
        ? "primary"
        : destructive()
          ? "destructive"
          : raised() || (outline() && control("button").outline.face)
            ? "surface"
            : outline()
              ? "outline"
              : "ghost";
      const pressed = feedback.press(intent, {
        compact: true,
        ink: selected
          ? "primary-foreground"
          : destructive()
            ? "destructive"
            : raised()
              ? "primary-foreground"
              : "foreground",
        outlineBorder: control("button").outlineEdge,
      }).activeStyle;
      const style = intent === "surface" || intent === "outline" ? stateShade(pressed) : pressed;
      return pressStretchOwnsPress() ? withoutPressTransform(style) : style;
    },
    get focusVisibleStyle(): ViewStyle {
      return feedback.focusRing();
    },
    /** The face a disabled icon button turns over to where the theme states one, else the content's fade. */
    get disabledStyle(): ViewStyle {
      const disabled = feedback.disabled;
      if (!disabled.replaceFace) return disabledFade();
      if (raised() || (outline() && control("button").outline.face)) {
        return replacedFace(disabled.style);
      }
      if (outline()) return outlineStyle();
      return { borderColor: "transparent", backgroundColor: ghostFill(), boxShadow: "none" };
    },
    get hitSlop(): number | undefined {
      return feedback.touchSlop(iconButtonDimensions(o).side);
    },
  };
}

/** The icon of an `iconButtonLook` of the same options: 15 points with a pointer, 18 on a touch screen (`xs` and `lg` a step either side); `button.pressed.ink` when `selected`, else the variant's (the danger tone's, the text's raised, muted bare). */
export function iconButtonGlyph(o: IconButtonLookOptions = {}) {
  return {
    get size() {
      return iconButtonDimensions(o).glyph;
    },
    get tint() {
      if (read(o.disabled)) {
        return feedback.disabled.ink;
      }
      return iconButtonInk(o, !!read(o.selected));
    },
  };
}

/** A round icon button's variants: `default` the citrus fill, `secondary` raised. */
export type RoundButtonVariant = "default" | "secondary";

/** Options of `roundButtonLook` and `roundButtonGlyph`. */
export interface RoundButtonLookOptions {
  /** Default `default`: the diameter is a button's height at that size (28 with a pointer, 40 on a touch screen). */
  size?: Live<ButtonSize | undefined>;
  /** The diameter in points, over the scale: geometry, where a scale would be off. */
  diameter?: Live<number | undefined>;
  /** No hover and no press feedback; dimmed to half. */
  disabled?: Live<boolean | undefined>;
}

/** The icon of a `roundButtonLook` of the same options: 42% of its diameter, on the fill's color. */
export function roundButtonGlyph(
  variant: Live<RoundButtonVariant> = "default",
  o?: RoundButtonLookOptions,
) {
  return {
    get size() {
      return roundDiameter(o) * ROUND_GLYPH_RATIO;
    },
    get tint() {
      return roundButtonInk(variant, !!read(o?.disabled));
    },
  };
}

/** The ink of a round button's content: on the fill, in the danger-free text role a raised one carries. */
function roundButtonInk(variant: Live<RoundButtonVariant>, disabled: boolean): string {
  if (disabled) return feedback.disabled.ink;
  return read(variant) === "default" ? colors.primaryForeground : colors.foreground;
}

// Private helpers

/**
 * The resting fill of a ghost control: none, bare until the pointer is over
 * it; in the terminal, which shows no hover until the pointer is there and no
 * outline to hint at one, a soft `secondary` band, so it reads as pressable.
 */
const ghostFill = () => (terminal ? token("secondary") : "transparent");

/** An outline control at rest: its face (bare unless the theme gives it one) and its edge. */
function outlineStyle(): ViewStyle {
  const { face, edge } = control("button").outline;
  return { backgroundColor: face ?? ghostFill(), boxShadow: "none", ...edge };
}

/** How a press on an outline control paints: as a raised control where it has a face, else over
 * the bare ground with its edge kept. */
function outlinePress() {
  return control("button").outline.face
    ? stateShade(feedback.press("surface").activeStyle)
    : stateShade(
        feedback.press("outline", { outlineBorder: control("button").outlineEdge }).activeStyle,
      );
}

/**
 * A state face that states no shade of its own keeps the raised surface's shade where that surface
 * draws its edge as a line: the state paints over the face, not its bevel. The button decides it,
 * since it is the control that rests on the raised surface.
 */
function stateShade(style: ViewStyle): ViewStyle {
  if (style.boxShadow !== undefined) return style;
  if (!surfaceHasEdgeLine("raised")) return style;
  return { ...style, boxShadow: control("button").shadow };
}

/**
 * A look's styles as the props a control wears: the fill, edge, corner, ink, weight and opacity of
 * the resting, `selected`, `hover`, `active`, `focus-visible` and `disabled` states as `class` (so an
 * app's `class`, which comes after it, overrides them, as in `hover:bg-destructive`), and the rest
 * as style: what a class cannot say, such as a press transform or a shade. `corner` is the corners
 * a material face under the content follows; `extra` is style the caller adds over the look's
 * resting style; `classes` is the host's own classes for the states a look splits itself (ink and
 * weight, a chosen ground that is not `selectedStyle`), read in place of the look's state classes.
 */
function lookAsClasses(
  looks: LookStates,
  corner: () => ViewStyle,
  extra?: () => ViewStyle | null | undefined,
  classes?: () => (string | undefined)[],
) {
  // Each part of the look is split once per read: its class and its rest both come from that split.
  const face = computed(() => lookClasses(looks.style));
  const selected = computed(() => lookClasses(looks.selectedStyle));
  const selectedClass = computed(() => lookClasses(looks.selectedStyle, "selected"));
  const hoverClass = computed(() => lookClasses(looks.hoverStyle, "hover"));
  const activeClass = computed(() => lookClasses(looks.activeStyle, "active"));
  const focusVisible = computed(() => lookClasses(looks.focusVisibleStyle));
  const focusVisibleClass = computed(() => lookClasses(looks.focusVisibleStyle, "focus-visible"));
  const disabled = computed(() => lookClasses(looks.disabledStyle));
  const disabledClass = computed(() => lookClasses(looks.disabledStyle, "disabled"));
  return {
    get class(): string {
      return [
        face().class,
        selectedClass().class,
        ...(classes?.() ?? []),
        hoverClass().class,
        activeClass().class,
        focusVisibleClass().class,
        disabledClass().class,
      ]
        .filter(Boolean)
        .join(" ");
    },
    get style(): ViewStyle {
      return { ...face().rest, ...extra?.() };
    },
    /** The chosen face's shade, worn while `selected` (its fill and edge are `selected:` classes). */
    get selectedStyle(): ViewStyle | undefined {
      return selected().rest;
    },
    get hoverStyle(): ViewStyle | undefined {
      return hoverClass().rest;
    },
    get activeStyle(): ViewStyle | undefined {
      return activeClass().rest;
    },
    get focusVisibleStyle(): ViewStyle | undefined {
      return focusVisible().rest;
    },
    get disabledStyle(): ViewStyle | undefined {
      return disabled().rest;
    },
    get corner(): ViewStyle {
      return corner();
    },
    get hitSlop(): number | undefined {
      return looks.hitSlop as number | undefined;
    },
  };
}

/**
 * A look's states, plus the face it wears while chosen: `selectedStyle` splits into `selected:`
 * classes and the shade a class cannot draw, which the base button wears as `selectedStyle`.
 */
interface LookStates extends PressStretchLook {
  readonly selectedStyle?: ViewStyle;
}

/** The style props a look fills: the shell writes each as its own prop, never as a
 * spread object, which is read once and keeps the appearance it was built in. */
const STYLE_KEYS = [
  "style",
  "selectedStyle",
  "hoverStyle",
  "activeStyle",
  "focusVisibleStyle",
  "disabledStyle",
  "hitSlop",
] as const;

/** What `stretchButton` reads from the props of the button it wraps. */
type StretchButtonProps = Pick<
  IconButtonProps,
  | "class"
  | "disabled"
  | "icon"
  | "accessibilityLabel"
  | "children"
  | "hitSlop"
  | "style"
  | "selectedStyle"
  | "hoverStyle"
  | "activeStyle"
  | "focusVisibleStyle"
  | "disabledStyle"
  | "onPressDown"
  | "onPressUp"
  | "ref"
  | "onMouseMove"
  | "onMouseUp"
>;

/** The styles `stretchButton` wears: those of `iconButtonLook` or `roundButtonLook`. */
type StretchButtonLook = Pick<
  ReturnType<typeof iconButtonLook>,
  | "class"
  | "corner"
  | "style"
  | "selectedStyle"
  | "hoverStyle"
  | "activeStyle"
  | "focusVisibleStyle"
  | "disabledStyle"
  | "hitSlop"
>;

/** The glyph `stretchButton` draws: the size and tint of `iconButtonGlyph` or `roundButtonGlyph`. */
type StretchButtonGlyph = Pick<ReturnType<typeof iconButtonGlyph>, "size" | "tint">;

/**
 * The base button `IconButton` and `RoundButton` share: the press stretch (the button follows the
 * pointer and its glyph counter-scales), the host that reports the pointer, the theme's
 * `material` under the glyph, and the glyph in the look's size and tint. `props` is the component's own, read where the node is drawn; `rest` is
 * every base prop the component leaves alone.
 */
function stretchButton(
  props: StretchButtonProps,
  rest: BaseButtonProps,
  look: StretchButtonLook,
  glyph: StretchButtonGlyph,
  material: () => ResolvedSurface | null,
): JSX.Element {
  const stretch = pressStretch({ compact: true });
  const content = (
    <>
      <If when={props.icon}>
        <IconLabel
          icon={props.icon!}
          label={props.accessibilityLabel}
          size={glyph.size}
          tint={glyph.tint}
          class={tintClass(props.class)}
        />
      </If>
      {props.children}
    </>
  );
  return (
    <BaseButton
      {...rest}
      {...pressStretchControl(stretch, props, look)}
      class={joinClass(look.class, props.class)}
      selectedStyle={[look.selectedStyle, props.selectedStyle ?? null]}
    >
      <MaterialLayer
        look={() => material()}
        corner={() => ({ ...look.corner, ...classCornerStyle(props.class) })}
        uniforms={{ pressLight: stretch.light }}
      />
      <PressStretchContent
        stretch={stretch}
        layout={ICON_CONTENT}
        host={[look.style, props.style ?? null]}
        hostClass={props.class}
      >
        {content}
      </PressStretchContent>
    </BaseButton>
  );
}

const dimensions = (o?: ButtonLookOptions) => buttonSizes[read(o?.size) ?? "default"];

const filled = (variant: ButtonVariant) => variant === "default";

/** A button's label ink, as the token the state layers mix (a theme that swaps fills draws none). */
/**
 * The ink a state layer mixes into a button's face: the pair of the face it is drawn on. A filled
 * button's is its primary face's, a secondary button's the `secondary` fill's own where the theme
 * fills with that colour (else the text's), and a bare variant's the text's.
 */
const buttonInk = (variant: ButtonVariant, selected = false): AnyColorKey =>
  filled(variant)
    ? "primary-foreground"
    : variant === "destructive"
      ? "destructive"
      : (variant === "secondary" || variant === "outline") && selected
        ? "primary-foreground"
        : variant === "secondary" && control("button").secondary.face?.color === colors.secondary
          ? "secondary-foreground"
          : "foreground";

/** A secondary button's resting layer: its face, edge, and shade (`none` where flat). */
function secondaryStyle(): ViewStyle {
  return control("button").secondary.style;
}

/** The raised control's hover surface (`control("button").secondary` over `feedback.hoverSurface`). */
function secondaryHoverStyle(): ViewStyle {
  return stateShade(feedback.hoverSurface());
}

/** The fill a pointer would add to a variant, with no colour of its own. */
function hoverFill(variant: ButtonVariant): ViewStyle | undefined {
  if (feedback.hoverOverlay > 0) {
    return feedback.hoverStyle(buttonInk(variant, false));
  }
  if (filled(variant)) return { opacity: feedback.hoverFaceOpacity };
  if (variant === "destructive") {
    return { backgroundColor: alpha(colors.destructive, feedback.hoverDestructiveTint) };
  }
  return variant === "ghost" || (variant === "outline" && !control("button").outline.face)
    ? feedback.hoverStyle()
    : secondaryHoverStyle();
}

/** The fill, edge and shade of a variant at rest: the face every other state paints over. A
 * disabled button's own face is `disabledFace`, and the chosen one is `selectedStyle`. */
function restFace(variant: ButtonVariant): ViewStyle {
  if (filled(variant)) return { ...surface("primary").style, opacity: 1 };
  if (variant === "destructive") return control("button").destructive.style;
  if (variant === "outline") return outlineStyle();
  if (variant === "ghost") {
    return {
      backgroundColor: ghostFill(),
      borderColor: "transparent",
    };
  }
  return secondaryStyle();
}

/**
 * The face a disabled button turns over to, where one does: the theme's disabled surface where it
 * states one (a bare toggle stays bare, an outline keeps the theme's edge), and a filled button on
 * the secondary surface. Else `undefined`: the rest face stands and only the content dims.
 */
function disabledFace(variant: ButtonVariant): ViewStyle | undefined {
  if (feedback.disabled.replaceFace) {
    if (variant === "ghost") {
      return { backgroundColor: ghostFill(), borderColor: "transparent", boxShadow: "none" };
    }
    if (variant === "outline" && !control("button").outline.face) return outlineStyle();
    return replacedFace(feedback.disabled.style);
  }
  return filled(variant) ? replacedFace(secondaryStyle()) : undefined;
}

/** A face that replaces the resting one whole, with the shade it states or none. */
const replacedFace = (style: ViewStyle): ViewStyle => ({
  ...style,
  boxShadow: style.boxShadow ?? "none",
  // The replacing face is a whole face: the resting one's paint, which a class cannot take back,
  // goes with it.
  backgroundImage: style.backgroundImage ?? "none",
});

/** The states a button's ink is read in: the rest look, chosen, pressed and disabled. */
type ButtonInkState = "rest" | "selected" | "active" | "disabled";

/**
 * The color a variant's label and glyph take in a state: the ink class on the button, and the tint
 * an icon takes (a tint is not inherited, so the glyph is told).
 */
function buttonInkAt(variant: ButtonVariant, state: ButtonInkState): string {
  if (state === "disabled") return feedback.disabled.ink;
  if (filled(variant)) {
    return state === "active" ? feedback.pressedInk("primary") : surface("primary").ink;
  }
  if (variant === "destructive") return control("button").destructive.ink;
  // Every other variant wears the theme's `button.pressed.*` ground while chosen, so its ink.
  if (state === "selected") return control("button").pressed.ink;
  if (state === "active") return feedback.pressedInk("surface");
  // A secondary button sits on the theme's secondary face, whose ink the theme states (the raised
  // surface's, or the `secondary` fill's pair); the bare variants take the text's.
  return variant === "secondary" ? control("button").secondary.ink : colors.foreground;
}

/** The color of a button's icon now: the state the button is in, read where the icon is drawn. */
function ink(live: Live<ButtonVariant>, o?: ButtonLookOptions) {
  const state: ButtonInkState = read(o?.disabled)
    ? "disabled"
    : read(o?.pressed)
      ? "active"
      : read(o?.selected)
        ? "selected"
        : "rest";
  return buttonInkAt(read(live) ?? "secondary", state);
}

/**
 * An icon-only button's side and glyph size, by size: the side is the theme's control height at
 * that step (`xs` has no step of its own, so it sits 4 points under `sm`); the glyph is the
 * button's own, compact with a pointer and roomier on a touch screen.
 *
 * density: no `iconSize` step is 12/16, 13/16, 15/18 or 16/18 in both tiers (`sm` is 12/16 but
 * `sm`'s button glyph is 13 on a pointer; `md` is 16/20, `lg` 20/24), so each glyph stays the
 * button's own.
 */
const iconButtonSizes: Record<IconButtonSize, { get side(): number; glyph: number }> = {
  xs: {
    get side() {
      return controlHeight.sm - 4;
    },
    glyph: pointer ? 12 : 16,
  },
  sm: {
    get side() {
      return controlHeight.sm;
    },
    glyph: pointer ? 13 : 16,
  },
  default: {
    get side() {
      return controlHeight.md;
    },
    glyph: pointer ? 15 : 18,
  },
  lg: {
    get side() {
      return controlHeight.lg;
    },
    glyph: pointer ? 16 : 18,
  },
};

/** The side and the glyph size of an icon-only button (`controlHeight.md` across at `default`). */
const iconButtonDimensions = (o?: IconButtonLookOptions) =>
  iconButtonSizes[read(o?.size) ?? "default"];

/** Corner radius of an icon-only button: follows the theme's `button.corner.*` scale (`xs` shares `sm`). */
const iconButtonCorner = (o?: IconButtonLookOptions) => {
  const size = read(o?.size);
  return buttonCorner(size === "xs" ? "sm" : (size ?? "default"));
};

/** The diameter of a round button: `diameter` if given, else a button's height at `size`. */
const roundDiameter = (o?: RoundButtonLookOptions) =>
  read(o?.diameter) ?? buttonSizes[read(o?.size) ?? "default"].height;

/**
 * A round icon button's props (a composer's send, a player's play):
 * `default` the citrus fill, `secondary` raised; `size` across (28 with a
 * pointer, 40 on a touch screen, a hit slop making 44), or `diameter` points
 * across exactly. Under the pointer it lightens; pressed it sinks by `press.compactScale`
 * (none with reduced motion).
 */
function roundButtonLook(
  variant: Live<RoundButtonVariant> = "default",
  o: RoundButtonLookOptions = {},
) {
  return lookAsClasses(
    roundButtonStyles(variant, o),
    () => ({ borderRadius: roundDiameter(o) / 2 }),
    undefined,
    () => [inkClass(roundButtonInk(variant, !!read(o.disabled)))],
  );
}

/** `roundButtonLook`'s states as styles, before the fill, edge, corner, ink and opacity become classes. */
function roundButtonStyles(
  variant: Live<RoundButtonVariant> = "default",
  o: RoundButtonLookOptions = {},
) {
  const primary = () => read(variant) === "default";
  return {
    get style(): ViewStyle {
      const diameter = roundDiameter(o);
      return {
        width: diameter,
        height: diameter,
        borderRadius: diameter / 2,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: stroke.control,
        ...(primary() ? surface("primary").style : secondaryStyle()),
        ...buttonStateTransition(),
      };
    },
    /** The face a disabled round button turns over to where the theme states one, else the content's fade. */
    get disabledStyle(): ViewStyle {
      return feedback.disabled.replaceFace ? replacedFace(feedback.disabled.style) : disabledFade();
    },
    get hoverStyle(): ViewStyle | undefined {
      if (read(o.disabled)) return undefined;
      if (feedback.hoverOverlay > 0) {
        return feedback.hoverStyle(primary() ? "primary-foreground" : "foreground");
      }
      return primary() ? { opacity: feedback.hoverFaceOpacity } : secondaryHoverStyle();
    },
    get activeStyle(): ViewStyle | undefined {
      if (read(o.disabled)) return undefined;
      const pressed = feedback.press(primary() ? "primary" : "surface", {
        compact: true,
        ink: "primary-foreground",
      }).activeStyle;
      const style = primary() ? pressed : stateShade(pressed);
      return pressStretchOwnsPress() ? withoutPressTransform(style) : style;
    },
    get focusVisibleStyle(): ViewStyle {
      return feedback.focusRing();
    },
    get hitSlop(): number | undefined {
      return feedback.touchSlop(roundDiameter(o));
    },
  };
}

/** How much of a round button's diameter its icon takes. */
const ROUND_GLYPH_RATIO = 0.42;

/**
 * A scale for a leading glyph that grows in (from half, out of nothing) on `motion.fast` each
 * time `key` changes: a new icon, or the spinner taking its place. At once with reduced motion.
 */
function growOn(key: () => unknown) {
  const grow = createAnimatedValue(1);
  let shown = key();
  effect(() => {
    const next = key();
    if (next === shown) return;
    shown = next;
    if (reduceMotion()) return;
    grow.set(0);
    void animate(grow, 1, motion.fast);
  });
  return {
    opacity: grow,
    transform: [{ scale: grow.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }],
  } satisfies ViewStyle;
}
