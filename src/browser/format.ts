import { t } from "nsh/i18n";
import type { Archive, FileDetails } from "ree-native";

const units = ["B", "KB", "MB", "GB", "TB"];

/** `1536` → `1.5 KB`. */
export function formatSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0 ? `${value} B` : `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

/** `353876` → `353,876` in the user's locale. */
export function formatCount(count: number): string {
  return new Intl.NumberFormat().format(count);
}

/** Milliseconds since 1970 → `2026-12-12 14:05`, in local time. */
export function formatTime(ms: number): string {
  const date = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** Picks between `*.one` and `*.other` keys; each locale words its own `one` (the runtime has no `Intl.PluralRules`). */
export function isSingular(count: number): boolean {
  return count === 1;
}

/** `1 item`, `1,204 items`. */
export function itemCount(count: number): string {
  return isSingular(count) ? t("browser.items.one") : t("browser.items.other", { count: formatCount(count) });
}

/** The folder the first pak sits in (`Dragons Dogma 2`): what the archive is called. */
export function archiveTitle(archive: Archive): string {
  const parts = (archive.paks[0] ?? "").split(/[\\/]/);
  return parts.at(-2) ?? parts.at(-1) ?? "";
}

/** Why a file's content cannot be read, `null` when it can: an encrypted entry, or a compression unknown to the app. */
export function unreadableReason(details: FileDetails): string | null {
  if (details.encryption !== "none") return t("preview.encrypted");
  return details.compression === "unknown" ? t("preview.unsupported") : null;
}
