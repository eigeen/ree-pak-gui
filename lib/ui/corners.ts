/**
 * The corner a frame draws, as the surface shader that paints it reads it.
 *
 * A style states a radius in points. `CAPSULE_RADIUS` is the library's capsule marker (`"full"` in
 * a control slot); the shader cannot know the frame's size when the style is resolved, so a capsule
 * crosses as `CAPSULE_CORNER` and the shader takes half the frame's shorter side at draw time.
 */
import type { StyleProp, ViewStyle } from "nsh";

/** A radius this large draws a full capsule (`"full"` in a control slot). */
export const CAPSULE_RADIUS = 999;

/** `uniforms.corner` for a capsule corner: the shader uses half the frame's shorter side. */
export const CAPSULE_CORNER = -1;

/** Top-left, top-right, bottom-right, bottom-left radii in points (a WGSL `vec4f`'s components). */
export type FrameCorners = readonly [number, number, number, number];

/** The corner fields a frame's style may state. */
type CornerStyle = Pick<
  ViewStyle,
  | "borderRadius"
  | "borderTopLeftRadius"
  | "borderTopRightRadius"
  | "borderBottomRightRadius"
  | "borderBottomLeftRadius"
>;

const PER_CORNER_KEYS = [
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomRightRadius",
  "borderBottomLeftRadius",
] as const satisfies readonly (keyof CornerStyle)[];

function normalizeCorner(radius: number): number {
  if (!Number.isFinite(radius)) return 0;
  return radius >= CAPSULE_RADIUS ? CAPSULE_CORNER : Math.max(radius, 0);
}

/**
 * Read the corner radii a frame's style draws: nested styles are read in order (a later one wins),
 * a per-corner value beats the flat `borderRadius` on the same style object (while a later
 * `borderRadius` overrides earlier per-corner values), and an absent or non-finite one is square.
 * Finite capsule radii become `CAPSULE_CORNER`.
 */
export function resolveFrameCorners(style: StyleProp<ViewStyle> | undefined): FrameCorners {
  const corners: [number, number, number, number] = [0, 0, 0, 0];
  const read = (part: StyleProp<ViewStyle>) => {
    if (part == null || part === false) return;
    if (Array.isArray(part)) {
      for (const item of part) read(item);
      return;
    }
    const fields = part as CornerStyle;
    if (fields.borderRadius !== undefined) {
      const r = normalizeCorner(fields.borderRadius);
      corners[0] = r;
      corners[1] = r;
      corners[2] = r;
      corners[3] = r;
    }
    for (let i = 0; i < PER_CORNER_KEYS.length; i++) {
      const value = fields[PER_CORNER_KEYS[i]!];
      if (value !== undefined) corners[i] = normalizeCorner(value);
    }
  };
  read(style);
  return corners;
}
