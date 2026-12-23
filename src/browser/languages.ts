// The languages of messages, and the one they are read in.
import { locale, signal } from "nsh";

/** The languages by the engine's numbers, in their own words. */
const LANGUAGES = [
  "日本語", "English", "Français", "Italiano", "Deutsch", "Español", "Русский", "Polski", "Nederlands", "Português", "Português (Brasil)",
  "한국어", "繁體中文", "简体中文", "Suomi", "Svenska", "Dansk", "Norsk", "Čeština", "Magyar", "Slovenčina", "العربية", "Türkçe", "Български",
  "Ελληνικά", "Română", "ไทย", "Українська", "Tiếng Việt", "Bahasa Indonesia", "Fiction", "हिन्दी", "Español (Latinoamérica)",
];
const ENGLISH = 1;
const CHINESE = 13;
/** The language picked last, by the engine's number; until then the app's own. */
const picked = signal<number | null>(null);

export const languageName = (number: number) => LANGUAGES[number] ?? String(number);
export const pickLanguage = (number: number) => picked.set(number);
/** The languages to read in, the first that a file has. */
export const wantedLanguages = () => [picked() ?? (locale().startsWith("zh") ? CHINESE : ENGLISH), ENGLISH];
