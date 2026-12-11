// The look layer's pure helpers: class merging (`mergeClasses`, `joinClass`), a style's fill, edge,
// corner, ink and opacity as classes (`lookClasses`, `lookStateClass`, `inkClass`), a class string
// under a state (`stateClass`), a weight or a tint as a class, a stroke as a class
// (`strokeWidthClass`, `hairlineSize`), and the `accessibilityState` a part reports (`stateProps`).
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { AccessibilityState, ImageStyle, TextStyle, ViewProps, ViewStyle } from "nsh";

/**
 * A selection's highlight as a class on the view around the text (`selection:bg-*`): the primary at
 * 25%, the tint `editorClasses.selection` gives a chosen passage and the one every field hands its
 * text (`fieldText`'s `selectionColor`). A view wears it whether or not it is `selectable`: the
 * texts inside a selectable view, and the ones that select on their own (`userSelect: "text"`),
 * take the nearest view's color.
 */
export const selectionClass = "selection:bg-primary/25";

/** A part's classes by name (`RichEditorClasses`'s `nodes`, `marks`): a node type's, a mark's. The
 * map an app writes to restyle one node or mark and keep the look's others, through
 * `mergeClasses`. */
export type PartMap = { [name: string]: string | null | undefined };

/** A part's classes: the classes themselves, or a map of them by name, as a rich document has. */
type PartClasses = string | PartMap | null | undefined;

/**
 * `consumer` over `base`, part by part: a string goes after ours, `null` drops ours, and a part it
 * leaves out (or `undefined`) keeps ours. A part that is a map (`RichEditorClasses`'s `nodes`,
 * `marks`) merges name by name the same way, so the app overrides one node or mark and keeps the
 * look's others.
 */
export function mergeClasses<C extends { [K in keyof C]?: PartClasses }>(
  base: C,
  consumer?: C | null,
): C {
  if (consumer == null) return base;
  const merged: C = { ...base };
  for (const key of Object.keys(consumer) as (keyof C)[]) {
    const next = consumer[key];
    if (next === undefined) continue;
    if (next === null) {
      delete merged[key];
      continue;
    }
    const prior = merged[key];
    merged[key] = (
      typeof next === "string"
        ? (joinClass(typeof prior === "string" ? prior : "", next) ?? "")
        : mergePartMap(typeof prior === "object" && prior !== null ? prior : undefined, next)
    ) as C[keyof C];
  }
  return merged;
}

/** `consumer`'s classes over `base`'s, name by name, as `mergeClasses` merges the parts themselves. */
function mergePartMap(base: PartMap | undefined, consumer: PartMap): PartMap {
  const merged: PartMap = { ...base };
  for (const [name, classes] of Object.entries(consumer)) {
    if (classes === undefined) continue;
    if (classes === null) {
      delete merged[name];
      continue;
    }
    const prior = merged[name];
    merged[name] = joinClass(prior, classes) ?? "";
  }
  return merged;
}

/**
 * `base`'s classes with `extra`'s after them: no `extra` keeps `base` as it is, and a `base` that
 * is absent leaves `extra` alone (a part with no default class of its own). An empty string is
 * absent too, so a look that says it has no class never drops the one it is joined with.
 */
export function joinClass(base: string, extra?: string | null): string;
export function joinClass(
  base: string | null | undefined,
  extra?: string | null,
): string | undefined;
export function joinClass(
  base: string | null | undefined,
  extra?: string | null,
): string | undefined {
  const prior = base || undefined;
  const next = extra || undefined;
  if (prior && next) return `${prior} ${next}`;
  return next ?? prior;
}

/**
 * A state a look's classes can carry: NSH's own state variants, which follow the view's
 * `accessibilityState` and pointer. A class under one applies only in that state.
 */
export type LookState =
  | "aria-busy"
  | "aria-invalid"
  | "hover"
  | "active"
  | "focus"
  | "focus-visible"
  | "focus-within"
  | "disabled"
  | "selected"
  | "checked"
  | "indeterminate"
  | "aria-pressed"
  | "aria-expanded";

/**
 * A variant a look's classes can carry: a state of its own, a state of the group around it
 * (`group-hover:`, `group-focus-visible:`), or the state of an ancestor that enables it
 * (`enabled:hover:`).
 */
export type LookVariant = LookState | `group-${LookState}` | `enabled:${LookState}`;

/** A look's style keys an app restyles with `class`, and the class each becomes. */
const CLASS_KEYS = {
  // physical: a map from the style keys a look writes to their classes, which keep the same side
  backgroundColor: "bg",
  // Gradients as `bg-[linear-gradient(…)]`; `none` clears them as `bg-none`.
  backgroundImage: "bg",
  borderColor: "border",
  borderTopColor: "border-t",
  borderRightColor: "border-r",
  borderBottomColor: "border-b",
  borderLeftColor: "border-l",
  borderStartColor: "border-s",
  borderEndColor: "border-e",
  borderWidth: "border",
  borderTopWidth: "border-t",
  borderRightWidth: "border-r",
  borderBottomWidth: "border-b",
  borderLeftWidth: "border-l",
  borderStartWidth: "border-s",
  borderEndWidth: "border-e",
  borderRadius: "rounded",
  borderTopLeftRadius: "rounded-tl",
  borderTopRightRadius: "rounded-tr",
  borderBottomRightRadius: "rounded-br",
  borderBottomLeftRadius: "rounded-bl",
  borderTopStartRadius: "rounded-ss",
  borderTopEndRadius: "rounded-se",
  borderBottomStartRadius: "rounded-es",
  borderBottomEndRadius: "rounded-ee",
  color: "text",
  // A weight is a class too, so an app's `font-…` (plain or under a state) restyles a label.
  fontWeight: "font",
  tintColor: "tint",
  opacity: "opacity",
} as const;

/** The style keys a look can write as a class. */
type ClassKey = keyof typeof CLASS_KEYS;

/**
 * The `tint-*` classes in `classes` (any state variant of them too): an app's class on a control
 * that holds an icon, cut down to what recolours the icon. A tint is not inherited, so it must sit
 * on the icon itself; a control hands this much of its class to its icon and keeps the rest.
 */
export function tintClass(classes?: string | null): string | undefined {
  const names = (classes ?? "")
    .split(/\s+/)
    .filter((name) => name.slice(name.lastIndexOf(":") + 1).startsWith("tint-"));
  return names.length ? names.join(" ") : undefined;
}

/** Keys whose number is a plain number, not a length (`px`). */
const UNITLESS = new Set<ClassKey>(["opacity", "fontWeight"]);

/**
 * A font weight as the class that states it: `font-[600]` for a number, `font-bold` for one of
 * React Native's words. The theme states weights on roles, so a look's label takes its weight the
 * way it takes its ink — as a class the app's `font-…` after it, or under a state, can restyle.
 */
export function weightClass(
  weight: TextStyle["fontWeight"] | null,
  state?: string,
): string | undefined {
  if (weight === undefined || weight === null) return undefined;
  const points = typeof weight === "number" ? weight : Number(weight);
  const base = Number.isFinite(points) ? `font-[${points}]` : `font-${weight}`;
  return state ? `${state}:${base}` : base;
}

/**
 * A class string under `state`, every class prefixed (`bg-primary/12` → `selected:bg-primary/12`):
 * for a look whose classes are already written as a string, where `lookClasses` would need a style.
 * An absent string stays empty. The view must carry the matching `accessibilityState` for the
 * variant to apply.
 */
export function stateClass(classes: string | null | undefined, state: LookVariant): string {
  return (classes ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((name) => `${state}:${name}`)
    .join(" ");
}

/**
 * The classes of `style` under `state` while `on`, and none while off: for a part whose state the
 * app reads itself, not one NSH marks on it (a radio's decorative ring inside the ring's item).
 * The fill still arrives as a class, so an app's `class` on the part restyles it.
 */
export function lookStateClass<T extends ViewStyle | TextStyle | ImageStyle>(
  style: T | null | undefined,
  on: boolean,
  state?: LookState,
): string {
  return on ? lookClasses(style, state).class : "";
}

/**
 * The class a text or icon colour becomes, under `state` when given: `lookClasses({ color }, state)`
 * for the call sites that have nothing else to split.
 */
export function inkClass(color: TextStyle["color"], state?: LookState): string {
  return lookClasses({ color }, state).class;
}

/**
 * A look's style split in two: the fill, edge, corner, ink and opacity as classes (under `state`,
 * when given), and what is left over as `rest`. A caller applies BOTH: `class` on the view and
 * `rest` as its style, or the part of the look a class could not say (shadows, transforms,
 * materials, layout) is lost. For a state call, `rest` is that state's remainder: the keys of
 * `style` that did not become a class under the state, to be applied as that state's own style.
 * An app's `class` comes after a component's classes and wins over them, as a later class does;
 * `rest` as style would win over every class, so a look keeps in it only what a class cannot say.
 */
export function lookClasses<T extends ViewStyle | TextStyle | ImageStyle>(
  style: T | null | undefined,
  state?: LookState,
): { class: string; rest: T | undefined } {
  if (!style) return { class: "", rest: undefined };
  const names: string[] = [];
  const rest: Record<string, unknown> = {};
  let restCount = 0;
  for (const [key, value] of Object.entries(style)) {
    // `hasOwn`, so a style key such as `constructor` is never read off the object's prototype.
    const prefix = Object.hasOwn(CLASS_KEYS, key) ? CLASS_KEYS[key as ClassKey] : undefined;
    if (prefix === undefined || value === undefined || value === null) {
      if (value !== undefined) {
        rest[key] = value;
        restCount++;
      }
      continue;
    }
    if (typeof value === "number") {
      names.push(`${prefix}-[${value}${UNITLESS.has(key as ClassKey) ? "" : "px"}]`);
    } else if (typeof value === "string") {
      const arbitrary = value.trim().replace(/\s+/g, "_");
      names.push(
        key === "backgroundImage" && arbitrary === "none"
          ? `${prefix}-none`
          : `${prefix}-[${arbitrary}]`,
      );
    } else {
      rest[key] = value;
      restCount++;
    }
  }
  const at = state ? `${state}:` : "";
  return {
    class: names.map((name) => at + name).join(" "),
    rest: restCount ? (rest as T) : undefined,
  };
}

/** The sides a stroke class names: the two logical ones mirror, the four physical ones do not. */
export type StrokeSide = "all" | "top" | "right" | "bottom" | "left" | "start" | "end";

/**
 * Each side's style key, as `lookClasses` writes it. A lookup table, not a style: the physical keys
 * are named so a caller can ask for one deliberately.
 */
// physical: the table names both kinds of side, so a caller chooses; nothing here lays anything out
const STROKE_KEYS = {
  all: "borderWidth",
  top: "borderTopWidth",
  right: "borderRightWidth",
  bottom: "borderBottomWidth",
  left: "borderLeftWidth",
  start: "borderStartWidth",
  end: "borderEndWidth",
} as const;

/**
 * A stroke on `side` at `width` points, as a class (`border-b-[0.5px]`): pass `stroke.hairline` for a
 * rule or a frame a class draws, `stroke.control` for a control's own edge. Tailwind's bare `border`
 * and `border-b` pin one point, which is not the theme's line on a theme that states another (Apple's
 * hairline is half a point). The colour comes after it (`border-line`, `border-input`). The width is
 * the caller's: this module is the zero layer and reads no theme of its own.
 */
export function strokeWidthClass(side: StrokeSide, width: number): string {
  return lookClasses({ [STROKE_KEYS[side]]: width } as ViewStyle).class;
}

/**
 * A hairline at `width` points as the height of a rule drawn as a box (`h-[0.5px]`), or as its width
 * for a vertical rule (`w-[0.5px]`), for a line whose colour comes as a background (`bg-line`).
 */
export function hairlineSize(width: number, axis: "height" | "width" = "height"): string {
  return `${axis === "height" ? "h" : "w"}-[${width}px]`;
}

/** A value, or a function read where it is used (so a spread keeps following a signal). */
type OrGetter<T> = T | undefined | (() => T | undefined);

const read = <T>(value: OrGetter<T>): T | undefined =>
  typeof value === "function" ? (value as () => T | undefined)() : value;

/**
 * What a self-drawn part tells assistive technology: its `accessibilityState`, plus — for a layer
 * drawn only so a state class applies, not for the user — the two props that keep it out of the
 * accessibility tree. One writer for every part that states its own state, so a new part cannot
 * forget either half.
 *
 * Spread it into a view (`{...stateProps({ selected })}`). Each prop is a getter, and a state or
 * option given as a function is read then, so the spread keeps following a signal and the app's
 * props changed after mount: pass `() => ({ expanded: ctx.open() })`, not a value computed before
 * the press.
 *
 * The app's own `accessibilityState` (when a part forwards it) is merged after ours and wins, as
 * the app's props do everywhere else.
 */
export function stateProps(
  state: OrGetter<AccessibilityState>,
  options?: { decorative?: OrGetter<boolean>; accessibilityState?: OrGetter<AccessibilityState> },
): Pick<
  ViewProps,
  "accessibilityState" | "accessibilityElementsHidden" | "importantForAccessibility"
> {
  return {
    get accessibilityState() {
      const own = read(state) ?? {};
      const app = read(options?.accessibilityState);
      return app ? { ...own, ...app } : own;
    },
    get accessibilityElementsHidden() {
      return read(options?.decorative);
    },
    get importantForAccessibility() {
      const decorative = read(options?.decorative);
      return decorative === undefined ? undefined : decorative ? "no-hide-descendants" : "auto";
    },
  };
}
