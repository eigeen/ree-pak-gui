// What a section's surface looks like: the flat section finish, a themed surface and the one
// renderer of its shader, the backdrop blur band, and the inset track a toolbar sits in.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, StyleProp, ViewProps, ViewStyle } from "nsh";
import {
  cleanup,
  computed,
  context,
  effect,
  reduceMotion,
  Shader,
  ShaderEffect,
  shadersAvailable,
  signal,
  split,
  untracked,
  View,
} from "nsh";

import {
  CAPSULE_CORNER,
  CAPSULE_RADIUS,
  colors,
  control,
  frameUniforms,
  isMaterialSurface,
  nestedSurface,
  resolveFrameCorners,
  rounded,
  shape,
  stroke,
  surface,
  surfaceBorderWidth,
  terminal,
  TERMINAL_COLUMN,
  TERMINAL_GAP,
  TERMINAL_ROW,
  type DecorativeMaterialId,
  type DynamicSurfaceUniforms,
  type ResolvedSurface,
  type SurfaceRole,
} from "./theme";

/** A lens key light: x, y in the frame's points, how lit, and a spare lane. */
type Vec4 = readonly [number, number, number, number];
import { density } from "./sizes";

/** Options of `sectionSurface`. */
export interface SectionSurfaceOptions {
  /** Padded as a `Card`'s content (`density.pad`: 14 with a pointer, 16 on
   * a touch screen): rows (`listRow`) need it, their hover fill reaching
   * into it. Space other content with a `gap` (`density.gap`). */
  padded?: boolean;
}

/**
 * The flat surface a section's content sits on (a card's): the
 * card finish, one hairline edge, the container corners (`shape.container`). In the terminal a border whose
 * row and column on each side the padding fills out, so the content starts
 * one Cell inside it. Spread it into a view's `style`, then add the layout
 * (`overflow: "hidden"` for content that reaches its edges).
 */
export function sectionSurface(o?: SectionSurfaceOptions): ViewStyle {
  if (terminal) {
    return {
      borderWidth: stroke.hairline,
      borderColor: colors.border,
      paddingVertical: TERMINAL_ROW - 1,
      paddingHorizontal: 2 * TERMINAL_COLUMN - 1,
    };
  }
  const card = surface("card");
  return {
    backgroundColor: card.style.backgroundColor,
    ...rounded(shape.container),
    borderWidth: surfaceBorderWidth(card.style.borderColor as string | undefined),
    borderColor: card.style.borderColor,
    boxShadow: card.style.boxShadow,
    ...(o?.padded ? { padding: density.pad } : {}),
  };
}

/** The Tailwind radius steps a bare `rounded-*` names, in points. */
const RADIUS_STEP: Record<string, number> = {
  none: 0,
  xs: 2,
  sm: 4,
  md: 6,
  lg: 8,
  xl: 12,
  "2xl": 16,
  "3xl": 24,
};

/** NSH's rem, in points: `rounded-[0.5rem]` is 8. */
const REM_POINTS = 16;

/**
 * The corners a `rounded-*` side prefix names, in `resolveFrameCorners` order. The logical sides
 * (`s`, `e`, `ss`, `se`, `ee`, `es`) are read as left to right does, as the shader reads physical
 * corners only: start is the left, end the right.
 */
const RADIUS_SIDES: Record<string, readonly number[]> = {
  t: [0, 1],
  r: [1, 2],
  b: [2, 3],
  l: [0, 3],
  tl: [0],
  tr: [1],
  br: [2],
  bl: [3],
  s: [0, 3],
  e: [1, 2],
  ss: [0],
  se: [1],
  ee: [2],
  es: [3],
};

/** The radius a `rounded-*` value names, or `undefined` for one this library does not read. */
function classRadius(value: string): number | undefined {
  if (value === "full") return CAPSULE_RADIUS;
  if (value === "(--radius)" || value === "(--radius-md)") return shape.control;
  if (value === "(--radius-lg)") return shape.container;
  if (value === "(--radius-xl)") return shape.modal;
  if (value.startsWith("[") && value.endsWith("]")) {
    const raw = value.slice(1, -1);
    const rem = raw.endsWith("rem");
    const points = Number(raw.replace(/(?:px|rem)$/, "")) * (rem ? REM_POINTS : 1);
    return raw !== "" && Number.isFinite(points) ? points : undefined;
  }
  return RADIUS_STEP[value];
}

/**
 * The corner radii a frame's Tailwind `class` and `classList` draw, as the style a shader reads
 * (`resolveFrameCorners`, which `frameUniforms` runs). A later class wins and a variant
 * (`hover:rounded-*`) states no resting corner. `style` still wins over these: a frame lays this
 * before its own style.
 */
export function classCornerStyle(
  className?: string | null,
  classList?: Record<string, boolean | null | undefined>,
): ViewStyle | undefined {
  const corners: (number | undefined)[] = [undefined, undefined, undefined, undefined];
  let stated = false;
  const read = (name: string) => {
    // A variant states the corner only in that state; a bare `rounded` is the theme's base step.
    if (name.includes(":")) return;
    if (name === "rounded") {
      // Tailwind's bare step is the theme's `--radius`, which this library states as the control tier.
      for (let i = 0; i < corners.length; i++) corners[i] = shape.control;
      stated = true;
      return;
    }
    const match = /^rounded(?:-(tl|tr|br|bl|ss|se|ee|es|t|r|b|l|s|e))?-(.+)$/.exec(name);
    if (!match) return;
    const radius = classRadius(match[2]!);
    if (radius === undefined) return;
    const sides = match[1] ? RADIUS_SIDES[match[1]] : [0, 1, 2, 3];
    if (!sides) return;
    for (const side of sides) corners[side] = radius;
    stated = true;
  };
  for (const name of className?.split(/\s+/) ?? []) if (name) read(name);
  for (const [name, on] of Object.entries(classList ?? {})) if (on) read(name);
  if (!stated) return undefined;
  const style: ViewStyle = {};
  if (corners[0] !== undefined) style.borderTopLeftRadius = corners[0];
  if (corners[1] !== undefined) style.borderTopRightRadius = corners[1];
  if (corners[2] !== undefined) style.borderBottomRightRadius = corners[2];
  if (corners[3] !== undefined) style.borderBottomLeftRadius = corners[3];
  return style;
}

/**
 * The layer a surface's exact backdrop blur is drawn on (`ResolvedSurface.backdrop`), or `null`
 * when it has none. The blur and its mask live apart from the surface's own view because a mask
 * clips everything that view draws, its outer shadow too. The layer takes the corners `corner`
 * draws (the same read `frameUniforms` makes, a capsule as `CAPSULE_RADIUS`), so the blur is
 * clipped to the shape of the frame.
 */
export function backdropLayerStyle(
  look: ResolvedSurface | null | undefined,
  corner: StyleProp<ViewStyle>,
): ViewStyle | null {
  if (!look?.backdrop || terminal) return null;
  const [topLeft, topRight, bottomRight, bottomLeft] = resolveFrameCorners(corner).map((radius) =>
    radius === CAPSULE_CORNER ? CAPSULE_RADIUS : radius,
  );
  return {
    // physical: the corners are read in `resolveFrameCorners` order (top-left first), as the shader reads them.
    ...look.backdrop,
    borderTopLeftRadius: topLeft,
    borderTopRightRadius: topRight,
    borderBottomRightRadius: bottomRight,
    borderBottomLeftRadius: bottomLeft,
  };
}

/**
 * Whether the frame being made sits inside a material frame (`SurfaceFrame` or `MaterialLayer`).
 * The value is a reader, so a frame that only learns it is nested reads it when it draws.
 */
const MaterialContext = context<() => boolean>(() => false);

/**
 * How many lenses draw their optics shader at once (issue #839). Every lens costs a backdrop
 * picture and a pass of its own; the fifth on one page is past the point where the eye reads them,
 * so it draws its tint instead — the same degrade as a lens inside a lens (`nestedSurface`). A
 * window's app runs in its own realm, so this registry is that window's count.
 */
export const LENS_BUDGET = 4;

/** How lit the rim is under a hovering pointer, and under a press (0..1). */
const LENS_LIGHT = { hover: 0.55, press: 1 } as const;

// The lenses holding a slot, in mount order. Bumped when one leaves, so the lenses that want one
// look again: the first waiting lens takes the freed slot.
let lensClaims: symbol[] = [];
const lensEpoch = signal(0);

/**
 * A slot in the lens budget for one frame, as a reader: `true` while this frame draws its optics,
 * `false` while `LENS_BUDGET` other lenses do (it draws its tint), and `true` again once one of
 * them unmounts. `wants` says whether the frame has a lens at all; a frame that wants none holds
 * no slot. The reader is reactive: the frame redraws when its answer changes.
 */
export function useLensSlot(wants: () => boolean): () => boolean {
  const id = Symbol("lens");
  const held = (): boolean => lensClaims.includes(id);
  const take = (): void => {
    if (!held() && lensClaims.length < LENS_BUDGET) lensClaims = [...lensClaims, id];
  };
  if (untracked(wants)) take();
  cleanup(() => {
    if (!held()) return;
    lensClaims = lensClaims.filter((claim) => claim !== id);
    lensEpoch.update((epoch) => epoch + 1);
  });
  effect(() => {
    if (!wants()) return;
    lensEpoch();
    untracked(take);
  });
  return () => {
    lensEpoch();
    return untracked(() => wants() && held());
  };
}

/** The look a frame actually draws. A material's blur and optics are drawn once: a frame inside
 * another material keeps its fill, gradient, edge, corner and shadow and drops its blur, its
 * `backdropFilter`, its effect and its platform material (`nestedSurface`), so glass inside glass
 * is a tint, not a second sheet. The floating layers (`overlay`, `modal`, `hint`) start a layer of
 * their own wherever they open, so a menu or a dialog inside a material keeps its material.
 */
export function drawnSurface(look: ResolvedSurface): ResolvedSurface {
  return nestedSurface(look, MaterialContext()());
}

/** The style a host paints for `look`: its own, or the tint `drawnSurface` leaves of it. */
export function hostSurfaceStyle(look: ResolvedSurface): ViewStyle {
  return drawnSurface(look).style;
}

/** Props of `SurfaceFrame`: every view prop, plus the surface to paint. */
export interface SurfaceFrameProps extends Omit<ViewProps, "children"> {
  /** The resolved surface to paint (`surface(role)`). */
  readonly look: ResolvedSurface;
  /**
   * Whether the host paints no fill of its own (a `Slider`'s thumb, whose glass is the thumb itself):
   * the frame then paints the look's fill wherever it draws no optics — inside another material, or
   * past the lens budget (`LENS_BUDGET`).
   */
  readonly bare?: boolean;
  /** Uniforms laid over the effect's own, such as an animated `pressLight` or `clearMix`. */
  readonly uniforms?: DynamicSurfaceUniforms;
  /** Content drawn in the surface. Read once. */
  readonly children?: JSX.Element;
}

/**
 * The one renderer of a resolved surface's GPU effect. An effect that reads its children draws
 * them through `ShaderEffect`; one that reads what is behind the view, or neither, draws as a layer
 * under them. An effect that reads the frame's corner (`liquid-glass`) gets the radii the frame's
 * `style` draws, so its rim follows the drawn corner. Without an effect, in the terminal or
 * wherever shaders are unavailable, the same props paint a plain `View`. Every other view prop
 * lands on the outer node.
 *
 * A material with an exact blur keeps its fill, edge and outer shadow on the frame and draws its
 * blur on `look.backdrop`, a layer of its own (`backdropLayerStyle`): the first child, under the
 * effect and the content, so the mask that makes the blur exact does not clip the shadow. In the
 * `sample: "content"` branch the layer is the first child of the `ShaderEffect` as well, so the
 * children keep one parent; the effect then samples the content together with the blur layer.
 *
 * The outer node and the children's parent stay put when the theme or GPU changes: only the
 * effect layer and the backdrop layer, reactive children like the effect's, are redrawn. Whether
 * the children draw through the effect is chosen when the frame is made.
 */
export function SurfaceFrame(props: SurfaceFrameProps) {
  const [, rest] = split(props, ["look", "bare", "uniforms", "children"]);
  // Read once in the body (`check:ui`).
  const kids = props.children;
  // Whether the frame around this one is a material; read before this frame provides its own.
  const parent = MaterialContext();
  // Whether this frame draws the lens it was given: a lens beyond `LENS_BUDGET` waits for a slot.
  const slot = useLensSlot(() => props.look.effect?.sample === "backdrop");
  // The lens's key light (`uniforms.light`): where the pointer is, how lit, and two spare lanes.
  const keyLight = signal<Vec4>([0, 0, 0, 0]);
  // The frame inside another material draws its tint only, never a second blur or effect; a lens
  // past the budget (`LENS_BUDGET`) draws that same tint.
  const look = () => nestedSurface(props.look, parent() || !slot());
  // What this frame passes on: its own material stays a material for its children even when it
  // draws as a tint, and a frame with none passes its parent's answer through.
  const ownsMaterial = untracked(() => isMaterialSurface(props.look));
  const inside = () => ownsMaterial || parent();
  const optics = () => {
    const e = look().effect;
    return e && shadersAvailable() && !terminal ? e : null;
  };
  // The shader reads the corner the frame draws; a class states its corner too, and `style` wins.
  // A pointer on this frame's own view sets the key light; a host that lays the frame under its own
  // view (`MaterialLayer`) keeps the light it passes, as this one never hears the pointer.
  const uniforms = (e: NonNullable<ResolvedSurface["effect"]>) =>
    frameUniforms(
      e,
      [classCornerStyle(props.class, props.classList) ?? null, props.style ?? null],
      "light" in e.uniforms && keyLight()[2] > 0
        ? { ...props.uniforms, light: keyLight() }
        : props.uniforms,
    );
  // A pointer on the face turns the lens's key light (`uniforms.light`): where it is, in the frame's
  // points, and how lit. A pointer leaving, a release, reduced motion, or a surface without optics
  // leaves the theme's studio light standing.
  const aim = (position: { readonly x: number; readonly y: number } | null, intensity: number) => {
    const e = optics();
    if (!e || !("light" in e.uniforms)) return;
    keyLight.set(
      position === null || reduceMotion() ? [0, 0, 0, 0] : [position.x, position.y, intensity, 0],
    );
  };
  // Only a look whose optics reads `uniforms.light` wears pointer handlers: a card, an inset, any
  // `ThemedSurface` without optics gets none, because a press handler of its own changes how a press
  // reaches what holds it. Decided from the look the frame was given (`props.look`, not `look()` — a
  // lens demoted later by nesting or `LENS_BUDGET` still owns the same press) and kept for its life:
  // these are element props, and adding or removing them after mount would change hit-testing. The
  // quiet bag is `{}`, not `undefined`: the props merge reads `Object.keys` of what is spread.
  const hearsPointer = (): boolean => {
    const e = props.look.effect;
    return e ? "light" in e.uniforms : false;
  };
  const lit: Pick<
    ViewProps,
    "onMouseEnter" | "onMouseMove" | "onMouseLeave" | "onPressDown" | "onPressUp"
  > = untracked(hearsPointer)
    ? {
        onMouseEnter: (e) => {
          rest.onMouseEnter?.(e);
          aim(e.position, LENS_LIGHT.hover);
        },
        onMouseMove: (e) => {
          rest.onMouseMove?.(e);
          aim(e.position, LENS_LIGHT.hover);
        },
        onMouseLeave: (e) => {
          rest.onMouseLeave?.(e);
          aim(null, 0);
        },
        onPressDown: (e) => {
          rest.onPressDown?.(e);
          aim(e.position, LENS_LIGHT.press);
        },
        onPressUp: (e) => {
          rest.onPressUp?.(e);
          // The release leaves the light where the pointer still is, not the studio's.
          aim(e.position, LENS_LIGHT.hover);
        },
      }
    : {};
  // The exact blur, under everything else the frame draws.
  const backdropLayer = () => {
    const style = backdropLayerStyle(look(), [
      classCornerStyle(props.class, props.classList) ?? null,
      props.style ?? null,
    ]);
    return style ? <View style={style} /> : null;
  };
  const content = <MaterialContext.Provider value={inside}>{kids}</MaterialContext.Provider>;
  // A bare host paints no fill of its own: where this frame draws no optics of the lens it was given
  // (inside another material, or past the budget), it paints that fill here instead.
  const tint = () => {
    if (props.bare !== true || props.look.effect === null || look().effect !== null) return null;
    const fill = look().style;
    const [topLeft, topRight, bottomRight, bottomLeft] = resolveFrameCorners([
      classCornerStyle(props.class, props.classList) ?? null,
      props.style ?? null,
    ]).map((radius) => (radius === CAPSULE_CORNER ? CAPSULE_RADIUS : radius));
    return (
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          pointerEvents: "none",
          backgroundColor: fill.backgroundColor,
          backgroundImage: fill.backgroundImage,
          // physical: the corners are read in `resolveFrameCorners` order (top-left first), as the shader reads them.
          borderTopLeftRadius: topLeft,
          borderTopRightRadius: topRight,
          borderBottomRightRadius: bottomRight,
          borderBottomLeftRadius: bottomLeft,
        }}
      />
    );
  };
  const initial = untracked(optics);
  if (initial?.sample === "content") {
    // Drawn through the effect for the frame's life: the children keep this parent.
    return (
      <ShaderEffect
        source={(optics() ?? initial).source}
        uniforms={uniforms(optics() ?? initial)}
        maxSampleOffset={(optics() ?? initial).maxSampleOffset}
        ios={look().platformProps.ios}
        macos={look().platformProps.macos}
        windows={look().platformProps.windows}
        android={look().platformProps.android}
        {...rest}
        {...lit}
      >
        {backdropLayer}
        {content}
      </ShaderEffect>
    );
  }
  return (
    <View
      ios={look().platformProps.ios}
      macos={look().platformProps.macos}
      windows={look().platformProps.windows}
      android={look().platformProps.android}
      {...rest}
      {...lit}
    >
      {backdropLayer}
      {tint}
      {() => {
        const e = optics();
        if (!e) return null;
        const fill: ViewStyle = {
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          pointerEvents: "none",
        };
        return e.sample === "backdrop" ? (
          <ShaderEffect
            source={e.source}
            uniforms={uniforms(e)}
            maxSampleOffset={e.maxSampleOffset}
            style={fill}
          />
        ) : (
          <Shader source={e.source} uniforms={uniforms(e)} style={fill} />
        );
      }}
      {content}
    </View>
  );
}

/** Props of `MaterialLayer`. */
export interface MaterialLayerProps {
  /** The surface whose effect is drawn, or a reactive reader; `null` or no effect draws nothing. */
  readonly look: ResolvedSurface | null | undefined | (() => ResolvedSurface | null | undefined);
  /** The host's style (or reader), of which the layer takes the corners. */
  readonly corner: ViewStyle | (() => ViewStyle);
  /** Whether the host paints no fill of its own: the layer paints the tint it draws no optics over. */
  readonly bare?: boolean;
  /** Animated uniforms; only those the effect declares are passed on. */
  readonly uniforms?: DynamicSurfaceUniforms;
}

/**
 * A surface's GPU effect and exact backdrop blur as a layer filling a host that keeps its own native
 * frame (a button, a sheet's panel): put it first among the host's children. The host's style
 * carries the fill, edge and shadow only; the blur is drawn here (`ResolvedSurface.backdrop`), so
 * its mask cannot clip the host's shadow. It takes no presses and is no node at all without an
 * effect or a backdrop layer, in the terminal or wherever shaders are unavailable. Lying under the
 * host's view, it never hears the pointer: a host whose material should take the key light
 * (`uniforms.light`) passes it in `uniforms` from its own pointer events.
 */
export function MaterialLayer(props: MaterialLayerProps) {
  return (
    <>
      {() => {
        const found = typeof props.look === "function" ? props.look() : props.look;
        if (!found) return null;
        const look = drawnSurface(found);
        const optics = look.effect && shadersAvailable() ? look.effect : null;
        // The frame draws the backdrop layer too, so a surface with only a blur still gets one.
        if ((!optics && !look.backdrop) || terminal) return null;
        const corner = typeof props.corner === "function" ? props.corner() : props.corner;
        const corners = Object.fromEntries(
          Object.entries(corner).filter(([key]) => /Radius$|^cornerCurve$/.test(key)),
        ) as ViewStyle;
        const declared = Object.fromEntries(
          Object.entries(props.uniforms ?? {}).filter(([key]) => key in (optics?.uniforms ?? {})),
        ) as DynamicSurfaceUniforms;
        return (
          <SurfaceFrame
            look={look}
            bare={props.bare}
            uniforms={declared}
            style={[
              {
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                pointerEvents: "none",
              },
              corners,
            ]}
          />
        );
      }}
    </>
  );
}

/** Props of `BackdropLayer`. */
export interface BackdropLayerProps {
  /** The surface whose exact blur is drawn, or a reactive reader; `null` or no blur draws nothing. */
  readonly look: ResolvedSurface | null | undefined | (() => ResolvedSurface | null | undefined);
  /** The host's style (or reader), of which the layer takes the corners. */
  readonly corner: ViewStyle | (() => ViewStyle);
}

/**
 * Only the exact blur of a surface (`ResolvedSurface.backdrop`) as a layer filling a host that
 * draws its own fill and shadow: put it first among the host's children. `MaterialLayer` draws it
 * with the effect; this is for a host that wants the blur and nothing else.
 */
export function BackdropLayer(props: BackdropLayerProps) {
  return (
    <>
      {() => {
        const look = typeof props.look === "function" ? props.look() : props.look;
        const corner = typeof props.corner === "function" ? props.corner() : props.corner;
        const style = look ? backdropLayerStyle(drawnSurface(look), corner) : null;
        return style ? <View style={style} /> : null;
      }}
    </>
  );
}

/**
 * The blur of a surface as a plain `backdropFilter` on a host's own style, for a host that cannot
 * hold a layer (a base popup or an indicator whose children are not its own). It is the system's
 * blur of that radius rather than the exact one, and with no mask nothing clips the host's shadow.
 * Empty for a surface with no exact blur, whose `style` already carries its filter.
 */
export function hostBackdrop(look: ResolvedSurface | null | undefined): ViewStyle {
  const backdropFilter = look ? drawnSurface(look).backdrop?.backdropFilter : undefined;
  return backdropFilter === undefined ? {} : { backdropFilter };
}

/**
 * The material a quiet button or toggle wears: the theme's face of its `secondary` or `outline`
 * variant, or of its selected state. `null` for the filled and destructive variants, a bare one at
 * rest, a disabled one, and a face with no surface of its own.
 */
export function buttonMaterial(
  variant: string,
  selected: boolean,
  disabled: boolean,
): ResolvedSurface | null {
  if (disabled || variant === "default" || variant === "destructive") return null;
  const button = control("button");
  if (selected) return button.pressed.face?.surface ?? null;
  if (variant === "outline") return button.outline.resolvedFace?.surface ?? null;
  if (variant === "secondary") return button.secondary.face?.surface ?? null;
  return null;
}

/** Props of `ThemedSurface`. */
export interface ThemedSurfaceProps {
  /** Semantic surface the view paints (`surface(role)`). */
  readonly role: SurfaceRole;
  /**
   * A decorative material laid over the role (`"frosted"`, `"smoked"`, `"chrome-metal"`, ...): its
   * fill, edge, sheen and blur replace the role's material; the role keeps its corner, shadow and
   * elevation. A fixed-ink preset's text colour is `surface(role, { material }).ink`. Library components use roles only; this is for an app's own surfaces.
   */
  readonly material?: DecorativeMaterialId;
  /** Extra classes on the view. */
  readonly class?: string;
  /** Tailwind classes toggled on the view. */
  readonly classList?: Record<string, boolean | null | undefined>;
  /** Style laid over the surface's own style. */
  readonly style?: StyleProp<ViewStyle>;
  /** The view's test id. */
  readonly testID?: string;
  /** Content drawn in the surface. Read once and passed to whichever view paints it. */
  readonly children?: JSX.Element;
}

/**
 * A view painted with one semantic surface (`SurfaceFrame`). When that surface asks for a GPU
 * effect and this device can draw shaders, the effect samples what its `sample` says; otherwise
 * the same props paint a plain view, including in the terminal and wherever shaders are
 * unavailable.
 */
export function ThemedSurface(props: ThemedSurfaceProps) {
  // Read once in the body (`check:ui`); the frame follows `surface(role)` across theme switches. The
  // computed reads it once for the frame's look and its style both.
  const kids = props.children;
  const look = computed(() => surface(props.role, { material: props.material }));
  return (
    <SurfaceFrame
      look={look()}
      testID={props.testID}
      class={props.class}
      classList={props.classList}
      style={[look().style, props.style ?? null]}
    >
      {kids}
    </SurfaceFrame>
  );
}

/** Options of `ProgressiveBlur`. */
export interface ProgressiveBlurOptions {
  /** Which edge stays sharp. Default `top`. */
  readonly edge?: "top" | "bottom";
  /** Backdrop blur radius in points. Default 20. */
  readonly blur?: number;
  /** Where the mask reaches transparent, as a fraction of the bar. Default 0.68. */
  readonly fadeStop?: number;
}

/**
 * A backdrop blur that fades off one edge: NSH `backdropFilter: blur()` masked by a linear
 * gradient. The mask is opaque at the edge and clear by `fadeStop`, so content under the far
 * side stays sharp. Colors in the gradient are mask coverage, not paint.
 *
 * Private: the band below is the one caller; a section that wants the blur alone gets a
 * `ProgressiveBlur`.
 */
function progressiveBlurStyle(options?: ProgressiveBlurOptions): ViewStyle {
  const edge = options?.edge ?? "top";
  const blur = options?.blur ?? 20;
  const fadeStop = Math.round((options?.fadeStop ?? 0.68) * 100);
  // color: mask coverage (opaque at the edge), not a paint
  const mask = `linear-gradient(${edge === "bottom" ? "to top" : "to bottom"}, black 0%, transparent ${fadeStop}%)`;
  return {
    backdropFilter: `blur(${blur}px)`,
    maskImage: mask,
  };
}

/** Props of `ProgressiveBlur`. */
export interface ProgressiveBlurProps extends ProgressiveBlurOptions {
  readonly class?: string;
  readonly style?: StyleProp<ViewStyle>;
  /** The band's test id. */
  readonly testID?: string;
}

/**
 * A non-interactive band of `progressiveBlurStyle` along the top (or bottom) of the nearest
 * positioned ancestor. The terminal draws nothing: a blur there has no backdrop to sample.
 * `style` covers the default band (64 points, pinned to `start` and `end`).
 */
export function ProgressiveBlur(props: ProgressiveBlurProps) {
  if (terminal) return null;
  return (
    <View
      class={props.class}
      testID={props.testID}
      style={[
        {
          pointerEvents: "none",
          position: "absolute",
          start: 0,
          end: 0,
          height: 64,
          ...(props.edge === "bottom" ? { bottom: 0 } : { top: 0 }),
          ...progressiveBlurStyle({ edge: props.edge, blur: props.blur, fadeStop: props.fadeStop }),
        },
        props.style ?? null,
      ]}
    />
  );
}

/** Options of `toolbarTrack`. */
export interface ToolbarTrackOptions {
  /** A column of tools (a `Toolbar`'s `axis="vertical"`). */
  vertical?: boolean;
}

/**
 * The inset track a toolbar or a `ToggleGroup` sits in: its tools in a row
 * (a column when `vertical`) 2 points apart, 3 points inside its edge, on
 * the inset with a hairline edge. A terminal sets each tool as its label
 * two columns apart and wraps a row too narrow for them.
 */
export function toolbarTrack(o?: ToolbarTrackOptions): ViewStyle {
  return {
    flexDirection: o?.vertical ? "column" : "row",
    alignItems: o?.vertical && terminal ? "flex-start" : "center",
    gap: terminal ? TERMINAL_GAP : 2,
    flexWrap: terminal && !o?.vertical ? "wrap" : undefined,
    padding: 3,
    ...rounded(control("toolbar").track.corner),
    ...control("toolbar").track.style,
  };
}
