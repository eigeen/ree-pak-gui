/**
 * Hover, press, focus, disabled and passive feedback drawn from the theme's `feedback` values.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */
import type { ViewStyle } from "nsh";
import { reduceMotion } from "nsh";

import type { AnyColorKey } from "../schema";
import { alpha, colors, resolveColor } from "./colors";
import { hitTarget } from "./metrics";
import { motion } from "./motion";
import { activeSpec, cache, terminal } from "./state";
import { compileSurfaceLayer, mergeSurfaceSpec, surface, surfaceShadow } from "./surfaces";

function stateLayerColor(
  kind: "hover" | "pressed",
  ink: AnyColorKey = "foreground",
): string | undefined {
  const fb = activeSpec().feedback;
  const opacity = kind === "hover" ? fb.hover.overlay : fb.press.overlay;
  if (opacity <= 0) return undefined;
  return alpha(resolveColor(ink) ?? colors.foreground, opacity);
}

function stateLayerStyle(kind: "hover" | "pressed", ink: AnyColorKey = "foreground"): ViewStyle {
  const m = cache();
  const key = `${kind}:${ink}`;
  const cached = m.washes.get(key);
  if (cached !== undefined) return cached;
  const wash = stateLayerColor(kind, ink);
  const style: ViewStyle = wash
    ? { backgroundImage: `linear-gradient(180deg, ${wash} 0%, ${wash} 100%)` }
    : {};
  m.washes.set(key, style);
  return style;
}

/**
 * The keyboard halo's alpha: `ring` at 30%, the one value every focus ring and generated ring class
 * shares.
 */
export const HALO_ALPHA = 0.3;

/**
 * The width of the separator inside a `double` focus ring, in points. It is the ring's own
 * construction, not a theme's: a theme that wants another gap draws an `outline` ring instead.
 */
export const RING_SEPARATOR = 1;

/** A focus ring's shape: what `feedback.focus` states, or a control's own (a field's primary outline). */
export interface FocusRingValues {
  /** `halo` a translucent ring, `outline` a solid one, `double` a solid ring with a separator inside. */
  style: "halo" | "outline" | "double";
  /** The ring's thickness, in points. */
  width: number;
  /** How far outside the node the ring sits, in points (negative draws it inside). */
  offset: number;
}

/** Options of `feedback.focusRing`. */
export interface FocusRingOptions {
  /** The ink the ring draws in, resolved (`colors.ring` by default). */
  ink?: string;
  /** Where the ring sits; the theme's offset by default. */
  offset?: number;
  /** Draw the ring inside the node: its offset is its width, negated. */
  inset?: boolean;
  /** Draw another ring than the active `feedback.focus` (a field's primary outline). */
  values?: FocusRingValues;
}

/**
 * Unified interaction feedback domain: hover, press, focus, disabled, passive opacities, and touchSlop.
 */
export const feedback = {
  /** Generic hover fill or Material state-layer wash. */
  hoverStyle(ink: AnyColorKey = "foreground"): ViewStyle {
    const fb = activeSpec().feedback.hover;
    if (fb.overlay > 0) return stateLayerStyle("hover", ink);
    return { backgroundColor: resolveColor(fb.fill) ?? "transparent" };
  },
  /**
   * The generic hover fill as a `hover:` class, for nodes that take only classes: a wash flattened
   * to its color (overlay themes) or the fill itself.
   */
  get hoverClass(): string {
    const fb = activeSpec().feedback.hover;
    const fill = fb.overlay > 0 ? stateLayerColor("hover") : resolveColor(fb.fill);
    return fill ? `hover:bg-[color:${fill.replace(/\s+/g, "_")}]` : "";
  },
  /** Raised control hover surface (`backgroundColor`, `border*`, `boxShadow`). */
  hoverSurface(ink: AnyColorKey = "foreground"): ViewStyle {
    const fb = activeSpec().feedback.hover;
    if (fb.overlay > 0) return stateLayerStyle("hover", ink);
    return compileSurfaceLayer(mergeSurfaceSpec(fb.surface)).style;
  },
  /** A filled control's face opacity under the pointer (`1` keeps it). */
  get hoverFaceOpacity(): number {
    return activeSpec().feedback.hover.faceOpacity;
  },
  /** The wash a bare destructive control takes under the pointer, in `destructive`. */
  get hoverDestructiveTint(): number {
    return activeSpec().feedback.hover.destructiveTint;
  },
  /** How far a control grows under the pointer (`1` keeps it still). */
  get hoverGrow(): number {
    return activeSpec().feedback.hover.grow;
  },
  /** A selected filled control's face opacity. */
  get selectedFaceOpacity(): number {
    return activeSpec().feedback.selected.faceOpacity;
  },
  /** The wash a selected destructive control takes, in `destructive`. */
  get selectedDestructiveTint(): number {
    return activeSpec().feedback.selected.destructiveTint;
  },
  /**
   * Press interaction style (`activeStyle` + `transition`).
   * Unifies press scale/translateY, Material state layer, secondary press surface swap, and primary press.
   */
  press(
    intent: "surface" | "primary" | "ghost" | "outline" | "destructive" = "surface",
    o?: { compact?: boolean; also?: string; ink?: AnyColorKey; outlineBorder?: string },
  ): { readonly activeStyle: ViewStyle; readonly transition: ViewStyle } {
    const p = activeSpec().feedback.press;
    const sink = o?.compact ? p.compactScale : p.scale;
    const transform = (() => {
      if (reduceMotion() || p.scale >= 1) return undefined;
      const list: NonNullable<ViewStyle["transform"]> = [];
      list.push({ scale: sink });
      if (p.translateY !== 0) list.push({ translateY: p.translateY });
      return list;
    })();
    const transitionProp = o?.also ? `${o.also}, transform` : "transform";
    const transition = motion.transition(transitionProp, "state");

    let shade: ViewStyle = {};
    if (p.overlay > 0) {
      shade = stateLayerStyle("pressed", o?.ink ?? "foreground");
    } else if (intent === "primary") {
      const pressedBg = resolveColor(p.primary.background);
      if (pressedBg !== null) {
        shade = {
          ...surface("primary").style,
          opacity: p.primary.opacity,
          backgroundColor: pressedBg,
          backgroundImage: "none",
          borderColor: "transparent",
          boxShadow: surfaceShadow("primary") ?? "none",
        };
      } else {
        shade = { ...surface("primary").style, opacity: p.primary.opacity };
      }
    } else if (intent === "destructive") {
      shade = { backgroundColor: alpha(colors.destructive, p.destructiveTint), boxShadow: "none" };
    } else if (intent === "ghost") {
      shade = {
        backgroundColor: alpha(resolveColor(o?.ink ?? "foreground") ?? colors.foreground, p.tint),
      };
    } else if (intent === "outline") {
      shade = {
        ...compileSurfaceLayer(mergeSurfaceSpec(p.surface)).style,
        ...(o?.outlineBorder ? { borderColor: o.outlineBorder } : {}),
      };
    } else {
      shade = compileSurfaceLayer(mergeSurfaceSpec(p.surface)).style;
    }

    return {
      activeStyle: transform ? { ...shade, transform } : shade,
      transition,
    };
  },
  /** Ink when a primary-filled or surface control is pressed. */
  pressedInk(intent: "primary" | "surface"): string {
    const p = activeSpec().feedback.press;
    if (intent === "primary") {
      return resolveColor(p.primary.foreground) ?? surface("primary").ink;
    }
    return compileSurfaceLayer(mergeSurfaceSpec(p.surface)).ink;
  },
  /**
   * Keyboard focus ring (`halo`, `outline`, or `double`) as a style: the theme's `feedback.focus`,
   * or another ring a control states (`values`: a field's primary outline). The ring draws in `ring`
   * unless the caller names its `ink`, sits at the theme's offset, and shows its full ring inside the
   * node with `inset`.
   */
  focusRing(o?: FocusRingOptions): ViewStyle {
    const stated = activeSpec().feedback.focus;
    const f = o?.values ?? stated;
    const ring = o?.ink ?? colors.ring;
    // Inside the node the ring is its own width away from the edge, negated; otherwise the
    // caller's offset, then the theme's.
    const offset = o?.inset ? -f.width : (o?.offset ?? f.offset);
    const base: ViewStyle = {
      outlineStyle: "solid",
      outlineWidth: f.width,
      outlineColor: f.style === "halo" ? alpha(ring, HALO_ALPHA) : ring,
      outlineOffset: offset,
    };
    if (f.style === "halo") return { borderColor: ring, ...base };
    if (f.style === "double") {
      const inner = resolveColor(stated.innerColor) ?? colors.card;
      return {
        ...base,
        outlineOffset: offset + RING_SEPARATOR,
        boxShadow: `0 0 0 ${RING_SEPARATOR}px ${inner}`,
      };
    }
    return base;
  },
  /** Disabled appearance (`replaceFace`, `contentOpacity`, replacement `style` and `ink`). */
  get disabled() {
    const d = activeSpec().feedback.disabled;
    const resolved = compileSurfaceLayer(mergeSurfaceSpec(d.surface));
    return {
      contentOpacity: d.contentOpacity,
      triggerOpacity: d.triggerOpacity,
      replaceFace: d.replaceFace,
      style: resolved.style,
      ink: resolved.ink,
    };
  },
  /** Passive indicator opacity (e.g. scrollbar thumb). */
  get passive() {
    return activeSpec().feedback.passive;
  },
  /** Touch hit expansion outside small controls on touch screens. */
  touchSlop(side: number): number | undefined {
    const hit = hitTarget();
    if (terminal || side >= hit) return undefined;
    return (hit - side) / 2;
  },
  /** Hover overlay opacity (`> 0` on Material). */
  get hoverOverlay() {
    return activeSpec().feedback.hover.overlay;
  },
  /** Press overlay opacity (`> 0` on Material). */
  get pressOverlay() {
    return activeSpec().feedback.press.overlay;
  },
};

export const press = {
  get scale() {
    return activeSpec().feedback.press.scale;
  },
  /** The scale a compact control sinks to, which a theme that does not press at all leaves still too. */
  get compactScale() {
    return activeSpec().feedback.press.compactScale;
  },
  /** Vertical press travel in points (`0` keeps the control in place). */
  get translateY() {
    return activeSpec().feedback.press.translateY;
  },
  /** Extra scale along a mouse drag at full reach (`0` keeps the shape). */
  get stretch() {
    return activeSpec().feedback.press.stretch;
  },
  /** Highlight a Liquid Glass surface takes while pressed, from 0 to 1 (`0` for none). */
  get light() {
    return activeSpec().feedback.press.light ?? 0;
  },
  /** How far the control may travel toward a mouse pointer, in points (`0` pins it). */
  get follow() {
    return activeSpec().feedback.press.follow;
  },
};
