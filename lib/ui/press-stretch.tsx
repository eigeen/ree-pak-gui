// Press stretch and follow: a control that grows along a mouse drag and leans toward the pointer
// while pressed, read from the theme's `feedback.press.stretch` / `feedback.press.follow`.
import type { AnimatedValue, JSX, MouseEvent, StyleProp, ViewProps, ViewRef, ViewStyle } from "nsh";
import { createAnimatedValue, reduceMotion, View } from "nsh";

import { motion, press, terminal } from "./theme";
import { createMeasure, type Measure } from "./measure";
import { type Live, read } from "./utils";

/**
 * Options of `pressStretch`.
 */
export interface PressStretchOptions {
  /** Use the theme's compact press depth (`press.compactScale`) rather than a button's. */
  readonly compact?: boolean;
  /** The depth this press sinks to, read each time it starts (a pressable's own `scale`). */
  readonly sink?: Live<number | undefined>;
}

/**
 * The mouse channel and the transform of one control's press stretch. Create it in the shell's
 * body, feed `down` / `up` from the base control's press callbacks, spread `pointerProps` on the
 * base control itself, put `surfaceStyle` on the control and `contentStyle` on a `View` around its
 * content (the counter-scale that keeps the label upright). `on` is false where the theme asks for
 * no stretch and follow, or the user asks for less motion; no wrapper or content view is drawn
 * then, so the tree and layout are the plain control's.
 *
 * Only a mouse has a position to follow: a touch, keyboard or screen-reader press has no pointer,
 * and takes the theme's sink (`press.scale` / `press.compactScale`), the same as a theme that sets
 * both values to `0`.
 */
export interface PressStretch {
  /** Whether the theme asks for a stretch and motion is allowed: draw the content counter-scale. */
  readonly on: boolean;
  /** A press went down: measure the control, then grow toward the mouse pointer the press is at. */
  readonly down: () => void;
  /** The press ended (released, moved away or cancelled): spring every value back to rest. */
  readonly up: () => void;
  /** The control's transform: travel toward the pointer and scale along the drag. */
  readonly surfaceStyle: ViewStyle;
  /** The content's counter-scale: the surface stretches, the label keeps its resting size. */
  readonly contentStyle: ViewStyle;
  /** The mouse handlers for the base control: a drag follows the pointer, release springs back. */
  readonly pointerProps: Pick<ViewProps, "onMouseMove" | "onMouseUp">;
  /** The base control's `ref`: its own box, measured once per press. */
  readonly attach: (view: ViewRef | null) => void;
  /**
   * The light a press adds to a material (`feedback.press.light`, `0` at rest): hand it to the
   * material's `SurfaceFrame` as the `pressLight` uniform. Made on first read.
   */
  readonly light: AnimatedValue;
}

/**
 * Whether `feedback.press.stretch` / `follow` own the press transform: the shell's animated
 * transform then carries the sink too, and a look leaves `transform` out of its `activeStyle`.
 * Reduced motion gives the press back to the look: it animates nothing, so its own sink stands.
 */
export function pressStretchOwnsPress(): boolean {
  return !terminal && !reduceMotion() && (press.stretch !== 0 || press.follow !== 0);
}

/** A look's press style with `transform` left out: the animated stretch drives it instead. */
export function withoutPressTransform(style: ViewStyle | undefined): ViewStyle | undefined {
  if (!style || style.transform === undefined) return style;
  const next = { ...style };
  delete next.transform;
  return next;
}

/**
 * The press stretch of one control, from the active theme. With a mouse down, the transform follows
 * `travel = follow × d/(d + h)` toward the pointer and stretches along the drag while narrowing
 * across it, keeping the volume: `scaleX = sink × (1 + sx) / √(1 + sy)` (and `scaleY` the other
 * way round), where `sx/y = stretch × |ux|/|uy| × d/(d + h)`, `d` is the pointer's distance from
 * the control's middle and `h` half its smaller side; `feedback.press.translateY` is added to the vertical travel, so a press
 * without a pointer (a touch, the keys, a screen reader) keeps it too. Release and cancellation
 * spring back over `motion.presets.press`.
 */
export function pressStretch(o?: PressStretchOptions): PressStretch {
  // A theme that asks for no stretch and no follow (and every theme in the terminal) allocates
  // nothing: the values are made on the first press that does ask for one.
  const makeValues = () => ({
    travelX: createAnimatedValue(0),
    travelY: createAnimatedValue(0),
    scaleX: createAnimatedValue(1),
    scaleY: createAnimatedValue(1),
    inverseX: createAnimatedValue(1),
    inverseY: createAnimatedValue(1),
  });
  type Values = ReturnType<typeof makeValues>;
  let values: Values | null = null;
  const ensure = (): Values => (values ??= makeValues());
  let glow: AnimatedValue | null = null;
  const light = (): AnimatedValue => (glow ??= createAnimatedValue(0));

  let view: ViewRef | null = null;
  let pressed = false;
  // A measure is async: a press that ends (or a newer press) makes its answer stale, and a
  // pointer that arrives before the box is known carries no direction yet.
  let measured = false;
  let pointer: { x: number; y: number } | null = null;
  let middle = { x: 0, y: 0 };
  let reach = 0;
  let epoch = 0;
  // The press's box, made on the first press that needs it: a theme with no stretch measures nothing.
  let geometry: Measure | null = null;

  const sink = () => {
    const own = read(o?.sink);
    if (own !== undefined) return own;
    return o?.compact ? press.compactScale : press.scale;
  };

  // The look drops its own press transform here, so the vertical press travel it states is folded
  // into the travel value; `scale` is `1` where the look would not scale, and so would not travel.
  const lift = () => (press.scale !== 1 ? press.translateY : 0);

  const spring = () => motion.pressSpring ?? motion.spring;

  const animateTo = (value: AnimatedValue, target: number) => {
    const physics = reduceMotion() ? undefined : spring();
    if (physics) void value.spring(target, physics);
    else value.set(target);
  };

  /** The sink a press draws: never zero, so its counter-scale is a number. */
  const baseSink = () => Math.max(sink(), 0.01);

  const apply = () => {
    if (!pressed || !measured || !values) return;
    const at = pointer;
    if (!at) return;
    const v = values;
    const dx = at.x - middle.x;
    const dy = at.y - middle.y;
    const d = Math.hypot(dx, dy);
    const share = d === 0 ? 0 : d / (d + Math.max(reach, 1));
    const ux = d === 0 ? 0 : dx / d;
    const uy = d === 0 ? 0 : dy / d;
    const base = baseSink();
    const stretch = press.stretch;
    const follow = press.follow;
    const alongX = 1 + stretch * Math.abs(ux) * share;
    const alongY = 1 + stretch * Math.abs(uy) * share;
    const nextX = (base * alongX) / Math.sqrt(alongY);
    const nextY = (base * alongY) / Math.sqrt(alongX);
    v.travelX.set(ux * follow * share);
    v.travelY.set(uy * follow * share + lift());
    v.scaleX.set(nextX);
    v.scaleY.set(nextY);
    v.inverseX.set(1 / nextX);
    v.inverseY.set(1 / nextY);
  };

  const measure = (then: () => void) => {
    const current = epoch;
    if (!view) return;
    const box = (geometry ??= createMeasure());
    void box.measure(view).then((bounds) => {
      if (current !== epoch || !bounds) return;
      middle = {
        x: (bounds.pagePosition?.x ?? 0) + bounds.width / 2,
        y: (bounds.pagePosition?.y ?? 0) + bounds.height / 2,
      };
      reach = Math.min(bounds.width, bounds.height) / 2;
      measured = true;
      then();
    });
  };

  const at = (x: number, y: number) => {
    pointer = { x, y };
    apply();
  };

  const on = () => !terminal && !reduceMotion() && (press.stretch !== 0 || press.follow !== 0);

  const down = () => {
    if (pressed) return;
    // The light is the material's, not the transform's: a theme with no stretch still lights up.
    const lit = terminal ? 0 : press.light;
    if (lit > 0) animateTo(light(), lit);
    if (!on()) return;
    pressed = true;
    measured = false;
    epoch += 1;
    const v = ensure();
    const base = baseSink();
    // The sink and the lift start now, from rest: a press with no pointer (a touch, the keys, a
    // screen reader) keeps them, and one with a pointer has its stretch added once the box is
    // known.
    v.travelX.set(0);
    v.travelY.set(lift());
    animateTo(v.scaleX, base);
    animateTo(v.scaleY, base);
    animateTo(v.inverseX, 1 / base);
    animateTo(v.inverseY, 1 / base);
    measure(apply);
  };

  const up = () => {
    // A mouse that never pressed must not leave a point for the next press to use.
    pointer = null;
    if (glow) animateTo(glow, 0);
    if (!pressed) return;
    pressed = false;
    measured = false;
    epoch += 1;
    const v = values;
    if (!v) return;
    animateTo(v.travelX, 0);
    animateTo(v.travelY, 0);
    animateTo(v.scaleX, 1);
    animateTo(v.scaleY, 1);
    animateTo(v.inverseX, 1);
    animateTo(v.inverseY, 1);
  };

  return {
    get on() {
      return on();
    },
    down,
    up,
    get surfaceStyle(): ViewStyle {
      const v = values;
      if (!on() || !v) return {};
      return {
        transform: [
          { translateX: v.travelX },
          { translateY: v.travelY },
          { scaleX: v.scaleX },
          { scaleY: v.scaleY },
        ],
        // The animated values own the transform; the rest of a press still eases over
        // `motion.state` as the look states it.
        transitionProperty: "background-color, border-color, box-shadow, opacity",
      };
    },
    get contentStyle(): ViewStyle {
      const v = values;
      if (!on() || !v) return {};
      return { transform: [{ scaleX: v.inverseX }, { scaleY: v.inverseY }] };
    },
    get pointerProps() {
      return {
        onMouseMove: (e: MouseEvent) => {
          if (!on() || e.pressedButton === null) return;
          at(e.pagePosition.x, e.pagePosition.y);
        },
        onMouseUp: up,
      };
    },
    attach(next) {
      view = next;
    },
    get light() {
      return light();
    },
  };
}

/**
 * The control's `ref` and mouse handlers, composed with the ones the caller passed: the stretch
 * measures through the ref, follows the mouse and springs back on release, and never drops a
 * caller's own ref or handlers.
 */
function pressStretchHost(
  stretch: PressStretch,
  props: Pick<ViewProps, "ref" | "onMouseMove" | "onMouseUp">,
): Pick<ViewProps, "ref" | "onMouseMove" | "onMouseUp"> {
  return {
    ref: (view) => {
      stretch.attach(view);
      if (typeof props.ref === "function") props.ref(view);
    },
    onMouseMove: (e: MouseEvent) => {
      stretch.pointerProps.onMouseMove?.(e);
      props.onMouseMove?.(e);
    },
    onMouseUp: (e: MouseEvent) => {
      stretch.pointerProps.onMouseUp?.(e);
      props.onMouseUp?.(e);
    },
  };
}

/** The style layers a stretching control's look gives it. */
export interface PressStretchLook {
  readonly style: ViewStyle;
  readonly hoverStyle?: ViewStyle;
  readonly activeStyle?: ViewStyle;
  readonly focusVisibleStyle?: ViewStyle;
  readonly disabledStyle?: ViewStyle;
  readonly hitSlop?: ViewProps["hitSlop"];
}

/** The props of a stretching control the shell passed in, which its look sits under. */
export type PressStretchControlProps = Pick<
  ViewProps,
  | "ref"
  | "onMouseMove"
  | "onMouseUp"
  | "hitSlop"
  | "style"
  | "hoverStyle"
  | "activeStyle"
  | "focusVisibleStyle"
> & {
  readonly disabled?: boolean;
  readonly disabledStyle?: StyleProp<ViewStyle>;
  readonly onPressDown?: () => void;
  readonly onPressUp?: () => void;
};

/** Options of `pressStretchControl`. */
export interface PressStretchControlOptions {
  /** Whether a press may start the stretch, beyond not being disabled (a pending button's is not). */
  readonly pressable?: () => boolean;
  /** The press went down (`true`) or ended (`false`), for a look that draws a pressed state. */
  readonly pressing?: (on: boolean) => void;
}

/**
 * Everything a stretching control spreads on its base control: the region's own `ref` (which
 * measures the control once per press) and mouse handlers, composed with the caller's, the press
 * callbacks that drive the stretch (and still call the caller's), the look's hit slop, and each
 * style layer as the look's under the caller's, the stretch's transform last.
 */
export function pressStretchControl(
  stretch: PressStretch,
  props: PressStretchControlProps,
  look: PressStretchLook,
  o?: PressStretchControlOptions,
) {
  return {
    ...pressStretchHost(stretch, props),
    onPressDown: () => {
      if (!props.disabled && (o?.pressable?.() ?? true)) {
        o?.pressing?.(true);
        stretch.down();
      }
      props.onPressDown?.();
    },
    onPressUp: () => {
      o?.pressing?.(false);
      stretch.up();
      props.onPressUp?.();
    },
    get hitSlop() {
      return props.hitSlop ?? look.hitSlop;
    },
    get style() {
      return [look.style, props.style ?? null, stretch.surfaceStyle];
    },
    get hoverStyle() {
      return [look.hoverStyle ?? null, props.hoverStyle ?? null];
    },
    get activeStyle() {
      return [look.activeStyle ?? null, props.activeStyle ?? null];
    },
    get focusVisibleStyle() {
      return [look.focusVisibleStyle ?? null, props.focusVisibleStyle ?? null];
    },
    get disabledStyle() {
      return [look.disabledStyle ?? null, props.disabledStyle ?? null];
    },
  };
}

/** The keys of a region's style that lay out its children, not the region itself. */
const CONTENT_LAYOUT = [
  "flexDirection",
  "flexWrap",
  "alignItems",
  "justifyContent",
  "alignContent",
  "gap",
  "rowGap",
  "columnGap",
] as const;

/**
 * The layout of the counter-scale wrapper: it fills the host's content box and lays the children
 * out as the host's own style does (the last layer that says a key wins), so a row stays a row, a
 * `flex: 1` child still takes the rest and `justifyContent` still applies with the stretch on.
 *
 * It grows along the host's main axis only where there is room to fill: a row, or a column with a
 * height of its own (`height`, `minHeight`, a `flex` share). A column that takes its height
 * from its content has nothing to fill, and there a growing child makes `nsh/base`'s `Button`
 * grow across its own parent's row: a bare `Pressable` beside a `flex: 1` field took half the
 * row.
 */
function hostLayout(
  style: StyleProp<ViewStyle>,
  base: ViewStyle | undefined,
  hostClass: string | undefined,
): ViewStyle {
  const layout: Record<string, unknown> = { alignSelf: "stretch" };
  let direction = base?.flexDirection;
  let sized = false;
  const visit = (part: StyleProp<ViewStyle>) => {
    if (Array.isArray(part)) for (const item of part) visit(item as StyleProp<ViewStyle>);
    else if (part && typeof part === "object") {
      const s = part as ViewStyle;
      for (const key of CONTENT_LAYOUT) if (key in s) layout[key] = s[key];
      if (s.flexDirection) direction = s.flexDirection;
      for (const key of MAIN_SIZE) if (s[key] != null) sized = true;
    }
  };
  visit(style);
  for (const name of hostClass?.split(/\s+/) ?? []) {
    const flow = /^flex-(row|col)/.exec(name);
    if (flow) direction = flow[1] === "row" ? "row" : "column";
    if (MAIN_SIZE_CLASS.test(name)) sized = true;
  }
  if (direction === "row" || direction === "row-reverse" || sized) layout.flexGrow = 1;
  return layout as ViewStyle;
}

/** The keys that give a column host a height of its own for the wrapper to fill. */
const MAIN_SIZE = ["height", "minHeight", "flex", "flexGrow", "flexBasis"] as const;

/** The same as classes. */
const MAIN_SIZE_CLASS = /^(h-|min-h-|size-|flex-1$|flex-auto$|grow|basis-)/;

/** The classes of a host's `class` that lay out its children: the same keys as `CONTENT_LAYOUT`. */
const CONTENT_LAYOUT_CLASS =
  /^(flex-(row|col)(-reverse)?|flex-(wrap|nowrap|wrap-reverse)|items-|justify-|content-|gap-)/;

function hostLayoutClass(value: string | undefined): string | undefined {
  const layout = value?.split(/\s+/).filter((name) => CONTENT_LAYOUT_CLASS.test(name));
  return layout?.length ? layout.join(" ") : undefined;
}

/**
 * A control's content, counter-scaled while the surface stretches so the label keeps its resting
 * size. The wrapper stays while the stretch is off (a theme with none, reduced motion), so a theme
 * switch or a motion setting that turns the stretch on or off never moves the content to a new
 * parent: a moved icon's canvas kept drawing at its old place, off the button's middle. Only the
 * terminal, which never stretches, draws the content bare. The wrapper is transparent to
 * layout: it fills the host's content box and carries the host's own layout (`host`, the style
 * layers the host draws, and `hostClass`), so the children sit where they would with the stretch
 * off. `layout` is the row (or column) the label is laid out in where the host says nothing.
 */
export function PressStretchContent(props: {
  /** The stretch to counter-scale for. */
  stretch: PressStretch;
  /** The content's own layout where the host says nothing: direction, alignment and gap. */
  layout?: ViewStyle;
  /** The same layout as classes (`flex-row`, `items-center`, `gap-2`…). */
  layoutClass?: string;
  /** The style layers the host draws (the look's, then the caller's): its layout keys carry over. */
  host?: StyleProp<ViewStyle>;
  /** The host's `class`: its layout classes carry over. */
  hostClass?: string;
  children?: JSX.Element;
}) {
  // Read once: the same nodes are drawn inside the counter-scale or bare.
  const content = props.children;
  const classes = () =>
    [props.layoutClass, hostLayoutClass(props.hostClass)].filter(Boolean).join(" ") || undefined;
  return (
    <If when={!terminal} else={content}>
      <View
        class={classes()}
        style={[
          props.layout ?? null,
          hostLayout(props.host, props.layout, props.hostClass),
          props.stretch.contentStyle,
        ]}
      >
        {content}
      </View>
    </If>
  );
}
