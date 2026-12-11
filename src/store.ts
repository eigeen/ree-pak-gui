// The app's state: the open archive and where the browser is in it. Rust owns the archive, its listings and their
// selections; this module owns the screen state (place, history, filter, sort), mirrors the selection's count, and
// holds the functions that change them. A place is what the listing shows: a folder, one pak's files, or a search.
import { batch, signal } from "nsh";
import {
  Archive,
  Desktop,
  type Export,
  type ExportStatus,
  type ExportSummary,
  type ListChoice,
  type Listing,
  type QueryFilter,
  type QuerySource,
  type ReadyList,
  type SortKey,
} from "ree-native";

import { checkListUpdate, clearListState, getList, planList, takeListUpdate } from "./lists";

export type Sort = { key: SortKey; descending: boolean };
export type Place = QuerySource;
export type SearchOptions = { regex: boolean; caseSensitive: boolean };

const archive = signal<Archive | null>(null);
const opening = signal(false);
const openError = signal<string | null>(null);
const place = signal<Place>({ folder: 0 });
const backStack = signal<Place[]>([]);
const forwardStack = signal<Place[]>([]);
/** Kinds and paks the listing is narrowed to; a new place starts unfiltered. */
const filter = signal<QueryFilter | null>(null);
const searchOptions = signal<SearchOptions>({ regex: false, caseSensitive: false });
const sort = signal<Sort>({ key: "name", descending: false });
/** The listing on screen; its selection lives in Rust. */
const listing = signal<Listing | null>(null);
/** Mirrors of the listing's selection: how many rows, and a counter that moves on every change so rows reload. */
const selectedCount = signal(0);
const selectionRevision = signal(0);
/** The row to scroll to and put the keyboard cursor on, after a listing loads or a path is entered. */
const focusRequest = signal<{ row: number; select: boolean } | null>(null);
/** The node to select and scroll to once the next listing loads (where we came from, or what was selected). */
const pendingFocus = signal<number | null>(null);
/** What was selected in each visited folder, restored when going back to it. */
const focusMemory = new Map<number, number>();

export const currentArchive = () => archive();
export const isOpening = () => opening();
export const lastOpenError = () => openError();
export const currentPlace = () => place();
/** The folder on screen, `null` while the listing is a pak's files or a search. */
export const currentFolder = () => {
  const current = place();
  return "folder" in current ? current.folder : null;
};
export const currentFilter = () => filter();
export const currentSearchOptions = () => searchOptions();
export const canGoBack = () => backStack().length > 0;
export const canGoForward = () => forwardStack().length > 0;
export const currentSort = () => sort();
export const selectionSize = () => selectedCount();
export const selectionChanged = () => selectionRevision();
export const requestedFocus = () => focusRequest();
/** The listing on screen: rows, opening and selection all go through it, never through one still loading. */
export const currentListing = () => listing();
const takePendingFocus = () => {
  const node = pendingFocus();
  pendingFocus.set(null);
  return node;
};

/** Opens a game folder or pak files at the top folder, named by the game's cached list when there is one; otherwise
 * the names come in once the list downloads. */
export async function openPaths(paths: string[]) {
  if (paths.length === 0) return;
  opening.set(true);
  openError.set(null);
  try {
    const { choice, ready } = await planList(paths);
    const opened = await Archive.open(paths, ready);
    show(opened, opened.root);
    if (choice && !ready) void useList(choice);
    else if (choice) void checkListUpdate(choice);
  } catch (error) {
    openError.set(error instanceof Error ? error.message : String(error));
  } finally {
    opening.set(false);
  }
}

/** Asks for a game folder and opens it. */
export async function openFolder() {
  const folder = await Desktop.pickFolder();
  if (folder) await openPaths([folder]);
}

/** Asks for pak files and opens them. */
export async function openPakFiles() {
  const paks = await Desktop.pickPaks();
  if (paks) await openPaths(paks);
}

/** Puts `next` on screen at `node`, with fresh history and selection: node IDs of another tree mean nothing here. */
function show(next: Archive, node: number) {
  focusMemory.clear();
  batch(() => {
    archive.set(next);
    place.set({ folder: node });
    filter.set(null);
    backStack.set([]);
    forwardStack.set([]);
    pendingFocus.set(null);
    setListing(null);
  });
}

/** Names the open archive with `list`, staying in the same folder when the new names still have it. */
async function applyList(list: ReadyList) {
  const current = archive();
  if (current == null) return;
  const folder = currentFolder();
  const path = folder == null ? "" : current.path(folder);
  const next = await current.withFileList(list);
  if (archive() !== current) return;
  show(next, next.resolve(path) ?? next.root);
}

/** Gets `choice` (from the cache or the network) and names the open archive with it. */
export const useList = (choice: ListChoice) => getList(choice, applyList);

/** Applies the newer version of the list that a background check found. */
export async function applyListUpdate() {
  const ready = takeListUpdate();
  if (ready) await applyList(ready);
}

export function closeArchive() {
  clearListState();
  batch(() => {
    archive.set(null);
    filter.set(null);
    backStack.set([]);
    forwardStack.set([]);
    setListing(null);
  });
}

function moveTo(next: Place, focus: number | null) {
  const from = currentFolder();
  const first = listing()?.firstSelected();
  if (from != null && first != null) focusMemory.set(from, first);
  batch(() => {
    place.set(next);
    filter.set(null);
    setListing(null);
    pendingFocus.set(focus ?? ("folder" in next ? focusMemory.get(next.folder) : null) ?? null);
  });
}

/** Goes to `next`, remembering where we were. */
function go(next: Place, focus: number | null = null) {
  backStack.update((stack) => [...stack, place()]);
  forwardStack.set([]);
  moveTo(next, focus);
}

/** Goes into folder `node`. */
export function navigate(node: number) {
  if (node !== currentFolder()) go({ folder: node });
}

/** Shows the files pak `pak` provides. */
export function showPak(pak: number) {
  const current = place();
  if (!("pak" in current && current.pak === pak)) go({ pak });
}

export function goBack() {
  const stack = backStack();
  if (stack.length === 0) return;
  forwardStack.update((f) => [...f, place()]);
  backStack.set(stack.slice(0, -1));
  moveTo(stack[stack.length - 1], null);
}

export function goForward() {
  const stack = forwardStack();
  if (stack.length === 0) return;
  backStack.update((b) => [...b, place()]);
  forwardStack.set(stack.slice(0, -1));
  moveTo(stack[stack.length - 1], null);
}

/** Goes to the folder holding this one and selects the folder we left. */
export function goUp() {
  const from = currentFolder();
  const parent = from == null ? null : archive()?.parent(from);
  if (from == null || parent == null) return;
  go({ folder: parent }, from);
}

/** Shows `node` where it lives: a folder opens, a file opens its folder with the file selected. */
export function reveal(node: number) {
  const current = archive();
  if (current == null) return;
  if (current.row(node)?.isDir) {
    navigate(node);
    return;
  }
  const parent = current.parent(node) ?? current.root;
  if (parent !== currentFolder()) {
    go({ folder: parent }, node);
    return;
  }
  const row = listing()?.selectNode(node);
  if (row != null) {
    changeSelection((l) => l.selectedCount);
    focusRequest.set({ row, select: true });
  }
}

/** Goes to a path typed or pasted into the search field; `false` when the archive has no such path. */
export function goToPath(path: string): boolean {
  const node = archive()?.resolve(path.trim());
  if (node == null) return false;
  reveal(node);
  return true;
}

/** Searches the whole archive for `text`. Typing more refines the search on screen instead of adding history, and
 * clearing the text returns to where the search started. */
export function search(text: string) {
  const current = place();
  const searching = "search" in current;
  if (text === "") {
    if (searching) goBack();
    return;
  }
  const next: Place = { search: { text, ...searchOptions(), within: null } };
  if (!searching) {
    go(next);
    return;
  }
  batch(() => {
    place.set(next);
    pendingFocus.set(null);
  });
}

/** Changes how text is matched, refining a search on screen. */
export function setSearchOptions(options: SearchOptions) {
  searchOptions.set(options);
  const current = place();
  if ("search" in current) search(current.search.text);
}

/** Narrows the listing to some kinds and paks; empty lists mean all. */
export function setFilter(next: QueryFilter) {
  filter.set(next.kinds.length === 0 && next.paks.length === 0 ? null : next);
}

/** Keys whose first press sorts largest first, as a file browser does for sizes. */
const DESCENDING_FIRST: ReadonlySet<SortKey> = new Set(["size"]);

/** Sorts by `key`; pressing the current key again reverses it. A listing is always sorted by something. */
export function toggleSort(key: SortKey) {
  const current = sort();
  sort.set(current.key === key ? { key, descending: !current.descending } : { key, descending: DESCENDING_FIRST.has(key) });
}

function setListing(next: Listing | null) {
  listing.set(next);
  selectedCount.set(next?.selectedCount ?? 0);
  selectionRevision.update((n) => n + 1);
}

/** Takes the listing off screen when the place has none to show (its query failed). */
export const dropListing = () => setListing(null);

/** Puts a freshly loaded listing on screen. A re-sort keeps its selection (Rust carried it over by node), and the
 * keyboard cursor goes to the anchor; a folder just entered selects where we came from, else starts at the top. */
export function showListing(next: Listing) {
  const focus = takePendingFocus();
  const row = focus == null ? null : next.selectNode(focus);
  const kept = row == null ? next.anchorRow : null;
  batch(() => {
    setListing(next);
    focusRequest.set(
      row != null ? { row, select: true } : kept != null ? { row: kept, select: false } : { row: 0, select: false },
    );
  });
}

/** Applies a selection change to the listing on screen; each returns the new count. */
function changeSelection(change: (current: Listing) => number) {
  const current = listing();
  if (current == null) return;
  selectedCount.set(change(current));
  selectionRevision.update((n) => n + 1);
}

/** The node the inspector shows: the selected row when exactly one is. */
export const inspectedNode = () => {
  selectionRevision();
  return selectedCount() === 1 ? (listing()?.firstSelected() ?? null) : null;
};

/** Selects one row. A plain press reports both a selection change and a press; the second is a no-op. */
export const selectRow = (row: number) => {
  const current = listing();
  if (current && selectedCount() === 1 && current.anchorRow === row) return;
  changeSelection((l) => l.select(row));
};
export const toggleRow = (row: number) => changeSelection((l) => l.toggle(row));
export const extendSelection = (row: number) => changeSelection((l) => l.extend(row));
export const selectAll = () => changeSelection((l) => l.selectAll());
export const clearSelection = () => changeSelection((l) => l.clearSelection());

export type ExportState =
  | { phase: "choosing" }
  | { phase: "running"; job: Export; status: ExportStatus | null }
  | { phase: "done"; summary: ExportSummary }
  | { phase: "failed"; error: string };

const exportState = signal<ExportState | null>(null);
export const currentExport = () => exportState();
export const isExporting = () => {
  const phase = exportState()?.phase;
  return phase === "choosing" || phase === "running";
};

/** Exports what is selected now: the selection is frozen before asking where to, then written in the background. */
export async function exportSelection() {
  const current = listing();
  if (current == null || selectedCount() === 0 || isExporting()) return;
  const job = current.exportSelection();
  const before = exportState();
  exportState.set({ phase: "choosing" });
  try {
    const dest = await Desktop.pickFolder();
    if (dest == null) {
      exportState.set(before);
      return;
    }
    exportState.set({ phase: "running", job, status: null });
    const summary = await job.run(dest, (status) => exportState.set({ phase: "running", job, status }));
    exportState.set({ phase: "done", summary });
  } catch (error) {
    exportState.set({ phase: "failed", error: error instanceof Error ? error.message : String(error) });
  }
}

export function cancelExport() {
  const state = exportState();
  if (state?.phase === "running") state.job.cancel();
}

export const dismissExport = () => exportState.set(null);
