/**
 * Elevation, the semantic surface layers, the edge shadows they draw, and resolved faces.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */
import type { BackdropMaterial, MacOsBackdrop, ViewStyle, WindowsBackdropMaterial } from "nsh";
import { platform, reduceMotion, shadersAvailable } from "nsh";

import {
  parseCssColorToRgba,
  resolveGrainEffect,
  resolveMaterialEffect,
  resolveSurfaceEffect,
  type ResolvedSurfaceEffect,
} from "../effects";
import { resolveMaterial, textureChannels, type ResolvedMaterial } from "../materials";
import type {
  AnyColorKey,
  ColorExpr,
  ElevationScale,
  FaceExpr,
  GradientSpec,
  MaterialBackdrop,
  MaterialPresetId,
  SheenSpec,
  Mode,
  ModeOrFlat,
  ShadowExpr,
  ShadowPart,
  SurfaceLayer,
  SurfaceRole,
  SurfaceSpec,
} from "../schema";
import { colors, resolveColor, resolveTokenAliases } from "./colors";
import { snapStroke, stroke } from "./metrics";
import { activeSpec, backdropAvailable, cache, isDark, readMode, terminal } from "./state";

/** Default edge width in points for the track/thumb edge shadow helpers: one point, on whole device pixels. */
export const EDGE_WIDTH = 1;

export type ElevationLevel = "sm" | "md" | "lg" | "xl";

/** Active appearance shadow scale. */
function elevationScale(): ElevationScale {
  const m = cache();
  if (m.scale === undefined) {
    const scale = activeSpec().elevation;
    m.scale = isDark() ? scale.dark : scale.light;
  }
  return m.scale;
}

/** Single shadow step (`sm | md | lg | xl`), or `"none"`. */
export function elevation(level: ElevationLevel): string {
  const m = cache();
  const cached = m.elevations.get(level);
  if (cached !== undefined) return cached;
  const value = elevationScale()[level] ?? "none";
  m.elevations.set(level, value);
  return value;
}

export function resolveShadow(shadow: ShadowExpr | undefined): string | undefined {
  if (shadow === undefined) return undefined;
  if (shadow === null) return "none";
  if (typeof shadow === "string") {
    if (shadow in elevationScale()) {
      return elevationScale()[shadow as ShadowPart] ?? "none";
    }
    return resolveTokenAliases(shadow);
  }
  const scale = elevationScale();
  const parts = shadow
    .map((part) => scale[part])
    .filter((s): s is string => typeof s === "string" && s.length > 0);
  return parts.length > 0 ? parts.join(", ") : "none";
}

export interface PlatformMaterialProps {
  readonly ios?: { backdropMaterial: BackdropMaterial };
  readonly windows?: { backdrop: { material: WindowsBackdropMaterial } };
  readonly macos?: { readonly backdrop: MacOsBackdrop };
  readonly android?: { elevation?: number };
}

export interface ResolvedSurface {
  readonly style: ViewStyle;
  readonly ink: string;
  readonly platformProps: PlatformMaterialProps;
  /**
   * The semantic role the surface was resolved for (`surface(role)`, `surfaceBody(role)`); absent for
   * a layer resolved from a spec alone (`control("tabs").indicator`).
   */
  readonly role?: SurfaceRole;
  /**
   * GPU surface shader: the layer's texture when it states one, else the material's. `null` in the terminal, where the
   * platform draws the material natively, without shaders, or when the layer asks for none.
   */
  readonly effect: ResolvedSurfaceEffect | null;
  /** The material the layer asked for, resolved for the active appearance. */
  readonly material: ResolvedMaterial | null;
  /**
   * The backdrop blur of a material with an exact blur (`backdrop.exact`), as a layer of its own:
   * absolutely positioned over the whole surface, `pointerEvents: "none"`, with the
   * `backdropFilter` and the opaque `maskImage` that make the blur exact. It is not in `style`
   * because a mask clips everything the view itself draws, its outer `boxShadow` too, to a rectangle.
   * A renderer draws it as the first child of the surface's view, under the shader layer and the
   * content, and adds the frame's corner radii so the blur is clipped to the shape (`SurfaceFrame`,
   * `MaterialLayer`). Absent for a native or system backdrop, whose `backdropFilter` stays in `style`.
   */
  readonly backdrop?: ViewStyle;
}

/** The floating layers: they open over a material, not in it, so they start a layer of their own. */
export const LAYER_ROLES: readonly SurfaceRole[] = ["overlay", "modal", "hint"];

type BackdropStyle = ViewStyle & { backdropFilter?: string; glassEffect?: string };

/** Whether `look` draws a material of its own: a blur, an exact backdrop layer or a GPU effect. */
export function isMaterialSurface(look: ResolvedSurface): boolean {
  const style = look.style as BackdropStyle;
  return Boolean(
    look.effect ||
    look.backdrop ||
    style.backdropFilter !== undefined ||
    style.glassEffect !== undefined,
  );
}

/**
 * The look a material frame actually draws. A material's blur and optics are drawn once: a frame
 * inside another material keeps its fill, gradient, edge, corner and shadow, and drops its blur,
 * its `backdropFilter`/`glassEffect`, its effect and its platform material, so glass inside glass
 * is a tint and not a second sheet. The floating layers (`overlay`, `modal`, `hint`) start a layer
 * of their own wherever they open, so a menu or a dialog inside a material keeps its material.
 */
export function nestedSurface(look: ResolvedSurface, insideMaterial: boolean): ResolvedSurface {
  if (!insideMaterial || !isMaterialSurface(look)) return look;
  if (look.role !== undefined && LAYER_ROLES.includes(look.role)) return look;
  const style = { ...(look.style as BackdropStyle) };
  delete style.backdropFilter;
  delete style.glassEffect;
  return {
    ...look,
    style: style as ViewStyle,
    platformProps: {},
    effect: null,
    backdrop: undefined,
  };
}

/**
 * Whether the platform draws this material itself (tier 4): the system glass on iOS and macOS, the
 * system backdrop on macOS, the Windows backdrop, or iOS's backdrop blur for a material that names a
 * UIKit blur material. Only a material whose recipe the platform reads is drawn that way; anywhere
 * else the GPU or CSS path draws it.
 */
function drawnNatively(resolved: ResolvedMaterial): boolean {
  return (resolved.nativeOn as readonly string[]).includes(platform.os);
}

function backdropFilterFor(backdrop: MaterialBackdrop): string {
  const blur = `blur(${backdrop.blur}px)`;
  if (backdrop.saturate === undefined) return blur;
  return `${blur} saturate(${Math.round(backdrop.saturate * 100)}%)`;
}

const px = (n: number): string => (n === 0 ? "0" : `${n}px`);

/** A sheen entry as an inset `boxShadow` part: `inset 0 1px 0 <color>`. */
function sheenShadow(sheen: SheenSpec): string | null {
  const color = resolveColor(sheen.color);
  if (!color) return null;
  const spread = sheen.spread ? ` ${px(sheen.spread)}` : "";
  return `inset ${px(sheen.x ?? 0)} ${px(sheen.y)} ${px(sheen.blur)}${spread} ${color}`;
}

const percent = (fraction: number): string => `${Number((fraction * 100).toFixed(2))}%`;

/**
 * Gradient layers (top-first, like CSS) as a `backgroundImage` string. Every stop colour is
 * resolved through the theme, so a stop can name a token and follow the mode.
 */
function gradientCss(layers: readonly GradientSpec[]): string {
  return layers
    .map((layer) => {
      const stops = layer.stops
        .map((stop) => {
          const color = resolveColor(stop.color) ?? "transparent";
          const at = stop.at;
          if (at === undefined) return color;
          return typeof at === "number"
            ? `${color} ${percent(at)}`
            : `${color} ${px(at[0])} ${px(at[1])}`;
        })
        .join(", ");
      const prefix = layer.repeating ? "repeating-" : "";
      if (layer.type === "linear") {
        const angle = layer.angle === undefined ? "" : `${layer.angle}deg, `;
        return `${prefix}linear-gradient(${angle}${stops})`;
      }
      const head = [layer.shape, layer.position].filter(Boolean).join(" ");
      return `${prefix}radial-gradient(${head ? `${head}, ` : ""}${stops})`;
    })
    .join(", ");
}

export function compileSurfaceLayer(layer: SurfaceLayer): ResolvedSurface {
  const m = cache();
  const cached = m.layers.get(layer);
  if (cached !== undefined) return cached;
  const out = compileSurfaceLayer0(layer);
  m.layers.set(layer, out);
  return out;
}

/** The sides whose stroke differs from `border`, as the border colors that draw them. */
export type EdgeSides = {
  readonly borderTopColor?: string;
  readonly borderBottomColor?: string;
};

/**
 * The sides a layer states apart from `border`, as border colors. A side equal to `border` (or
 * transparent, which draws nothing) is left out.
 */
export function edgeSides(layer: SurfaceLayer): EdgeSides {
  const border = resolveColor(layer.border);
  const out: { borderTopColor?: string; borderBottomColor?: string } = {};
  const side = (expr: SurfaceLayer["borderTop"], key: "borderTopColor" | "borderBottomColor") => {
    const color = resolveColor(expr);
    if (color === null || color === "transparent" || color === border) return;
    out[key] = color;
  };
  side(layer.borderTop, "borderTopColor");
  side(layer.borderBottom, "borderBottomColor");
  return out;
}

interface CompileOptions {
  /** Draw the bevel: a top or bottom side in a color other than the border. Default `true`. */
  readonly sides?: boolean;
  /** Draw the elevation: the layer's shadow and Android elevation. Default `true`. */
  readonly elevation?: boolean;
  /** The role's own ink, read where the layer states none. Default `foreground`. */
  readonly ink?: AnyColorKey;
}

/**
 * The ink each role's content wears where the layer states no `foreground`: a card's text is the
 * card's ink, a floating face's text the popover's.
 */
const ROLE_INK: Partial<Record<SurfaceRole, AnyColorKey>> = {
  card: "card-foreground",
  overlay: "popover-foreground",
};

function compileSurfaceLayer0(layer: SurfaceLayer, options: CompileOptions = {}): ResolvedSurface {
  const { sides = true, elevation = true } = options;
  const style: ViewStyle = {};
  const bg = resolveColor(layer.background);
  if (bg !== null) style.backgroundColor = bg;
  if (layer.gradient) style.backgroundImage = resolveTokenAliases(layer.gradient);
  const boxShadow = elevation ? resolveShadow(layer.shadow) : undefined;
  if (boxShadow !== undefined) style.boxShadow = boxShadow;
  const border = resolveColor(layer.border);
  if (border !== null) style.borderColor = border;
  if (sides) Object.assign(style, edgeSides(layer));

  const mode: Mode = isDark() ? "dark" : "light";
  const resolved = layer.material && !terminal ? resolveMaterial(layer.material, mode) : undefined;
  const gpu = !terminal && shadersAvailable();
  const blurs = backdropAvailable(platform.os);
  // Tier 4: the platform draws the material, so no shader runs for it.
  const native = resolved !== undefined && drawnNatively(resolved);
  // A texture with its own WGSL takes the layer's one shader slot; a built-in one is channels.
  const customShader = layer.texture?.wgsl !== undefined;
  const texture = layer.texture && !customShader ? textureChannels(layer.texture) : null;

  // The host view always carries the CSS channels, GPU or not: backdrop blur, fill, edge, sheen.
  // The GPU draws only over them. Where the OS cannot blur, the fill is raised to fallbackOpacity.
  const fillSpec = resolved?.fill;
  const explicitFill =
    fillSpec !== undefined && fillSpec !== null && !Array.isArray(fillSpec)
      ? resolveColor(fillSpec as ColorExpr)
      : null;
  const fillColor = explicitFill ?? resolveColor(layer.background);
  const [fillR, fillG, fillB, fillOwn] = parseCssColorToRgba(fillColor ?? "transparent", 1);
  // The fill's own alpha caps the material's tint when the fill is already translucent.
  const liveAlpha =
    resolved === undefined || fillColor === null
      ? 0
      : explicitFill !== null
        ? fillOwn
        : fillOwn < 0.999
          ? Math.min(fillOwn, resolved.tintAlpha)
          : resolved.tintAlpha;

  // Optics refracts the backdrop around a translucent solid fill: not an opaque material, not a
  // gradient. The host's own blur shows in the flat middle, so the shader no longer blurs.
  const drawsOptics =
    gpu &&
    !native &&
    !customShader &&
    resolved?.optics != null &&
    resolved.backdrop !== null &&
    !Array.isArray(fillSpec);
  const grain = (!native ? resolved?.grain : null) ?? texture?.grain ?? null;
  const drawsGrain = gpu && !customShader && !drawsOptics && grain !== null;

  // A string is a hand-written filter. `null` clears an inherited one and still lets a material
  // generate `blur()` / `saturate()`. `undefined` does the same when a material is present.
  let backdrop: ViewStyle | undefined;
  if (typeof layer.backdropFilter === "string") {
    style.backdropFilter = layer.backdropFilter;
  } else if (resolved?.backdrop && blurs) {
    if (resolved.backdrop.exact) {
      // A masked backdrop blur is a plain blur of its radius (nsh `PlainBlur`); an opaque mask keeps
      // all of it. A mask clips everything the view draws, its outer shadow too, so the blur and the
      // mask live on a layer of their own that fills the surface; the surface keeps its shadow.
      backdrop = {
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        pointerEvents: "none",
        backdropFilter: backdropFilterFor(resolved.backdrop),
        maskImage: "linear-gradient(black, black)", // color: mask coverage (opaque), not a paint
      };
    } else {
      style.backdropFilter = backdropFilterFor(resolved.backdrop);
    }
  }
  if (resolved && !native) {
    if (fillSpec === null) {
      delete style.backgroundColor;
    } else if (fillColor !== null) {
      const a = blurs ? liveAlpha : Math.max(fillOwn, resolved.fallbackOpacity);
      style.backgroundColor = `rgba(${Math.round(fillR * 255)}, ${Math.round(fillG * 255)}, ${Math.round(fillB * 255)}, ${a})`;
    }
  }
  if (Array.isArray(fillSpec) && fillSpec.length > 0) {
    // Gradient layers paint over the fill, above the layer's own gradient.
    const layers = gradientCss(fillSpec);
    style.backgroundImage = layer.gradient
      ? `${layers}, ${resolveTokenAliases(layer.gradient)}`
      : layers;
  }
  if (resolved?.edge) {
    const edge = resolveColor(resolved.edge);
    if (edge !== null) {
      style.borderColor = edge;
      // The material's edge is one hairline of its own colour, drawn even where the layer has none.
      if (style.borderWidth === undefined) style.borderWidth = stroke.hairline;
    }
  }
  // The layer's fill is its one colour on every backend: `backgroundColor` is drawn under the native
  // glass, and the glass keeps the system's own tint. Passing the fill as `glassTintColor` as well
  // applies it twice on iOS, which honours the tint's alpha.
  if (native && resolved?.glassEffect !== undefined) style.glassEffect = resolved.glassEffect;
  // Inner light. The optics' rim light replaces the material's sheen while it runs.
  const sheens = [...(resolved && !drawsOptics ? resolved.sheen : []), ...(texture?.sheen ?? [])];
  const lights = sheens.flatMap((s) => {
    const color = resolveColor(s.color);
    return color ? [{ s, color }] : [];
  });
  if (lights.length > 0) {
    const highlight = lights.map(({ s }) => sheenShadow(s)).join(", ");
    const existing = style.boxShadow;
    if (typeof existing === "string" && existing !== "none") {
      style.boxShadow = `${highlight}, ${resolveTokenAliases(existing)}`;
    } else if (Array.isArray(existing)) {
      style.boxShadow = [
        ...lights.map(({ s, color }) => ({ x: s.x ?? 0, y: s.y, color, inset: true as const })),
        ...existing,
      ];
    } else {
      style.boxShadow = highlight;
    }
  }

  // A material that carries its own ink (a fixed-colour preset) sets the foreground.
  const materialInk = resolved?.ink !== undefined ? resolveColor(resolved.ink) : null;
  const ink =
    materialInk ?? resolveColor(layer.foreground) ?? resolveColor(options.ink) ?? colors.foreground;
  const platformProps: PlatformMaterialProps = {
    ...(resolved?.props.ios ? { ios: resolved.props.ios } : {}),
    ...(resolved?.props.windows ? { windows: resolved.props.windows } : {}),
    ...(resolved?.props.macos ? { macos: resolved.props.macos } : {}),
    ...(elevation && typeof layer.elevation === "number"
      ? { android: { elevation: layer.elevation } }
      : {}),
  };
  let effect: ResolvedSurfaceEffect | null = null;
  if (customShader) {
    if (gpu) effect = resolveSurfaceEffect(layer.texture);
  } else if (drawsOptics) {
    // Reduced motion keeps the glass still, with no bend, dispersion or zoom.
    effect = resolveMaterialEffect(
      resolved,
      mode,
      { tint: [fillR, fillG, fillB, liveAlpha] },
      reduceMotion(),
    );
  } else if (drawsGrain) {
    const tone = grain.tone ? resolveColor(grain.tone) : null;
    effect = resolveGrainEffect(
      grain.amount,
      mode,
      tone === null ? undefined : parseCssColorToRgba(tone, 1),
    );
  }

  return {
    style,
    ink,
    platformProps,
    effect,
    material: resolved ?? null,
    ...(backdrop ? { backdrop } : {}),
  };
}

export function mergeSurfaceSpec(spec: SurfaceSpec): SurfaceLayer {
  const m = cache();
  const cached = m.merged.get(spec);
  if (cached !== undefined) return cached;
  const mode: Mode = isDark() ? "dark" : "light";
  const merged = { ...spec, ...spec[mode] };
  m.merged.set(spec, merged);
  return merged;
}

/**
 * Resolve one named semantic surface (`card`, `raised`, `inset`, `overlay`, `modal`, `hint`, `glass`, `primary`, ...).
 * With `options.material` the role's own backdrop filter and texture are dropped, so the material's
 * blur is the one drawn.
 */
export function surface(role: SurfaceRole, options?: SurfaceOptions): ResolvedSurface {
  const m = cache();
  const material = options?.material;
  if (material !== undefined) {
    const key = `${role}|${material}`;
    const hit = m.materialSurfaces.get(key);
    if (hit !== undefined) return hit;
    const base = mergeSurfaceSpec(activeSpec().surfaces[role]);
    const made = {
      ...compileSurfaceLayer0(
        { ...base, material, backdropFilter: null, texture: undefined },
        { ink: ROLE_INK[role] },
      ),
      role,
    };
    m.materialSurfaces.set(key, made);
    return made;
  }
  const cached = m.surfaces.get(role);
  if (cached !== undefined) return cached;
  const out = {
    ...compileSurfaceLayer0(mergeSurfaceSpec(activeSpec().surfaces[role]), { ink: ROLE_INK[role] }),
    role,
  };
  m.surfaces.set(role, out);
  return out;
}

/** Options of `surface(role, options)`. */
export interface SurfaceOptions {
  /**
   * A built-in preset laid over the role: its fill, edge, sheen, ink and blur replace the role's
   * material, while the role keeps its corner, shadow and elevation. Any preset id; apps pick a
   * decorative one (`DecorativeMaterialId`).
   */
  readonly material?: MaterialPresetId;
}

/**
 * A surface's body: its fill, edge, corner and material without the elevation that lifts it (its
 * shadow and Android elevation; a material's own highlight stays). What a palette laid inline on a
 * page wears (`Command`), while the dialog or popover that floats it wears `surface(role)` whole,
 * so the shadow is drawn once.
 */
export function surfaceBody(role: SurfaceRole): ResolvedSurface {
  const m = cache();
  const cached = m.bodies.get(role);
  if (cached !== undefined) return cached;
  const out = {
    ...compileSurfaceLayer0(mergeSurfaceSpec(activeSpec().surfaces[role]), {
      elevation: false,
      ink: ROLE_INK[role],
    }),
    role,
  };
  m.bodies.set(role, out);
  return out;
}

/**
 * A surface's shadow alone: its own shadow and highlight, without the sides its `borderTop` /
 * `borderBottom` draw. What a control rests in as its shade (`field.shade`, `button.shade`, ...).
 */
export function surfaceShadow(role: SurfaceRole): ViewStyle["boxShadow"] {
  const m = cache();
  if (m.shadows.has(role)) return m.shadows.get(role);
  const out = compileSurfaceLayer0(mergeSurfaceSpec(activeSpec().surfaces[role]), {
    sides: false,
  }).style.boxShadow;
  m.shadows.set(role, out);
  return out;
}

/** Whether a surface draws a bevel: a top or bottom side in a color other than its `border`. */
export function surfaceHasEdgeLine(role: SurfaceRole): boolean {
  const m = cache();
  const cached = m.edgeFlags.get(role);
  if (cached !== undefined) return cached;
  const out = Object.keys(edgeSides(mergeSurfaceSpec(activeSpec().surfaces[role]))).length > 0;
  m.edgeFlags.set(role, out);
  return out;
}

/**
 * Whether a surface asks for a material: its fill shows what is behind it through a glass or a blur.
 * The terminal draws no material, so no surface is translucent there.
 */
export function surfaceIsTranslucent(role: SurfaceRole): boolean {
  const m = cache();
  const cached = m.translucentFlags.get(role);
  if (cached !== undefined) return cached;
  const out = !terminal && mergeSurfaceSpec(activeSpec().surfaces[role]).material != null;
  m.translucentFlags.set(role, out);
  return out;
}

/** Width in points for a surface border (`0` when `"transparent"` or absent, else `stroke.hairline`). */
export function surfaceBorderWidth(borderColor: string | undefined): number {
  return !borderColor || borderColor === "transparent" ? 0 : stroke.hairline;
}

/** Resolved progress/slider run gradient + fallback solid background. */
export function fillStyle(): ViewStyle {
  const fill = surface("primary").style;
  if (fill.backgroundImage) {
    return fill.backgroundColor
      ? { backgroundColor: fill.backgroundColor, backgroundImage: fill.backgroundImage }
      : { backgroundImage: fill.backgroundImage };
  }
  if (typeof fill.backgroundColor !== "string") return {};
  return {
    backgroundImage: `linear-gradient(180deg, ${fill.backgroundColor} 0%, ${fill.backgroundColor} 100%)`,
  };
}

function edgeShadow(
  borderColor: string | undefined,
  boxShadow: string | undefined,
  width: number,
  inset: boolean,
): string {
  const line =
    borderColor && borderColor !== "transparent"
      ? `${inset ? "inset " : ""}0 0 0 ${snapStroke(width)}px ${borderColor}`
      : undefined;
  const shade = boxShadow && boxShadow !== "none" ? boxShadow : undefined;
  const parts = [line, shade].filter((p): p is string => p !== undefined);
  return parts.length === 0 ? "none" : parts.join(", ");
}

export function optionalEdgeShadow(
  borderColor: string | undefined,
  boxShadow: string | undefined,
  width: number,
): string | undefined {
  const resolved = edgeShadow(borderColor, boxShadow, width, true);
  return resolved === "none" ? undefined : resolved;
}

/** Hairline inset shadow line inside a track's own `boxShadow`. */
export function insetEdge(
  borderColor: string | undefined,
  boxShadow: string | undefined,
  width = EDGE_WIDTH,
): string {
  return edgeShadow(borderColor, boxShadow, width, true);
}

/** Hairline outer shadow line around a handle's `boxShadow`. */
export function outerEdge(
  borderColor: string | undefined,
  boxShadow: string | undefined,
  width = EDGE_WIDTH,
): string {
  return edgeShadow(borderColor, boxShadow, width, false);
}

/** Resolved face for a control slot (`style` when surface or color, plus resolved `backgroundColor` & `borderColor` & `ink`). */
export interface ResolvedFace {
  readonly kind: "surface" | "color";
  readonly style: ViewStyle;
  readonly color: string;
  readonly borderColor?: string;
  readonly ink?: string;
  /** Native material props, `{}` for a plain color. */
  readonly platformProps: PlatformMaterialProps;
  /** GPU shader of a `{ surface }` face, else `null`. */
  readonly effect: ResolvedSurfaceEffect | null;
  /** The resolved surface a `{ surface }` face names, else `null`. */
  readonly surface: ResolvedSurface | null;
}

export function resolveFaceExpr(expr: FaceExpr | "none" | null | undefined): ResolvedFace | null {
  if (expr === undefined || expr === null || expr === "none") return null;
  if (typeof expr === "object" && "surface" in expr) {
    const s = surface(expr.surface);
    return {
      kind: "surface",
      style: s.style,
      color: (s.style.backgroundColor as string | undefined) ?? "transparent",
      borderColor: s.style.borderColor as string | undefined,
      ink: s.ink,
      platformProps: s.platformProps,
      effect: s.effect,
      surface: s,
    };
  }
  const color = resolveColor(expr);
  if (color === null) return null;
  return {
    kind: "color",
    style: { backgroundColor: color },
    color,
    platformProps: {},
    effect: null,
    surface: null,
  };
}

/** A face's fill alone (`{ surface }` takes that surface's background). */
function resolveFaceFill(expr: FaceExpr | "none" | null | undefined): string | null {
  return resolveFaceExpr(expr)?.color ?? null;
}

/**
 * A face expression's fill as a CSS color, at the active appearance: `{ surface }` takes the
 * surface's background, `"none"` and `null` are `null`.
 */
export function faceColor(expr: ModeOrFlat<FaceExpr | "none">): string | null {
  return resolveFaceFill(readMode(expr));
}

/** An edge's stroke: its `borderColor` and the sides a surface states apart from it. */
export function resolveEdge(expr: FaceExpr): ({ borderColor: string } & EdgeSides) | null {
  if (typeof expr === "object" && "surface" in expr) {
    const layer = mergeSurfaceSpec(activeSpec().surfaces[expr.surface]);
    return { borderColor: resolveColor(layer.border) ?? "transparent", ...edgeSides(layer) };
  }
  const color = resolveColor(expr);
  return color === null ? null : { borderColor: color };
}
