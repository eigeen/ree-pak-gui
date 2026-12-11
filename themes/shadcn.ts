/**
 * shadcn neutral (`new-york-v4`, `neutral`) as a sparse override over `base`
 * (`docs/theme.md`).
 */
import { defineTheme } from "../lib/ui/schema";
import { base } from "../lib/ui/base";

/** One elevation scale for both appearances: shadcn's shadows do not change between light and dark. */
const elevation = {
  sm: "0 1px 2px oklch(0 0 0 / 0.05)",
  md: "0 1px 3px oklch(0 0 0 / 0.1), 0 1px 2px -1px oklch(0 0 0 / 0.1)",
  lg: "0 4px 6px -1px oklch(0 0 0 / 0.1), 0 2px 4px -2px oklch(0 0 0 / 0.1)",
  xl: "0 10px 15px -3px oklch(0 0 0 / 0.1), 0 4px 6px -4px oklch(0 0 0 / 0.1)",
  inset: null,
  edgeSurface: null,
  edgeAccent: null,
} as const;

export const shadcn = defineTheme({
  id: "shadcn",
  label: "shadcn neutral",
  extends: base,
  tokens: {
    fixed: { scrim: "oklch(0 0 0 / 0.5)" },
    light: {
      background: "oklch(1 0 0)",
      card: "oklch(1 0 0)",
      popover: "oklch(1 0 0)",
      muted: "oklch(0.97 0 0)",
      foreground: "oklch(0.145 0 0)",
      "muted-foreground": "oklch(0.556 0 0)",
      primary: "oklch(0.205 0 0)",
      "primary-foreground": "oklch(0.985 0 0)",
      secondary: "oklch(0.97 0 0)",
      accent: "oklch(0.97 0 0)",
      border: "oklch(0.922 0 0)",
      line: "oklch(0.922 0 0)",
      input: "oklch(0.922 0 0)",
      ring: "oklch(0.708 0 0)",
      info: "oklch(0.546 0.245 262.881)",
      success: "oklch(0.508 0.118 165.612)",
      warning: "oklch(0.555 0.163 48.998)",
      destructive: "oklch(0.577 0.245 27.325)",
    },
    dark: {
      background: "oklch(0.145 0 0)",
      card: "oklch(0.205 0 0)",
      popover: "oklch(0.205 0 0)",
      muted: "oklch(0.269 0 0)",
      foreground: "oklch(0.985 0 0)",
      "muted-foreground": "oklch(0.708 0 0)",
      primary: "oklch(0.922 0 0)",
      "primary-foreground": "oklch(0.205 0 0)",
      secondary: "oklch(0.269 0 0)",
      accent: "oklch(0.269 0 0)",
      border: "oklch(1 0 0 / 0.1)",
      line: "oklch(1 0 0 / 0.1)",
      input: "oklch(1 0 0 / 0.15)",
      ring: "oklch(0.556 0 0)",
      info: "oklch(0.707 0.165 254.624)",
      success: "oklch(0.765 0.177 163.223)",
      warning: "oklch(0.828 0.189 84.429)",
      destructive: "oklch(0.704 0.191 22.216)",
    },
    tintAlpha: { dark: 0.1 },
  },
  elevation: { light: elevation, dark: elevation },
  surfaces: {
    chrome: {
      light: { background: "oklch(0.985 0 0)", border: "border" },
      dark: { background: "oklch(0.205 0 0)", border: "oklch(1 0 0 / 0.1)" },
    },
    inset: { light: { background: "muted" }, dark: { background: "muted" } },
    raised: {
      shadow: "sm",
      light: { border: "transparent" },
      dark: { border: "transparent" },
    },
    overlay: { background: "card" },
    hint: {
      background: "foreground",
      foreground: "background",
      border: "transparent",
      shadow: "none",
    },
    glass: {
      shadow: "sm",
      // Flat surfaces: shadcn draws no backdrop blur (`meta.donts`), so the base layer's goes.
      backdropFilter: null,
      light: { background: { color: "card", alpha: 0.8 } },
      dark: { background: { color: "card", alpha: 0.8 } },
    },
    primary: {
      shadow: null,
      light: { gradient: null, border: "transparent" },
      dark: { gradient: null, border: "transparent" },
    },
  },
  feedback: {
    hover: {
      fill: "accent",
      surface: {
        shadow: "sm",
        light: {
          background: "accent",
          border: "transparent",
        },
        dark: {
          background: "accent",
          border: "transparent",
        },
      },
    },
    press: {
      scale: 1,
      surface: {
        shadow: null,
        light: { background: "border", border: "transparent" },
        dark: { background: "oklch(0.34846 0 0)", border: "transparent" },
      },
    },
  },
  motion: {
    presets: {
      themeSwitch: { kind: "none", duration: 0 },
    },
  },
  controls: {
    button: {
      pressed: { face: "accent", ink: "foreground" },
      // shadcn's secondary is a borderless `bg-secondary shadow-xs`.
      secondary: { edge: "none" },
      destructive: { edge: "none" },
    },
    badge: { corner: "full", field: { corner: 6 } },
    field: {
      face: { light: "background", dark: { color: "input", alpha: 0.3 } },
      focus: { color: "ring" },
    },
    choice: {
      corner: { pointer: 4, touch: 6 },
      shade: "none",
      radio: { checked: { face: "none" } },
    },
    // The ring a 16 / 22 ring leaves round its 8 / 10 dot.
    dot: { inset: { pointer: 4, touch: 6 } },
    switch: {
      size: { pointer: [32, 18] },
      trackOffFace: { light: "input", dark: "oklch(0.28969 0 0)" },
      small: { size: { pointer: [24, 14] } },
      edge: { off: 0, on: 0, color: "none" },
      thumb: {
        // shadcn/ui's switch thumb keeps its size under a press.
        press: "same",
        face: { light: "background", dark: "foreground" },
        gradient: null,
        edge: "transparent",
        checked: { face: { light: "background", dark: "primary-foreground" }, edge: "transparent" },
      },
    },
    track: {
      face: "muted",
      shade: "none",
      edge: { color: "none" },
    },
    slider: {
      thumb: {
        size: { pointer: 16 },
        face: { light: "background", dark: "foreground" },
        gradient: null,
        edge: "primary",
      },
    },
    popup: { corner: "control" },
    list: { item: { highlight: "accent", edge: "none" } },
    tabs: {
      track: { face: "muted", edge: { color: "none" }, corner: "control" },
      indicator: {
        shadow: "sm",
        light: { border: "transparent" },
        dark: { background: { color: "input", alpha: 0.3 }, border: "input" },
      },
    },
    // shadcn's ToggleGroup draws no track: its on toggle's accent reads on the page, not on muted.
    toolbar: { track: { face: "none" } },
  },
  meta: {
    overview:
      "shadcn/ui's neutral palette paired with flat surfaces (`press.scale: 1`) and Tailwind-style border/shadow lifts (`new-york-v4`).",
    elevationNote:
      "Flat elevation model: cards and floating surfaces sit on neutral background steps with subtle drop shadows and crisp 1px borders.",
    dos: [
      "Keep press interactions flat (`press.scale: 1`); signal hover and press via surface and opacity changes.",
    ],
    donts: [
      "Do not add backdrop blur, specular rim highlights, or press shrink to flat shadcn surfaces.",
    ],
    contrastWaivers: [
      {
        fg: "field.edge",
        bg: "background",
        source:
          "shadcn neutral `input` (oklch 0.922) as shipped upstream; the control fill does not separate from this ground, so the edge stays below 3:1",
      },
      {
        fg: "field.edge",
        bg: "card",
        source:
          "shadcn neutral `input` (oklch 0.922) as shipped upstream; the control fill does not separate from this ground, so the edge stays below 3:1",
      },
      {
        fg: "choice.edge",
        bg: "background",
        source:
          "shadcn neutral `input` (oklch 0.922) as shipped upstream; the control fill does not separate from this ground, so the edge stays below 3:1",
      },
      {
        fg: "choice.edge",
        bg: "card",
        source:
          "shadcn neutral `input` (oklch 0.922) as shipped upstream; the control fill does not separate from this ground, so the edge stays below 3:1",
      },
      {
        fg: "ring",
        bg: "background",
        source:
          "shadcn neutral `input` (oklch 0.922) and `ring` (neutral 50%) as shipped upstream; the edge is a hairline beside a visible fill and shadow",
      },
      {
        fg: "ring",
        bg: "card",
        source:
          "shadcn neutral `input` (oklch 0.922) and `ring` (neutral 50%) as shipped upstream; the edge is a hairline beside a visible fill and shadow",
      },
      {
        fg: "ring",
        bg: "popover",
        source:
          "shadcn neutral `input` (oklch 0.922) and `ring` (neutral 50%) as shipped upstream; the edge is a hairline beside a visible fill and shadow",
      },
      { fg: "muted-foreground", bg: "muted", source: "shadcn neutral muted-foreground on muted" },
    ],
  },
});

export default shadcn;
