/**
 * NSH Gallery: the default build-time theme and complete `base` spec that all other themes
 * inherit sparsely from (`docs/theme.md`).
 * Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.
 */
import { GLASS_EDGE } from "./materials";
import { defineTheme, type ThemeSpec } from "./schema";

/** Why the light lime may sit below text contrast when it is drawn as ink. */
const LIME_ACCENT_INK =
  "NSH Gallery lime (`#b4e04a`): the accent is a fill under dark ink; drawn as ink on the light page (links, the current page, a primary Badge) it stays below 4.5:1";

export const baseSpec: ThemeSpec = {
  id: "nsh-gallery",
  label: "NSH Gallery",
  tokens: {
    radius: {
      control: 8,
      container: 12,
      modal: 14,
      curve: "continuous",
    },
    fixed: {
      scrim: "oklch(0 0 0 / 0.45)",
      media: "oklch(0.1869 0.0151 266.766)",
      "on-media": "oklch(1 0 0)",
    },
    light: {
      background: "oklch(0.97399 0.00397 286.326)",
      card: "oklch(1 0 0)",
      popover: "oklch(0.97997 0.00397 286.326)",
      muted: "oklch(0.95222 0.00415 271.369)",
      foreground: "oklch(0.18636 0.01318 264.182)",
      "muted-foreground": "oklch(0.49859 0.01219 261.766)",
      primary: "oklch(0.84755 0.18012 124.318)",
      "primary-foreground": "oklch(0.19339 0.0197 121.819)",
      secondary: "oklch(0.96724 0.00414 271.369)",
      accent: "oklch(0.93609 0.00346 247.86)",
      border: "oklch(0.84192 0.00298 264.54)",
      line: "oklch(0.89 0.00403 286.32)",
      input: "oklch(0.81386 0.003 264.54)",
      ring: "oklch(0.7307 0.01549 264.473)",
      info: "oklch(0.53418 0.17531 266.181)",
      success: "oklch(0.56078 0.1232 159.355)",
      warning: "oklch(0.5909 0.13245 65.117)",
      destructive: "oklch(0.58301 0.18974 19.874)",
    },
    dark: {
      background: "oklch(0.21297 0.01273 264.257)",
      card: "oklch(0.25145 0.01219 264.328)",
      popover: "oklch(0.25145 0.01219 264.328)",
      muted: "oklch(0.29661 0.01168 264.381)",
      foreground: "oklch(0.95193 0.00289 264.542)",
      "muted-foreground": "oklch(0.69819 0.01118 261.782)",
      primary: "oklch(0.88837 0.16324 123.959)",
      "primary-foreground": "oklch(0.19339 0.0197 121.819)",
      secondary: "oklch(0.32935 0.01092 271.072)",
      accent: "oklch(0.32053 0.01145 264.401)",
      border: "oklch(0.32447 0.01141 264.404)",
      line: "oklch(0.335 0.01156 264.391)",
      input: "oklch(0.3556 0.01115 264.424)",
      ring: "oklch(0.49837 0.01905 262.684)",
      info: "oklch(0.7377 0.13479 263.817)",
      success: "oklch(0.77932 0.14805 162.141)",
      warning: "oklch(0.82449 0.14865 73.346)",
      destructive: "oklch(0.70034 0.19197 18.007)",
    },
    tintAlpha: { light: 0.1, dark: 0.16 },
    tints: {
      light: {
        primary: "color-mix(in srgb, {primary} 22%, transparent)",
        warning: "color-mix(in srgb, {warning} 11%, transparent)",
      },
      dark: {
        primary: "color-mix(in srgb, {primary} 14%, transparent)",
      },
    },
  },
  metrics: {
    height: {
      pointer: { sm: 24, md: 28, lg: 32 },
      touch: { sm: 32, md: 40, lg: 48 },
    },
    icon: {
      pointer: { sm: 12, md: 16, lg: 20 },
      touch: { sm: 16, md: 20, lg: 24 },
    },
    density: {
      pointer: { pad: 12, gap: 12 },
      touch: { pad: 12, gap: 12 },
    },
    control: {
      pointer: { padding: 8, gap: 8 },
      touch: { padding: 8, gap: 8 },
    },
    item: {
      pointer: { inset: 4, pad: 8, bleed: 4 },
      touch: { inset: 8, pad: 8, bleed: 8 },
    },
    hit: { pointer: 0, touch: 44 },
    stroke: { hairline: 1, control: 1 },
    typography: {
      caption: { fontWeight: 400, letterSpacing: 0 },
      detail: { fontWeight: 400, letterSpacing: 0 },
      body: { fontWeight: 400, letterSpacing: 0 },
      label: { fontWeight: 500, letterSpacing: 0 },
      title: { fontWeight: 600, letterSpacing: 0 },
      headline: { fontWeight: 600, letterSpacing: 0 },
      display: { fontWeight: 600, letterSpacing: 0 },
    },
  },
  elevation: {
    light: {
      sm: "0 1px 0 oklch(0.1686 0.02256 263.693 / 0.05)",
      md: "0 1px 0 oklch(0.1686 0.02256 263.693 / 0.04)",
      lg: "0 1px 0 oklch(0.1686 0.02256 263.693 / 0.04), 0 12px 28px -10px oklch(0.1686 0.02256 263.693 / 0.22)",
      xl: "0 1px 0 oklch(0.1686 0.02256 263.693 / 0.04), 0 12px 28px -10px oklch(0.1686 0.02256 263.693 / 0.22)",
      inset: "inset 0 1px 1px oklch(0.1686 0.02256 263.693 / 0.06)",
      edgeSurface: "inset 0 1px 0 oklch(1 0 0), inset 0 2px 0 oklch(1 0 0 / 0.6)",
      edgeAccent:
        "inset 0 1px 0 oklch(1 0 0 / 0.55), inset 0 -1px 0 oklch(0.42761 0.11265 128.534 / 0.12), 0 1px 0 oklch(0.42761 0.11265 128.534 / 0.14)",
    },
    dark: {
      sm: "0 1px 1px oklch(0 0 0 / 0.12)",
      md: "0 1px 0 oklch(0 0 0 / 0.35)",
      lg: "0 1px 0 oklch(0 0 0 / 0.4), 0 16px 32px -10px oklch(0 0 0 / 0.6)",
      xl: "0 1px 0 oklch(0 0 0 / 0.4), 0 16px 32px -10px oklch(0 0 0 / 0.6)",
      inset: "inset 0 1px 1px oklch(0 0 0 / 0.2)",
      edgeSurface: "inset 0 0 0 1px oklch(1 0 0 / 0.06), inset 0 1px 1px oklch(1 0 0 / 0.08)",
      edgeAccent:
        "inset 0 0 0 1px oklch(1 0 0 / 0.22), inset 0 1px 1px oklch(1 0 0 / 0.35), 0 1px 1px oklch(0 0 0 / 0.12)",
    },
  },
  surfaces: {
    card: {
      background: "card",
      foreground: "foreground",
      border: "border",
      shadow: "md",
    },
    chrome: {
      foreground: "foreground",
      shadow: null,
      light: {
        background: "oklch(0.94619 0.00416 271.368)",
        border: "oklch(0.90146 0.00405 286.318)",
      },
      dark: {
        background: "oklch(0.18636 0.01318 264.182)",
        border: "oklch(0.27221 0.01194 264.355)",
      },
    },
    inset: {
      light: { background: "oklch(0.96124 0.00414 271.369)" },
      dark: { background: "oklch(0.23027 0.01247 264.293)" },
      foreground: "foreground",
      border: "border",
      shadow: "inset",
    },
    raised: {
      background: "secondary",
      foreground: "foreground",
      shadow: ["edgeSurface", "sm"],
      light: { border: "border" },
      dark: { border: "oklch(0 0 0 / 0.5)" },
    },
    overlay: {
      background: "popover",
      foreground: "foreground",
      border: "border",
      shadow: "lg",
    },
    modal: {
      background: "card",
      foreground: "foreground",
      border: "border",
      shadow: "xl",
    },
    hint: {
      background: "card",
      foreground: "foreground",
      border: "border",
      shadow: "lg",
    },
    glass: {
      foreground: "foreground",
      border: "border",
      shadow: ["edgeSurface", "sm"],
      backdropFilter: "blur(20px)",
      light: { background: { color: "popover", alpha: 0.8 }, border: GLASS_EDGE.light },
      dark: { background: { color: "card", alpha: 0.78 }, border: GLASS_EDGE.dark },
    },
    primary: {
      background: "primary",
      foreground: "primary-foreground",
      shadow: "edgeAccent",
      // The lime role itself, with a light sheen at the top: buttons, checked choices and
      // progress runs all read as the one lime.
      light: {
        gradient: "linear-gradient(180deg, oklch(0.877 0.18012 124.318) 0%, {primary} 100%)",
        border: "color-mix(in srgb, {primary} 78%, oklch(0 0 0))",
      },
      dark: {
        gradient: "linear-gradient(180deg, oklch(0.918 0.16324 123.959) 0%, {primary} 100%)",
        border: "color-mix(in srgb, {primary} 45%, oklch(0 0 0))",
      },
    },
  },
  feedback: {
    hover: {
      overlay: 0,
      fill: { color: "foreground", alpha: 0.05 },
      faceOpacity: 0.94,
      destructiveTint: 0.16,
      grow: 1.1,
      surface: {
        foreground: "foreground",
        shadow: ["edgeSurface", "sm"],
        light: { background: "popover", border: "border" },
        dark: { background: "input", border: "oklch(0 0 0 / 0.5)" },
      },
    },
    press: {
      scale: 0.97,
      compactScale: 0.9,
      translateY: 0,
      stretch: 0,
      follow: 0,
      overlay: 0,
      tint: 0.1,
      destructiveTint: 0.22,
      surface: {
        foreground: "foreground",
        shadow: "inset",
        light: { background: "muted", border: "input" },
        dark: { background: "line", border: "oklch(0 0 0 / 0.5)" },
      },
      primary: { opacity: 0.88 },
    },
    selected: {
      faceOpacity: 0.88,
      destructiveTint: 0.2,
    },
    focus: {
      style: "halo",
      width: 3,
      offset: 0,
      innerColor: "card",
    },
    disabled: {
      contentOpacity: 0.5,
      triggerOpacity: 0.35,
      replaceFace: false,
      surface: {
        background: "secondary",
        foreground: "foreground",
        shadow: ["edgeSurface", "sm"],
        light: { border: "border" },
        dark: { border: "border" },
      },
    },
    passive: {
      restOpacity: 0.5,
      pressedOpacity: 0.7,
      valueOpacity: 0.6,
    },
  },
  motion: {
    state: { duration: 120, easing: "out-cubic" },
    fast: { duration: 150, easing: "out-cubic" },
    default: { duration: 250, easing: "out-cubic" },
    slow: { duration: 350, easing: "out-cubic" },
    presets: {
      popoverEnter: { fromScale: 0.96, fromY: 0, timing: "fast" },
      dialogEnter: { fromScale: 0.96, fromY: 0, timing: "default" },
      indicatorGlide: { timing: "fast" },
      themeSwitch: { kind: "fade", duration: 200 },
    },
  },
  controls: {
    button: {
      corner: { sm: "control", md: "control", lg: "control" },
      pressed: { face: { surface: "primary" }, ink: "primary-foreground" },
      secondary: { face: { surface: "raised" }, edge: "border" },
      outline: { face: "none", edge: "border" },
      destructive: { edge: { color: "destructive", alpha: 0.32 } },
      shade: "raised",
    },
    badge: { corner: "control", field: { corner: "control", face: "muted", edge: "none" } },
    field: {
      trigger: "field",
      face: { light: "card", dark: "background" },
      hover: { face: "none" },
      shade: "inset",
      edge: { sides: true, color: "input", bottom: "input" },
      focus: { line: false, width: 3, color: "primary", face: "none" },
    },
    choice: {
      size: { pointer: 16, touch: 22 },
      box: { pointer: 16, touch: 20 },
      corner: { pointer: 5, touch: 7 },
      cell: "control",
      face: { light: "card", dark: { color: "input", alpha: 0.3 } },
      shade: "inset",
      edge: {
        width: 1,
        color: { light: "input", dark: { color: "foreground", alpha: 0.2 } },
        disabled: { light: "input", dark: { color: "foreground", alpha: 0.4 } },
      },
      checked: { face: { surface: "primary" } },
      radio: { checked: { face: { surface: "primary" } } },
    },
    // The ring a 16 / 22 ring leaves round its 6 / 8 dot.
    dot: { inset: { pointer: 5, touch: 7 } },
    switch: {
      size: { pointer: [36, 20], touch: [44, 24] },
      trackOffFace: { surface: "inset" },
      small: {
        size: { pointer: [28, 16], touch: [36, 20] },
        thumb: { pointer: 12, touch: 16 },
      },
      edge: { off: 1, on: 1, color: "border" },
      thumb: {
        size: { pointer: 16, touch: 20 },
        on: "same",
        press: { pointer: 18, touch: 22 },
        face: {
          light: "oklch(1 0 0)",
          dark: "oklch(0.92199 0.00419 271.367)",
        },
        gradient: {
          light: "linear-gradient(180deg, oklch(1 0 0) 0%, {secondary} 100%)",
          dark: "linear-gradient(180deg, {foreground} 0%, oklch(0.88185 0.00589 264.53) 100%)",
        },
        edge: {
          light: "input",
          dark: "oklch(0.8324 0.00597 264.528)",
        },
        shadow: "sm",
        checked: {
          face: {
            light: "oklch(1 0 0)",
            dark: "oklch(1 0 0)",
          },
          edge: {
            light: "oklch(0.72099 0.15728 124.776)",
            dark: "oklch(0.71963 0.15821 125.456)",
          },
          gradient: null,
        },
      },
    },
    track: {
      face: {
        light: "oklch(0.93714 0.00417 271.368)",
        dark: "oklch(0.33232 0.01134 264.409)",
      },
      shade: "inset",
      edge: { color: "border", width: 1 },
    },
    slider: {
      height: { pointer: 6, touch: 8 },
      band: { pointer: 20, touch: 32 },
      thumb: {
        size: { pointer: 14, touch: 20 },
        dragging: { pointer: 16, touch: 32 },
        face: {
          light: "oklch(1 0 0)",
          dark: "oklch(0.92199 0.00419 271.367)",
        },
        gradient: {
          light: "linear-gradient(180deg, oklch(1 0 0) 0%, {secondary} 100%)",
          dark: "linear-gradient(180deg, {foreground} 0%, oklch(0.88185 0.00589 264.53) 100%)",
        },
        edge: {
          light: "input",
          dark: "oklch(0.8324 0.00597 264.528)",
        },
        shadow: "sm",
      },
    },
    progress: {
      height: 6,
    },
    spinner: { trackOpacity: 0.25 },
    popup: { corner: "container" },
    list: {
      item: {
        highlight: { tint: "primary" },
        hover: "accent",
        edge: { color: "primary", alpha: 0.3 },
      },
    },
    tabs: {
      track: {
        face: { surface: "inset" },
        edge: { color: "border", width: 1 },
        corner: "full",
        shade: "inset",
      },
      indicator: {
        foreground: "foreground",
        shadow: ["edgeSurface", "sm"],
        light: {
          background: "card",
          border: "border",
        },
        dark: {
          background: "secondary",
          border: "oklch(0 0 0 / 0.5)",
        },
      },
    },
    toolbar: {
      track: {
        face: { surface: "inset" },
        edge: { color: "line", width: 1 },
        corner: "control",
        shade: "none",
      },
    },
    well: { edge: "border" },
  },
  meta: {
    overview:
      "NSH Gallery: graphite dark and paper light surfaces with a lime primary (`#b4e04a` in light, `#c4ec6a` in dark) on dark ink, continuous squircle corners, ease-out timing motion, and layered surface finishes.",
    elevationNote:
      "Tactile layered elevation: inner top-edge highlights (`inset`), 1px hairline borders, contact + cast drop shadows (`card`, `overlay`, `modal`, `hint`), and translucent frosted glass (`glass`).",
    dos: [
      "Preserve the lime accent (`primary` / `primary-foreground`) for primary actions, active runs, and focus highlights.",
      "Use `inset` wells inside cards and `raised` surfaces for controls sitting on cards, paired with continuous squircle corners.",
      "Apply tactile press feedback (`feedback.press.scale: 0.97` eased by `motion.state`).",
    ],
    donts: [
      "Do not flatten shadows or remove inner highlights on `card`, `raised`, `inset`, or `tabs.indicator` surfaces.",
    ],
    contrastWaivers: [
      { fg: "primary", bg: "background", source: LIME_ACCENT_INK },
      { fg: "primary", bg: "card", source: LIME_ACCENT_INK },
      { fg: "primary", bg: "popover", source: LIME_ACCENT_INK },
      {
        fg: "field.edge",
        bg: "background",
        source:
          "NSH Gallery quiet hairline: the `input` edge is the gallery's own look; the control fill does not separate from this ground, so the edge stays below 3:1",
      },
      {
        fg: "field.edge",
        bg: "card",
        source:
          "NSH Gallery quiet hairline: the `input` edge is the gallery's own look; the control fill does not separate from this ground, so the edge stays below 3:1",
      },
      {
        fg: "choice.edge",
        bg: "card",
        source:
          "NSH Gallery quiet hairline: the `input` edge is the gallery's own look; the control fill does not separate from this ground, so the edge stays below 3:1",
      },
      {
        fg: "ring",
        bg: "background",
        source:
          "NSH Gallery quiet hairline: the `input` edge and `ring` tone are the gallery's own decorative look, not a sole boundary or indicator",
      },
      {
        fg: "ring",
        bg: "card",
        source:
          "NSH Gallery quiet hairline: the `input` edge and `ring` tone are the gallery's own decorative look, not a sole boundary or indicator",
      },
      {
        fg: "ring",
        bg: "popover",
        source:
          "NSH Gallery quiet hairline: the `input` edge and `ring` tone are the gallery's own decorative look, not a sole boundary or indicator",
      },
    ],
  },
};

export const nshGallery = defineTheme(baseSpec);
export const base = nshGallery.spec;
export default nshGallery;
