// The sizes components and pages lay themselves out with: the page's density, the theme's sizes
// for a list of controls, a text box's least height at the user's text size, and the width below
// which the layout narrows.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import { computed, fontScale, windowSize } from "nsh";

import { font, metrics, terminal, TERMINAL_COLUMN, TERMINAL_ROW } from "./theme";

/**
 * The page's density: compact with a pointer (desktops), roomier on a touch
 * screen. Section titles, surfaces, rows and their padding take these, so
 * every section a component or page draws spaces alike. The sizes of the text
 * are the theme's typography roles (`title`, `detail`, `body`), `row` the
 * tallest of its three heights, the rest its `dimension.size.density`; read
 * from the theme in use, so a theme switch redraws what reads them.
 */
export const density = {
  get title() {
    return font.size("title");
  },
  get note() {
    return font.size("detail");
  },
  get body() {
    return font.size("body");
  },
  get row() {
    return metrics.height.lg;
  },
  get pad() {
    return metrics.density.pad;
  },
  get gap() {
    return metrics.density.gap;
  },
};

/** One tier's sizes of a list of controls (see `controlSize` for what each is). */
interface ControlSizeSet {
  row: number;
  padding: number;
  gap: number;
  label: number;
  detail: number;
  control: number;
  check: number;
  tabs: number;
  line: number;
  clear: number;
}

/** The terminal's sizes, which stay in code: they are the character grid's, not a theme's. */
const terminalSizes: ControlSizeSet = {
  row: TERMINAL_ROW,
  padding: 0,
  gap: TERMINAL_COLUMN,
  label: 14,
  detail: 12,
  control: 3 * TERMINAL_COLUMN,
  check: 12,
  tabs: TERMINAL_ROW,
  line: TERMINAL_ROW,
  clear: 2 * TERMINAL_COLUMN,
};

/**
 * The sizes of a list of controls (a settings list, a filter, a plan
 * picker). Rows and value lines are the tallest of the theme's three heights,
 * tab strips the middle (matching buttons and fields); a checkbox's or radio's
 * side and a clear button are the middle icon, a check mark the smallest. The
 * terminal's rows are one Cell row each, an indicator's box three Cells wide
 * for its glyph (`[x]`).
 * `row` is a pressable row's least height, `line` a row of values', `tabs`
 * a tab strip's, `control` a checkbox's or radio's side, `check` its mark's,
 * `clear` a clear button's side; `padding` and `gap` are
 * the theme's control spacing.
 * `label` and `detail` are the theme's type roles of those names. Read from the
 * theme in use (the terminal's are the grid's), so a theme switch redraws
 * what reads them.
 */
export const controlSize = {
  get row() {
    return terminal ? terminalSizes.row : metrics.height.lg;
  },
  get padding() {
    return terminal ? terminalSizes.padding : metrics.control.padding;
  },
  get gap() {
    return terminal ? terminalSizes.gap : metrics.control.gap;
  },
  get label() {
    return terminal ? terminalSizes.label : font.size("label");
  },
  get detail() {
    return terminal ? terminalSizes.detail : font.size("detail");
  },
  get control() {
    return terminal ? terminalSizes.control : metrics.icon.md;
  },
  get check() {
    return terminal ? terminalSizes.check : metrics.icon.sm;
  },
  get tabs() {
    return terminal ? terminalSizes.tabs : metrics.height.md;
  },
  get line() {
    return terminal ? terminalSizes.line : metrics.height.lg;
  },
  get clear() {
    return terminal ? terminalSizes.clear : metrics.icon.md;
  },
};

/**
 * The most a fixed bar's text grows: 1.35. Apple's tab bar does not follow the system text size at
 * all, and Android's 2.0 and WinUI's 2.25 are not followed whole by their own bars either; 1.35 is
 * the one step every bar's text takes.
 */
export const BAR_TEXT_CAP = 1.35;

/** The most a capsule under 12 points grows: 1.2, a badge's label. */
export const CAPSULE_TEXT_CAP = 1.2;

/**
 * How far the user's text size grows a box, up to `cap`: `fontScale()` under a bar's `1.35` unless a
 * smaller capsule asks for less. A `Text` in a box that cannot grow carries the same number as its
 * `maxFontSizeMultiplier`, and the box takes the same step, so the two never part.
 */
export function textScaleCap(cap = BAR_TEXT_CAP): number {
  return Math.min(fontScale(), cap);
}

/**
 * A capsule's height at the user's text size: its rest height grown by the step its label is capped
 * at. At rest it is the rest height, so a user who left the system text size alone sees no change,
 * and past the cap neither the label nor the capsule grows: the two keep their proportion, so a
 * badge, a key or a chip never cuts its word.
 */
export function capsuleHeight(rest: number, cap = BAR_TEXT_CAP): number {
  return Math.max(rest, Math.round(rest * textScaleCap(cap)));
}

/** The widest window that takes the phone's layout (a phone, or a narrow
 * desktop window), in points. */
const NARROW = 600;

/**
 * Whether the window is narrow, as a `computed`: one value and one subscription to the window for
 * every reader, instead of one read of `windowSize` per reader.
 *
 * Made here, at import, rather than on first read: a `computed` made inside a component belongs to
 * it and is disposed with it, and the first reader is always a component, so one made on first read
 * would go dead when that component unmounted and leave every later reader on the width it stopped
 * at.
 */
const narrow = computed(() => !terminal && windowSize().width < NARROW);

/**
 * Whether the window is narrow enough for the phone's layout, on every
 * tier: a row's wide control (a combobox) goes under its label. Never in a
 * terminal, which wraps its rows instead. Reactive: it follows the window's
 * size.
 */
export const narrowWindow = () => narrow();
