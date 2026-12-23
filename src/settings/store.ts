// The app's settings: one JSON value in the app's storage, applied as it is loaded and each time it changes.
import { setColorScheme, signal, Storage } from "nsh";
import { setLocale } from "nsh/i18n";

export type Appearance = "system" | "light" | "dark";
/** `system` follows the user's language; the others are the app's `locales/`. */
export type Language = "system" | "zh" | "en";

export type OtherPartsChoice = "ask" | "with" | "without";
export type ThumbnailSize = "small" | "medium" | "large";

export interface Settings {
  appearance: Appearance;
  language: Language;
  /** The widths of the panes beside the listing, in points. */
  sidebarWidth: number;
  inspectorWidth: number;
  thumbnails: ThumbnailSize;
  /** Archive paths of folders, by the game folder's name. */
  bookmarks: Record<string, string[]>;
  /** What an export does about the files' other parts, plain or `streaming`, outside the selection. */
  otherParts: OtherPartsChoice;
  /** The sidebar lists the game's categories under their title. */
  categoriesOpen: boolean;
}

const KEY = "settings";
const DEFAULTS: Settings = {
  appearance: "system",
  language: "system",
  sidebarWidth: 248,
  inspectorWidth: 400,
  thumbnails: "medium",
  bookmarks: {},
  otherParts: "ask",
  categoriesOpen: false,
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

/** A pane dragged to a new width: saved once the drag rests, not at every step of it. */
export function resizePane(patch: Partial<Pick<Settings, "sidebarWidth" | "inspectorWidth">>) {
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
  setLocale(next.language === "system" ? null : next.language);
}
