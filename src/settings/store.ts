// The app's settings: one JSON value in the app's storage, applied as it is loaded and each time it changes.
import { setColorScheme, signal, Storage } from "nsh";
import { setLocale } from "nsh/i18n";

export type Appearance = "system" | "light" | "dark";
/** `system` follows the user's language; the others are the app's `locales/`. */
export type Language = "system" | "zh" | "en";

export interface Settings {
  appearance: Appearance;
  language: Language;
}

const KEY = "settings";
const DEFAULTS: Settings = { appearance: "system", language: "system" };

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
  Storage.setItem(KEY, JSON.stringify(current())).catch((error) => console.error("settings: not saved", error));
}

function apply(next: Settings) {
  setColorScheme(next.appearance);
  setLocale(next.language === "system" ? null : next.language);
}
