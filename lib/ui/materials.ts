// The built-in material presets and what a material asks of NSH. A material is a set of channels
// (`MaterialSpec`); a preset is a named starting point for them. From the NSH design guides; yours
// to change.
import type { BackdropMaterial, MacOsBackdrop, WindowsBackdropMaterial } from "nsh";

import { parseCssColorToRgba } from "./effects";
import type {
  IosBackdropMaterial,
  LiquidGlassOpticsSpec,
  MacOsBackdropSpec,
  MaterialBackdrop,
  MaterialFill,
  MaterialGrain,
  MaterialPresetId,
  ColorExpr,
  DecorativeMaterialId,
  GradientSpec,
  MaterialSpec,
  Mode,
  ModeOrFlat,
  SheenSpec,
  SurfaceMaterial,
  SurfaceTextureSpec,
} from "./schema";

/** Platform props `surface()` spreads onto the view that draws the material. */
export interface MaterialProps {
  /** iOS `UIBlurEffectStyle` of the `backdropFilter` blur (`ios={{ backdropMaterial }}`). */
  ios?: { backdropMaterial: BackdropMaterial };
  /** The system blur of what is behind the window (`windows={{ backdrop }}`), Windows 11 (22000) and later. */
  windows?: { backdrop: { material: WindowsBackdropMaterial } };
  /** AppKit visual-effect backdrop (`macos={{ backdrop }}`). */
  macos?: { readonly backdrop: MacOsBackdrop };
}

/** Liquid Glass optics with every field resolved; `rim.shine` per appearance. */
export type ResolvedGlassOptics = Required<Omit<LiquidGlassOpticsSpec, "rim">> & {
  readonly rim: {
    readonly width: number;
    readonly shine: { readonly light: number; readonly dark: number };
  };
};

/** The platforms that can draw a material themselves. */
export type NativeOs = "ios" | "macos" | "windows";

/**
 * A material after its preset and overrides have been resolved for one appearance: the channels
 * the surface compiler paints, and what it asks of the platform.
 */
export interface ResolvedMaterial {
  /** The preset the material started from, when it named one. */
  readonly preset?: MaterialPresetId;
  /** The platforms that draw this material themselves, so no shader runs there. */
  readonly nativeOn: readonly NativeOs[];
  /** The system glass style, when the material hands itself to `glassEffect`. */
  readonly glassEffect?: "regular" | "clear";
  readonly props: MaterialProps;
  /** Backdrop blur in points (`0` when the material is opaque). */
  readonly blur: number;
  /** Backdrop saturation multiplier (`1.8` is `saturate(180%)`); absent when opaque. */
  readonly saturate?: number;
  /** The live blur channel, `null` when the material is opaque. */
  readonly backdrop: MaterialBackdrop | null;
  /** The fill channel; `undefined` is the layer's own background at `tintAlpha`. */
  readonly fill?: MaterialFill;
  /** Alpha of the default fill. */
  readonly tintAlpha: number;
  /** Alpha of the fill where the platform cannot blur (`backdropAvailable` is false). */
  readonly fallbackOpacity: number;
  /** The hairline border colour the material draws, if it states one. */
  readonly edge: ColorExpr | null;
  /** Inner light layers, inset `boxShadow` entries. */
  readonly sheen: readonly SheenSpec[];
  readonly grain: MaterialGrain | null;
  /** GPU rim refraction. */
  readonly optics: ResolvedGlassOptics | null;
  /** The material's own foreground. */
  readonly ink?: ColorExpr;
}

/**
 * Whether a resolved material is a lens: it refracts what is behind it (the `liquid-glass`
 * optics). Only the `glass` surface and the switch's and slider's thumbs may wear one; a material
 * anywhere else draws a blur and a tint, never a lens (`scripts/theme/invariants.ts`).
 */
export function isLens(material: ResolvedMaterial | null | undefined): boolean {
  return material?.optics != null;
}

/** What a preset asks of each platform. `ios` is always on; the rest only when `native` is set. */
interface PlatformRecipe {
  readonly ios?: IosBackdropMaterial;
  readonly macos?: MacOsBackdropSpec;
  readonly windows?: "blur";
  readonly glass?: "regular" | "clear";
}

interface PresetDef {
  readonly spec: MaterialSpec;
  readonly platform: PlatformRecipe;
}

const pair = (light: number, dark: number) => ({ light, dark }) as const;

/**
 * The edge of every glass: a light, translucent hairline (light catching the rim), never darker
 * than the glass body. The dark alpha sits above Apple's dark ring (0.1) so it still reads on a
 * dark body; the light alpha is the white wash a light page can show. A glass role with no
 * material of its own takes this as its `border`.
 */
export const GLASS_EDGE = { light: "#FFFFFF99", dark: "#FFFFFF2E" } as const;

/** The lit top edge of a vibrancy material: one point of white, quieter in the dark. */
const VIBRANCY_SHEEN = {
  light: [{ y: 1, blur: 0, color: "oklch(1 0 0 / 0.5)" }],
  dark: [{ y: 1, blur: 0, color: "oklch(1 0 0 / 0.3)" }],
} as const satisfies MaterialSpec["sheen"];

/** The one-point highlight along the top of an acrylic material. */
const ACRYLIC_SHEEN = [
  { y: 1, blur: 0, color: "oklch(1 0 0 / 0.18)" },
] as const satisfies MaterialSpec["sheen"];

/** Glass rim light for the CSS path (no GPU): the shader draws its own while optics runs. */
const glassSheen = (rim: number) =>
  [
    { y: 1, blur: 0, color: `oklch(1 0 0 / ${rim})` },
    { y: -1, blur: 0, color: `oklch(1 0 0 / ${(rim * 0.35).toFixed(2)})` },
    { y: 0, blur: 12, color: `oklch(1 0 0 / ${(rim * 0.25).toFixed(2)})` },
  ] as const satisfies MaterialSpec["sheen"];

function vibrancy(
  tier: IosBackdropMaterial,
  blur: number,
  saturate: number,
  tintAlpha: readonly [number, number],
  fallbackOpacity: number,
): PresetDef {
  return {
    spec: {
      backdrop: { blur, saturate },
      tintAlpha: pair(...tintAlpha),
      fallbackOpacity,
      // Anti-banding for the smooth blur, and the 1-point lit top edge the optical rim drew.
      edge: GLASS_EDGE,
      grain: { amount: 0.0025 },
      sheen: VIBRANCY_SHEEN,
    },
    platform: { ios: tier, macos: "popover" },
  };
}

const GLASS_OPTICS: Record<"clear" | "regular", ResolvedGlassOptics> = {
  clear: {
    mode: "bezel",
    bevel: 22,
    bend: 26,
    convexity: 0.85,
    zoom: 1.06,
    dispersion: 0.45,
    frost: 1.2,
    frostEdge: 1.4,
    saturation: 1.35,
    inner: 0.65,
    rim: { width: 14, shine: { light: 0.82, dark: 0.62 } },
    fresnel: 0.55,
    caustic: 0.38,
    adaptive: 0,
  },
  regular: {
    mode: "bezel",
    bevel: 18,
    bend: 20,
    convexity: 0.85,
    zoom: 1.03,
    dispersion: 0.32,
    frost: 5.5,
    frostEdge: 1.5,
    saturation: 1.45,
    inner: 0.58,
    rim: { width: 12, shine: { light: 0.72, dark: 0.52 } },
    fresnel: 0.48,
    caustic: 0.28,
    adaptive: 0,
  },
};

function acrylic(
  blur: number,
  tintAlpha: readonly [number, number],
  fallbackOpacity: readonly [number, number],
): PresetDef {
  return {
    spec: {
      backdrop: { blur, saturate: 1.25 },
      tintAlpha: pair(...tintAlpha),
      fallbackOpacity: pair(...fallbackOpacity),
      edge: GLASS_EDGE,
      grain: { amount: 0.035 },
      sheen: ACRYLIC_SHEEN,
    },
    platform: { windows: "blur" },
  };
}

function mica(
  tintAlpha: readonly [number, number],
  fallbackOpacity: readonly [number, number],
): PresetDef {
  return {
    spec: {
      backdrop: null,
      tintAlpha: pair(...tintAlpha),
      fallbackOpacity: pair(...fallbackOpacity),
    },
    platform: {},
  };
}

/** The ink a fixed preset carries, in the two tones the decorative presets use. */
const INK_LIGHT = "#F5F5F5";
const INK_DARK = "#1A1A1A";

/** Light-on-light and dark-on-dark glass use white; "following" presets pick a value per mode. */
const white = (alpha: string) => `#FFFFFF${alpha}`;

/**
 * Decorative presets: looks an app lays over a role's surface (`ThemedSurface`'s `material`).
 * "Following" presets (`clear`, `frosted`, `liquid`, `satin`) have no ink of their own and follow
 * light and dark. Their dark values are the white-on-dark-page design values; their light values
 * keep the same white tint a little stronger (a white wash does nothing on a light page at the
 * dark alpha) and the same white edge and sheen. "Fixed" presets carry their own `ink` and ignore
 * the mode. `chrome-metal` and `aluminium` are opaque metals.
 */
const DECORATIVE: Readonly<Record<DecorativeMaterialId, PresetDef>> = {
  clear: {
    spec: {
      fill: { light: white("1F"), dark: white("0A") },
      backdrop: { blur: 2, exact: true },
      edge: "#FFFFFFB3",
      sheen: [{ y: 1, blur: 0, color: "#FFFFFF" }],
      fallbackOpacity: 0.5,
    },
    platform: {},
  },
  frosted: {
    spec: {
      fill: { light: white("A6"), dark: white("59") },
      backdrop: { blur: 24, saturate: 1.4, exact: true },
      edge: "#FFFFFF8C",
      fallbackOpacity: 0.7,
    },
    platform: {},
  },
  liquid: {
    spec: {
      fill: { light: white("26"), dark: white("0F") },
      backdrop: { blur: 4, saturate: 1.8, exact: true },
      edge: GLASS_EDGE,
      sheen: [
        { y: 2, blur: 1, color: "#FFFFFFE6" },
        { y: -2, blur: 1, color: "#FFFFFF59" },
        { y: 0, blur: 28, color: "#FFFFFF59" },
      ],
      fallbackOpacity: 0.5,
    },
    platform: {},
  },
  satin: {
    spec: {
      fill: { light: "#FAF9F6BF", dark: "#FAF9F68C" },
      backdrop: { blur: 48, exact: true },
      edge: "#FFFFFF66",
      // A cream paper: its text is dark in both modes.
      ink: INK_DARK,
      fallbackOpacity: 0.85,
    },
    platform: {},
  },
  smoked: {
    spec: {
      fill: "#14141473",
      backdrop: { blur: 16, saturate: 1.2, exact: true },
      edge: "#FFFFFF24",
      ink: INK_LIGHT,
      fallbackOpacity: 0.8,
    },
    platform: {},
  },
  amber: {
    spec: {
      fill: "#E5522B38",
      backdrop: { blur: 18, saturate: 1.6, exact: true },
      edge: "#FFFFFF59",
      ink: INK_LIGHT,
      fallbackOpacity: 0.75,
    },
    platform: {},
  },
  pearl: {
    spec: {
      fill: [
        {
          type: "linear",
          angle: 140,
          stops: [{ color: "#FFFFFFA6" }, { color: "#ECE8F459", at: 0.45 }, { color: "#E8F2EE73" }],
        },
      ],
      tintAlpha: 0,
      backdrop: { blur: 28, exact: true },
      edge: GLASS_EDGE,
      ink: INK_DARK,
      fallbackOpacity: 0.85,
    },
    platform: {},
  },
  obsidian: {
    spec: {
      fill: [
        {
          type: "linear",
          angle: 165,
          stops: [{ color: "#FFFFFF29" }, { color: "#0A0A0AB8", at: 0.4 }],
        },
      ],
      tintAlpha: 0,
      backdrop: { blur: 10, exact: true },
      edge: GLASS_EDGE,
      sheen: [{ y: 1, blur: 0, color: "#FFFFFF59" }],
      ink: INK_LIGHT,
      fallbackOpacity: 0.85,
    },
    platform: {},
  },
  "chrome-metal": {
    spec: {
      fill: [
        {
          type: "linear",
          angle: 180,
          stops: [
            { color: "#F7F7F5" },
            { color: "#9C9B97", at: 0.36 },
            { color: "#EDEDEA", at: 0.5 },
            { color: "#55544F", at: 0.64 },
            { color: "#D4D3CF" },
          ],
        },
      ],
      backdrop: null,
      sheen: [{ y: 1, blur: 0, color: "#FFFFFF" }],
      ink: INK_DARK,
    },
    platform: {},
  },
  aluminium: {
    spec: {
      fill: [
        {
          type: "linear",
          repeating: true,
          angle: 90,
          stops: [
            { color: "#FFFFFF14", at: [0, 1] },
            { color: "transparent", at: [1, 3] },
          ],
        },
        {
          type: "linear",
          angle: 180,
          stops: [{ color: "#D9D9D6" }, { color: "#B7B6B2", at: 0.55 }, { color: "#CFCECA" }],
        },
      ],
      backdrop: null,
      ink: INK_DARK,
    },
    platform: {},
  },
};

/** The decorative preset ids, in the order a gallery lists them. */
export const DECORATIVE_MATERIALS = Object.keys(DECORATIVE) as readonly DecorativeMaterialId[];

/** The system presets, `<family>/<tier>`: the numbers of the platform's own materials. */
const MATERIAL_PRESETS: Readonly<Record<MaterialPresetId, PresetDef>> = {
  "vibrancy/ultraThin": vibrancy("ultraThin", 12, 1.6, [0.3, 0.25], 0.8),
  "vibrancy/thin": vibrancy("thin", 16, 1.7, [0.45, 0.4], 0.84),
  "vibrancy/regular": vibrancy("regular", 24, 1.8, [0.6, 0.55], 0.88),
  "vibrancy/thick": vibrancy("thick", 32, 1.8, [0.72, 0.68], 0.92),
  "vibrancy/chrome": vibrancy("chrome", 40, 1.9, [0.8, 0.76], 0.94),
  "liquid-glass/clear": {
    spec: {
      backdrop: { blur: 2, saturate: 1.4, exact: true },
      tintAlpha: pair(0.06, 0.04),
      fallbackOpacity: 0.75,
      edge: GLASS_EDGE,
      sheen: glassSheen(0.55),
      optics: GLASS_OPTICS.clear,
    },
    platform: { glass: "clear" },
  },
  "liquid-glass/regular": {
    spec: {
      backdrop: { blur: 12, saturate: 1.6, exact: true },
      tintAlpha: pair(0.25, 0.2),
      fallbackOpacity: 0.8,
      edge: GLASS_EDGE,
      sheen: glassSheen(0.4),
      optics: GLASS_OPTICS.regular,
    },
    platform: { glass: "regular" },
  },
  "fluent-acrylic/thin": acrylic(20, [0.6, 0.7], [0.8, 0.84]),
  "fluent-acrylic/regular": acrylic(30, [0.85, 0.96], [0.9, 0.96]),
  "fluent-mica/base": mica([0.9, 0.95], [0.95, 0.96]),
  "fluent-mica/alt": mica([0.8, 0.88], [0.92, 0.94]),
  ...DECORATIVE,
};

function isMaterialPresetId(value: unknown): value is MaterialPresetId {
  return typeof value === "string" && Object.hasOwn(MATERIAL_PRESETS, value);
}

const pick = <T>(value: ModeOrFlat<T>, mode: Mode): T =>
  typeof value === "object" && value !== null && "light" in value && "dark" in value
    ? (value as { light: T; dark: T })[mode]
    : (value as T);

/** Fill AppKit's backdrop defaults. An explicit blending or state wins. */
function macosBackdrop(spec: MacOsBackdropSpec): { readonly backdrop: MacOsBackdrop } {
  if (typeof spec === "string") {
    return {
      backdrop: { material: spec, blending: "withinWindow", state: "followsWindowActiveState" },
    };
  }
  return {
    backdrop: {
      ...(spec.material !== undefined ? { material: spec.material } : {}),
      blending: spec.blending ?? "withinWindow",
      state: spec.state ?? "followsWindowActiveState",
    },
  };
}

function glassOptics(
  base: ResolvedGlassOptics,
  spec: LiquidGlassOpticsSpec | undefined,
): ResolvedGlassOptics {
  if (!spec) return base;
  return {
    mode: spec.mode ?? base.mode,
    bevel: spec.bevel ?? base.bevel,
    bend: spec.bend ?? base.bend,
    convexity: spec.convexity ?? base.convexity,
    zoom: spec.zoom ?? base.zoom,
    dispersion: spec.dispersion ?? base.dispersion,
    frost: spec.frost ?? base.frost,
    frostEdge: spec.frostEdge ?? base.frostEdge,
    saturation: spec.saturation ?? base.saturation,
    inner: spec.inner ?? base.inner,
    fresnel: spec.fresnel ?? base.fresnel,
    caustic: spec.caustic ?? base.caustic,
    adaptive: spec.adaptive ?? base.adaptive,
    rim: {
      width: spec.rim?.width ?? base.rim.width,
      shine: spec.rim?.shine ?? base.rim.shine,
    },
  };
}

/** The channels a built-in surface texture compiles to; a texture with its own `wgsl` has none. */
export interface TextureChannels {
  readonly grain?: MaterialGrain;
  readonly sheen: readonly SheenSpec[];
}

/** A paper-grain speck is a warm paper white. */
const PAPER_TONE = "#E0D1B8";

/**
 * A built-in texture as the channels it paints: `paper-grain` is warm GPU grain, `specular-rim` is
 * three sheen entries (a lit top edge, a hairline rim, a soft shade at the bottom). A texture with a
 * custom `wgsl` is a shader of its own (`resolveSurfaceEffect`) and has no channels.
 */
export function textureChannels(spec: SurfaceTextureSpec): TextureChannels | null {
  if (spec.wgsl !== undefined) return null;
  const intensity = spec.intensity ?? (spec.kind === "paper-grain" ? 0.03 : 0.4);
  if (spec.kind === "paper-grain") {
    return { grain: { amount: intensity, tone: PAPER_TONE }, sheen: [] };
  }
  const a = (n: number) => (n * intensity).toFixed(3);
  return {
    sheen: [
      { y: 1, blur: 0, color: `oklch(1 0 0 / ${a(0.32)})` },
      { y: 0, blur: 0, spread: 1, color: `oklch(1 0 0 / ${a(0.28)})` },
      { y: -2, blur: 4, color: `oklch(0 0 0 / ${a(0.22)})` },
    ],
  };
}

/** A preset id is a spec that only names its preset. */
function specOf(material: SurfaceMaterial): MaterialSpec {
  if (typeof material !== "string") return material;
  if (isMaterialPresetId(material)) return { preset: material };
  throw new Error(`Unknown material preset "${String(material)}"`);
}

/**
 * Resolve a preset id or a `MaterialSpec` into the channels a surface paints in `mode`.
 *
 * - A field of the spec overrides the preset's, channel by channel; `backdrop` and `optics` merge
 *   field by field. Without a preset the defaults are: no backdrop, `tintAlpha` 1, `fallbackOpacity` 1.
 * - `native` asks the platform for its own material where the preset has a recipe for it: the system
 *   glass (macOS, iOS), AppKit's backdrop (macOS), the Windows backdrop. iOS draws a preset that
 *   names a UIKit blur material natively whether or not `native` is set.
 */
export function resolveMaterial(material: SurfaceMaterial, mode: Mode): ResolvedMaterial {
  const spec = specOf(material);
  const def = spec.preset ? MATERIAL_PRESETS[spec.preset] : undefined;
  if (spec.preset && !def) throw new Error(`Unknown material preset "${spec.preset}"`);
  const base = def?.spec;
  const field = <K extends keyof MaterialSpec>(key: K): MaterialSpec[K] =>
    spec[key] !== undefined ? spec[key] : base?.[key];

  const backdrop: MaterialBackdrop | null =
    spec.backdrop === null
      ? null
      : spec.backdrop !== undefined
        ? base?.backdrop
          ? { ...base.backdrop, ...spec.backdrop }
          : spec.backdrop
        : (base?.backdrop ?? null);
  const baseOptics = base?.optics ?? null;
  const optics: ResolvedGlassOptics | null =
    spec.optics === null
      ? null
      : spec.optics !== undefined || baseOptics
        ? glassOptics(
            (baseOptics as ResolvedGlassOptics | null) ?? GLASS_OPTICS.regular,
            spec.optics,
          )
        : null;
  const grain = spec.grain !== undefined ? spec.grain : (base?.grain ?? null);
  const sheenField = field("sheen");
  const sheen = sheenField === undefined ? [] : pick(sheenField, mode);
  const edgeField = field("edge");
  const fillField = field("fill");
  const inkField = field("ink");
  const tintField = field("tintAlpha");
  const fallbackField = field("fallbackOpacity");

  // Platform recipe: the preset's, with the spec's `native` object laid over it.
  const nativeSpec = spec.native;
  const native = nativeSpec === true || (typeof nativeSpec === "object" && nativeSpec !== null);
  const recipe: PlatformRecipe = {
    ...def?.platform,
    ...(typeof nativeSpec === "object" && nativeSpec !== null ? nativeSpec : {}),
  };
  const props: MaterialProps = {};
  const nativeOn: NativeOs[] = [];
  if (recipe.ios) {
    props.ios = { backdropMaterial: recipe.ios as BackdropMaterial };
    nativeOn.push("ios");
  }
  let glassEffect: "regular" | "clear" | undefined;
  if (native) {
    if (recipe.macos !== undefined) {
      props.macos = macosBackdrop(recipe.macos);
      nativeOn.push("macos");
    }
    if (recipe.glass !== undefined) {
      glassEffect = recipe.glass;
      for (const os of ["ios", "macos"] as const) if (!nativeOn.includes(os)) nativeOn.push(os);
    }
    if (recipe.windows !== undefined) {
      props.windows = { backdrop: { material: recipe.windows } };
      nativeOn.push("windows");
    }
  }

  return {
    ...(spec.preset ? { preset: spec.preset } : {}),
    nativeOn,
    ...(glassEffect ? { glassEffect } : {}),
    props,
    blur: backdrop?.blur ?? 0,
    ...(backdrop?.saturate !== undefined ? { saturate: backdrop.saturate } : {}),
    backdrop,
    ...(fillField !== undefined ? { fill: pick(fillField, mode) } : {}),
    tintAlpha: tintField !== undefined ? pick(tintField, mode) : 1,
    fallbackOpacity: fallbackField !== undefined ? pick(fallbackField, mode) : 1,
    edge: edgeField !== undefined ? pick(edgeField, mode) : null,
    sheen,
    grain,
    optics,
    ...(inkField !== undefined ? { ink: pick(inkField, mode) } : {}),
  };
}

/** A material blurring at least this much (points) is read as live-blurred: the backdrop cannot show through legibly. */
export const READABLE_BLUR = 12;

/** WCAG text contrast a reading material must reach. */
const READABLE_TEXT = 4.5;

/** How readable a preset is, computed from its channels (never written by hand). */
export interface PresetReadability {
  /** Worst contrast of the ink on the fill raised to `fallbackOpacity`, over pure black and pure white. */
  readonly fallback: number;
  /** Worst contrast of the ink on the fill at its own alpha (each gradient stop), over pure black and pure white. */
  readonly live: number;
  readonly blur: number;
  readonly fallbackOpacity: number;
  /** `fallback` >= 4.5 and (`live` >= 4.5 or `blur` >= 12). */
  readonly readable: boolean;
}

type Rgba = readonly [number, number, number, number];

const channelLuminance = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminanceOf = ([r, g, b]: Rgba) =>
  0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
const ratioOf = (a: Rgba, b: Rgba) => {
  const [hi, lo] = [luminanceOf(a), luminanceOf(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
const compose = (top: Rgba, under: Rgba): Rgba => {
  const a = top[3];
  return [
    top[0] * a + under[0] * (1 - a),
    top[1] * a + under[1] * (1 - a),
    top[2] * a + under[2] * (1 - a),
    1,
  ];
};

/** What a "following" preset reads on: a neutral page of each mode, and its neutral ink. */
const REFERENCE = {
  light: { ground: "#FFFFFF", ink: INK_DARK },
  dark: { ground: "#141414", ink: INK_LIGHT },
} as const;

/** A colour a preset states, as a hex string; a preset's fill, stops and ink are all literals. */
function literal(expr: ColorExpr | null | undefined, fallback: string): string {
  if (typeof expr !== "string" || (!expr.startsWith("#") && expr !== "transparent"))
    return fallback;
  return expr;
}

/**
 * Readability of a built-in preset in `mode`, composited the way the surface compiler draws it:
 * the fill (or, for a gradient preset, the neutral reference ground at its tint alpha, with each
 * gradient stop painted over) at `fallbackOpacity` and at its own alpha, over pure black and pure
 * white; the worst case counts. The ink is the preset's own, else the neutral ink of the mode.
 * Presets whose colours are not hex literals (the system presets) are measured by
 * `theme:contrast` against the theme's own surface instead.
 */
export function presetReadability(id: MaterialPresetId, mode: Mode): PresetReadability {
  const resolved = resolveMaterial(id, mode);
  const ref = REFERENCE[mode];
  const ink = parseCssColorToRgba(literal(resolved.ink, ref.ink), 1);
  // A fixed preset's ink says the ground it was designed for; a following one reads on its mode's.
  const ground =
    resolved.ink === undefined
      ? ref.ground
      : luminanceOf(ink) > 0.5
        ? REFERENCE.dark.ground
        : REFERENCE.light.ground;
  const fill = resolved.fill;
  const washes: Rgba[] = [];
  let base: Rgba;
  let liveAlpha: number;
  let fallbackAlpha: number;
  if (typeof fill === "string") {
    base = parseCssColorToRgba(literal(fill, ground), 1);
    liveAlpha = base[3];
    fallbackAlpha = Math.max(base[3], resolved.fallbackOpacity);
  } else {
    base = parseCssColorToRgba(ground, 1);
    liveAlpha = resolved.tintAlpha;
    fallbackAlpha = Math.max(resolved.tintAlpha, resolved.fallbackOpacity);
    if (Array.isArray(fill)) {
      for (const layer of fill as readonly GradientSpec[]) {
        for (const stop of layer.stops) {
          const wash = parseCssColorToRgba(literal(stop.color, "transparent"), 1);
          if (wash[3] > 0) washes.push(wash);
        }
      }
    }
  }
  const worst = (alpha: number) => {
    const ratios: number[] = [];
    for (const back of [BLACK, WHITE_RGBA]) {
      const under = compose([base[0], base[1], base[2], alpha], back);
      for (const wash of washes.length > 0 ? washes : [null]) {
        const face = wash ? compose(wash, under) : under;
        ratios.push(ratioOf(compose(ink, face), face));
      }
    }
    return Math.min(...ratios);
  };
  const fallback = worst(fallbackAlpha);
  const live = worst(liveAlpha);
  return {
    fallback,
    live,
    blur: resolved.blur,
    fallbackOpacity: resolved.fallbackOpacity,
    readable:
      fallback >= READABLE_TEXT && (live >= READABLE_TEXT || resolved.blur >= READABLE_BLUR),
  };
}

const BLACK: Rgba = [0, 0, 0, 1];
const WHITE_RGBA: Rgba = [1, 1, 1, 1];
