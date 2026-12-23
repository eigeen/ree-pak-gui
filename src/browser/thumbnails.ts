// Thumbnails of textures and models, made a few at a time for the tiles in view and kept for a while: a tile scrolled out of
// view before its turn is never decoded, and one scrolled back shows at once.
import type { Archive, Texture } from "ree-native";

/** The side, in pixels, thumbnails decode within: their mips at or under it are small and quick to read. */
export const THUMBNAIL_PIXELS = 256;
/** Decodes running at once. */
const PARALLEL = 4;
/** Thumbnails kept, at most 256 KB each. */
const KEPT = 400;

type Waiter = { node: number; done: (texture: Texture | null) => void };

/** Per archive: node IDs of another tree mean nothing here. */
const all = new WeakMap<Archive, { cache: Map<number, Texture | null>; queue: Waiter[] }>();
let running = 0;
let pumpArchive: Archive | null = null;

const state = (archive: Archive) => {
  let s = all.get(archive);
  if (!s) all.set(archive, (s = { cache: new Map(), queue: [] }));
  return s;
};

/** A thumbnail decoded before (`null` for one that failed), `undefined` when there is none yet. */
export function cachedThumbnail(archive: Archive, node: number): Texture | null | undefined {
  return all.get(archive)?.cache.get(node);
}

/** Decodes texture `node`'s thumbnail when its turn comes, calling `done` with it (`null` when it fails). Returns what
 * takes the request back while it waits, for a tile leaving the view. */
export function requestThumbnail(archive: Archive, node: number, done: (texture: Texture | null) => void): () => void {
  const s = state(archive);
  const known = s.cache.get(node);
  if (known !== undefined) {
    done(known);
    return () => {};
  }
  const waiter: Waiter = { node, done };
  s.queue.push(waiter);
  pumpArchive = archive;
  pump();
  return () => {
    const at = s.queue.indexOf(waiter);
    if (at >= 0) s.queue.splice(at, 1);
  };
}

function pump() {
  const archive = pumpArchive;
  if (archive == null) return;
  const s = state(archive);
  while (running < PARALLEL && s.queue.length > 0) {
    // The tiles that came into view last are the ones the user looks at.
    const { node, done } = s.queue.pop()!;
    running++;
    archive
      .thumbnail(node, THUMBNAIL_PIXELS)
      .then(
        (texture) => keep(s.cache, node, texture),
        () => keep(s.cache, node, null),
      )
      .then((texture) => {
        running--;
        done(texture);
        pump();
      });
  }
}

function keep(cache: Map<number, Texture | null>, node: number, texture: Texture | null) {
  cache.set(node, texture);
  if (cache.size > KEPT) cache.delete(cache.keys().next().value!);
  return texture;
}
