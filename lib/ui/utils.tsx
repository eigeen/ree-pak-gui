// Shared pure component utilities that are not the look: a pointer check, reactive props
// (`Live`, `read`), part test ids (`partTestID`), and string-to-Text child wrapping (`AsText`).
// Look helpers live in `look.ts`.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { JSX, TextProps } from "nsh";
import { platform, split, Text } from "nsh";

/** Whether the screen has a pointer (a desktop): a look reads it for what only a pointer has, a hover, a
 * footer at the trailing edge, a narrower card than a touch screen's. */
export const pointer = platform.desktop;

/**
 * The test id of a part a component draws itself, derived from the one the app gave the component:
 * `<testID>-<part>`, and none when the app gave none. A component never names a part on its own.
 */
export function partTestID(testID: string | undefined, part: string): string | undefined {
  return testID ? `${testID}-${part}` : undefined;
}

/**
 * A value, or a function reading it where the look is applied (a signal): read at draw time, a
 * signal's value stays live.
 */
export type Live<T> = T | (() => T);

/** `v`, read where it is applied: the value itself, or what its accessor returns then. */
export const read = <T,>(v: Live<T> | undefined): T | undefined =>
  typeof v === "function" ? (v as () => T)() : v;

/**
 * What `AsText` takes: the text props, which a string or number child's `Text` wears, and any
 * child to draw. An element child is drawn as it is, so the props of the text do not reach it.
 */
export type AsTextProps = Omit<TextProps, "children"> & {
  children?: string | number | JSX.Element;
};

/**
 * One child, drawn as its control's text: a string or number is a `Text`; an array draws its
 * items this way (each string or number a `Text` of its own, an icon as it is); a getter (a child
 * that changes, `{label()}` among other children) is followed the same way where it is drawn;
 * anything else (an element) is drawn as given.
 */
function draw(
  kids: JSX.Element,
  text: AsTextProps,
  extra?: Partial<Omit<TextProps, "children" | "class" | "classList" | "style">>,
): JSX.Element {
  if (typeof kids === "string" || typeof kids === "number") {
    // The text's own inputs are read here, on the node that wears them: a class or style that
    // changes redraws the `Text`, not the children around it.
    return (
      <Text {...extra} class={text.class} classList={text.classList} style={text.style}>
        {kids}
      </Text>
    );
  }
  if (Array.isArray(kids)) {
    return kids.map((kid) => draw(kid, text, extra));
  }
  if (typeof kids === "function") {
    const getter = kids as () => JSX.Element;
    return () => draw(getter(), text, extra);
  }
  return kids;
}

/**
 * A control's children, drawn as its text: each string or number among them is a `Text` in
 * the control's label style, and everything else is drawn as it is — an element the control
 * lays out itself, or a child that changes, which arrives as a getter the renderer follows. A
 * component, so its props are getters, read where they are applied: place it where the children
 * are drawn, `<AsText style={look()}>{props.children}</AsText>`, and the one read of
 * `props.children` is the child position — a look in `style` is re-read on every style the
 * `Text` applies, and a child that reads a signal updates where it is drawn
 * (`references/nsh/website/docs/jsx-and-components.md`, "read it once, in the place where the
 * children go"). A control hands screen readers its name through `accessibilityLabel`; a view
 * with none is read as the texts inside it, which is what the children drawn here say.
 */
export function AsText(props: AsTextProps) {
  // Everything but the text's own inputs goes on the `Text` as given. Read in place in the render
  // below, as the children and the look are, so a prop that changes re-reads where it is applied.
  const [, extra] = split(props, ["children", "class", "classList", "style"]);
  return (
    <>
      {(() => {
        // Read once, here where the children are drawn: each string or number becomes text,
        // anything else stays as it is. The text's class and style are read on the `Text` itself,
        // so they follow where they are applied without rebuilding the children.
        return draw(props.children, props, extra);
      })()}
    </>
  );
}
