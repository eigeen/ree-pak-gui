// A menu: the parts first, and the shared row and popup looks (`menuItemLook`, `menuPopup`, …) below.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, StyleProp, TextStyle, TextProps, ViewProps, ViewStyle } from "nsh";
import { context, horizontalSizeClass, platform, split, Text, View } from "nsh";
import {
  Menu as BaseMenu,
  MenuButton as BaseMenuButton,
  type MenuButtonProps as BaseMenuButtonProps,
  MenuItem as BaseMenuItem,
  MenuSeparator as BaseMenuSeparator,
  type MenuItemProps as BaseMenuItemProps,
  type MenuProps as BaseMenuProps,
  type MenuSeparatorProps as BaseMenuSeparatorProps,
  type OpenChangeReason,
  Submenu as BaseSubmenu,
  type SubmenuProps as BaseSubmenuProps,
} from "nsh/base";

import {
  colors,
  control,
  controlHeight,
  cornerCurve,
  feedback,
  iconSize,
  pairedInk,
  rounded,
  font,
  shape,
  stroke,
  surface,
  surfaceBorderWidth,
} from "../../lib/ui/theme";
import {
  type ButtonProps,
  type ButtonSize,
  buttonLabel,
  buttonLook,
  type ButtonVariant,
  popupTriggerButton,
} from "./button";
import { fillInkClass } from "../../lib/ui/feedback";
import { ChevronLeft, ChevronRight, Icon, type IconSource } from "../../lib/ui/icons";
import { joinClass, lookClasses, tintClass, weightClass } from "../../lib/ui/look";
import {
  backdrop,
  MenuMark,
  menuIndicator,
  popInStyles,
  itemRadius,
  itemSpacing,
  listPadding,
  type PopupPositioning,
  type PopupSide,
  popupSurface,
  rowVerticalPad,
} from "../../lib/ui/popup";
import {
  baseChange,
  createOpenState,
  createSlot,
  type OpenState,
  type Slot,
  type ChangeDetails,
} from "../../lib/ui/state";
import { hostBackdrop } from "../../lib/ui/surface";
import { AsText, pointer } from "../../lib/ui/utils";

/** A menu row's least height and its type: compact with a pointer, a
 * finger's row on a touch screen. */
export interface MenuItemDimensions {
  /** The least height of a row: one with a line under its label grows past it. */
  height: number;
  font: number;
  /** A note's size (a shortcut, a value). */
  note: number;
  /** A leading icon's or a check's size. */
  icon: number;
}

/** Options of `menuItemLook`. */
export interface MenuItemLookOptions {
  /** The label starts where a checkable row's does, past the mark's room, as shadcn's `inset`. */
  inset?: boolean;
  /** More style (a justification, a padding), over the look's. */
  style?: ViewStyle;
}

/** Options of `menuItemNote` and `menuItemGlyph`. */
export interface MenuItemTextOptions {
  /** The row's `destructive`: the danger tone on its label, note and icon. */
  destructive?: boolean;
}

/** Options of `menuPopup`. */
export interface MenuPopupOptions {
  /** The side of its trigger it opens on (its `placement`), which it comes in from: `"bottom"` unless set. */
  side?: PopupSide;
  /** With a pointer, its least width in points: 200 unless set. */
  minWidth?: number;
}

/** The props of `MenuLabel`: the title, plus every text prop (`style`, `numberOfLines`, …), spread after the label's own. */
export type MenuLabelProps = Omit<TextProps, "children"> & {
  /** The title itself. */
  children?: string;
  /** Lines it up with checkable rows' labels, past the mark they hold. */
  inset?: boolean;
};

/** The props of `SubmenuRow`: the label, its icon and its state, plus every view prop. */
export type SubmenuRowProps = Omit<ViewProps, "children"> & {
  children?: string | JSX.Element;
  /** An icon before the label. */
  lead?: JSX.Element;
  /** No presses: dimmed, the chevron still shown. */
  disabled?: boolean;
  /** The label starts where a checkable row's does (shadcn's `inset`). */
  inset?: boolean;
};

/** Why a menu closed (`onOpenChange`'s `details.reason`): `nsh/base`'s `OpenChangeReason`, under this part's name. */
export type MenuOpenChangeReason = OpenChangeReason;

/**
 * The root: it owns whether the menu is open, and the trigger slot. It draws no view of its own,
 * so it takes no view props: they go to the trigger and the content.
 */
export type MenuProps = {
  open?: boolean | null;
  defaultOpen?: boolean;
  children?: JSX.Element;
  onOpenChange?: (open: boolean, details: ChangeDetails<MenuOpenChangeReason>) => void;
  onOpen?: () => void;
  onClose?: () => void;
  onCancel?: () => void;
};

/**
 * The popup. Every prop of `nsh/base`'s Menu passes through but the ones the root owns;
 * `popupStyle` / `backdropStyle` / starting styles go over `menuPopup`. `side` (default
 * `bottom`), `align` (default `start`), `sideOffset` (default `4`) and `collisionPadding` place
 * it as `nsh/base`'s `placement`, `align`, `offset` and `margin` do.
 */
export type MenuContentProps = Omit<
  BaseMenuProps,
  | "trigger"
  | "open"
  | "defaultOpen"
  | "onOpenChange"
  | "onOpen"
  | "onClose"
  | "onCancel"
  | "placement"
  | "offset"
  | "margin"
> &
  PopupPositioning & {
    /** Least popup width in points, where the theme draws a popup (its own 200 when left out). */
    minWidth?: number;
    children?: JSX.Element;
  };

/**
 * What opens the menu: a button drawn by the trigger (a string is its label, `size="icon"` a
 * square one), or any other single element as the trigger itself (its press, focus, hover and
 * open state land on it, no view in between). An element child keeps its own look and press, so
 * the button props (`variant`, `size`, `icon`, `pending`, `disabled`, `expanded`) do not reach it;
 * `class`, `classList`, `style`, `testID` and the accessibility props stay on it as given.
 */
export type MenuTriggerProps = Omit<ButtonProps, "children" | "size"> & {
  /** `icon`: a square `Button`, its width the default button's height, from `icon` (or an
   * element child) and named by `accessibilityLabel` or a string child; `sm` … `lg`: a `Button`,
   * its string child the label. Default `default`. It follows a later change: another `size` draws
   * the trigger of that kind.
   * @default "default"
   */
  size?: ButtonSize | "icon";
  /** The string child's button (or, at `size="icon"`, its name), or the trigger element itself. */
  children?: string | JSX.Element;
};

/**
 * A menu row: a string child is its label (`menuItemLabel`), anything else is drawn as given.
 * `destructive` (from `nsh/base`, which also puts `data-destructive` on the row) inks the
 * label, its note and its icon in the danger tone.
 */
export type MenuItemProps = Omit<BaseMenuItemProps, "children" | "onSelect"> & {
  /** The user chose the row: `details` says how (`reason: "none"`: `nsh/base` carries no reason
   * for a choice). A row that keeps the menu open says so with `closeOnSelect={false}`. */
  onSelect?: (details: ChangeDetails) => void;
  /** A string is the label; anything else is drawn as given. A string label is also the
   * row's name for screen readers, unless `accessibilityLabel` says otherwise. */
  children?: string | JSX.Element;
  /** The label starts where a checkable row's does, so a plain row lines up with the checkable
   * rows of its menu (shadcn's `inset`). */
  inset?: boolean;
  /** An icon before the label, in `menuItemGlyph`'s size and ink: a lucide `IconNode`, or an
   * image source, such as a set's SVG `data:` URI. Drawn for a string label or none; custom
   * children are drawn as given. */
  icon?: IconSource;
  /** A second line under a string label, in `menuItemNote`'s type and color, the column as wide
   * as the row's free width; custom children keep their own layout. */
  description?: string;
};

/** A row with a checkbox: `checked` shows a check. */
export type MenuCheckboxItemProps = Omit<MenuItemProps, "checked"> & {
  checked?: boolean | null;
};

/** One choice of a group, `menuitemradio`: a dot when it is the choice. */
export type MenuRadioItemProps = Omit<MenuItemProps, "checked"> & {
  checked?: boolean | null;
};

/** A group of rows: `nsh/base` has no group part, so this is the library's own view, `group` to
 * screen readers so its rows are announced as one set. */
export type MenuGroupProps = ViewProps;

/** A hairline between rows (`menuSeparator`). */
export type MenuSeparatorProps = BaseMenuSeparatorProps;

/** A shortcut shown at a row's trailing edge (`menuItemNote`); anything but a string is drawn as given. */
export type MenuShortcutProps = Omit<ViewProps, "children" | "style"> & {
  children?: string | JSX.Element;
  /** The note's own style. A shortcut is type: a `TextStyle` is a `ViewStyle`, so an element child takes the same. */
  style?: StyleProp<TextStyle>;
};

/**
 * The root of a nested menu: it holds the submenu's trigger, its label and its disabled state. It
 * draws no view of its own, so it takes no view props: its row is `MenuSubTrigger`, its popup
 * `MenuSubContent`.
 */
export type MenuSubProps = {
  children?: JSX.Element;
  disabled?: boolean;
};

/**
 * The row that opens a submenu: a string child is the label, anything else is drawn as given —
 * both in `SubmenuRow`'s row, with its chevron at the end. A touch screen's sheet opens with a
 * back row named after a string child (`MenuSubContent`'s `back`).
 */
export type MenuSubTriggerProps = Omit<SubmenuRowProps, "disabled"> & {
  /** No press: a `MenuSub`'s own `disabled` stands when this is left out. */
  disabled?: boolean;
};

/** The nested menu's popup: `nsh/base`'s Submenu, with the trigger `MenuSubTrigger` sets; on a touch screen its sheet opens with a back row (`back`). `sideOffset` is the gap between the row and its submenu (`nsh/base`'s `offset`). */
export type MenuSubContentProps = Omit<BaseSubmenuProps, "trigger" | "children" | "offset"> & {
  /** The gap between the row and its submenu. */
  sideOffset?: number;
  children?: JSX.Element;
};

/**
 * The menu the platform shows itself: on iOS the system's pull-down menu (a `UIMenu`, Liquid Glass
 * on iOS 26 and later) over the content, on a desktop the pointer's context menu — its placement,
 * motion, checks, submenus, sections and destructive items are the platform's. The app hands over
 * the items as data and hears the choice (`onSelect`) — the same data `ContextMenu` takes. Android
 * and the web have no system menu for a view: there the content shows and opens nothing, so a menu
 * of this library's (`Menu`) is what those platforms draw.
 *
 * shadcn has no counterpart: a web menu is always the app's own drawing (shadcn's
 * `DropdownMenu`), and this is `nsh/base`'s [`MenuButton`](https://nsh.dev/elements/menu-button).
 * A string child is a button's label, in `buttonLook`'s look of `variant` and `size`; anything
 * else is the app's own content, drawn as given (a chip, a row of an icon and a value).
 */
export type MenuButtonProps = Omit<BaseMenuButtonProps, "children" | "onSelect"> & {
  /** The row the user chose, from `items`: its id; `details` says how (`reason: "none"`: the
   * platform's menu and `nsh/base` carry no reason for a choice). */
  onSelect?: (id: string, details: ChangeDetails) => void;
  /** The look a string child wears; default `ghost`, a bare row that shows its fill under the pointer.
   * @default "ghost"
   */
  variant?: ButtonVariant;
  /** Default `default`.
   * @default "default"
   */
  size?: ButtonSize;
  /** A string is a button's label; anything else is the app's own content. */
  children?: string | JSX.Element;
};

/** A group's title in a menu: not an item, nothing to press; 11 points semibold with a pointer, 13 on a touch screen, quiet. */
export function MenuLabel(props: MenuLabelProps) {
  const [, rest] = split(props, ["children", "inset", "class", "style"]);
  return (
    <Text
      {...rest}
      class={joinClass(
        joinClass("text-muted-foreground", weightClass(font.weight("title"))),
        props.class,
      )}
      style={[
        {
          // density: NSH Gallery's group heading, 11 with a pointer and 13 on touch; no type role has either.
          fontSize: font.size("caption"),
          paddingHorizontal: itemSpacing.pad,
          ...(props.inset ? { paddingStart: itemSpacing.pad + markRoom() } : {}),
          // 6 points down from the group above it, 2 up from its own rows.
          paddingTop: 6,
          paddingBottom: 2,
        },
        props.style ?? null,
      ]}
    >
      {props.children}
    </Text>
  );
}

/**
 * The row that opens a submenu (a `Submenu`'s `trigger`): `menuItemLook`'s
 * row, `lead` (an icon) before the label and a quiet chevron at its end;
 * disabled, 35%. `style` goes over the row's own, and every other view prop
 * with it. A string child is the label; anything else is drawn as given,
 * still before the chevron, so a row of the app's own (an icon, a title, a
 * value) keeps the chevron too.
 */
export function SubmenuRow(props: SubmenuRowProps) {
  const [, rest] = split(props, ["children", "lead", "disabled", "inset", "style"]);
  return (
    <SubmenuRowFrame {...rest} disabled={props.disabled} inset={props.inset} style={props.style}>
      {props.lead}
      {(() => {
        // Read once, here where the label is drawn (`marker.tsx` reads in the same shape).
        const kids = props.children;
        if (kids == null) return null;
        return typeof kids === "string" ? (
          <AsText style={menuItemLabel()}>{kids}</AsText>
        ) : (
          <View style={{ flexGrow: 1, flexShrink: 1 }}>{kids}</View>
        );
      })()}
      <Icon icon={ChevronRight} size={submenuChevron} tint={colors.mutedForeground} />
    </SubmenuRowFrame>
  );
}

/** The row a touch screen's sheet shows above a submenu's items to go back (a `Submenu`'s `back`): a back chevron and the submenu's label in the accent. */
export function SubmenuBack(props: Omit<ViewProps, "children"> & { label: string }) {
  const [, rest] = split(props, ["label", "class", "style"]);
  const look = menuItemLook({ style: { gap: 6 } });
  return (
    <View
      {...rest}
      class={joinClass(look.class, props.class)}
      activeStyle={[look.activeStyle, props.activeStyle ?? null]}
      style={[look.style, props.style ?? null]}
    >
      <Icon icon={ChevronLeft} size={14} tint={colors.primary} />
      <Text
        class={joinClass("text-primary", weightClass(font.weight("title")))}
        style={{ fontSize: menuItemSize.font }}
      >
        {props.label}
      </Text>
    </View>
  );
}

/** Composition root: owns the open state the parts below read. */
export function Menu(props: MenuProps) {
  const state = createOpenState<OpenChangeReason>({
    get open() {
      return props.open;
    },
    defaultOpen: props.defaultOpen,
    onOpenChange: props.onOpenChange,
  });
  const triggerSlot = createSlot<JSX.Element>();
  return (
    <MenuContext.Provider
      value={{
        ...state,
        trigger: triggerSlot,
        get onOpen() {
          return props.onOpen;
        },
        get onClose() {
          return props.onClose;
        },
        get onCancel() {
          return props.onCancel;
        },
      }}
    >
      {props.children}
    </MenuContext.Provider>
  );
}

/** Opens the menu: a button the trigger draws, or the element itself for any other element. Base
 * toggles on press. */
export function MenuTrigger(props: MenuTriggerProps) {
  const ctx = useMenu();
  // The trigger is the element `popupTriggerButton` builds: a button of its own, or the child itself.
  ctx.trigger.set(popupTriggerButton(props, () => ctx.open()));
  // No layout node: a zero-size view would still take a flex `gap` in a row of triggers.
  return null;
}

/** The popup surface of the menu. */
export function MenuContent(props: MenuContentProps) {
  const ctx = useMenu();
  const [, rest] = split(props, [
    "children",
    "class",
    "popupStyle",
    "backdropStyle",
    "popupStartingStyle",
    "side",
    "align",
    "sideOffset",
    "collisionPadding",
  ]);
  const chrome = menuPopup({
    get side() {
      return props.side ?? "bottom";
    },
    get minWidth() {
      return props.minWidth;
    },
  });
  return (
    <BaseMenu
      {...rest}
      open={ctx.open()}
      trigger={ctx.trigger.get() ?? <View />}
      placement={props.side ?? "bottom"}
      align={props.align ?? "start"}
      offset={props.sideOffset ?? 4}
      margin={props.collisionPadding}
      onOpenChange={({ open, reason }) => ctx.setOpen(open, { reason })}
      onOpen={ctx.onOpen}
      onClose={ctx.onClose}
      onCancel={ctx.onCancel}
      popupClass={props.class}
      popupStyle={[chrome.popupStyle, props.popupStyle ?? null]}
      backdropStyle={[chrome.backdropStyle, props.backdropStyle ?? null]}
      popupStartingStyle={
        props.popupStartingStyle !== undefined
          ? props.popupStartingStyle
          : chrome.popupStartingStyle
      }
      popupEndingStyle={chrome.popupEndingStyle}
    >
      {props.children}
    </BaseMenu>
  );
}

/** One row: highlight while hovered or focused, pressed fill, dimmed when disabled. */
export function MenuItem(props: MenuItemProps) {
  // `destructive` stays in `rest`: it is the base's, which also puts `data-destructive` on the row.
  const [, rest] = split(props, [
    "children",
    "inset",
    "icon",
    "description",
    "indicator",
    "class",
    "style",
    "hoverStyle",
    "focusStyle",
    "activeStyle",
    "disabledStyle",
    "onSelect",
  ]);
  const look = menuItemLook({ inset: props.inset });
  return (
    <BaseMenuItem
      {...rest}
      onSelect={() => props.onSelect?.(baseChange())}
      // Read where the item is made: an item can become checkable, and its mark follows the value.
      indicatorClass={
        props.checked != null
          ? joinClass(menuIndicator, props.indicatorClass)
          : props.indicatorClass
      }
      indicator={
        props.indicator ??
        (props.checked != null ? (
          <MenuMark
            kind={props.role === "menuitemradio" ? "dot" : "check"}
            size={menuItemSize.icon}
            tint={colors.primary}
          />
        ) : undefined)
      }
      class={joinClass(look.class, props.class)}
      style={[look.style, props.style ?? null]}
      // `nsh` ranks the states itself: `disabledStyle` wins and the others do not apply while
      // disabled, so they stay whole here. The look's focus and disabled appearances are
      // classes; an app's own style props still come over them.
      hoverStyle={[look.hoverStyle, props.hoverStyle ?? null]}
      focusStyle={props.focusStyle}
      activeStyle={[look.activeStyle, props.activeStyle ?? null]}
      disabledStyle={props.disabledStyle}
    >
      {menuItemContent(props)}
    </BaseMenuItem>
  );
}

/**
 * What a row draws: a string label (or none) with an `icon` or a `description` becomes the icon and
 * a column of `menuItemLabel` over `menuItemNote`; anything else is the label's text, as before.
 *
 * The item's own look already lays its children out in a row with `ROW_GAP`, so the column only
 * takes the free width (`flex: 1`, `minWidth: 0`): a long description cannot widen the popup.
 */
function menuItemContent(props: MenuItemProps) {
  // Read once, here where the content is drawn (`MenuShortcut` reads in the same shape).
  const kids = props.children;
  const destructive = { destructive: props.destructive };
  if (
    !(typeof kids === "string" || kids == null) ||
    (!props.icon && props.description === undefined)
  ) {
    return <AsText style={menuItemLabel()}>{kids}</AsText>;
  }
  return (
    <>
      {props.icon ? (
        <Icon icon={props.icon} {...menuItemGlyph(destructive)} class={tintClass(props.class)} />
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={menuItemLabel()}>{kids}</Text>
        {props.description
          ? (() => {
              // Read once, here where the note is drawn (`MenuShortcut` reads in the same shape).
              const note = menuItemNote(destructive);
              return (
                <Text class={note.class} style={note.style}>
                  {props.description}
                </Text>
              );
            })()
          : null}
      </View>
    </>
  );
}

/** A menu row that can be checked. */
export function MenuCheckboxItem(props: MenuCheckboxItemProps) {
  const [, rest] = split(props, ["checked"]);
  return <MenuItem {...rest} checked={props.checked ?? false} />;
}

/** A menu row that is one choice of a group. */
export function MenuRadioItem(props: MenuRadioItemProps) {
  const [, rest] = split(props, ["checked"]);
  return <MenuItem {...rest} role="menuitemradio" checked={props.checked ?? false} />;
}

/** Groups related rows. */
export function MenuGroup(props: MenuGroupProps) {
  const [, rest] = split(props, ["style"]);
  return (
    <View {...rest} role="group" style={props.style}>
      {props.children}
    </View>
  );
}

/** A hairline between groups. */
export function MenuSeparator(props: MenuSeparatorProps = {}) {
  const [, rest] = split(props, ["class", "style"]);
  const look = menuSeparator();
  return (
    <BaseMenuSeparator
      {...rest}
      class={joinClass(look.class, props.class)}
      style={[look.rest, props.style ?? null]}
    />
  );
}

/** The shortcut shown at a row's trailing edge. */
export function MenuShortcut(props: MenuShortcutProps) {
  const [, rest] = split(props, ["children", "class", "style"]);
  const note = menuItemNote();
  return (
    <>
      {(() => {
        // Read once, here where the shortcut is drawn (`marker.tsx` reads in the same shape): a
        // string is the note, anything else keeps its own layout.
        const kids = props.children;
        if (typeof kids !== "string" && kids != null) {
          return (
            <View
              {...rest}
              class={props.class}
              style={[{ marginStart: "auto" }, props.style ?? null]}
            >
              {kids}
            </View>
          );
        }
        return (
          <Text
            {...rest}
            class={joinClass(note.class, props.class)}
            style={[note.style, { marginStart: "auto" }, props.style ?? null]}
          >
            {kids}
          </Text>
        );
      })()}
    </>
  );
}

/** The root of a submenu. */
export function MenuSub(props: MenuSubProps) {
  const triggerSlot = createSlot<JSX.Element>();
  const label: { value?: string } = {};
  return (
    <SubContext.Provider
      value={{
        trigger: triggerSlot,
        label,
        get disabled() {
          return props.disabled;
        },
      }}
    >
      {props.children}
    </SubContext.Provider>
  );
}

/** The row that opens a submenu. */
export function MenuSubTrigger(props: MenuSubTriggerProps) {
  const ctx = SubContext();
  if (!ctx) throw new Error("MenuSubTrigger must be used within <MenuSub>");
  // The trigger is an element, as an app hands one to `nsh/base` (`trigger={<View …>}`, the shape
  // upstream's demos use): built once, here, and placed by the submenu without building it again
  // on every layout. Its row is the same whichever children it draws — a string label or the app's
  // own — so both keep the chevron that says a submenu opens. The label is read once, here: a
  // plain string is what the touch screen's back row takes.
  const kids = props.children;
  const disabled = Boolean(props.disabled ?? ctx.disabled);
  ctx.label.value = typeof kids === "string" ? kids : undefined;
  ctx.trigger.set(<SubmenuRow {...props} disabled={disabled} />);
  return null;
}

/** The popup of a submenu. On a touch screen a string trigger becomes the back row. */
export function MenuSubContent(props: MenuSubContentProps) {
  const ctx = SubContext();
  if (!ctx) throw new Error("MenuSubContent must be used within <MenuSub>");
  const [, rest] = split(props, ["children", "disabled", "back", "sideOffset"]);
  const trigger = ctx.trigger.get() ?? <View />;
  const name = ctx.label.value;
  const back =
    props.back !== undefined ? (
      props.back
    ) : !pointer && name ? (
      <SubmenuBack label={name} />
    ) : undefined;
  return (
    <BaseSubmenu
      {...rest}
      disabled={props.disabled ?? ctx.disabled}
      trigger={trigger}
      back={back}
      offset={props.sideOffset}
    >
      {props.children}
    </BaseSubmenu>
  );
}

/** Content that opens the platform's own menu: `nsh/base`'s `MenuButton`, with a string child drawn as a button. */
export function MenuButton(props: MenuButtonProps) {
  const [, rest] = split(props, ["variant", "size", "children", "onSelect"]);
  // The host is `nsh/base`'s: it takes the presses (the system's button covers the content on
  // iOS), so a string child is drawn, not a `Button` — one pressable inside another would swallow
  // the press on a desktop, where the host itself is the pressable.
  const variant = () => props.variant ?? "ghost";
  const options = { size: () => props.size, disabled: () => props.disabled };
  const look = buttonLook(variant, options);
  return (
    <BaseMenuButton {...rest} onSelect={({ id }) => props.onSelect?.(id, baseChange())}>
      {(() => {
        // Read once, here where the content is drawn (`marker.tsx` reads in the same shape).
        const kids = props.children;
        return typeof kids === "string" ? (
          <View
            class={look.class}
            style={look.style}
            hoverStyle={look.hoverStyle}
            activeStyle={look.activeStyle}
            focusVisibleStyle={look.focusVisibleStyle}
            disabledStyle={look.disabledStyle}
          >
            <AsText style={buttonLabel(options)}>{kids}</AsText>
          </View>
        ) : (
          kids
        );
      })()}
    </BaseMenuButton>
  );
}

// Shared menu primitives

/**
 * Whether a menu is a popup at its trigger, as `nsh/base` presents it: on
 * the desktops, and on an iPad while its window is regular in width (UIKit's
 * horizontal size class); a sheet elsewhere. Read it in a getter or a
 * binding: an iPad's window can be resized across it.
 */
export function menuIsPopup(): boolean {
  return (
    pointer ||
    (platform.os === "ios" &&
      platform.idiom === "pad" &&
      !platform.catalyst &&
      horizontalSizeClass() === "regular")
  );
}

/**
 * A menu row's least height and type, from the theme in use: the height step under a row
 * (`controlHeight.md`), the label a type role (`body`), a note the next one down (`detail`), a
 * leading icon the theme's middle icon.
 */
export const menuItemSize: MenuItemDimensions = {
  get height() {
    return controlHeight.md;
  },
  get font() {
    return font.size("body");
  },
  get note() {
    return font.size("detail");
  },
  get icon() {
    return iconSize.md;
  },
};

/** A row under the pointer or the keyboard (`hoverStyle`, `focusStyle`): the list's pointer
 * wash (`list.item.hover`). That is the theme's `accent` unless the theme sets another. A
 * list's focused row still uses `list.item.highlight`. */
export const menuHighlight = (): ViewStyle => ({ backgroundColor: control("list").hover });

/**
 * A menu row's props (spread them on `nsh/base`'s `MenuItem`, or on a
 * `Submenu`'s trigger): a row 8 points apart, at least the height step under a row
 * (`menuItemSize`), its text the theme's
 * `pad` in from its fill, its corners concentric with the popup's (`itemRadius`). A row grows to
 * its content: a note on a line under its label (`menuItemNote`) takes the room it needs, and
 * the rows keep `rowVerticalPad` apart. Under the pointer and under the keyboard alike it takes
 * the pointer wash (`menuHighlight`), so arrow keys show where
 * they are; pressed, a shade deeper; disabled, 50%. Its fill, corner, ink and opacity in every
 * state, the hover and press ones too, are `class` (the row's text color, its `focus:` wash, its `disabled:` fade, and
 * `data-destructive:text-destructive` when it is destructive), so an app's `class` overrides
 * them; the rest is style. Its label takes `menuItemLabel`, a note `menuItemNote`, an icon
 * `menuItemGlyph`.
 */
export function menuItemLook(o?: MenuItemLookOptions) {
  return menuRowLook(o, feedback.disabled.contentOpacity);
}

/** A row's props with the fade it takes while disabled: an item dims to `contentOpacity`, a submenu's trigger to `triggerOpacity`. */
function menuRowLook(o: MenuItemLookOptions | undefined, fade: number) {
  const row = lookClasses(menuRow(o));
  // The popup's ink while the row rests, and the ink of whichever wash the row takes while the
  // pointer or the keys are on it: `accent-foreground` where the theme fills with `accent` itself.
  const hoverInk = () => pairedInk(control("list").hover, "accent");
  return {
    get class(): string {
      return [
        "group text-popover-foreground data-destructive:text-destructive",
        row.class,
        fillInkClass(hoverInk(), "focus"),
        fillInkClass(hoverInk(), "hover"),
        lookClasses(menuHighlight(), "focus").class,
        lookClasses(menuHighlight(), "hover").class,
        lookClasses(menuPressed(), "active").class,
        lookClasses({ opacity: fade }, "disabled").class,
      ]
        .filter(Boolean)
        .join(" ");
    },
    get style(): ViewStyle {
      return row.rest ?? {};
    },
    get hoverStyle(): ViewStyle | undefined {
      return lookClasses(menuHighlight()).rest;
    },
    get activeStyle(): ViewStyle | undefined {
      return lookClasses(menuPressed()).rest;
    },
  };
}

/** A menu row at rest, in style: what `menuItemLook` splits into classes and the rest. */
function menuRow(o?: MenuItemLookOptions): ViewStyle {
  return {
    flexDirection: "row",
    alignItems: "center",
    gap: ROW_GAP,
    minHeight: menuItemSize.height,
    paddingVertical: rowVerticalPad(),
    paddingHorizontal: itemSpacing.pad,
    ...(o?.inset ? { paddingStart: itemSpacing.pad + markRoom() } : {}),
    ...rounded(itemRadius()),
    ...o?.style,
  };
}

/** A menu row's label: the theme's `body` type role, on one line, taking the row's free width.
 * Its ink is the row's (`menuItemLook`'s `text-popover-foreground`, or the danger tone on a
 * destructive row), so an app's `text-…` class on the row reaches it. */
export function menuItemLabel(): TextStyle {
  return {
    numberOfLines: 1,
    flexGrow: 1,
    flexShrink: 0,
    fontSize: menuItemSize.font,
  };
}

/** A menu row's note at its trailing edge (a shortcut, a value): the theme's `detail` type role, quiet (the danger tone on a destructive row), its ink a `class` an app's own reaches and the rest style. */
export function menuItemNote(o?: MenuItemTextOptions): { class: string; style: TextStyle } {
  return {
    class: o?.destructive ? "text-destructive" : "text-muted-foreground",
    style: { fontSize: menuItemSize.note },
  };
}

/** A menu row's leading icon (`<Icon {...menuItemGlyph()} />`): the theme's middle icon, muted (the danger tone for a destructive item). */
export function menuItemGlyph(o?: MenuItemTextOptions) {
  return {
    size: menuItemSize.icon,
    get tint() {
      return o?.destructive ? colors.destructive : colors.mutedForeground;
    },
  };
}

/**
 * What a menu takes besides its items (spread it on a `Menu` or a
 * `ContextMenu`; its submenus' popups take the same): as a popup
 * (`menuIsPopup`) the popup surface every menu shares (`popupSurface`), at
 * least `minWidth` across, coming in from the trigger's `side`
 * (`popInStyles`: a fade, 96% to full size, 4 points of slide, 150 ms); as
 * a sheet the one that slides up, on the `modal` surface (`surface("modal")`):
 * its edge and shadow, with the top corners on the modal radius and 8 points
 * under its rows, above the home indicator
 * (`env(safe-area-inset-bottom)`); the scrim behind the sheet. The
 * surface is the popup's own box: `nsh/base` holds it to the room on its
 * side and scrolls the items inside it, so its edges and shadow stay put.
 * Its values are getters, so they follow the appearance.
 */
export function menuPopup(o?: MenuPopupOptions) {
  return {
    get popupStyle(): ViewStyle {
      if (menuIsPopup()) {
        return {
          ...popupSurface({ filter: true }),
          ...listPadding(),
          minWidth: o?.minWidth ?? 200,
          ...popInStyles(o?.side).style,
        };
      }
      const modal = surface("modal");
      return {
        ...modal.style,
        ...hostBackdrop(modal),
        // The sheet leaves the window at three sides: only its top edge is drawn, the same edge the
        // modal surface gives a dialog (`surfaceBorderWidth`, 0 for a clear edge).
        borderTopWidth: surfaceBorderWidth(modal.style.borderColor as string | undefined),
        borderTopLeftRadius: shape.modal,
        borderTopRightRadius: shape.modal,
        ...cornerCurve,
        ...listPadding(),
        // Above the home indicator, which the sheet's rows keep clear of.
        paddingBottom: "calc(env(safe-area-inset-bottom) + 8px)",
      };
    },
    get popupStartingStyle(): ViewStyle | undefined {
      return menuIsPopup() ? popInStyles(o?.side).starting : undefined;
    },
    get popupEndingStyle(): ViewStyle | undefined {
      return menuIsPopup() ? popInStyles(o?.side).ending : undefined;
    },
    get backdropStyle(): ViewStyle {
      return backdrop();
    },
  };
}

/** A separator between groups, drawn by `MenuSeparator` (the public part): the theme's divider line
 * (`colors.line`) at its hairline, the way `Separator` draws one. The colour is a class, so the
 * app's own `class` restyles the line; the geometry stays style. */
function menuSeparator() {
  return lookClasses({
    flexShrink: 0,
    backgroundColor: colors.line,
    height: stroke.hairline,
    marginTop: 4,
    marginBottom: 5,
    marginHorizontal: itemSpacing.inset,
  });
}

// Private helpers

/** The horizontal gap between a row's mark/icon, label and trailing note. */
const ROW_GAP = 8;

/** The room a checkable row's mark takes before its label: the mark and the row's gap. An `inset`
 * row starts its label that much further in, so it lines up with the checkable rows. */
const markRoom = () => menuItemSize.icon + ROW_GAP;

/** A row pressed (`activeStyle`): the theme's press wash over the highlight, and on a theme
 * without a surface wash, the ink a press lays on a bare row. */
const menuPressed = (): ViewStyle => {
  if (feedback.pressOverlay > 0) return feedback.press("surface").activeStyle;
  return feedback.press("ghost", { ink: "foreground" }).activeStyle;
};

/**
 * The side of a submenu row's chevron: 12 points with a pointer, 14 on a touch screen.
 *
 * density: NSH Gallery's chevron, 12 with a pointer and 14 on touch; `iconSize.sm` is 12/16 and
 * no step is 12/14.
 */
const submenuChevron = pointer ? 12 : 14;

/** A submenu's row, whether `SubmenuRow` drew it or a `MenuSubTrigger`'s own
 * children: `menuItemLook`'s row and its states, dimmed while it takes no presses. */
function SubmenuRowFrame(
  props: Omit<ViewProps, "children"> & {
    disabled?: boolean;
    inset?: boolean;
    children?: JSX.Element;
  },
) {
  const [, rest] = split(props, ["disabled", "inset", "class", "style", "children"]);
  const look = menuRowLook({ inset: props.inset }, feedback.disabled.triggerOpacity);
  return (
    <View
      {...rest}
      // The row is the submenu's trigger: disabled it takes no presses, and `menuRowLook`'s fade
      // dims it deeper than an item (`nsh` leaves the pointer and keyboard styles off while
      // disabled).
      disabled={props.disabled}
      class={joinClass(look.class, props.class)}
      hoverStyle={[look.hoverStyle, props.hoverStyle ?? null]}
      focusStyle={props.focusStyle}
      activeStyle={[look.activeStyle, props.activeStyle ?? null]}
      disabledStyle={props.disabledStyle}
      style={[look.style, props.style ?? null]}
    >
      {props.children ?? <View />}
    </View>
  );
}

type MenuContextValue = OpenState<OpenChangeReason> & {
  trigger: Slot<JSX.Element>;
  onOpen?: () => void;
  onClose?: () => void;
  onCancel?: () => void;
};

const MenuContext = context<MenuContextValue | null>(null);

function useMenu() {
  const ctx = MenuContext();
  if (!ctx) throw new Error("Menu parts must be used within <Menu>");
  return ctx;
}

type SubContextValue = {
  trigger: Slot<JSX.Element>;
  label: { value?: string };
  disabled?: boolean;
};
const SubContext = context<SubContextValue | null>(null);
