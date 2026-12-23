// File name lists: which list names the open archive, getting it (cache first, download otherwise), and the user's
// choices. Rust owns the catalogs, the cache and the downloads; this module owns the preferences (a list per game, a
// game per install folder) and what the screen shows about the list.
import { signal, Storage } from "nsh";
import {
  FileLists,
  type FileListFetch,
  type ListCatalog,
  type ListChoice,
  type ListProgress,
  type ReadyList,
} from "ree-native";

const choiceKey = (game: string) => `lists.choice.${game}`;
const gameKey = (root: string) => `lists.game.${root}`;

const catalog = signal<ListCatalog | null>(null);
/** The game of the open archive (detected or picked), and the keys it might be when detection was not sure. */
const game = signal<string | null>(null);
const candidates = signal<string[]>([]);
/** Where the open archive came from, to remember a game picked for it. */
let openRoot: string | null = null;
/** The list a download is getting, with its progress; a newer version waiting to be applied. */
const fetching = signal<{ choice: ListChoice; task: FileListFetch; progress: ListProgress | null } | null>(null);
const fetchError = signal<string | null>(null);
const update = signal<ReadyList | null>(null);

export const currentCatalog = () => catalog();
export const currentGame = () => game();
export const gameCandidates = () => candidates();
export const listDownload = () => fetching();
export const listError = () => fetchError();
/** The list the last download was for, to retry it. */
const lastFetched = signal<ListChoice | null>(null);
export const lastChoice = () => lastFetched();
export const listUpdate = () => update();

let loading: Promise<void> | null = null;

/** Loads the cached catalogs once, then refreshes them in the background. */
export function loadLists(): Promise<void> {
  loading ??= (async () => {
    catalog.set(await FileLists.catalog(false));
    void FileLists.catalog(true).then(
      (fresh) => catalog.set(fresh),
      () => {}, // Offline: the cached catalogs stay, and each source's state says so.
    );
  })().catch((error) => {
    loading = null; // The next open tries again.
    throw error;
  });
  return loading;
}

/** The lists for `key`, ours first (Rust gives them in that order). */
export function choicesFor(key: string | null): ListChoice[] {
  return catalog()?.games.find((g) => g.key === key)?.choices ?? [];
}

/** The list to use for `key`: the one the user picked for it (a local file included), else the first. */
async function preferredChoice(key: string): Promise<ListChoice | null> {
  const saved = await Storage.getItem(choiceKey(key));
  const picked = saved ? (JSON.parse(saved) as ListChoice) : null;
  const choices = choicesFor(key);
  if (picked) return picked.source === "local" ? picked : (choices.find((c) => c.id === picked.id) ?? choices[0] ?? null);
  return choices[0] ?? null;
}

/** The folder a set of opened paths stands for: a folder itself, or the folder of a pak (of the game, for `dlc`). */
function rootOf(paths: string[]): string | null {
  const first = paths[0];
  if (first == null) return null;
  if (!/\.pak$/i.test(first)) return first;
  const folder = first.replace(/[\\/][^\\/]*$/, "");
  return /[\\/]dlc$/i.test(folder) ? folder.replace(/[\\/][^\\/]*$/, "") : folder;
}

export type ListPlan = { choice: ListChoice | null; ready: ReadyList | null };

/** Before opening `paths`: which game they are and which list names them; a cached list is ready at once. A list
 * that cannot be had leaves the archive opening without names, with the reason on the list control. */
export async function planList(paths: string[]): Promise<ListPlan> {
  try {
    return await planListOrThrow(paths);
  } catch (error) {
    fetchError.set(error instanceof Error ? error.message : String(error));
    return { choice: null, ready: null };
  }
}

async function planListOrThrow(paths: string[]): Promise<ListPlan> {
  update.set(null);
  fetchError.set(null);
  fetching()?.task.cancel();
  fetching.set(null);
  openRoot = rootOf(paths);
  await loadLists();
  const match = await FileLists.detectGame(paths);
  const remembered = match.key == null && openRoot ? await Storage.getItem(gameKey(openRoot)) : null;
  game.set(match.key ?? remembered);
  candidates.set(match.candidates);

  const key = game();
  const choice = key ? await preferredChoice(key) : null;
  if (choice == null || !choice.cached) return { choice, ready: null };
  const ready = await FileLists.fetch(choice.id).run(() => {});
  return { choice, ready };
}

/** Gets `choice` (downloading it when not cached) and hands it to `apply`; a newer request replaces this one. */
export async function getList(choice: ListChoice, apply: (list: ReadyList) => Promise<void>) {
  fetching()?.task.cancel();
  fetchError.set(null);
  const task = FileLists.fetch(choice.id);
  lastFetched.set(choice);
  fetching.set({ choice, task, progress: null });
  try {
    const ready = await task.run((progress) => {
      if (fetching()?.task === task) fetching.set({ choice, task, progress });
    });
    if (ready && fetching()?.task === task) await apply(ready);
  } catch (error) {
    if (fetching()?.task === task) fetchError.set(error instanceof Error ? error.message : String(error));
  } finally {
    if (fetching()?.task === task) fetching.set(null);
  }
}

export const cancelListDownload = () => {
  fetching()?.task.cancel();
  fetching.set(null);
};

/** Looks for a newer version of the list in use, in the background; it waits in `listUpdate` until applied. */
export async function checkListUpdate(choice: ListChoice) {
  if (choice.source === "local") return;
  try {
    const ready = await FileLists.checkUpdate(choice.id).run(() => {});
    if (ready) update.set(ready);
  } catch {
    // Offline or the host failed: the list in use stays, and the next open checks again.
  }
}

export const takeListUpdate = () => {
  const ready = update();
  update.set(null);
  return ready;
};

/** The user picked a list for the current game: remembered for that game. */
export async function rememberChoice(choice: ListChoice) {
  const key = game();
  if (key) await Storage.setItem(choiceKey(key), JSON.stringify(choice));
}

/** The user said which game the open archive is: remembered for its folder; returns the list to use for it. */
export async function pickGame(key: string): Promise<ListChoice | null> {
  game.set(key);
  candidates.set([]);
  if (openRoot) await Storage.setItem(gameKey(openRoot), key);
  return preferredChoice(key);
}

export const pickLocalList = () => FileLists.pickLocal();

export function clearListState() {
  cancelListDownload();
  update.set(null);
  fetchError.set(null);
  game.set(null);
  candidates.set([]);
  openRoot = null;
}

/** Removes the downloaded lists and types but the list in use (`keep`) and the open game's types; resolves to the bytes freed. The catalog follows, so
 * the lists removed show as not downloaded. */
export async function clearListCache(keep: string | null): Promise<number> {
  const freed = await FileLists.clearCache(keep == null ? [] : [keep], game());
  catalog.set(await FileLists.catalog(false));
  return freed;
}
