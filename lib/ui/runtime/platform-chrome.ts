/**
 * The traffic lights' hues and their ink: macOS's own, the same under every theme — they say which
 * system the window is on, not which theme the app wears. A platform constant, not a theme role:
 * the theme's roles are few and by layer (`docs/theme.md`), never named after a component.
 */
import { alpha } from "./colors";

export const windowChrome = {
  /** Close. */
  close: "#FF5F57", // color: macOS's fixed traffic-light hue
  /** Minimise. */
  minimize: "#FEBC2E", // color: macOS's fixed traffic-light hue
  /** Zoom. */
  zoom: "#28C840", // color: macOS's fixed traffic-light hue
  /** The glyph drawn on a disc. */
  ink: alpha("#000000", 0.5), // color: the traffic lights' ink, the same under every theme
  /** The hairline round a disc. */
  edge: alpha("#000000", 0.12), // color: the traffic lights' ink, the same under every theme
} as const;
