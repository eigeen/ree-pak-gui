// A tooltip: the parts first. Everything it paints is private; a shortcut and a rich bubble's rows
// are props (`shortcut`, `title`, `TooltipRow`), not looks an app reaches for.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, StyleProp, TextStyle, ViewProps, ViewStyle } from "nsh";
import { context, split, View } from "nsh";
import {
  Tooltip as BaseTooltip,
  type OpenChangeReason,
  type TooltipProps as BaseTooltipProps,
} from "nsh/base";

import { alpha, font, rounded, shape, surface, surfaceBorderWidth } from "../../lib/ui/theme";
import { Button, type ButtonProps } from "./button";
import { joinClass, lookClasses } from "../../lib/ui/look";
import { type PopupAlign, type PopupPositioning, type PopupSide } from "../../lib/ui/popup";
import {
  createOpenState,
  createSlot,
  type OpenState,
  type Slot,
  type ChangeDetails,
} from "../../lib/ui/state";
import { MaterialLayer } from "../../lib/ui/surface";
import { AsText } from "../../lib/ui/utils";

/** Why a tooltip closed (`onOpenChange`'s `details.reason`): `nsh/base`'s `OpenChangeReason`, under this part's name. */
export type TooltipOpenChangeReason = OpenChangeReason;

/**
 * The root: it owns whether the hint shows, and the trigger and content slots. `nsh/base` takes a
 * tooltip as the host element's `tooltip` prop, so the root renders one host view around its
 * trigger; `TooltipContent` can also be used on its own as `tooltip={<TooltipContent>…</TooltipContent>}`.
 */
export type TooltipProps = {
  /** Shown (controlled); leave it out and the root keeps the state (`defaultOpen`). */
  open?: boolean | null;
  defaultOpen?: boolean;
  /** The side of the trigger it goes on (default `top`).
   * @default "top"
   */
  side?: PopupSide;
  /** How it lines up with the trigger (default `center`).
   * @default "center"
   */
  align?: PopupAlign;
  /** The gap between the trigger and the hint (default 4).
   * @default 4
   */
  sideOffset?: number;
  /** The distance it keeps from the edges of the safe area (default 4).
   * @default 4
   */
  collisionPadding?: number;
  /** Milliseconds the pointer rests on the trigger before it shows (default 500).
   * @default 500
   */
  delay?: number;
  /** No tooltip: it neither shows nor asks to. */
  disabled?: boolean;
  /**
   * The view the hint hangs on, around the trigger. It lays out like the element it holds — as
   * wide as its column or its content would make it — because upstream hangs the tooltip on the
   * element itself and adds no host: a button in a column fills it, in a row it takes its label's
   * width. Give this a `flex`, an `alignSelf` or a width where the trigger should not follow that
   * (`{ flex: 1 }` for a button that spans a phone's page).
   */
  style?: StyleProp<ViewStyle>;
  /** Tailwind classes on the host view around the trigger. */
  class?: string;
  /** Tailwind classes toggled on that host. */
  classList?: Record<string, boolean | null | undefined>;
  children?: JSX.Element;
  onOpenChange?: (open: boolean, details: ChangeDetails<TooltipOpenChangeReason>) => void;
  onOpen?: () => void;
  onClose?: () => void;
};

/**
 * The host that shows the hint: a string is a `Button`'s label, anything else the element itself.
 * An element child keeps its own look and press, so the button props (`variant`, `size`, `icon`,
 * `pending`, `disabled`, `expanded`) do not reach it; `class`, `classList`, `style`, `testID` and the
 * accessibility props land on whichever node the child is.
 */
export type TooltipTriggerProps = Omit<ButtonProps, "children"> & {
  children?: string | JSX.Element;
};

/**
 * The hint's bubble. Every prop of `nsh/base`'s Tooltip passes through; `class` goes over
 * `tooltipLook`'s. In composition the root's open state, side, delay and events win unless
 * set here; alone, it is the host's `tooltip={<TooltipContent>…</TooltipContent>}`.
 */
export type TooltipContentProps = Omit<
  BaseTooltipProps,
  "children" | "placement" | "offset" | "margin"
> &
  PopupPositioning & {
    /** More than a line: a column with more padding. */
    rich?: boolean;
    /** A shortcut shown muted beside the label (under it in `rich`). */
    shortcut?: string;
    /** A heading above the content, in `rich`'s column. */
    title?: string;
    /** A string is the label in the bubble's text; anything else (a `rich` bubble's rows) is drawn as given. */
    children?: string | JSX.Element;
  };

/** A row of a `rich` bubble: a leading avatar or icon, its label, and a muted note after it. */
export type TooltipRowProps = Omit<ViewProps, "children"> & {
  /** The row's label: a string is drawn in the bubble's text, anything else as given. */
  children?: string | JSX.Element;
  /** An avatar or an icon before the label. */
  leading?: JSX.Element;
  /** Muted text after the label: a time, a count, a shortcut. */
  note?: string;
};

/** The root of a tooltip's parts. */
export function Tooltip(props: TooltipProps) {
  const state = createOpenState<OpenChangeReason>({
    get open() {
      return props.open;
    },
    defaultOpen: props.defaultOpen,
    onOpenChange: props.onOpenChange,
  });
  const trigger = createSlot<JSX.Element>();
  const content = createSlot<TooltipContentProps>();
  return (
    <TooltipContext.Provider
      value={{
        ...state,
        trigger,
        content,
        get side() {
          return props.side;
        },
        get align() {
          return props.align;
        },
        get sideOffset() {
          return props.sideOffset;
        },
        get collisionPadding() {
          return props.collisionPadding;
        },
        get delay() {
          return props.delay;
        },
        get disabled() {
          return props.disabled;
        },
        get style() {
          return props.style;
        },
        get onOpen() {
          return props.onOpen;
        },
        get onClose() {
          return props.onClose;
        },
      }}
    >
      {/* No gap of its own: this view only hosts the hint, the children lay out as they would. */}
      <View
        class={joinClass(undefined, props.class)}
        classList={props.classList}
        style={[{ gap: 0 }, props.style ?? null]}
      >
        {props.children}
        {() => <TooltipAnchor />}
      </View>
    </TooltipContext.Provider>
  );
}

/** What the pointer rests on: a `Button` for a string, else the element as it is. */
export function TooltipTrigger(props: TooltipTriggerProps) {
  const ctx = useTooltip();
  // The trigger is an element, as an app hands one to `nsh/base` (a `tooltip` on the view, the
  // shape upstream's demos use): built once, here, and placed by the anchor without building it
  // again on every layout. The kind is read once, here — it picks the host, and never changes; a
  // string child is read where it is drawn (the `Button`'s own read, through the spread's getter,
  // so a child that reads a signal stays live), and an element is handed as it is.
  const kids = props.children;
  ctx.trigger.set(
    typeof kids === "string" ? (
      <Button {...props} variant={props.variant ?? "secondary"} disabled={props.disabled} />
    ) : (
      (kids ?? <View />)
    ),
  );
  return null;
}

/** The bubble. Inside `Tooltip` it feeds the root's host; alone it is the host's `tooltip`. */
export function TooltipContent(props: TooltipContentProps) {
  const ctx = TooltipContext();
  if (!ctx) return <Bubble {...props} />;
  ctx.content.set(props);
  return null;
}

/**
 * A one-line bubble for an element's `tooltip` prop, outside the parts:
 * `tooltip={tooltipBubble("Match case")}`. The prop takes an element, never a string (a string floats
 * as bare text). Unlike `TooltipContent`, it never feeds an enclosing `Tooltip`, so a component
 * can name its own icon controls inside an app's tooltip.
 */
export function tooltipBubble(label: string, options?: { shortcut?: string }): JSX.Element {
  return <Bubble shortcut={options?.shortcut}>{label}</Bubble>;
}

/** A row inside a `rich` bubble, after the title: an avatar or an icon, the label, and a note. */
export function TooltipRow(props: TooltipRowProps) {
  const [, rest] = split(props, ["children", "leading", "note", "class", "classList", "style"]);
  return (
    <View
      {...rest}
      class={joinClass("flex-row items-center gap-2", props.class)}
      style={props.style ?? null}
    >
      {props.leading}
      <AsText style={[tooltipLabel(), { flex: 1, minWidth: 0 }]}>{props.children}</AsText>
      {props.note !== undefined ? (
        <AsText class={noteInk()} style={tooltipLabel()}>
          {props.note}
        </AsText>
      ) : null}
    </View>
  );
}

// Private helpers

/** Options of `tooltipLook`. */
interface TooltipLookOptions {
  /** More than a line (a title, a list): 10 points of padding, its rows 8 apart, larger corners. */
  rich?: boolean;
}

/**
 * A tooltip's bubble (`class` and `style`, on the view inside `nsh/base`'s `Tooltip`):
 * the theme's hint surface (`surface("hint")`), its face, shadow, edge and backdrop blur.
 * One line: a row 8 points apart, 8 by 4 points of padding,
 * the theme's control corners (`radius-md`); `rich`: a column, 10 points of padding, the
 * theme's container corners (`radius-lg`).
 * Its text takes `tooltipLabel()`, its heading `tooltipTitle()`, a shortcut or a note `noteInk()` too.
 *
 * The layout and the corner token are fixed classes; the ground, edge and ink are `bubbleColors()`,
 * classes read where the bubble is drawn, so a theme switch recolours a bubble that is shown and an
 * app's `class` (after them) restyles it. The shadow, backdrop blur and glass stay in the style,
 * as getters: they have no class.
 */
function tooltipLook(o?: TooltipLookOptions) {
  return {
    class: o?.rich
      ? "gap-2 rounded-(--radius-lg) p-2.5"
      : "flex-row items-center gap-2 rounded-(--radius-md) px-2 py-1",
    style: {
      get boxShadow() {
        return surface("hint").style.boxShadow ?? "none";
      },
      get backdropFilter() {
        return (surface("hint").style as { backdropFilter?: string }).backdropFilter;
      },
      get glassEffect() {
        return surface("hint").style.glassEffect;
      },
    } satisfies ViewStyle,
  };
}

/**
 * The bubble's ground, edge and ink, as classes: the hint surface's face and edge, and its ink,
 * which the bubble's text inherits. Read it where the bubble is drawn, so it follows the theme.
 */
function bubbleColors(): string {
  const look = surface("hint");
  const edge = look.style.borderColor;
  return lookClasses({
    backgroundColor: look.style.backgroundColor,
    borderColor: edge,
    borderWidth: surfaceBorderWidth(typeof edge === "string" ? edge : undefined),
    color: look.ink,
  }).class;
}

/**
 * The bubble's text (`detail`'s size, 12 over 16 with a pointer). It sets no ink: it inherits the
 * bubble's, so an app's ink class on the bubble reaches it.
 */
function tooltipLabel(): TextStyle {
  // Its words are often Chinese, which 12 points blur: the body size.
  return { fontSize: font.size("body"), lineHeight: font.lineHeight("body") };
}

/** A `rich` bubble's heading: the label's type, a step heavier (`title`'s weight, 600). */
function tooltipTitle(): TextStyle {
  return { ...tooltipLabel(), fontWeight: font.weight("title") };
}

/**
 * The bubble's quieter ink, for a shortcut or a note, as a class on its text: the label's ink at
 * 72%, so the label stays the one the eye lands on.
 */
function noteInk(): string {
  return lookClasses({ color: alpha(surface("hint").ink, noteShare) }).class;
}

/** A shortcut's and a note's ink: the hint ink at 72%. */
const noteShare = 0.72;

type TooltipContextValue = OpenState<OpenChangeReason> & {
  trigger: Slot<JSX.Element>;
  content: Slot<TooltipContentProps>;
  side?: PopupSide;
  align?: PopupAlign;
  sideOffset?: number;
  collisionPadding?: number;
  delay?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  onOpen?: () => void;
  onClose?: () => void;
};

const TooltipContext = context<TooltipContextValue | null>(null);

function useTooltip() {
  const ctx = TooltipContext();
  if (!ctx) throw new Error("Tooltip parts must be used within <Tooltip>");
  return ctx;
}

/**
 * The bubble itself: `tooltipLook`'s classes, then a `rich` heading, the label (a string is the
 * bubble's text), a shortcut muted after it, and the children (`rich`'s rows) as they are.
 */
/** The bubble's own props: the content's, plus the base placement `AnchorBubble` maps a side onto. */
type BubbleProps = TooltipContentProps & {
  placement?: BaseTooltipProps["placement"];
  offset?: number;
  margin?: number;
};

function Bubble(props: BubbleProps) {
  const [, rest] = split(props, [
    "children",
    "rich",
    "shortcut",
    "title",
    "class",
    "side",
    "sideOffset",
    "collisionPadding",
  ]);
  const look = tooltipLook({ rich: props.rich });
  return (
    <BaseTooltip
      {...rest}
      class={joinClass(`${look.class} ${bubbleColors()}`, props.class)}
      style={[look.style, props.style ?? null]}
    >
      <MaterialLayer
        look={() => surface("hint")}
        corner={() => rounded(props.rich ? shape.container : shape.control)}
      />
      {props.title !== undefined ? <AsText style={tooltipTitle()}>{props.title}</AsText> : null}
      <AsText style={tooltipLabel()}>{props.children}</AsText>
      {props.shortcut !== undefined ? (
        <AsText class={noteInk()} style={tooltipLabel()}>
          {props.shortcut}
        </AsText>
      ) : null}
    </BaseTooltip>
  );
}

/**
 * The host view the base tooltip is on, around the trigger, once the parts have registered. It
 * gives the trigger the room it would have had without a host (no width of its own, no
 * `alignSelf`): `nsh/base` takes a tooltip as an element's prop, and upstream hangs it on the
 * element, so the shell must not move or resize what it wraps.
 */
function TooltipAnchor() {
  const ctx = TooltipContext();
  if (!ctx) return null;
  const trigger = ctx.trigger.get();
  if (!trigger) return null;
  const content = ctx.content.get();
  if (!content) return trigger;
  return <View tooltip={<AnchorBubble content={content} ctx={ctx} />}>{trigger}</View>;
}

function AnchorBubble(props: { content: TooltipContentProps; ctx: TooltipContextValue }) {
  return (
    <Bubble
      {...props.content}
      open={props.ctx.open()}
      placement={props.content.side ?? props.ctx.side ?? "top"}
      align={props.content.align ?? props.ctx.align}
      offset={props.content.sideOffset ?? props.ctx.sideOffset}
      margin={props.content.collisionPadding ?? props.ctx.collisionPadding}
      delay={props.content.delay ?? props.ctx.delay}
      disabled={props.content.disabled ?? props.ctx.disabled}
      onOpenChange={(event) => {
        props.ctx.setOpen(event.open, { reason: event.reason });
        props.content.onOpenChange?.(event);
      }}
      onOpen={props.content.onOpen ?? props.ctx.onOpen}
      onClose={props.content.onClose ?? props.ctx.onClose}
    >
      {props.content.children}
    </Bubble>
  );
}
