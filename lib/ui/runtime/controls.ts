/**
 * The 14 control recipes, resolved from the active spec by a typed resolver per slot.
 *
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */
import type { ViewStyle } from "nsh";

import type { ColorExpr, ControlsSpec, ModeOrFlat, SlotSize, TrackSpec } from "../schema";
import { colors, pairedInk, resolveColor, resolveTokenAliases, tints } from "./colors";
import { buttonCorner, resolveCorner, shape, snapStroke, stroke } from "./metrics";
import { activeSpec, cache, readMode, readTiered } from "./state";
import {
  compileSurfaceLayer,
  type EdgeSides,
  faceColor,
  mergeSurfaceSpec,
  optionalEdgeShadow,
  resolveEdge,
  resolveFaceExpr,
  resolveShadow,
  type ResolvedFace,
  type ResolvedSurface,
  surfaceShadow,
} from "./surfaces";

/** A track as a component draws it: its parts, and the style that paints them. */
export interface ResolvedTrack {
  /** The fill; `null`, none. */
  readonly face: string | null;
  /** The edge's colour; `null`, none. */
  readonly edge: string | null;
  readonly corner: number;
  /**
   * The fill, the edge and the shade, each only when the theme draws it: a part a theme writes
   * `"none"` sets no style, so a component spreads this and adds only its own geometry.
   */
  readonly style: ViewStyle;
}

/** One reading for every track (`tabs.track`, `toolbar.track`). */
function resolveTrack(t: TrackSpec): ResolvedTrack {
  const face = faceColor(t.face);
  const edge = t.edge.color === "none" ? null : resolveColor(t.edge.color);
  const width = snapStroke(readTiered(t.edge.width));
  const shadow = t.shade === "none" ? undefined : surfaceShadow(t.shade);
  return {
    face,
    edge,
    corner: resolveCorner(t.corner),
    style: {
      ...(face === null ? {} : { backgroundColor: face }),
      ...(edge === null ? { borderWidth: 0 } : { borderWidth: width, borderColor: edge }),
      ...(shadow === undefined ? {} : { boxShadow: shadow }),
    },
  };
}

function resolveBoxSize(
  raw: SlotSize | { readonly pointer: SlotSize; readonly touch: SlotSize },
  fallback?: readonly [number, number],
): readonly [number, number] {
  const val = readTiered(raw);
  if (val === "same") {
    if (!fallback) throw new Error("`same` size requires a resting thumb size");
    return fallback;
  }
  return typeof val === "number" ? [val, val] : val;
}

/**
 * A color expression as a Tailwind arbitrary color, so the class itself names the active
 * palette's color. The resolver already applies the theme's tint alpha and aliases, and its
 * result is read from the token table, so switching the palette re-tints every row that wears it.
 * Underscores stand in for the spaces an arbitrary class cannot hold.
 */
function paintClass(
  color: ModeOrFlat<ColorExpr>,
  variant: "bg" | "border",
  state?: "focus" | "hover" | "selected",
): string {
  const resolved = resolveColor(color) ?? colors.primary;
  return `${state ? `${state}:` : ""}${variant}-[color:${resolved.replace(/\s+/g, "_")}]`;
}

/**
 * A resolved stroke color as a Tailwind arbitrary border class: every resolved value is a color
 * the class can name, a palette token's value and an `oklch()` literal alike. `null` draws
 * `transparent`. Underscores stand in for the spaces an arbitrary class cannot hold.
 */
function edgeClass(color: string | null, side: "all" | "bottom"): string {
  if (color === null) return side === "bottom" ? "border-b-transparent" : "border-transparent";
  const utility = side === "bottom" ? "border-b" : "border";
  return `${utility}-[color:${color.replace(/\s+/g, "_")}]`;
}

/** Resolved edge width and stroke color; `color: null` draws no edge. */
export interface ResolvedEdge {
  readonly width: number;
  readonly color: string | null;
}

/** The choice's edge in both states: the disabled box states its own or draws none. */
export interface ResolvedChoiceEdge extends ResolvedEdge {
  readonly disabledColor: string | null;
}

/** The switch's edge: one color, a width per state. */
export interface ResolvedSwitchEdge {
  readonly off: number;
  readonly on: number;
  readonly color: string | null;
}

/**
 * Strongly typed reactive reader for every control group in `controls` (`docs/theme.md`).
 */
export function control<K extends keyof ResolvedControlMap>(name: K): ResolvedControlMap[K] {
  const m = cache();
  const cached = m.controls[name];
  if (cached !== undefined) return cached;
  const out = RESOLVERS[name](activeSpec().controls);
  m.controls[name] = out;
  return out;
}

type ResolverMap = {
  readonly [K in keyof ResolvedControlMap]: (controls: ControlsSpec) => ResolvedControlMap[K];
};

const RESOLVERS: ResolverMap = {
  button(c) {
    const b = c.button;
    const shadeStyle = b.shade === "none" ? "none" : (surfaceShadow(b.shade) ?? "none");
    const secFace = resolveFaceExpr(readMode(b.secondary.face));
    const secEdge = b.secondary.edge === "none" ? null : resolveEdge(b.secondary.edge);
    const outFace = resolveFaceExpr(readMode(b.outline.face));
    const outEdge = resolveEdge(b.outline.edge) ?? { borderColor: colors.border };
    const edgeStyle = (e: { borderColor: string } & EdgeSides): ViewStyle => ({ ...e });
    const pressFace = resolveFaceExpr(b.pressed.face);
    const desEdge = b.destructive.edge === "none" ? null : resolveColor(b.destructive.edge);
    return {
      corner: buttonCorner,
      shadow: shadeStyle,
      pressed: {
        style: {
          borderColor: "transparent",
          boxShadow: "none",
          ...(pressFace?.style ?? {}),
        } satisfies ViewStyle,
        ink: resolveColor(b.pressed.ink) ?? colors.primaryForeground,
        face: pressFace,
      },
      secondary: {
        style: {
          ...(secFace?.style ?? {}),
          ...(secEdge ? edgeStyle(secEdge) : { borderColor: "transparent" }),
          boxShadow: shadeStyle,
        } satisfies ViewStyle,
        face: secFace,
        /**
         * Its content's ink: the face's own where it is a surface (`surface(role).ink`), the pair the
         * theme names where it fills with `secondary` itself, else the text's.
         */
        ink: secFace?.ink ?? pairedInk(secFace?.color, "secondary") ?? colors.foreground,
      },
      outline: { face: outFace?.color ?? null, resolvedFace: outFace, edge: edgeStyle(outEdge) },
      outlineEdge: outEdge.borderColor,
      destructive: {
        edge: desEdge,
        style: {
          backgroundColor: tints.destructive,
          borderColor: desEdge ?? "transparent",
          ...(b.shade === "none" ? {} : { boxShadow: shadeStyle }),
        } satisfies ViewStyle,
        ink: colors.destructive,
      },
    };
  },
  badge(c) {
    const f = c.badge.field;
    return {
      corner: resolveCorner(c.badge.corner),
      field: {
        corner: resolveCorner(f.corner),
        face: resolveColor(f.face),
        edge: resolveColor(f.edge),
      },
    };
  },
  field(c) {
    const f = c.field;
    const edges = f.edge.sides ? ("all" as const) : ("bottom" as const);
    const sideColor = edges === "all" ? (resolveColor(f.edge.color) ?? colors.input) : null;
    const bottomColor = resolveColor(f.edge.bottom) ?? colors.input;
    return {
      trigger: f.trigger,
      edges,
      width: stroke.control,
      radius: shape.control,
      // Structural rule: underline fields always have flat bottom corners (0).
      bottomRadius: edges === "bottom" ? 0 : shape.control,
      sideColor,
      sideClass: edgeClass(sideColor, "all"),
      bottomColor,
      bottomClass: edgeClass(bottomColor, "bottom"),
      face: resolveColor(f.face) ?? colors.card,
      hoverFace: resolveColor(f.hover.face),
      focusFace: resolveColor(f.focus.face),
      shadow: f.shade === "none" ? "none" : (surfaceShadow(f.shade) ?? "none"),
      focusLine: f.focus.line,
      focusWidth: f.focus.width,
      focusUsesRing: f.focus.color === "ring",
    };
  },
  choice(c) {
    const ch = c.choice;
    const size = readTiered(ch.size);
    const box = readTiered(ch.box);
    const corner = resolveCorner(readTiered(ch.corner));
    const edgeColor = resolveColor(ch.edge.color);
    // An edge the theme leaves out is the enabled one; `"none"` is a disabled box with no edge.
    const disabledColor =
      ch.edge.disabled === undefined ? edgeColor : resolveColor(ch.edge.disabled);
    const checkedFace = resolveFaceExpr(ch.checked.face);
    const radioFace = resolveFaceExpr(ch.radio.checked.face);
    return {
      size,
      box,
      corner,
      cell: resolveCorner(ch.cell),
      face: faceColor(ch.face),
      shadow: ch.shade === "none" ? "none" : (surfaceShadow(ch.shade) ?? "none"),
      edge: {
        width: edgeColor === null ? 0 : snapStroke(readTiered(ch.edge.width)),
        color: edgeColor,
        disabledColor,
      },
      checkedStyle: checkedFace?.style ?? null,
      radioStyle: radioFace?.style ?? null,
    };
  },
  dot(c) {
    const dot = c.dot;
    const edgeColor = dot.edge === undefined ? null : resolveColor(dot.edge.color);
    const inset = readTiered(dot.inset);
    const hover = readTiered(dot.hover ?? dot.inset);
    const pressed = readTiered(dot.pressed ?? dot.inset);
    return {
      inset,
      hover,
      pressed,
      // The dot a host of this container draws: the container less twice each ring, floored at 0.
      dot(container: number) {
        const size = (ring: number) => Math.max(0, container - 2 * ring);
        return { size: size(inset), hover: size(hover), pressed: size(pressed) };
      },
      edge:
        dot.edge === undefined || edgeColor === null
          ? null
          : { width: snapStroke(readTiered(dot.edge.width)), color: edgeColor },
      color: dot.color === undefined ? null : resolveColor(dot.color),
    };
  },
  switch(c) {
    const sw = c.switch;
    const size = readTiered(sw.size);
    const smallSize = readTiered(sw.small.size);
    const smallThumb = resolveBoxSize(sw.small.thumb);
    const thumb = resolveBoxSize(sw.thumb.size);
    const thumbOn = resolveBoxSize(sw.thumb.on, thumb);
    const thumbPress = resolveBoxSize(sw.thumb.press, thumb);
    const thumbHover = resolveBoxSize(sw.thumb.hover ?? "same", thumb);
    const shadow = resolveShadow(sw.thumb.shadow);
    const checkedFace = sw.thumb.checked?.face;
    const thumbFace = (checked: boolean) =>
      resolveFaceExpr(readMode(checked && checkedFace !== undefined ? checkedFace : sw.thumb.face));
    const buildThumbStyle = (checked: boolean): ViewStyle => {
      const face = thumbFace(checked);
      const bg = face?.color ?? null;
      const checkedEdge = sw.thumb.checked?.edge;
      const border = resolveColor(
        checked && checkedEdge !== undefined ? checkedEdge : sw.thumb.edge,
      );
      const checkedGrad = sw.thumb.checked?.gradient;
      const grad = checked && checkedGrad !== undefined ? checkedGrad : sw.thumb.gradient;
      const resolvedGrad = readMode(grad ?? null);
      return {
        ...(bg !== null ? { backgroundColor: bg } : {}),
        ...(border !== null ? { borderColor: border } : {}),
        backgroundImage: resolvedGrad ? resolveTokenAliases(resolvedGrad) : "none",
        ...(shadow !== undefined ? { boxShadow: shadow } : {}),
      };
    };
    const offFace = thumbFace(false);
    const onFace = thumbFace(true);
    const offStyle = buildThumbStyle(false);
    const onStyle = buildThumbStyle(true);
    return {
      width: size[0],
      height: size[1],
      smallWidth: smallSize[0],
      smallHeight: smallSize[1],
      trackOffFace: faceColor(sw.trackOffFace) ?? colors.muted,
      edge: {
        off: snapStroke(readTiered(sw.edge.off)),
        on: snapStroke(readTiered(sw.edge.on)),
        color: sw.edge.color === "none" ? null : resolveColor(sw.edge.color),
      },
      thumbWidth: thumb[0],
      thumbHeight: thumb[1],
      thumbSmallWidth: smallThumb[0],
      thumbSmallHeight: smallThumb[1],
      thumbOnWidth: thumbOn[0],
      thumbOnHeight: thumbOn[1],
      thumbPressWidth: thumbPress[0],
      thumbPressHeight: thumbPress[1],
      thumbHoverWidth: thumbHover[0],
      thumbHoverHeight: thumbHover[1],
      thumbPressOpacity: sw.thumb.pressOpacity ?? 1,
      thumbStyle: (checked: boolean): ViewStyle => (checked ? onStyle : offStyle),
      thumbFace: (checked: boolean): ResolvedFace | null => (checked ? onFace : offFace),
    };
  },
  track(c) {
    const r = c.track;
    const grooveColor = faceColor(r.face) ?? colors.muted;
    const shadeShadow = r.shade === "none" ? "none" : (surfaceShadow(r.shade) ?? "none");
    const edgeColor = r.edge.color === "none" ? null : resolveColor(r.edge.color);
    return {
      face: grooveColor,
      shadow: optionalEdgeShadow(
        edgeColor ?? undefined,
        typeof shadeShadow === "string" ? shadeShadow : undefined,
        readTiered(r.edge.width),
      ),
      hasShade: r.shade !== "none",
    };
  },
  slider(c) {
    const sl = c.slider;
    const thumb = resolveBoxSize(sl.thumb.size);
    const dragging = resolveBoxSize(sl.thumb.dragging, thumb);
    const grad = readMode(sl.thumb.gradient ?? null);
    const edge = resolveColor(sl.thumb.edge);
    const shadow = resolveShadow(sl.thumb.shadow);
    const face = resolveFaceExpr(readMode(sl.thumb.face));
    const draggingFace =
      sl.thumb.draggingFace === undefined ? null : resolveFaceExpr(readMode(sl.thumb.draggingFace));
    return {
      height: readTiered(sl.height),
      band: readTiered(sl.band),
      thumbWidth: thumb[0],
      thumbHeight: thumb[1],
      thumbDraggingWidth: dragging[0],
      thumbDraggingHeight: dragging[1],
      thumbDraggingOpacity: sl.thumb.draggingOpacity ?? 1,
      thumbStyle: {
        backgroundColor: face?.color ?? colors.card,
        ...(grad ? { backgroundImage: resolveTokenAliases(grad) } : {}),
        borderColor: edge ?? "transparent",
        ...(shadow !== undefined ? { boxShadow: shadow } : {}),
      } satisfies ViewStyle,
      thumbFace: face,
      thumbDraggingFace: draggingFace?.color ?? null,
      hasThumbEdge: edge !== null && edge !== "transparent",
      thumbEdgeColor: edge,
      thumbShadow: shadow,
    };
  },
  progress(c) {
    return { height: c.progress.height };
  },
  spinner(c) {
    return { trackOpacity: c.spinner.trackOpacity };
  },
  popup(c) {
    return { corner: resolveCorner(c.popup.corner) };
  },
  list(c) {
    const highlight = c.list.item.highlight;
    const bgCls = paintClass(highlight, "bg", "focus");
    const edge = c.list.item.edge;
    const edgeFill = edge === "none" ? null : paintClass(edge, "border");
    const edgeCls = edgeFill === null ? null : `focus:${edgeFill}`;
    const hover = resolveColor(c.list.item.hover) ?? colors.accent;
    return {
      highlightClass: (withEdge = true) => (withEdge && edgeCls ? `${edgeCls} ` : "") + bgCls,
      selectedClass: paintClass(highlight, "bg", "selected"),
      fillClass: paintClass(highlight, "bg"),
      /**
       * The highlight's edge with no state prefix, for a component that composes its own variant
       * around it (`group-focus-visible:` over a calendar day); `null` where the theme draws none.
       */
      edgeClass: edgeFill,
      hoverClass: paintClass(c.list.item.hover, "bg", "hover"),
      hover,
      highlightInk: pairedInk(resolveColor(highlight), "accent") ?? colors.foreground,
    };
  },
  tabs(c) {
    return {
      track: resolveTrack(c.tabs.track),
      indicator: compileSurfaceLayer(mergeSurfaceSpec(c.tabs.indicator)),
      selectedWeight:
        c.tabs.selectedWeight === undefined ? null : readTiered(c.tabs.selectedWeight),
    };
  },
  toolbar(c) {
    return { track: resolveTrack(c.toolbar.track) };
  },
  well(c) {
    return { edge: c.well.edge === "none" ? null : resolveColor(c.well.edge) };
  },
};

export interface ResolvedControlMap {
  button: {
    readonly corner: (size: "sm" | "default" | "lg") => number;
    readonly shadow: ViewStyle["boxShadow"];
    readonly pressed: {
      readonly style: ViewStyle;
      readonly ink: string;
      readonly face: ResolvedFace | null;
    };
    readonly secondary: {
      readonly style: ViewStyle;
      /** Its content's ink: the face's own, the `secondary-foreground` pair, or the text's. */
      readonly ink: string;
      readonly face: ResolvedFace | null;
    };
    /** The outline button's own face (`null` bare), full resolved face, and its whole edge, bevel included. */
    readonly outline: {
      readonly face: string | null;
      readonly resolvedFace: ResolvedFace | null;
      readonly edge: ViewStyle;
    };
    /** The outline edge's side color, for a rule or a frame drawn beside outline buttons. */
    readonly outlineEdge: string;
    readonly destructive: {
      readonly edge: string | null;
      readonly style: ViewStyle;
      readonly ink: string;
    };
  };
  badge: {
    readonly corner: number;
    /** A badge inside a field: its corner, and its face and edge (`null` none). */
    readonly field: {
      readonly corner: number;
      readonly face: string | null;
      readonly edge: string | null;
    };
  };
  field: {
    readonly trigger: "field" | "button";
    readonly edges: "all" | "bottom";
    readonly width: number;
    readonly radius: number;
    readonly bottomRadius: number;
    readonly sideColor: string | null;
    readonly sideClass: string;
    readonly bottomColor: string;
    readonly bottomClass: string;
    readonly face: string;
    /** The face under the pointer and with the keys; `null` keeps `face`. */
    readonly hoverFace: string | null;
    readonly focusFace: string | null;
    /** The inner shadow of the surface `field.shade` names (`"none"` without one). */
    readonly shadow: ViewStyle["boxShadow"];
    readonly focusLine: boolean;
    readonly focusWidth: number;
    readonly focusUsesRing: boolean;
  };
  choice: {
    readonly size: number;
    readonly box: number;
    readonly corner: number;
    /** A grid cell's corner (a calendar's day); `"full"` resolves past half any cell. */
    readonly cell: number;
    readonly face: string | null;
    /** The inner shadow of the surface `choice.shade` names (`"none"` without one). */
    readonly shadow: ViewStyle["boxShadow"];
    readonly edge: ResolvedChoiceEdge;
    readonly checkedStyle: ViewStyle | null;
    readonly radioStyle: ViewStyle | null;
  };
  dot: {
    /** The ring between a host's container and the dot at rest. */
    readonly inset: number;
    /** The ring under the pointer. Equals `inset` when the theme sets no hover ring. */
    readonly hover: number;
    /** The ring while pressed. Equals `inset` when the theme sets no pressed ring. */
    readonly pressed: number;
    /**
     * The dot a host of this container draws: the container less twice each ring, in each state.
     * A radio and a progress step pass `choice.size`; a slider passes its thumb's size.
     */
    readonly dot: (container: number) => {
      readonly size: number;
      readonly hover: number;
      readonly pressed: number;
    };
    /** The stroke inside the dot (`null` draws none). */
    readonly edge: { readonly width: number; readonly color: string } | null;
    /** The slider thumb's inner dot (`null` leaves the thumb one disc). */
    readonly color: string | null;
  };
  switch: {
    readonly width: number;
    readonly height: number;
    readonly smallWidth: number;
    readonly smallHeight: number;
    readonly trackOffFace: string;
    readonly edge: ResolvedSwitchEdge;
    readonly thumbWidth: number;
    readonly thumbHeight: number;
    readonly thumbSmallWidth: number;
    readonly thumbSmallHeight: number;
    readonly thumbOnWidth: number;
    readonly thumbOnHeight: number;
    readonly thumbPressWidth: number;
    readonly thumbPressHeight: number;
    /** The thumb under the pointer; equals the resting thumb when the theme sets none. */
    readonly thumbHoverWidth: number;
    readonly thumbHoverHeight: number;
    /** The thumb's opacity while held (1: it stays opaque). */
    readonly thumbPressOpacity: number;
    readonly thumbStyle: (checked: boolean) => ViewStyle;
    /** The thumb's resolved face (platform props and GPU effect of a `{ surface }` fill), or `null` when it has none. */
    readonly thumbFace: (checked: boolean) => ResolvedFace | null;
  };
  track: {
    /** The groove's unfilled fill. */
    readonly face: string;
    /** The groove's edge and shaded inner shadow; `undefined` when it has neither. */
    readonly shadow: string | undefined;
    /** Whether the groove rests in a surface (`track.shade` is not `"none"`). */
    readonly hasShade: boolean;
  };
  slider: {
    /** The groove's thickness (`slider.height`). */
    readonly height: number;
    readonly band: number;
    readonly thumbWidth: number;
    readonly thumbHeight: number;
    readonly thumbDraggingWidth: number;
    readonly thumbDraggingHeight: number;
    /** The thumb's opacity while dragged (1: it stays opaque). */
    readonly thumbDraggingOpacity: number;
    readonly thumbStyle: ViewStyle;
    /** The thumb's resolved face (platform props and GPU effect of a `{ surface }` fill), or `null`. */
    readonly thumbFace: ResolvedFace | null;
    /** The thumb's fill while dragged, or `null` to keep `thumbStyle`'s. */
    readonly thumbDraggingFace: string | null;
    readonly hasThumbEdge: boolean;
    readonly thumbEdgeColor: string | null;
    readonly thumbShadow: string | undefined;
  };
  progress: {
    readonly height: number;
  };
  spinner: { readonly trackOpacity: number };
  popup: { readonly corner: number };
  list: {
    readonly highlightClass: (withEdge?: boolean) => string;
    /**
     * The highlight fill under `selected:`, for a quiet persistent selection (a tree's row, a
     * table's row, a sidebar's item). No edge: the edge marks the transient highlight only.
     */
    readonly selectedClass: string;
    /**
     * The same highlight fill with no state prefix, for a slot map whose key already names the
     * state (a table's `rowSelected`): the app applies it where the row is selected.
     */
    readonly fillClass: string;
    /** The highlight's edge with no state prefix, for a component that composes its own variant
     * around it; `null` where the theme draws none. */
    readonly edgeClass: string | null;
    /** Pointer-over wash (`list.item.hover`), defaulting to the accent token. */
    readonly hoverClass: string;
    /** The same wash as a color, for a row that paints it inline. */
    readonly hover: string;
    /**
     * The ink the highlight's fill takes: `accent-foreground` where the theme fills with `accent`
     * itself, else the text's own ink (a tint or a wash of another colour names no pair).
     */
    readonly highlightInk: string;
  };
  tabs: {
    readonly track: ResolvedTrack;
    /** The selected tab's indicator, resolved as a surface is. */
    readonly indicator: ResolvedSurface;
    /** The selected label's weight; `null`, the `label` weight. */
    readonly selectedWeight: number | null;
  };
  toolbar: { readonly track: ResolvedTrack };
  well: { readonly edge: string | null };
}
