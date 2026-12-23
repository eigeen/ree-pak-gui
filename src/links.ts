// Where the GUIDs in the open archive's files lead. All its scenes, prefabs, user data and messages are read for it,
// once, when a file with GUIDs is first on screen; and the GUID whose places are listed under the viewer.
import { signal, untracked } from "nsh";
import type { Archive, Links, LinkScan } from "ree-native";

import { currentGame } from "./lists";
import { typesArrived } from "./types";

type Scan = { archive: Archive; game: string; types: number; task: LinkScan; done: Promise<Links | null> };
let scan: Scan | null = null;
const found = signal<{ scan: Scan; links: Links } | null>(null);
/** How far a reading is, from 0 to 1; `null` when none is under way. */
const reading = signal<number | null>(null);
/** How often to look how far it is. */
const LOOK = 200;

export const linksProgress = () => reading();

/** What is known of `archive` by now, by the types in use. */
export function linksOf(archive: Archive): Links | null {
  const now = found();
  return now && now.scan.archive === archive && now.scan.game === currentGame() && now.scan.types === typesArrived() ? now.links : null;
}

/** The links of `archive`, read if they are not yet; `null` without the types to read by, or when another reading takes
 * the place of this one. */
export function readLinks(archive: Archive): Promise<Links | null> {
  const [game, types] = untracked(() => [currentGame(), typesArrived()] as const);
  if (game == null) return Promise.resolve(null);
  if (scan && scan.archive === archive && scan.game === game && scan.types === types) return scan.done;
  clearLinks();
  const task = archive.linkScan(game);
  const own: Scan = { archive, game, types, task, done: run() };
  scan = own;
  return own.done;

  async function run() {
    reading.set(0);
    const started = Date.now();
    const timer = setInterval(() => reading.set(task.done), LOOK);
    try {
      const links = await task.run();
      if (links && scan === own) {
        found.set({ scan: own, links });
        console.info(`links: ${Date.now() - started} ms`);
      }
      return links;
    } finally {
      clearInterval(timer);
      if (scan === own) reading.set(null);
    }
  }
}

/** Forgets what was read, of an archive that is closed or named anew. */
export function clearLinks() {
  scan?.task.cancel();
  scan = null;
  found.set(null);
  reading.set(null);
}

/** The GUID whose places are listed, and what it goes by. */
const asked = signal<{ guid: string; title: string } | null>(null);
export const askedUses = () => asked();
export const askUses = (guid: string, title?: string | null) => asked.set({ guid, title: title?.trim() || guid });
export const closeUses = () => asked.set(null);
