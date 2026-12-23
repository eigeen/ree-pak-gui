// The files open in the viewer, a tab each. One tab at most is temporary: it shows what is looked over in the listing,
// each file in place of the last, until something is done with it. A tab is known by its file's path, and how its file was
// left (its view, its scroll, its folds, its search) is remembered by it, also after the tab closes.
import { batch, signal } from "nsh";
import type { EditorFoldRange } from "nsh/base";
import type { Archive, LinkTarget } from "ree-native";

export interface Tab {
  readonly path: string;
  readonly node: number;
  /** Stays until it is closed. */
  readonly kept: boolean;
}

export type FileMode = "content" | "references" | "hex";

/** How a file was left. */
export interface Memory {
  mode: FileMode;
  query: string;
  /** Where each of its views is scrolled to, in points. */
  offsets: Partial<Record<FileMode, number>>;
  /** Of a text `length` long, the first line in view and what is folded. */
  text: { length: number; line: number; folds: EditorFoldRange[] | null } | null;
  /** The place in it to show next, once it is on screen. */
  landing: LinkTarget | null;
}

const tabs = signal<readonly Tab[]>([]);
const active = signal<string | null>(null);
const full = signal(false);
/** Closed tabs, the last closed at the end. */
let closed: { path: string; at: number }[] = [];
/** Paths of files opened, the last first. */
let recent: string[] = [];
const memories = new Map<string, Memory>();
/** Files listed as recent, tabs that can be opened again, and files remembered. */
const RECENT = 30;
const CLOSED = 50;
const REMEMBERED = 500;

export const allTabs = () => tabs();
export const activeTab = () => tabs().find((tab) => tab.path === active()) ?? null;
export const recentFiles = () => recent;
/** The viewer takes the whole window. */
export const isFull = () => full();
export const setFull = (next: boolean) => full.set(next && active() != null);

export function memoryOf(path: string): Memory {
  const memory = memories.get(path) ?? { mode: "content", query: "", offsets: {}, text: null, landing: null };
  // Put last again: the first is what has not been looked at the longest.
  memories.delete(path);
  memories.set(path, memory);
  if (memories.size > REMEMBERED) memories.delete(memories.keys().next().value!);
  return memory;
}

/** Shows a file: in its tab when it has one, else `kept` in a tab of its own, or in the temporary one. */
export function showFile(file: { node: number; path: string }, kept: boolean) {
  addTab(file, kept);
  active.set(file.path);
}

/** Opens a file's tab without going to it. */
export function addTab({ node, path }: { node: number; path: string }, kept: boolean) {
  const now = tabs();
  const own = now.findIndex((tab) => tab.path === path);
  const temporary = kept ? -1 : now.findIndex((tab) => !tab.kept);
  if (own >= 0) {
    if (kept) keepTab(path);
  } else if (temporary >= 0) tabs.set(now.with(temporary, { node, path, kept }));
  else tabs.set(now.toSpliced(now.findIndex((tab) => tab.path === active()) + 1 || now.length, 0, { node, path, kept }));
}

export function noteRecent(path: string) {
  recent = [path, ...recent.filter((other) => other !== path)].slice(0, RECENT);
}

export function keepTab(path: string) {
  if (tabs().some((tab) => tab.path === path && !tab.kept)) tabs.update((all) => all.map((tab) => (tab.path === path ? { ...tab, kept: true } : tab)));
}

/** Something was done with the file on screen. */
export const keepActive = () => {
  const path = active();
  if (path != null) keepTab(path);
};

/** Closes a tab; the one after it, else the one before, takes its place on screen. */
export function closeTab(path: string) {
  const now = tabs();
  const at = now.findIndex((tab) => tab.path === path);
  if (at < 0) return;
  closed = [...closed, { path, at }].slice(-CLOSED);
  const left = now.toSpliced(at, 1);
  batch(() => {
    tabs.set(left);
    if (active() === path) active.set((left[at] ?? left[at - 1])?.path ?? null);
    if (!left.length) full.set(false);
  });
}

export function closeOtherTabs(path: string) {
  const now = tabs();
  closed = [...closed, ...now.flatMap((tab, at) => (tab.path === path ? [] : [{ path: tab.path, at }]))].slice(-CLOSED);
  batch(() => {
    tabs.set(now.filter((tab) => tab.path === path));
    active.set(path);
  });
}

/** Opens the tab closed last where it was, passing over files the archive no longer has. */
export function reopenTab(archive: Archive) {
  for (let last = closed.pop(); last; last = closed.pop()) {
    const { path, at } = last;
    const node = archive.resolve(path);
    if (node == null || tabs().some((tab) => tab.path === path)) continue;
    batch(() => {
      tabs.update((all) => all.toSpliced(at, 0, { node, path, kept: true }));
      active.set(path);
    });
    return;
  }
}

/** The tabs as they are, to put back after looking at other files. */
export function snapshotTabs() {
  const [all, shown] = [tabs(), active()];
  return () => batch(() => {
    tabs.set(all);
    active.set(shown);
  });
}

export function clearTabs() {
  closed = [];
  recent = [];
  memories.clear();
  batch(() => {
    tabs.set([]);
    active.set(null);
    full.set(false);
  });
}

/** Keeps the tabs over a change of names or paks: the same files, wherever they are now. */
export function carryTabs(from: Archive, to: Archive) {
  let shown = active();
  const carried = tabs().flatMap((tab): Tab[] => {
    const details = from.details(tab.node);
    const node = details && "hash" in details ? to.nodeOfHash(details.hash) : null;
    if (node == null) return [];
    const path = to.path(node);
    const memory = memories.get(tab.path);
    if (memory) memories.set(path, memory);
    if (shown === tab.path) shown = path;
    return [{ ...tab, node, path }];
  });
  if (!carried.some((tab) => tab.path === shown)) shown = carried.at(-1)?.path ?? null;
  batch(() => {
    tabs.set(carried);
    active.set(shown);
    if (shown == null) full.set(false);
  });
}
