import { signal, untracked } from "nsh";
import { Logs } from "ree-native";

export type Level = "error" | "warn" | "info" | "log";
type Entry = { id: number; time: string; level: Level; text: string };
const limit = 1000;
const buffer: Entry[] = [];
const revision = signal(0);
let count = 0;

export function logs() {
  const end = revision();
  const start = Math.max(0, end - limit);
  return Array.from({ length: end - start }, (_, i) => buffer[(start + i) % limit]);
}

const unseen = signal({ errors: 0, warnings: 0 });
/** The warnings and errors that came since the log was last open. */
export const unread = () => unseen();
export const markRead = () => {
  const { errors, warnings } = untracked(unseen);
  if (errors > 0 || warnings > 0) unseen.set({ errors: 0, warnings: 0 });
};

export function line(entry: Entry) {
  return `${entry.time} [${entry.level}] ${entry.text}`;
}

function describe(value: unknown): string {
  if (value instanceof Error) return [String(value), ...(value.stack ?? "").split("\n").filter((s) => s !== String(value)).slice(0, 5)].join("\n");
  if (typeof value === "object" && value !== null) {
    try { return JSON.stringify(value) ?? String(value); } catch { /* circular */ }
  }
  return String(value);
}

let recording = false;
for (const level of ["error", "warn", "info", "log"] as const) {
  const original = console[level].bind(console);
  console[level] = (...args) => {
    original(...args);
    if (recording) return;
    recording = true;
    try {
      const now = new Date();
      const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map((v) => String(v).padStart(2, "0")).join(":");
      const entry = { id: count, time, level, text: args.map(describe).join(" ") };
      buffer[count++ % limit] = entry;
      revision.set(count);
      if (level === "error") unseen.update((now) => ({ ...now, errors: now.errors + 1 }));
      else if (level === "warn") unseen.update((now) => ({ ...now, warnings: now.warnings + 1 }));
      Logs.append(line(entry));
    } catch {
      // Logging failures must never trigger another log.
    } finally {
      recording = false;
    }
  };
}
