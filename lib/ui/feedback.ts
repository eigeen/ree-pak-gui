// The focus ring as classes, and the disabled looks, read once from the theme's `feedback`. The
// ring itself, as a style, is the theme's (`feedback.focusRing`).
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { ViewStyle } from "nsh";

import {
  activeSpec,
  colors,
  feedback,
  HALO_ALPHA,
  resolveColor,
  RING_SEPARATOR,
  type FocusRingValues,
} from "./theme";
import { lookClasses, stateClass, type LookVariant } from "./look";

/** The states a focus ring can hang on. */
export type FocusState = "focus" | "focus-within" | "focus-visible";

/** The theme role a ring draws in: the accent `ring`, a field's `primary`, or the danger tone. */
export type FocusTone = "ring" | "primary" | "destructive";

/** Options of `focusRingClass`. */
export interface FocusRingClassOptions {
  /** The role the ring draws in: `ring` by default. */
  tone?: FocusTone;
  /** Where the ring sits; the theme's offset by default. */
  offset?: number;
  /** Draw the ring inside the node: its offset is its width, negated. */
  inset?: boolean;
  /** Draw another ring than the active `feedback.focus` (a field's primary outline). */
  values?: FocusRingValues;
  /** Include the invisible ring at rest, so a field's edge can fade into it. */
  rest?: boolean;
}

/** The ring the theme states, or the one a control passed. */
const activeRing = (values?: FocusRingValues): FocusRingValues =>
  values ?? activeSpec().feedback.focus;

/** The ring's offset: inside by its width, or the theme's / the caller's own. */
const ringOffset = (ring: FocusRingValues, o?: { offset?: number; inset?: boolean }): number =>
  o?.inset ? -ring.width : (o?.offset ?? ring.offset);

/** A resolved colour as a Tailwind arbitrary value (its spaces become underscores). */
const arbitraryColor = (color: string): string => color.replace(/\s+/g, "_");

/**
 * The same ring as classes in `state`, for a node that takes only classes: generated from the
 * theme's style, width and offset, so a Material outline keeps its offset and a WinUI double ring
 * its separator. `rest` keeps the ring invisible at rest (a field whose edge fades into it).
 */
export function focusRingClass(
  state: FocusState = "focus-visible",
  o?: FocusRingClassOptions,
): string {
  const ring = activeRing(o?.values);
  const tone = o?.tone ?? "ring";
  const offset = ringOffset(ring, o);
  const focusOffset = ring.style === "double" ? offset + RING_SEPARATOR : offset;
  const prefix = o?.rest ? "" : `${state}:`;
  const parts = [
    `${prefix}outline-[${ring.width}px]`,
    `${prefix}outline-offset-[${o?.rest ? offset : focusOffset}px]`,
  ];
  if (o?.rest) parts.push(`outline-${tone}/0`);
  if (ring.style === "halo") {
    parts.push(`${state}:outline-${tone}/[${HALO_ALPHA}]`);
    return parts.join(" ");
  }
  parts.push(`${state}:outline-${tone}`);
  if (ring.style === "double") {
    const inner = resolveColor(activeSpec().feedback.focus.innerColor) ?? colors.card;
    // At rest the base offset is the plain one; the ring's own offset and its separator show
    // with the state. With no rest states, the base offset already carries `focusOffset`.
    if (o?.rest) parts.push(`${state}:outline-offset-[${focusOffset}px]`);
    parts.push(`${state}:shadow-[0_0_0_${RING_SEPARATOR}px_${arbitraryColor(inner)}]`);
  }
  return parts.join(" ");
}

/**
 * A disabled control's content fade: `feedback.disabled.contentOpacity` (50%, 40%, 38% or 36%,
 * whichever the theme states), for a control that keeps its face.
 */
export function disabledStyle(): ViewStyle {
  return { opacity: feedback.disabled.contentOpacity };
}

/** The fade where the theme keeps the face, nothing where `disabledFace()` replaces it. */
export function disabledFade(): ViewStyle {
  return feedback.disabled.replaceFace ? {} : disabledStyle();
}

/**
 * The face a disabled control turns over to where the theme states one (`feedback.disabled.
 * replaceFace`), else `null`: a filled button's or a field's box becomes the theme's disabled
 * surface instead of fading its content.
 */
export function disabledFace(): ViewStyle | null {
  return feedback.disabled.replaceFace ? feedback.disabled.style : null;
}

/**
 * The same fade as a class in `state` (`disabled`, or `group-disabled` for a row's content), for a
 * node that takes only classes.
 */
export function disabledClass(state = "disabled"): string {
  return `${state}:opacity-[${feedback.disabled.contentOpacity}]`;
}

/**
 * A pressed row's dim as a class in `state` (`active`, or `group-active` for a mark inside a
 * pressed row), at `feedback.passive.pressedOpacity`, for a node that takes only classes.
 */
export function pressedClass(state = "active"): string {
  return `${state}:opacity-[${feedback.passive.pressedOpacity}]`;
}

/**
 * The ink a fill brings, as a class in `state` — nothing where the ink is the page's own, since that
 * class would say nothing and would still outrank an app's plain class on the same row.
 */
export function fillInkClass(ink: string | undefined, state?: LookVariant): string {
  if (!ink || ink === resolveColor(colors.foreground)) return "";
  const plain = lookClasses({ color: ink }).class;
  return state ? stateClass(plain, state) : plain;
}
