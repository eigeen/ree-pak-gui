/**
 * REE Pak Tool's look: three fixed neutral layers with one pale indigo accent. A translucent frame (the top bar and
 * the sidebar) shows the system's material; the content lies on it as a sheet of paper; what floats is lighter still.
 * Text, lines and washes are the ink at an opacity, so they read alike on every layer. The accent marks what is
 * selected, the primary action and links, nothing else. A sparse override over shadcn's flat surfaces.
 *
 * `scripts/theme.ts` compiles it into `theme.json`, together with `appRoles`: the roles the app's own components
 * use that the library's palette has no key for.
 */
import { defineTheme } from "../lib/ui/schema";
import { shadcn } from "./shadcn";

type Mode = "light" | "dark";

/** The sizes of text, as tokens: the user's choice scales them (`AppFonts`). */
export const textSizes = { "text-note": "11px", "text-small": "12px", "text-body": "13px", "text-item": "14px", "text-title": "15px" };

const INK = { light: "#1c1c1e", dark: "#ececee" } as const;
const PAPER = { light: "#fbfbfc", dark: "#232325" } as const;
const OVERLAY = { light: "#ffffff", dark: "#2c2c2f" } as const;
const ACCENT = { light: "#5466e0", dark: "#a5b4fc" } as const;

/** `color` at `opacity`, as an eight-digit hex. */
const at = (color: string, opacity: number) =>
  `${color}${Math.round(opacity * 255).toString(16).padStart(2, "0")}`;
const ink = (mode: Mode, light: number, dark: number) => at(INK[mode], mode === "light" ? light : dark);

const palette = (mode: Mode) => ({
  background: PAPER[mode],
  card: PAPER[mode],
  popover: OVERLAY[mode],
  muted: ink(mode, 0.045, 0.06),
  foreground: INK[mode],
  "muted-foreground": ink(mode, 0.78, 0.74),
  primary: ACCENT[mode],
  "primary-foreground": mode === "light" ? "#ffffff" : "#14172e",
  secondary: ink(mode, 0.045, 0.06),
  accent: ink(mode, 0.05, 0.07),
  border: ink(mode, 0.1, 0.09),
  line: ink(mode, 0.1, 0.09),
  input: ink(mode, 0.22, 0.2),
  ring: ACCENT[mode],
  warning: mode === "light" ? "#9a6200" : "#f5b54a",
  destructive: mode === "light" ? "#c42b1c" : "#ff8a80",
});

/** What floats: a contact shadow, a wide ambient one and, on dark, a light line just inside the edge that sets it off
 * from what it covers. */
const elevation = {
  light: {
    sm: "0 1px 2px #0000001f",
    md: "0 1px 4px #00000024",
    lg: "0 1px 3px #00000033, 0 6px 24px #00000024",
    xl: "0 1px 3px #00000033, 0 12px 40px #0000002e",
  },
  dark: {
    sm: "0 1px 2px #00000040",
    md: "0 1px 4px #00000038",
    lg: "inset 0 0 0 1px #ffffff1a, 0 1px 4px #00000038, 0 6px 24px #0000003d",
    xl: "inset 0 0 0 1px #ffffff24, 0 1px 4px #00000038, 0 12px 40px #00000066",
  },
} as const;

export const reepak = defineTheme({
  id: "reepak",
  label: "REE Pak Tool",
  extends: shadcn.spec,
  tokens: {
    font: { sans: "Segoe UI Variable Text, Segoe UI Variable, Segoe UI, Microsoft YaHei UI, system-ui" },
    // What floats is 12; a row in it is 12 less the 4 around it.
    radius: { control: 8, container: 12, modal: 12, curve: "continuous" },
    light: palette("light"),
    dark: palette("dark"),
  },
  metrics: { typography: { label: { fontWeight: 400 } } },
  elevation,
  surfaces: { overlay: { background: "popover", border: "transparent" }, modal: { background: "popover", border: "transparent" } },
  motion: {
    // Hover, press and selection answer at once. What turns or fades in place takes `fast`; what enters or moves takes
    // `default`, almost there at once and settling softly.
    state: { duration: 0, easing: "ease-out" },
    fast: { duration: 120, easing: "ease-out" },
    default: { duration: 180, easing: "out-quint" },
    slow: { duration: 180, easing: "out-quint" },
    presets: {
      // Menus fade in place: one is read the moment it opens.
      popoverEnter: { fromScale: 1, fromY: 0, timing: "fast", exit: { duration: 120, easing: "linear" } },
      dialogEnter: { fromScale: 1, fromY: 0, timing: "default" },
      indicatorGlide: { timing: "default" },
    },
  },
  controls: {
    button: { corner: { sm: 4 } },
    popup: { corner: "container" },
    progress: { height: 4 },
  },
});

/** Roles of the app's own components, per appearance: `bg-frame`, `bg-hover`, `bg-selected`, … */
const roles = (mode: Mode) => ({
  /** The window around the paper, over the system's material. */
  frame: mode === "light" ? "#ececee8c" : "#1b1b1d99",
  overlay: OVERLAY[mode],
  /** Details beside the text they belong to: column titles, sizes, counts. */
  subtle: ink(mode, 0.63, 0.64),
  hover: ink(mode, 0.05, 0.07),
  pressed: ink(mode, 0.09, 0.12),
  field: ink(mode, 0.05, 0.07),
  /** A segment's thumb on its field. */
  raised: mode === "light" ? "#ffffff" : "#ffffff24",
  /** Where the sidebar is: the paper, lifted a little toward the ink. */
  place: mode === "light" ? "#ffffff" : "#ffffff1c",
  selected: at(ACCENT[mode], mode === "light" ? 0.14 : 0.2),
  "accent-text": mode === "light" ? "#4556cf" : "#b9c4fd",
  /** What stands out in the text of objects beside its syntax. */
  "code-name": mode === "light" ? "#0b5c9e" : "#9cc7ee",
  "code-type": mode === "light" ? "#0f766e" : "#5eead4",
  "code-enum": mode === "light" ? "#a3407f" : "#f0a6d2",
  "code-guid": mode === "light" ? "#8a5a00" : "#e5c07b",
});

export const appRoles = { light: roles("light"), dark: roles("dark") } as const;

export default reepak;
