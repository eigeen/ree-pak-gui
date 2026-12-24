/**
 * Shape, type, stroke and dimension metrics read from the active spec and `theme.json`.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */
import { pixelRatio, type TextStyle, type ViewStyle } from "nsh";

import { CAPSULE_RADIUS } from "../corners";
import { SHARED_TYPE_SCALE, type SlotCorner, type TypeRole } from "../schema";
import { controlHeights, controlSpacing } from "../terminal-metrics";
import { colors, readToken } from "./colors";
import { activeSpec, readTiered, terminal, TERMINAL_COLUMN, TERMINAL_ROW, tier } from "./state";

/** Corner radii by layer, read reactively from `theme.json` + active `ThemeSpec`. */
export const shape = {
  get control(): number {
    return readToken("radius-md") as number;
  },
  get container(): number {
    return readToken("radius-lg") as number;
  },
  get modal(): number {
    return readToken("radius-xl") as number;
  },
  get curve(): "continuous" | "circular" {
    return activeSpec().tokens.radius.curve;
  },
};

/** Border curve matching active theme (`"continuous"` or `"circular"`). */
export const cornerCurve: ViewStyle = {
  get borderCurve() {
    return shape.curve;
  },
};

/** Concentric rounded border radius (`Math.max(radius - inset, 0)`). */
export function rounded(radius: number, inset = 0): ViewStyle {
  return { borderRadius: Math.max(radius - inset, 0), ...cornerCurve };
}

export function resolveCorner(raw: SlotCorner): number {
  if (raw === "full") return CAPSULE_RADIUS;
  if (raw === "container") return shape.container;
  if (raw === "control") return shape.control;
  return raw;
}

/** Button corner radius for `"sm" | "default" | "lg"` at current tier. */
export function buttonCorner(size: "sm" | "default" | "lg"): number {
  const step = size === "default" ? "md" : size;
  return resolveCorner(readTiered(activeSpec().controls.button.corner[step]));
}

/** Shared typography sizes + per-theme fontWeight/letterSpacing (`ADR 0009`). */
export const font = {
  /** The app's text at the size the user chose, over the size written. */
  scale: () => (readToken("text-body") as number) / SHARED_TYPE_SCALE.body.fontSize.pointer,
  size: (role: TypeRole) => SHARED_TYPE_SCALE[role].fontSize[tier] * font.scale(),
  lineHeight: (role: TypeRole) => SHARED_TYPE_SCALE[role].lineHeight[tier] * font.scale(),
  weight: (role: TypeRole) =>
    activeSpec().metrics.typography[role].fontWeight as NonNullable<TextStyle["fontWeight"]>,
  letterSpacing: (role: TypeRole) => activeSpec().metrics.typography[role].letterSpacing,
  get sans(): string {
    // NSH leaves a generic `system-ui` out of `Tokens` (the system font). Built-in
    // themes write that default; a missing token falls back.
    return (readToken("font-sans") as string | undefined) ?? "system-ui";
  },
  get mono(): string {
    return (readToken("font-mono") as string | undefined) ?? "monospace";
  },
};

/**
 * A stroke's width in points, on whole device pixels: a line the theme states under a point is the
 * thinnest a screen draws, so it is exactly one device pixel at any density (`1 / pixelRatio()`);
 * one point and wider round to the nearest whole device pixel, never below one. A stated `0` stays
 * `0` (the slot draws no stroke).
 */
export function snapStroke(points: number): number {
  if (!(points > 0)) return 0;
  const ratio = pixelRatio();
  if (points < 1) return 1 / ratio;
  return Math.max(1, Math.round(points * ratio)) / ratio;
}

/** Stroke widths in points: `hairline`, the thinnest line, and `control`, a control's edge. */
export const stroke = {
  get hairline() {
    return snapStroke(activeSpec().metrics.stroke.hairline);
  },
  get control() {
    return snapStroke(activeSpec().metrics.stroke.control);
  },
};

/**
 * Control heights by size (`sm`, `md`, `lg`). The active tier's heights, or one character row in
 * the terminal (`TERMINAL_ROW`).
 */
export const controlHeight = {
  get sm() {
    return controlHeights(terminal, activeSpec().metrics.height[tier], TERMINAL_ROW).sm;
  },
  get md() {
    return controlHeights(terminal, activeSpec().metrics.height[tier], TERMINAL_ROW).md;
  },
  get lg() {
    return controlHeights(terminal, activeSpec().metrics.height[tier], TERMINAL_ROW).lg;
  },
};

/** Icon sizes by size (`sm`, `md`, `lg`) at active tier. */
export const iconSize = {
  get sm() {
    return activeSpec().metrics.icon[tier].sm;
  },
  get md() {
    return activeSpec().metrics.icon[tier].md;
  },
  get lg() {
    return activeSpec().metrics.icon[tier].lg;
  },
};

/** Minimum touch/pointer hit target size at active tier. */
export const hitTarget = (): number => activeSpec().metrics.hit[tier];

/**
 * Grouped metrics namespace (`metrics.height`, `metrics.icon`, `metrics.stroke`, `metrics.font`, etc.).
 * In the terminal `height` is one character row on every step and `control` is one character column
 * of padding and gap. Other idioms return the active tier's objects unchanged.
 */
export const metrics = {
  get height() {
    return controlHeights(terminal, activeSpec().metrics.height[tier], TERMINAL_ROW);
  },
  get icon() {
    return activeSpec().metrics.icon[tier];
  },
  get density() {
    return activeSpec().metrics.density[tier];
  },
  get control() {
    return controlSpacing(terminal, activeSpec().metrics.control[tier], TERMINAL_COLUMN);
  },
  get item() {
    return activeSpec().metrics.item[tier];
  },
  get hit() {
    return activeSpec().metrics.hit[tier];
  },
  stroke,
  font,
};

/** System navigation header style across platforms. */
export const header = {
  get headerStyle() {
    return {
      backgroundColor: colors.background,
      color: colors.foreground,
      tintColor: colors.primary,
    };
  },
};
