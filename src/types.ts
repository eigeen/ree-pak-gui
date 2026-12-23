// The types of a game's objects, by which scenes, prefabs and user data are read: downloaded from REasy when the user
// asks, and looked at for a newer version once a run.
import { signal } from "nsh";
import { FileLists, type ListProgress, type TypesFetch } from "ree-native";

/** Whose types they are. */
export const TYPES_SOURCE = "REasy";

const fetching = signal<{ game: string; task: TypesFetch; progress: ListProgress | null } | null>(null);
const failed = signal<{ game: string; error: string } | null>(null);
/** Moves when types arrive: the file on screen is read again by them. */
const arrived = signal(0);
const checked = new Set<string>();

/** Where the types of `game` come from, `null` when there are none. */
export const typesUrl = (game: string | null) => (game == null ? null : FileLists.typesUrl(game));
export const typesArrived = () => arrived();
export const typesDownload = (game: string) => (fetching()?.game === game ? fetching() : null);
export const typesError = (game: string) => (failed()?.game === game ? failed()!.error : null);

export async function getTypes(game: string) {
  fetching()?.task.cancel();
  failed.set(null);
  const task = FileLists.fetchTypes(game);
  const current = () => fetching()?.task === task;
  fetching.set({ game, task, progress: null });
  try {
    await task.run((progress) => {
      if (current()) fetching.set({ game, task, progress });
    });
    checked.add(game);
    if (current()) arrived.set(arrived() + 1);
  } catch (error) {
    if (current()) failed.set({ game, error: error instanceof Error ? error.message : String(error) });
  } finally {
    if (current()) fetching.set(null);
  }
}

export function cancelTypes() {
  fetching()?.task.cancel();
  fetching.set(null);
}

/** Gets a newer version of the types in use. */
export async function checkTypes(game: string) {
  if (checked.has(game)) return;
  checked.add(game);
  try {
    if (await FileLists.fetchTypes(game).run(() => {})) arrived.set(arrived() + 1);
  } catch {
    // Offline or the host failed: those that are there stay, and the next run checks again.
  }
}
