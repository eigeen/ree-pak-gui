import type { AnimatedValue, ViewStyle } from "nsh";
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
import { reduceMotion, View } from "nsh";

import {
  colors,
  control,
  feedback,
  follow,
  metrics,
  motion,
  rounded,
  shape,
  stroke,
  surface,
  surfaceShadow,
  terminal,
  TERMINAL_ROW,
  tints,
} from "./theme";
import type { ResolvedControlMap } from "./theme";
// What a checkbox and a radio share: the choice recipe's well, edge, press, fill and tile.
import { disabledStyle } from "./feedback";
import { Check, Icon, Minus, type IconNode } from "./icons";
import { lookClasses } from "./look";
import { compactSinkClass, cssMotion, motionClass, pressSink } from "./motion";
import { type Live, read } from "./utils";

/** A choice control resolved recipe (`control("choice")`). */
export type ChoiceLook = ResolvedControlMap["choice"];

/**
 * The choice resting recipe, read where the control is drawn so it follows `selectTheme`.
 * The `Checkbox` and `RadioGroupItem` shells read it; an app uses their props, not the recipe.
 */
export const choiceLook = (): ChoiceLook => control("choice");

/** A choice's variants: `default` a box or ring beside the label, `tile` the whole surface the control. */
export type ChoiceVariant = "default" | "tile";

/**
 * The fill of a box or ring that is off, as the theme's `choice.*` slots state it: a face where it
 * paints that layer, an edge in the colour the theme gives (a stronger one on a disabled box), and
 * the `boxShadow` of the finish its face hangs off. An empty box still stands out: light, the
 * field's well; dark, a step above the card (`color:input@0.3` in the base theme's slots).
 */
export const choiceWell = (o?: { disabled?: boolean; look?: ChoiceLook }): ViewStyle => {
  const look = o?.look ?? choiceLook();
  return {
    backgroundColor: look.face ?? "transparent",
    backgroundImage: "none",
    borderColor:
      (o?.disabled === true ? look.edge.disabledColor : look.edge.color) ?? "transparent",
    boxShadow: look.shadow,
  };
};

/**
 * The press feedback of a box or a ring: it sinks to the theme's `press.compactScale` while its
 * row is pressed (the row is the `group`: give it `class="group"`), and eases back over
 * `motion.state`; still with reduced motion, and still at all on a theme that draws no press.
 */
export const choiceSink = (): string =>
  `${motionClass("transform")} ${compactSinkClass("group-active")}`.trim();

/**
 * The keys of a checked face that colour the box itself: its fill, image and the edge it fills its
 * own border with (a face that states no edge is filled edge to edge, as a light over the box was).
 */
export function choiceFaceStyle(face: ViewStyle | null | undefined): ViewStyle | undefined {
  if (!face) return undefined;
  const edge = face.borderColor;
  return {
    backgroundColor: face.backgroundColor,
    backgroundImage: face.backgroundImage,
    borderColor:
      edge !== undefined && edge !== "transparent"
        ? edge
        : typeof face.backgroundColor === "string"
          ? face.backgroundColor
          : "transparent",
  };
}

/**
 * A choice control's size: what a checkbox's box or a radio's ring is drawn at, `sm` 0.8,
 * `default` 1, `lg` 1.25 times the page's control size. The look takes the number
 * (`ChoiceOptions.scale`); this is the shell's word for it.
 */
export type ChoiceSize = "sm" | "default" | "lg";

/** What a `ChoiceSize` multiplies the page's control size by: 0.8, 1, 1.25. */
export const choiceScales: Record<ChoiceSize, number> = { sm: 0.8, default: 1, lg: 1.25 };

/** A choice's ring in the danger tone while it is rejected. */
export function choiceInvalidFocus(invalid: boolean, ring: ViewStyle): ViewStyle {
  if (!invalid) return ring;
  return {
    ...ring,
    borderColor: colors.destructive,
    outlineColor: colors.destructive,
  };
}

/** Options of `choiceTileLook`: the card's disabled state, rejection and extra style. */
export interface ChoiceTileOptions {
  /** No hover and no press; dimmed to half. Pass the same value to the control's `disabled`. */
  disabled?: Live<boolean | undefined>;
  /** Rejected by the app: the card's edge and focus ring take the danger tone. */
  invalid?: Live<boolean>;
  /** More style (a width, a gap), over the card's. */
  style?: Live<ViewStyle | undefined>;
}

/** The props `choiceTileLook` gives a choice card: its fill, edge, corner, ink and disabled opacity
 * as classes (so an app's `class` restyles them), and the rest as style. */
export interface ChoiceTileLook {
  readonly class: string;
  readonly style: ViewStyle | undefined;
  readonly hoverStyle: ViewStyle | undefined;
  readonly activeStyle: ViewStyle | undefined;
  readonly focusVisibleStyle: ViewStyle | undefined;
}

/** What a checkbox's box shows: a check, a dash (indeterminate) or nothing. */
export type CheckboxMarkKind = "check" | "dash" | null;

/** Options of `checkboxLook` and `CheckboxMark`; a radio's ring takes the same `scale` and `disabled`. */
export interface ChoiceOptions {
  /** Times the page's size (`controlSize.control`): 0.8, 1 or 1.25 (`ChoiceSize`'s `sm`,
   * `default`, `lg`). A function is read where the look is applied. */
  scale?: Live<number>;
  /** A round box (a task's, as reminders draw it). A function is read where the look is applied. */
  round?: Live<boolean>;
  /** Disabled, as the control is (`checkboxLook`): its edge stays drawn under the row's half opacity in dark. A
   * function is read where the look is applied. */
  disabled?: Live<boolean>;
  /** True while checked or indeterminate, so the checked face's shadow joins the resting one. */
  lit?: Live<boolean>;
  /** Rejected by the app: the box takes the danger edge and focus ring. */
  invalid?: Live<boolean>;
}

/** A box's or ring's size: `scale` times the page's; one row high in the
 * terminal, where it is a glyph three Cells wide. */
export const choiceDims = (scale = 1) => ({
  control: Math.round(control("choice").box * scale),
  height: terminal ? TERMINAL_ROW : Math.round(control("choice").box * scale),
  check: Math.round((terminal ? 12 : metrics.icon.sm) * scale),
});

/**
 * The hit slop of a box or ring that stands alone (no label beside it), so a finger gets the
 * theme's hit target without the box looking bigger: none with a pointer or in the terminal. Leave
 * it off a row with its label or a tile: the row is the target, and a slop would reach into the
 * rows next to it, which take presses before it where they overlap.
 */
export const choiceHitSlop = (scale = 1): number | undefined =>
  feedback.touchSlop(choiceDims(scale).control);

/** A layer over the whole of its parent, its content centered: layers that cross over in place. */
const centered = {
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  alignItems: "center",
  justifyContent: "center",
} as const;

/** The stroke of a checkbox's check and dash (about 2 points at the desktop
 * size): the bold pen of every check that marks something done. */
const MARK_WEIGHT = 3.84;

/**
 * What a checkbox's box shows (its `indicator`): citrus with a check or a
 * dash, drawn with the same bold pen. Each part follows the value on a
 * timing of its own (`motion.fast`) and grows in from 75%, so a check
 * turning into a dash crosses over on a fill that stays; at once with
 * reduced motion.
 */
export function CheckboxMark(props: { mark: CheckboxMarkKind; testID?: string } & ChoiceOptions) {
  const look = () => choiceLook();
  const d = () => choiceDims(read(props.scale));
  const innerW = () => d().control - 2 * look().edge.width;
  const innerH = () => d().height - 2 * look().edge.width;
  // Each part stays mounted while it fades out (unmounting it on the value
  // showed only the fade in).
  const check = follow(() => (props.mark === "check" ? 1 : 0));
  const dash = follow(() => (props.mark === "dash" ? 1 : 0));
  /** A mark: centered in the box, growing a little as it fades in. */
  const glyph = (amount: AnimatedValue, icon: IconNode) => (
    <View
      style={{
        ...centered,
        pointerEvents: "none",
        opacity: amount,
        transform: [{ scale: amount.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] }) }],
      }}
    >
      <Icon icon={icon} size={d().check} tint={surface("primary").ink} weight={MARK_WEIGHT} />
    </View>
  );
  // One view as large as the box inside its border holds the layers: the
  // slot's content sits in a holder view sized to it, so layers placed only
  // absolutely made it 0 × 0 and the fill a speck at the box's middle.
  return (
    <View testID={props.testID} style={{ width: innerW(), height: innerH() }}>
      {glyph(check, Check)}
      {glyph(dash, Minus)}
    </View>
  );
}

/**
 * A choice card, whose whole surface is the checkbox or radio: the `Checkbox` and `RadioGroupItem` shells
 * use it when their `variant` is `tile`; `on` is read where the look is applied, so a card follows
 * it. Raised while off, its edge the muted text color under the pointer; edged in the
 * accent over its tint while on, the change faded. It sinks by `press.scale` while
 * pressed, natively (`pressSink`). Cards share a row (`flex: 1`).
 */
export function choiceTileLook(on: Live<boolean>, o?: ChoiceTileOptions): ChoiceTileLook {
  const sink = pressSink();
  const lit = () => !!read(on);
  /** The card's face: the chosen one while `on`, the rejected edge where `invalid`. The chosen face
   * is chosen in JS, so an app's `checked:` / `selected:` class comes after it and wins in that state. */
  const card = (): ViewStyle => {
    const on = lit();
    const glide = motion.indicatorGlide;
    const timed =
      glide.spring && !reduceMotion()
        ? cssMotion(glide.timing, glide.spring)
        : cssMotion(motion.state);
    return {
      flex: 1,
      minWidth: 0,
      padding: 12,
      paddingTop: 14,
      ...rounded(shape.control),
      borderWidth: stroke.control,
      borderColor: read(o?.invalid) ? colors.destructive : on ? colors.primary : colors.border,
      backgroundColor: on ? tints.primary : colors.secondary,
      boxShadow: on ? "none" : surfaceShadow("raised"),
      transitionProperty: reduceMotion()
        ? "none"
        : "transform, border-color, background-color, box-shadow",
      ...timed,
      ...(read(o?.style) ?? {}),
    };
  };
  const ring = (): ViewStyle => choiceInvalidFocus(!!read(o?.invalid), feedback.focusRing());
  const disabled = (): string => lookClasses(disabledStyle(), "disabled").class;
  const hover = (): ViewStyle | undefined =>
    read(o?.disabled) || lit() ? undefined : { borderColor: colors.mutedForeground };
  return {
    get class(): string {
      return [
        lookClasses(card()).class,
        lookClasses(hover(), "hover").class,
        lookClasses(sink.activeStyle, "active").class,
        lookClasses(ring(), "focus-visible").class,
        disabled(),
      ]
        .filter(Boolean)
        .join(" ");
    },
    get style(): ViewStyle | undefined {
      return lookClasses(card()).rest;
    },
    get hoverStyle(): ViewStyle | undefined {
      return lookClasses(hover()).rest;
    },
    get activeStyle(): ViewStyle | undefined {
      return lookClasses(sink.activeStyle).rest;
    },
    get focusVisibleStyle(): ViewStyle | undefined {
      return lookClasses(ring()).rest;
    },
  };
}
