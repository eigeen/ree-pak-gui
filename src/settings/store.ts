// The app's settings: one JSON value in the app's storage, applied as it is loaded and each time it changes.
import { setColorScheme, signal, Storage } from "nsh";
import { setLocale } from "nsh/i18n";
import { Zoom } from "ree-native";

import { DEFAULT_FONTS, DEFAULT_SIZES, type FontChoice, type FontSizes } from "./fonts";

export type Appearance = "system" | "light" | "dark";
/** `system` follows the user's language; the others are the app's `locales/`. */
export type Language = "system" | "zh" | "en";

export type OtherPartsChoice = "ask" | "with" | "without";
export type ThumbnailSize = "small" | "medium" | "large";

export interface Settings {
  appearance: Appearance;
  language: Language;
  fonts: FontChoice;
  fontSizes: FontSizes;
  /** The size of everything, in percent. */
  zoom: number;
  /** The widths of the sidebar and the listing, in points; the viewer takes the rest. */
  sidebarWidth: number;
  listWidth: number;
  /** The sidebar is shown, and so is what a file is beside its contents. */
  sidebarOpen: boolean;
  infoOpen: boolean;
  /** The height of the list of a GUID's places. */
  usesHeight: number;
  thumbnails: ThumbnailSize;
  /** Archive paths of folders, by the game folder's name. */
  bookmarks: Record<string, string[]>;
  /** What an export does about the files' other parts, plain or `streaming`, outside the selection. */
  otherParts: OtherPartsChoice;
  /** The sidebar lists the game's categories under their title. */
  categoriesOpen: boolean;
  /** The version the user does not want to be asked about again at startup. */
  skippedUpdate: string | null;
}

const KEY = "settings";
const DEFAULTS: Settings = {
  appearance: "system",
  language: "system",
  fonts: DEFAULT_FONTS,
  fontSizes: DEFAULT_SIZES,
  zoom: 100,
  sidebarWidth: 248,
  listWidth: 440,
  sidebarOpen: true,
  infoOpen: false,
  usesHeight: 220,
  thumbnails: "medium",
  bookmarks: {},
  otherParts: "ask",
  categoriesOpen: false,
  skippedUpdate: null,
};

const current = signal<Settings>(DEFAULTS);
export const settings = () => current();

/** Reads the saved settings and applies them; what was never saved keeps its default. */
export async function loadSettings() {
  const saved = await Storage.getItem(KEY);
  current.set({ ...DEFAULTS, ...(saved ? (JSON.parse(saved) as Partial<Settings>) : {}) });
  apply(current());
}

export function updateSettings(patch: Partial<Settings>) {
  current.set({ ...current(), ...patch });
  apply(current());
  save();
}

/** At the largest the smallest window still fits a full HD screen. */
export const ZOOMS = [75, 90, 100, 110, 125, 150, 175];
/** Zooms a step in or out, or back to the size as made. */
export function zoomBy(step: 1 | -1 | 0) {
  const at = ZOOMS.indexOf(current().zoom) + step;
  updateSettings({ zoom: step === 0 ? 100 : ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, at))] });
}

/** A pane dragged to a new size: saved once the drag rests, not at every step of it. */
export function resizePane(patch: Partial<Pick<Settings, "sidebarWidth" | "listWidth" | "usesHeight">>) {
  current.set({ ...current(), ...patch });
  clearTimeout(resting);
  resting = setTimeout(save, 300);
}
let resting: ReturnType<typeof setTimeout> | undefined;

function save() {
  Storage.setItem(KEY, JSON.stringify(current())).catch((error) => console.error("settings: not saved", error));
}

function apply(next: Settings) {
  setColorScheme(next.appearance);
  Zoom.set(next.zoom);
  setLocale(next.language === "system" ? null : next.language);
}
