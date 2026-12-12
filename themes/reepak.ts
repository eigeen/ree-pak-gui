/**
 * REE Pak Tool's look, shared with Pinax and the share site: Radix Slate greys with Blue as the one accent, 6 / 10 /
 * 14 corners, Segoe UI Variable. A sparse override over shadcn's flat surfaces (`docs/theme.md`).
 *
 * `scripts/theme.ts` compiles it into `theme.json`, together with `appRoles`: the roles the app's own components
 * use that the library's palette has no key for.
 */
import { defineTheme } from "../lib/ui/schema";
import { shadcn } from "./shadcn";

/** Radix Slate and Blue (radix-ui.com/colors), the steps this theme reads. */
const slate = {
  light: {
    1: "#fcfcfd", 2: "#f9f9fb", 3: "#f0f0f3", 6: "#d9d9e0", 7: "#cdced6", 11: "#60646c", 12: "#1c2024",
    a2: "#00005506", a3: "#0000330f", a4: "#00002d17", a5: "#0009321f",
  },
  dark: {
    1: "#111113", 2: "#18191b", 3: "#212225", 6: "#363a3f", 7: "#43484e", 11: "#b0b4ba", 12: "#edeef0",
    a2: "#d8f4f609", a3: "#ddeaf814", a4: "#d3edf81d", a5: "#d9edfe25",
  },
} as const;
const blue = {
  light: { 8: "#5eb1ef", 9: "#0090ff", 11: "#0d74ce" },
  dark: { 8: "#2870bd", 9: "#0090ff", 11: "#70b8ff" },
} as const;
const red = { light: { 9: "#e5484d" }, dark: { 9: "#e5484d" } } as const;

/**
 * SwiftUI's springs at a 0.35 s perceived duration, as Pinax has them: stiffness (2π / duration)², damping
 * 4π(1 − bounce) / duration, mass 1. Bounce 0, 0.15 and 0.3.
 */
const springs = {
  smooth: { stiffness: 322, damping: 35.9 },
  snappy: { stiffness: 322, damping: 30.5 },
  bouncy: { stiffness: 322, damping: 25.1 },
} as const;

const palette = (mode: "light" | "dark") => ({
  background: slate[mode][1],
  card: slate[mode][1],
  popover: mode === "light" ? slate.light[1] : slate.dark[2],
  muted: slate[mode].a3,
  foreground: slate[mode][12],
  "muted-foreground": slate[mode][11],
  primary: blue[mode][9],
  "primary-foreground": "#ffffff",
  secondary: slate[mode].a3,
  accent: slate[mode].a3,
  border: slate[mode][6],
  line: slate[mode][6],
  input: slate[mode][7],
  ring: blue[mode][8],
  destructive: red[mode][9],
});

export const reepak = defineTheme({
  id: "reepak",
  label: "REE Pak Tool",
  extends: shadcn.spec,
  tokens: {
    font: { sans: "Segoe UI Variable Text, Segoe UI Variable, Segoe UI, Microsoft YaHei UI, system-ui" },
    radius: { control: 6, container: 10, modal: 14, curve: "continuous" },
    light: palette("light"),
    dark: palette("dark"),
  },
  motion: {
    // Pinax's steps (`docs/plan/motion.zh-CN.md`): hover and press, menus and fades, opening and resizing, large
    // entrances. Entrances decelerate, moves within the screen ease in and out.
    state: { duration: 100, easing: "ease-out" },
    fast: { duration: 150, easing: "ease-out" },
    default: { duration: 250, easing: "ease-in-out" },
    slow: { duration: 350, easing: "ease-out" },
    spring: springs.smooth,
    springs,
    presets: {
      // From the trigger, 96% to full size; back one step quicker, accelerating away.
      popoverEnter: { fromScale: 0.96, fromY: 0, timing: "fast", exit: { duration: 100, easing: "ease-in" } },
      indicatorGlide: { timing: "default", spring: "smooth" },
      reveal: { spring: "smooth" },
    },
  },
});

/** Roles of the app's own components, per appearance: `bg-sidebar`, `bg-hover`, `bg-selection`, … */
export const appRoles = {
  light: {
    sidebar: slate.light[3],
    "sidebar-selected": slate.light.a5,
    hover: slate.light.a3,
    pressed: slate.light.a4,
    field: slate.light.a3,
    // A control standing on a field: a segment's thumb, a pop-up button. Lighter than the field in both appearances.
    raised: "#ffffff",
    stripe: slate.light.a2,
    selection: blue.light[9],
    "selection-foreground": "#ffffff",
    "accent-text": blue.light[11],
  },
  dark: {
    sidebar: slate.dark[3],
    "sidebar-selected": slate.dark.a5,
    hover: slate.dark.a3,
    pressed: slate.dark.a4,
    field: slate.dark.a3,
    raised: slate.dark[7],
    stripe: slate.dark.a2,
    selection: blue.dark[9],
    "selection-foreground": "#ffffff",
    "accent-text": blue.dark[11],
  },
} as const;

export default reepak;
