/**
 * Built-in WGSL surface and theme-switch shaders.
 *
 * Pure TypeScript and shader source: this file does not import `nsh`, so the CLI, Node and Bun
 * tests can read it. NSH supplies `nsh`, `uniforms`, `sample_content`, `sample_backdrop`,
 * `sample_from` and `sample_to` when it compiles a source.
 *
 * The GPU path is two programs, chosen by a material's channels and never by its name: `optics`
 * (rim refraction, reads the backdrop) and `grain` (reads nothing). Everything else a material
 * draws, its backdrop blur, fill, edge and sheen, is CSS on the host view. Drop shadows are never
 * drawn here either: they are CSS `boxShadow`. No shader reads `nsh.time`.
 *
 * The liquid-glass bevel profile, dispersion and rim light descend from glisse (MIT, © Kelvin
 * Zhang) and the Liquid Glass reference kit (MIT). See NOTICE.
 */
import type { AnimatedNode, StyleProp, ViewStyle } from "nsh";

import { resolveFrameCorners } from "./corners";
import type { ResolvedMaterial } from "./materials";
import type { Mode, SurfaceSample, SurfaceTextureSpec, ThemeSwitchKind } from "./schema";

const HASH = /* wgsl */ `
fn hash(p: vec2f) -> f32 {
  let q = bitcast<vec2u>(vec2i(floor(p)));
  var h = (q.x * 1597334677u) ^ (q.y * 3812015801u);
  h = h * 1664525u + 1013904223u;
  h = (h ^ (h >> 16u)) * 2246822519u;
  h = h ^ (h >> 13u);
  return f32(h >> 8u) / 16777216.0;
}`;

/** Rounded-box geometry shared by every shader that reads the frame's corner (`uniforms.corner`). */
const GEOMETRY = /* wgsl */ `
fn corner_radius(p: vec2f, half: vec2f, corners: vec4f) -> f32 {
  let cap = min(half.x, half.y);
  let stated = clamp(corners, vec4f(0.0), vec4f(cap));
  let r = select(stated, vec4f(cap), corners < vec4f(0.0));
  let top = select(r.x, r.y, p.x > 0.0);
  let bottom = select(r.w, r.z, p.x > 0.0);
  return select(top, bottom, p.y > 0.0);
}

fn sd_round_box(p: vec2f, half: vec2f, corners: vec4f) -> f32 {
  let rad = corner_radius(p, half, corners);
  let q = abs(p) - half + vec2f(rad);
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - rad;
}

fn box_normal(p: vec2f, half: vec2f, corners: vec4f) -> vec2f {
  let rad = corner_radius(p, half, corners);
  let q = abs(p) - half + vec2f(rad);
  let outside = max(q, vec2f(0.0));
  let len = length(outside);
  let corner = q.x > 0.0 && q.y > 0.0 && len > 0.0001;
  let along_x = q.x >= q.y;
  let sx = select(-1.0, 1.0, p.x > 0.0);
  let sy = select(-1.0, 1.0, p.y > 0.0);
  let axis = select(vec2f(0.0, sy), vec2f(sx, 0.0), along_x);
  let curved = vec2f((outside.x / max(len, 0.0001)) * sx, (outside.y / max(len, 0.0001)) * sy);
  return select(axis, curved, corner);
}

`;

/** The built-in surface shaders: the GPU path is two programs, refraction and grain. */
export type SurfaceShaderKind = "optics" | "grain";

/**
 * The most of a frame's short side the bevel, and with it the rim, may take (0.35 of 20pt is a 7pt
 * bevel: a small thumb keeps a flat body and a readable edge instead of being all rim). The optics
 * shader clamps both to it in WGSL, so it holds for every size and every theme.
 */
export const LENS_EDGE_SHARE = 0.35;

/**
 * Built-in surface shaders. Every source declares `fn shade(uv: vec2f) -> vec4f`. `maxSampleOffset`
 * is stated only by a shader whose reach is a constant; `optics` derives it from its optics.
 */
export const SURFACE_SHADERS: Record<
  SurfaceShaderKind,
  {
    readonly source: string;
    readonly defaultIntensity: number;
    readonly maxSampleOffset?: number;
    readonly sample: SurfaceSample;
    /** The shader reads the frame's corner radii in `uniforms.corner`. */
    readonly readsCorner?: boolean;
  }
> = {
  // Rim refraction. The host view under it carries the CSS channels (backdrop blur, fill, edge): the
  // flat middle of the glass returns alpha 0, so that live blur shows, and only the bevel band
  // draws the refracted backdrop plus the rim light. nsh's backdrop picture (`renderInContext`)
  // contains no backdrop blur, no NSVisualEffectView or glass, and no video, and reads transparent
  // outside the box and its overflow, so every tap is weighted by its alpha: where the picture has
  // no pixels the output alpha drops and the host's layer shows, never opaque black.
  optics: {
    defaultIntensity: 1,
    sample: "backdrop",
    readsCorner: true,
    source: /* wgsl */ `
struct Uniforms {
  bevel: f32,
  bend: f32,
  convexity: f32,
  zoom: f32,
  dispersion: f32,
  frost: f32,
  frostEdge: f32,
  saturation: f32,
  inner: f32,
  rimWidth: f32,
  rimShine: f32,
  fresnel: f32,
  caustic: f32,
  // 0 = bezel, 1 = radial.
  mode: f32,
  isDark: f32,
  // Dynamic: light let in by a press, and how clear the glass turns while it is held.
  pressLight: f32,
  clearMix: f32,
  // How far the tint answers the backdrop's own tone (0 = the tint as it is, 1 = fully adaptive).
  adaptive: f32,
  // The frame's corner radii: top-left, top-right, bottom-right, bottom-left in points.
  corner: vec4f,
  // The semantic fill, straight alpha: transmitted over the refracted backdrop.
  tint: vec4f,
  // Dynamic: the key light a pointer sets. xy is the pointer in the frame's points (from the top
  // left), z how far it is lit (0 = the theme's studio light).
  light: vec4f,
}
${GEOMETRY}

fn luma_of(c: vec3f) -> f32 {
  return dot(c, vec3f(0.2126, 0.7152, 0.0722));
}

// The one read of the backdrop picture, premultiplied: a tap where the picture has no pixels
// contributes nothing, and its alpha says so.
fn tap(uv: vec2f) -> vec4f {
  let s = sample_backdrop(uv);
  return vec4f(s.rgb * s.a, s.a);
}

fn shade(uv: vec2f) -> vec4f {
  let size = max(nsh.size, vec2f(1.0));
  let half = size * 0.5;
  let p = (uv - vec2f(0.5)) * size;
  let sd = sd_round_box(p, half, uniforms.corner);
  let inside = smoothstep(0.5, -0.5, sd);
  let nrm = box_normal(p, half, uniforms.corner);
  let depth = max(-sd, 0.0);
  // The bevel and its rim never take more than a share of the short side: a 22pt bevel on a 20pt
  // thumb would be all rim and no body, so both clamp to the control (LENS_EDGE_SHARE).
  let bevel = min(uniforms.bevel, min(size.x, size.y) * ${LENS_EDGE_SHARE});
  let rimWidth = min(uniforms.rimWidth, bevel);
  // How far in from the edge, as a share of the bevel: 0 at the rim, 1 at the flat.
  let x = clamp(depth / max(bevel, 0.001), 0.0, 1.0);

  // When held/dragged (clearMix -> 1), frost clears, tint thins, and refraction tightens.
  let eff_bend = uniforms.bend * (1.0 + uniforms.clearMix * 0.25);
  let eff_frost = uniforms.frost * (1.0 - uniforms.clearMix * 0.85);
  let eff_tint_a = uniforms.tint.a * (1.0 - uniforms.clearMix * 0.75);

  // Height field -> the offset each point reads from, in points; and where the refracting band is:
  // 1 at the rim, 0 in the flat middle, which is left to the host's live blur.
  var offset = vec2f(0.0);
  var band = 0.0;
  if (uniforms.mode > 0.5) {
    // Radial: each point looks toward the centre, most near the rim.
    let r = clamp(length(p / half), 0.0, 1.0);
    offset = -p * (pow(r, 2.0 + 2.0 * uniforms.convexity) * eff_bend / max(min(half.x, half.y), 1.0));
    band = smoothstep(0.35, 1.0, r) * inside;
  } else {
    // Bezel: glisse's profile, eased between linear and convex.
    let convex = 1.0 - sqrt((2.0 - x) * x);
    let linear = 1.0 - x;
    offset = -nrm * (mix(linear, convex, uniforms.convexity) * eff_bend) * inside;
    band = (1.0 - smoothstep(0.0, 1.0, x)) * inside;
  }
  let centre = uv + (p / max(uniforms.zoom, 0.001) - p) / size;

  // Dispersion: seven taps across the bend; a bend that barely splits reads once. Premultiplied
  // sums, so a tap without pixels pulls the coverage down instead of the colour to black.
  let spread = offset * uniforms.dispersion;
  var lens = vec3f(0.0);
  var cover = 0.0;
  if (length(spread) < 0.2) {
    let t = tap(centre + offset / size);
    lens = t.rgb;
    cover = t.a;
  } else {
    let a = tap(centre + (offset + spread) / size);
    let b = tap(centre + (offset + spread * 0.6667) / size);
    let c = tap(centre + (offset + spread * 0.3333) / size);
    let d = tap(centre + offset / size);
    let e = tap(centre + (offset - spread * 0.3333) / size);
    let f = tap(centre + (offset - spread * 0.6667) / size);
    let g = tap(centre + (offset - spread) / size);
    lens = vec3f(
      (a.r + b.r * 0.6667 + c.r * 0.3333) * 0.5,
      (b.g * 0.3333 + c.g * 0.6667 + d.g + e.g * 0.6667 + f.g * 0.3333) / 3.0,
      (e.b * 0.3333 + f.b * 0.6667 + g.b) * 0.5
    );
    let cover_r = (a.a + b.a * 0.6667 + c.a * 0.3333) * 0.5;
    let cover_g = (b.a * 0.3333 + c.a * 0.6667 + d.a + e.a * 0.6667 + f.a * 0.3333) / 3.0;
    let cover_b = (e.a * 0.3333 + f.a * 0.6667 + g.a) * 0.5;
    cover = (cover_r + cover_g + cover_b) / 3.0;
  }

  // Frost, inside the band only: four taps around the refracted point, with the lens tap a fifth.
  let frost_r = eff_frost * mix(uniforms.frostEdge, 1.0, x);
  if (frost_r > 0.05) {
    let reach = vec2f(frost_r) / size;
    let at = centre + offset / size;
    let blurred = (
      tap(at + vec2f(reach.x, 0.0)) + tap(at - vec2f(reach.x, 0.0)) +
      tap(at + vec2f(0.0, reach.y)) + tap(at - vec2f(0.0, reach.y)) +
      vec4f(lens, cover)
    ) / 5.0;
    let w = clamp(frost_r * 0.45, 0.0, 0.92);
    lens = mix(lens, blurred.rgb, w);
    cover = mix(cover, blurred.a, w);
  }
  let seen = lens / max(cover, 0.001);

  // What shows through is more vivid, then tinted by the glass's own colour.
  let lum = luma_of(seen);
  var col = clamp(mix(vec3f(lum), seen, uniforms.saturation), vec3f(0.0), vec3f(1.0));
  // The tint answers what is behind it (adaptive): it deepens over something bright and lifts
  // over something dark, so the same semantic fill keeps its label readable on either page.
  let aim = clamp(
    uniforms.tint.rgb + vec3f((0.5 - lum) * 2.0 * uniforms.adaptive * 0.35),
    vec3f(0.0),
    vec3f(1.0)
  );
  col = mix(col, aim, eff_tint_a);

  // Inner volume of the band: top light, bottom shade, and a soft band along the bevel.
  let dark = uniforms.isDark;
  let lit_top = smoothstep(0.6, 0.0, uv.y);
  let shade_bottom = smoothstep(0.55, 1.0, uv.y);
  let soft_band = 1.0 - smoothstep(0.0, max(bevel * 1.5, 1.0), depth);
  col = col + vec3f(1.0) * lit_top * uniforms.inner * mix(0.10, 0.06, dark);
  col = col - vec3f(1.0) * shade_bottom * uniforms.inner * mix(0.10, 0.16, dark);
  col = col + vec3f(1.0) * soft_band * clamp(-nrm.y * 0.5 + 0.5, 0.0, 1.0) * uniforms.inner * 0.08;
  // The refracted band is opaque only where the backdrop picture has pixels.
  let refract_a = clamp(band * cover, 0.0, 1.0);

  // Studio rim: soft bevel band plus a 1.5pt anti-aliased specular lip, lit from the top left. A
  // pointer on the face (uniforms.light) pools its own light where it is, and along the rim nearest
  // it: brighter while pressed (light.z 1), a soft hover at 0.55.
  let towards = normalize(vec2f(-0.6, -0.8));
  let to_light = p - (uniforms.light.xy - half);
  let lit = clamp(uniforms.light.z, 0.0, 1.0);
  let spot_r = mix(64.0, 34.0, lit);
  let spot = select(
    0.0,
    lit * exp(-dot(to_light, to_light) / (spot_r * spot_r)),
    uniforms.light.z > 0.001
  );
  let key = clamp(dot(nrm, towards), 0.0, 1.0);
  let echo = clamp(dot(nrm, -towards), 0.0, 1.0);
  let rim_band = (1.0 - smoothstep(0.0, max(rimWidth, 0.001), depth)) * inside;
  let rim_light = rim_band * (key + echo * 0.45) * uniforms.rimShine * 0.35;
  let sharp_lip = (1.0 - smoothstep(0.0, 1.6, depth)) * inside * (0.35 + 0.65 * (key + echo * 0.5)) * uniforms.rimShine;
  // Fresnel: a soft glow that gathers on the lit side of the bevel.
  let fres = pow(1.0 - x, 3.0) * key * uniforms.fresnel * 0.25 * inside;
  let glow = clamp(rim_light + sharp_lip + fres, 0.0, 1.0);
  // Caustic: warm light pooling along the bottom edge.
  let pool = smoothstep(0.8, 1.0, uv.y) * (1.0 - smoothstep(0.0, max(bevel * 2.0, 1.0), depth)) * inside;
  let warm_a = clamp(pool * uniforms.caustic * 0.2, 0.0, 1.0);
  // A press lets light in, across the whole face.
  let radial = 1.0 - clamp(length((uv - vec2f(0.5)) * 2.0) * 0.5, 0.0, 1.0);
  let press_a = clamp(uniforms.pressLight * 0.22 * radial * inside, 0.0, 1.0);

  // A pointer's light also touches the rim it is nearest and pools on the face under it.
  let rim_spot = clamp(rim_band * spot * uniforms.rimShine * 0.55, 0.0, 1.0);
  let face_spot = clamp(spot * 0.14 * inside, 0.0, 1.0);
  // Light over the refracted band: white (rim, fresnel, press, pointer) and warm (caustic), one layer.
  let light_a =
    1.0 - (1.0 - glow) * (1.0 - warm_a) * (1.0 - press_a) * (1.0 - rim_spot) * (1.0 - face_spot);
  let weight = glow + press_a + warm_a + rim_spot + face_spot;
  let light_rgb = (
    vec3f(1.0) * (glow + press_a + rim_spot + face_spot) + vec3f(1.0, 0.85, 0.6) * warm_a
  ) / max(weight, 0.001);
  let out_a = light_a + refract_a * (1.0 - light_a);
  let out_rgb = select(
    vec3f(0.0),
    (light_rgb * light_a + col * refract_a * (1.0 - light_a)) / out_a,
    out_a > 0.001
  );
  return vec4f(clamp(out_rgb, vec3f(0.0), vec3f(1.0)), clamp(out_a, 0.0, 1.0));
}`,
  },
  // Grain and anti-banding over a CSS fill: whole physical pixels, so it does not shimmer. Reads
  // nothing. A press lets light in, so a button wearing it keeps its press feedback.
  grain: {
    defaultIntensity: 1,
    sample: "none",
    readsCorner: true,
    maxSampleOffset: 0,
    source: /* wgsl */ `${HASH}
struct Uniforms {
  amount: f32,
  isDark: f32,
  pressLight: f32,
  // Straight rgba of the grain's tone; alpha 0 is neutral (white and black specks).
  tone: vec4f,
  corner: vec4f,
}
${GEOMETRY}

fn shade(uv: vec2f) -> vec4f {
  let size = max(nsh.size, vec2f(1.0));
  let scale = max(nsh.scale, 1.0);
  let p = (uv - vec2f(0.5)) * size;
  let sd = sd_round_box(p, size * 0.5, uniforms.corner);
  let inside = smoothstep(0.5, -0.5, sd);
  let n = hash(floor(uv * size * scale)) - 0.5;
  let toned = uniforms.tone.a > 0.001;
  // A tone washes the whole face softly and speckles in itself; neutral speckles are white or black.
  let wash_a = select(0.0, clamp(uniforms.amount * 0.65, 0.0, 1.0), toned) * inside;
  let speck_rgb = select(
    select(vec3f(0.0), vec3f(1.0), n > 0.0),
    select(uniforms.tone.rgb * 0.3, mix(uniforms.tone.rgb, vec3f(1.0), 0.5), n > 0.0),
    toned
  );
  let speck_a = clamp(abs(n) * uniforms.amount * 1.6, 0.0, 1.0) * inside;
  let radial = 1.0 - clamp(length((uv - vec2f(0.5)) * 2.0) * 0.5, 0.0, 1.0);
  let press_a = uniforms.pressLight * 0.12 * radial * inside;
  let under_a = clamp(wash_a + speck_a * (1.0 - wash_a), 0.0, 1.0);
  let under_rgb = select(
    vec3f(0.0),
    (uniforms.tone.rgb * wash_a * (1.0 - speck_a) + speck_rgb * speck_a) / under_a,
    under_a > 0.001
  );
  let total_a = clamp(press_a + under_a * (1.0 - press_a), 0.0, 1.0);
  let rgb = select(
    vec3f(0.0),
    mix(under_rgb * under_a, vec3f(1.0), press_a) / total_a,
    total_a > 0.001
  );
  return vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)), total_a);
}`,
  },
};

/**
 * Theme-switch shaders for the kinds that are not a plain fade.
 * Every source defines `fn shade(uv: vec2f) -> vec4f` and reads `nsh.progress`, `sample_from` and `sample_to`.
 */
export const TRANSITION_SHADERS: Record<
  Exclude<ThemeSwitchKind, "none" | "fade">,
  { readonly source: string }
> = {
  dissolve: {
    source: /* wgsl */ `${HASH}
fn shade(uv: vec2f) -> vec4f {
  let n = hash(uv * nsh.size * max(nsh.scale, 1.0));
  let edge = mix(-0.06, 1.06, nsh.progress);
  let t = 1.0 - smoothstep(edge - 0.06, edge + 0.06, n);
  return mix(sample_from(uv), sample_to(uv), t);
}`,
  },
  "radial-wipe": {
    source: /* wgsl */ `
fn shade(uv: vec2f) -> vec4f {
  let aspect = nsh.size.x / max(nsh.size.y, 1.0);
  let p = (uv - vec2f(0.5)) * vec2f(aspect, 1.0);
  let d = length(p);
  let max_d = length(vec2f(aspect * 0.5, 0.5));
  let reach = mix(-0.12, max_d, nsh.progress);
  let t = 1.0 - smoothstep(reach, reach + 0.12, d);
  return mix(sample_from(uv), sample_to(uv), t);
}`,
  },
};

/** A four-component uniform: `vec4f` in WGSL. */
export type Vec4 = readonly [number, number, number, number];

/** The uniforms a built-in surface shader reads: numbers and `vec4f` tuples by struct field name. */
export type SurfaceUniforms = { readonly [field: string]: number | Vec4 };

/** Surface uniforms with reactive `AnimatedNode` values overlaid at render time (`pressLight`, `clearMix`). */
export type DynamicSurfaceUniforms = { readonly [field: string]: number | Vec4 | AnimatedNode };

/** A surface shader ready to hand to a surface renderer (`SurfaceFrame` in `lib/surface`). */
export interface ResolvedSurfaceEffect {
  /** The built-in shader, or `custom` for a texture's own `wgsl`. */
  readonly kind: SurfaceShaderKind | "custom";
  /** WGSL source (`fn shade`). */
  readonly source: string;
  /** Uniforms the source's `struct Uniforms` reads. */
  readonly uniforms: SurfaceUniforms;
  /** How far, in points, samples may reach outside the view. */
  readonly maxSampleOffset: number;
  /** What the shader reads: its children, what is behind the view, or nothing. */
  readonly sample: SurfaceSample;
  /** The shader reads the frame's corner (`uniforms.corner`); `frameUniforms` fills it in. */
  readonly frameCorner: boolean;
}

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** sRGB-encoded component from a linear one. */
const encode = (c: number): number =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

function oklabToRgb(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return [clamp01(encode(r)), clamp01(encode(g)), clamp01(encode(bl))];
}

/** One channel or alpha token: `50%`, `0.5`, or (for 0–255 channels) `128`. */
function component(token: string, scale: number): number {
  const t = token.trim();
  return t.endsWith("%") ? (Number.parseFloat(t) / 100) * scale : Number.parseFloat(t);
}

/** Split top-level comma-separated arguments inside `color-mix(...)` without splitting nested `rgb(...)` / `oklch(...)`. */
function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(input.slice(start).trim());
  return parts;
}

function parseColorMixStop(stop: string): { color: string; pct: number | null } {
  const match = /^(.+?)\s+([0-9.]+)%$/.exec(stop.trim());
  if (!match) return { color: stop.trim(), pct: null };
  const pct = Number.parseFloat(match[2]!);
  return Number.isFinite(pct)
    ? { color: match[1]!.trim(), pct }
    : { color: stop.trim(), pct: null };
}

/**
 * Parse a CSS color into straight 0–1 RGBA, in pure TypeScript (no `nsh`, no DOM). Reads `#rgb`,
 * `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()`, `hsl()`/`hsla()`, `oklch()`, `oklab()`,
 * `color-mix()`, and `transparent`, with comma or space syntax. A color that states no alpha takes
 * `fallbackAlpha`; one that cannot be read is black at `fallbackAlpha`.
 */
export function parseCssColorToRgba(css: string, fallbackAlpha = 1): Vec4 {
  const s = css.trim().toLowerCase();
  const black: Vec4 = [0, 0, 0, fallbackAlpha];
  if (s === "transparent") return [0, 0, 0, 0];
  if (s.startsWith("color-mix(") && s.endsWith(")")) {
    const inner = s.slice("color-mix(".length, -1);
    const args = splitTopLevelCommas(inner);
    if (args.length === 3) {
      const a = parseColorMixStop(args[1]!);
      const b = parseColorMixStop(args[2]!);
      const p1 = a.pct ?? (b.pct === null ? 50 : Math.max(0, 100 - b.pct));
      const p2 = b.pct ?? (a.pct === null ? 50 : Math.max(0, 100 - a.pct));
      const sum = p1 + p2;
      if (sum <= 0) return [0, 0, 0, 0];
      const w1 = p1 / sum;
      const w2 = p2 / sum;
      const alphaScale = Math.min(1, sum / 100);
      const c1 = parseCssColorToRgba(a.color, 1);
      const c2 = parseCssColorToRgba(b.color, 1);
      const outA = (c1[3] * w1 + c2[3] * w2) * alphaScale;
      if (outA <= 0.0001) return [0, 0, 0, 0];
      const r = ((c1[0] * c1[3] * w1 + c2[0] * c2[3] * w2) * alphaScale) / outA;
      const g = ((c1[1] * c1[3] * w1 + c2[1] * c2[3] * w2) * alphaScale) / outA;
      const bl = ((c1[2] * c1[3] * w1 + c2[2] * c2[3] * w2) * alphaScale) / outA;
      return [clamp01(r), clamp01(g), clamp01(bl), clamp01(outA)];
    }
  }
  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (!/^[0-9a-f]+$/.test(hex) || ![3, 4, 6, 8].includes(hex.length)) return black;
    const full = hex.length <= 4 ? hex.replace(/./g, (c) => c + c) : hex;
    const n = (i: number) => Number.parseInt(full.slice(i, i + 2), 16) / 255;
    return [n(0), n(2), n(4), full.length === 8 ? n(6) : fallbackAlpha];
  }
  const m = /^([a-z]+)\(([^)]*)\)$/.exec(s);
  if (!m) return black;
  const parts = m[2]!
    .replace(/\//g, " / ")
    .split(/[\s,]+/)
    .filter(Boolean);
  const slash = parts.indexOf("/");
  const colorParts = slash === -1 ? parts : parts.slice(0, slash);
  const alphaToken =
    slash === -1 ? (colorParts.length === 4 ? colorParts[3] : undefined) : parts[slash + 1];
  const alpha = alphaToken === undefined ? fallbackAlpha : clamp01(component(alphaToken, 1));
  const v = colorParts.slice(0, 3);
  if (v.length < 3 || v.some((t) => Number.isNaN(Number.parseFloat(t)))) return black;
  switch (m[1]) {
    case "rgb":
    case "rgba":
      return [
        clamp01(component(v[0]!, 255) / 255),
        clamp01(component(v[1]!, 255) / 255),
        clamp01(component(v[2]!, 255) / 255),
        alpha,
      ];
    case "hsl":
    case "hsla": {
      const [r, g, b] = hslToRgb(
        ((Number.parseFloat(v[0]!) % 360) + 360) % 360,
        clamp01(component(v[1]!, 1) / (v[1]!.endsWith("%") ? 1 : 100)),
        clamp01(component(v[2]!, 1) / (v[2]!.endsWith("%") ? 1 : 100)),
      );
      return [r, g, b, alpha];
    }
    case "oklab": {
      const [r, g, b] = oklabToRgb(
        component(v[0]!, 1),
        component(v[1]!, 0.4),
        component(v[2]!, 0.4),
      );
      return [r, g, b, alpha];
    }
    case "oklch": {
      const hue = (Number.parseFloat(v[2]!) * Math.PI) / 180;
      const chroma = component(v[1]!, 0.4);
      const [r, g, b] = oklabToRgb(
        component(v[0]!, 1),
        chroma * Math.cos(hue),
        chroma * Math.sin(hue),
      );
      return [r, g, b, alpha];
    }
    default:
      return black;
  }
}

/**
 * Resolve a texture spec that states its own `wgsl` to a surface effect, or `null` when unset. A
 * built-in texture has no shader of its own: `textureChannels` (`materials`) compiles it to the
 * grain and sheen channels. A custom `wgsl` states its own sample budget (default `0`).
 */
export function resolveSurfaceEffect(
  spec: SurfaceTextureSpec | null | undefined,
): ResolvedSurfaceEffect | null {
  if (spec == null || spec.wgsl === undefined) return null;
  return {
    kind: "custom",
    source: spec.wgsl,
    uniforms: { intensity: spec.intensity ?? 1 },
    maxSampleOffset: spec.maxSampleOffset ?? 0,
    sample: spec.sample ?? "none",
    frameCorner: false,
  };
}

/** What a material shader needs beyond the material itself: the colors it mixes in. */
export interface MaterialEffectColors {
  /** The layer's semantic fill, alpha already `tintAlpha`. `optics` transmits it over the refracted backdrop. */
  readonly tint: Vec4;
  /** The grain's tone as straight rgba; absent or alpha 0 is neutral. */
  readonly grainTone?: Vec4;
}

/** The grain shader's effect: noise of `amount` (a `MaterialGrain`) in `tone`, neutral without one. */
export function resolveGrainEffect(
  amount: number,
  mode: Mode,
  tone: Vec4 = [0, 0, 0, 0],
): ResolvedSurfaceEffect {
  const built = SURFACE_SHADERS.grain;
  return {
    kind: "grain",
    source: built.source,
    sample: built.sample,
    frameCorner: true,
    uniforms: {
      amount,
      isDark: mode === "dark" ? 1 : 0,
      pressLight: 0,
      tone,
      corner: [0, 0, 0, 0],
    },
    maxSampleOffset: 0,
  };
}

/**
 * The built-in shader a resolved material's channels ask for in one appearance, or `null` when it
 * has none: `optics` takes the refraction shader, else `grain` the grain shader, and nothing else
 * runs on the GPU. A material with both draws its optics. `calm` is the reduced-motion tier: the
 * static frame stays, and the optics' bend, dispersion and zoom go to nothing.
 */
export function resolveMaterialEffect(
  material: ResolvedMaterial,
  mode: Mode,
  colors: MaterialEffectColors,
  calm = false,
): ResolvedSurfaceEffect | null {
  const o = material.optics;
  if (!o) {
    return material.grain
      ? resolveGrainEffect(material.grain.amount, mode, colors.grainTone)
      : null;
  }
  const built = SURFACE_SHADERS.optics;
  const bend = calm ? 0 : o.bend;
  const dispersion = calm ? 0 : o.dispersion;
  const zoom = calm ? 1 : o.zoom;
  return {
    kind: "optics",
    source: built.source,
    sample: built.sample,
    frameCorner: true,
    uniforms: {
      bevel: o.bevel,
      bend,
      convexity: o.convexity,
      zoom,
      dispersion,
      frost: o.frost,
      frostEdge: o.frostEdge,
      saturation: o.saturation,
      inner: o.inner,
      rimWidth: o.rim.width,
      rimShine: o.rim.shine[mode],
      fresnel: o.fresnel,
      caustic: o.caustic,
      mode: o.mode === "radial" ? 1 : 0,
      isDark: mode === "dark" ? 1 : 0,
      pressLight: 0,
      clearMix: 0,
      adaptive: o.adaptive,
      corner: [0, 0, 0, 0],
      tint: colors.tint,
      light: [0, 0, 0, 0],
    },
    maxSampleOffset:
      Math.ceil(bend * (1 + dispersion)) +
      Math.ceil(o.frost * Math.max(o.frostEdge, 1)) +
      (zoom === 1 ? 0 : 24),
  };
}

/**
 * The uniforms a frame hands its shader: the effect's own, the radii the frame draws when the
 * shader reads its corner, and `extraUniforms` — the dynamic ones a press moves (`pressLight`,
 * `clearMix`) — on top.
 */
export function frameUniforms(
  effect: ResolvedSurfaceEffect,
  style: StyleProp<ViewStyle> | undefined,
  extraUniforms?: DynamicSurfaceUniforms,
): DynamicSurfaceUniforms {
  const withCorner: DynamicSurfaceUniforms = effect.frameCorner
    ? { ...effect.uniforms, corner: resolveFrameCorners(style) }
    : effect.uniforms;
  return extraUniforms ? { ...withCorner, ...extraUniforms } : withCorner;
}

/** WGSL for a theme-switch kind, or `null` for `"none"` and `"fade"`. */
export function resolveTransitionShader(kind: ThemeSwitchKind): string | null {
  switch (kind) {
    case "none":
    case "fade":
      return null;
    case "dissolve":
    case "radial-wipe":
      return TRANSITION_SHADERS[kind].source;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}
