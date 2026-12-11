// A text field: `Input`, wearing the shared field well (`fieldLook` and `fieldText` in
// `lib/field-look`) as a private `inputLook`.

import type { InputRef, InputStyle, ViewStyle } from "nsh";
import { signal, split } from "nsh";
import { Input as BaseInput, type InputProps as BaseInputProps } from "nsh/base";

import { control, terminal } from "../../lib/ui/theme";
import { fieldEdgeThickness } from "../../lib/ui/field-edge";
import {
  fieldFrame,
  fieldLook,
  fieldSize,
  fieldText,
  fieldTextClass,
  keyboardAppearance,
  type FieldLookOptions,
  type InputVariant,
} from "../../lib/ui/field-look";
import { controlAccessibilityState, joinFieldState, useFieldControl } from "../../lib/ui/field-state";
import { joinClass, lookClasses } from "../../lib/ui/look";
import { createRejectShake } from "../../lib/ui/motion";
import { read } from "../../lib/ui/utils";

/**
 * `nsh/base`'s Input in the look of `inputLook`. Every base prop passes through; `class`, `style`,
 * `hoverStyle`, `focusStyle`, `focusWithinStyle` and `disabledStyle` go over the look's. The look's
 * face, edge, corners and ink are classes, so an app's `class` after them restyles them.
 *
 * One field, one line or several: with `multiline` the content starts at the top of a box at least
 * one line tall, and Return writes a line break. `grow` sizes that box from `onContentSizeChange`
 * (`grownFieldHeight`); without it, `fieldText` keeps only a least height and the app sets the rest.
 *
 * The software keyboard it raises wears the theme's appearance (`keyboardAppearance`), so a light
 * app does not raise a dark one; `ios={{ keyboardAppearance }}` overrides it. The keyboard's layout
 * (`keyboardType`) and its return key (`returnKeyType`) are the app's: a field for an email, a URL
 * or a number passes them, and `Input` never guesses one from a placeholder.
 */
export type InputProps = Omit<BaseInputProps, "readonly"> & {
  /** The text is not the user's to change: it lies flat on the quieter edge, still legible. */
  readOnly?: boolean;
  /** The id a `Label htmlFor` or a `FieldLabel` uses to focus this input. */
  id?: string;
  /** Default `default`: the field's fill and edge. `ghost`: nothing at rest, the focus ring kept.
   * @default "default"
   */
  variant?: InputVariant;
  /** Edged in the danger tone, its focus edge too. A wrapping `Field` is invalid too.
   * @default false
   */
  invalid?: boolean;
  /**
   * Multiline only. `true` grows with the text up to five lines; a number is that cap. The height
   * is set as the text reports it, with no transition, so reduced motion has nothing to turn off.
   * A `style` `height` still wins.
   */
  grow?: boolean | number;
  /**
   * Shakes the field each time this becomes a new number (a submit the value failed). `invalid`
   * only recolours the edge, so a second rejection has to change this. Less motion plays nothing.
   */
  reject?: number;
};

/** The room a multiline field keeps around the text it reports: padding above and below, and the
 * well's own edge (the terminal's edge is a cell, already inside the row). */
function multilineFieldPad(): number {
  const text = fieldText({ multiline: true });
  const room = (value: string | number | undefined) => (typeof value === "number" ? value : 0);
  return (
    room(text.paddingTop) +
    room(text.paddingBottom) +
    (terminal ? 0 : fieldEdgeThickness(control("field")))
  );
}

/**
 * How tall a multiline field is for a reported content height: the text plus `multilineFieldPad`,
 * and no taller than `maxLines` field-heights (five, about the notes a form keeps on screen).
 */
export function grownFieldHeight(contentHeight: number, maxLines = 5): number {
  return Math.min(contentHeight + multilineFieldPad(), maxLines * fieldSize.height);
}

/** A text field. The well and the text are `inputLook`. */
export function Input(props: InputProps) {
  const [, rest] = split(props, [
    "id",
    "ref",
    "variant",
    "invalid",
    "readOnly",
    "class",
    "style",
    "hoverStyle",
    "focusStyle",
    "focusWithinStyle",
    "disabledStyle",
    "grow",
    "reject",
    "accessibilityLabel",
    "accessibilityDescribedBy",
    "accessibilityState",
    "onContentSizeChange",
    "onFocus",
    "onBlur",
  ]);
  const focused = signal(false);
  const field = joinFieldState({
    invalid: () => !!props.invalid,
    disabled: () => !!props.disabled,
  });
  const fieldRef = signal<InputRef | undefined>(undefined);
  // A `FieldLabel` or a `Label htmlFor` names it; the app's own name wins.
  const control = useFieldControl(props, {
    focus: () => {
      if (!field.disabled()) fieldRef()?.focus();
    },
  });
  const look = inputLook({
    variant: () => props.variant,
    invalid: field.invalid,
    readOnly: () => !!props.readOnly,
    disabled: field.disabled,
    focused: () => focused(),
    multiline: () => !!props.multiline,
  });
  const contentHeight = signal(0);
  const shake = createRejectShake(() => props.reject);
  const grown = (): InputStyle | null => {
    const lines = props.grow === true ? 5 : props.grow;
    if (!props.multiline || lines === undefined || lines === false || contentHeight() === 0)
      return null;
    return { height: grownFieldHeight(contentHeight(), lines) };
  };
  return (
    <BaseInput
      {...rest}
      ios={{ keyboardAppearance: keyboardAppearance(), ...props.ios }}
      ref={(input) => {
        fieldRef.set(input);
        if (typeof props.ref === "function") props.ref(input);
      }}
      disabled={field.disabled()}
      readonly={props.readOnly}
      accessibilityLabel={control.label()}
      accessibilityDescribedBy={control.describedBy()}
      accessibilityState={controlAccessibilityState(field, props)}
      onFocus={() => {
        focused.set(true);
        props.onFocus?.();
      }}
      onBlur={() => {
        focused.set(false);
        props.onBlur?.();
      }}
      onContentSizeChange={(event) => {
        if (props.grow && props.multiline) contentHeight.set(event.size.height);
        props.onContentSizeChange?.(event);
      }}
      class={joinClass(look.class, props.class)}
      style={[look.style, grown(), shake.style(), props.style ?? null]}
      hoverStyle={[look.hoverStyle ?? null, props.hoverStyle ?? null]}
      focusStyle={[look.focusStyle, props.focusStyle ?? null]}
      focusWithinStyle={[look.focusWithinStyle, props.focusWithinStyle ?? null]}
      disabledStyle={[look.disabledStyle, props.disabledStyle ?? null]}
    />
  );
}

// Private helpers

/**
 * A lone `<Input>`'s props (`<Input {...inputLook()} />`): the well and its states (`fieldLook`, with
 * the focus on the input itself) and the text in it (`fieldText`, its ink as a class).
 */
function inputLook(o?: FieldLookOptions) {
  const look = fieldLook({ ...o, focusState: "focus" });
  const text = () => fieldText({ disabled: !!read(o?.disabled), multiline: !!read(o?.multiline) });
  const ink = () =>
    fieldTextClass({ disabled: !!read(o?.disabled), multiline: !!read(o?.multiline) });
  return {
    get class(): string {
      return joinClass(look.class, ink()) ?? "";
    },
    get style(): InputStyle {
      // A lone input is its own well: the text takes no `flex`, which a field's text has for the
      // parts beside it.
      return {
        ...(terminal ? fieldFrame(o) : lookClasses(fieldFrame(o)).rest),
        ...text(),
        flex: undefined,
        ...read(o?.style),
      } as InputStyle;
    },
    get hoverStyle(): ViewStyle | undefined {
      return look.hoverStyle;
    },
    get focusStyle(): ViewStyle {
      return look.focusStyle;
    },
    get focusWithinStyle(): ViewStyle {
      return look.focusWithinStyle;
    },
    get disabledStyle(): ViewStyle {
      return look.disabledStyle;
    },
  };
}
