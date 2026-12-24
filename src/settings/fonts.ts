// The fonts of the app's places: each a list, the most preferred first, a character one lacks coming from the next that
// has it, and after the user's own the app's.
import theme from "@/theme.json";

/** `ui`: the app's own. `table`: the cells of tables. `code`: objects as text, paths, numbers in columns. */
export type FontPlace = "ui" | "table" | "code";
export type FontChoice = Record<FontPlace, string[]>;
export const DEFAULT_FONTS: FontChoice = { ui: [], table: [], code: [] };
/** The size of each place's text, in points; `ui` that of its rows, the rest of its text keeping its share. */
export type FontSizes = Record<FontPlace, number>;
export const DEFAULT_SIZES: FontSizes = { ui: 13, table: 12, code: 13 };
/** The app's rows have room for text up to 16. */
export const SIZE_RANGE: Record<FontPlace, [number, number]> = { ui: [11, 16], table: [9, 24], code: [9, 24] };

const { "font-sans": SANS, "font-mono": MONO } = theme.cssVars.theme;
const stack = (families: string[], rest: string) => [...families.map((family) => `"${family.replace(/["\\]/g, "\\$&")}"`), rest].join(", ");

/** The fonts of a place as a style names them. */
export const fontOf = (place: FontPlace, { ui, table, code }: FontChoice) =>
  place === "code" ? stack(code, MONO) : stack(place === "table" ? [...table, ...ui] : ui, SANS);
/** Text in `family`, or in the app's font while it is not installed. */
export const inFamily = (family: string) => stack([family], SANS);
