// The search of everything the open archive's files hold: texts, objects, and what their fields are called. What was
// looked for and found stays while the archive is open.
import { signal, untracked } from "nsh";
import type { Archive, SearchEnd, TextScope, TextSearch } from "ree-native";

/** A search, how much of it is in so far, and how it ended. */
export type Results = { task: TextSearch; words: string; length: number; done: number; end: SearchEnd | null };

const words = signal("");
const scope = signal<TextScope>("all");
/** The one on screen: the last, once it has found something or ended. */
const results = signal<Results | null>(null);
let last: { archive: Archive; key: string; task: TextSearch } | null = null;
/** How often to look what more there is. */
const LOOK = 100;

export const searchWords = () => words();
export const setSearchWords = (next: string) => words.set(next);
export const searchScope = () => scope();
export const setSearchScope = (next: TextScope) => scope.set(next);
export const searchResults = () => results();

/** Looks for `text` in `archive`, unless that was the last looked for; `types` tells which types there are. */
export async function searchText(archive: Archive, text: string, within: TextScope, languages: number[], game: string | null, types: number) {
  const key = JSON.stringify([text, within, languages, game, types]);
  if (last?.archive === archive && last.key === key) return;
  last?.task.cancel();
  last = null;
  if (!text) return results.set(null);
  const task = archive.textSearch(text, within, languages, game);
  last = { archive, key, task };
  const isLast = () => last?.task === task;
  const look = (end: SearchEnd | null) => {
    const { length } = task;
    // What was there stays until there is something to show in its place.
    if (isLast() && (length || end || untracked(results)?.task === task)) results.set({ task, words: text, length, done: task.done, end });
  };
  const timer = setInterval(() => look(null), LOOK);
  const started = Date.now();
  try {
    const end = await task.run();
    look(end);
    if (end !== "cancelled") console.info(`text search: ${task.count} in ${Date.now() - started} ms`);
  } finally {
    clearInterval(timer);
  }
}

/** Forgets what was found, of an archive that is closed or named anew. */
export function clearTextSearch() {
  last?.task.cancel();
  last = null;
  results.set(null);
}
