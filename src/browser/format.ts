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

/** Picks between `*.one` and `*.other` keys; each locale words its own `one` (the runtime has no `Intl.PluralRules`). */
export function isSingular(count: number): boolean {
  return count === 1;
}
