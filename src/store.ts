// The app's state: the open archive and where the browser is in it. Rust owns the archive, its listings and their
// selections; this module owns the screen state (place, history, filter, sort), mirrors the selection's count, and
// holds the functions that change them. A place is what the listing shows: a folder, one pak's files, or a search.
import { batch, Clipboard, signal, Storage, untracked } from "nsh";
import {
  Archive,
  Desktop,
  FileLists,
  type AudioFormat,
  type Export,
  type ExportConflict,
  type ExportFormat,
  type ExportLayout,
  type ExportStatus,
  type ExportSummary,
  type LinkTarget,
  type ListChoice,
  type Listing,
  type OtherPart,
  type QueryFilter,
  type QuerySource,
  type ReadyList,
  type Row,
  type SortKey,
  type TextMatch,
} from "ree-native";

import { settings, updateSettings } from "./settings/store";
import { checkListUpdate, clearListState, currentGame, getList, planList, takeListUpdate } from "./lists";
import { clearLinks, closeUses } from "./links";
import { clearTextSearch, setSearchWords } from "./textSearch";
import { cancelTypes, getTypes, typesError, typesUrl } from "./types";
import { activeTab, addTab, allTabs, carryTabs, clearTabs, isFull, keepActive, memoryOf, noteRecent, reopenTab, setFull, showFile, tableType, tablePath, tabNode } from "./tabs";

export type Sort = { key: SortKey; descending: boolean };
export type Place = QuerySource;
/** Where back and forward go: a place, the file on screen beside it, and the line its text was at. */
type Stop = { place: Place; file: string | null; line: number | null; list: LinkTarget | null };
export type SearchOptions = { regex: boolean; caseSensitive: boolean };

const archive = signal<Archive | null>(null);
const opening = signal(false);
const openError = signal<string | null>(null);
const place = signal<Place>({ folder: 0 });
const backStack = signal<Stop[]>([]);
const forwardStack = signal<Stop[]>([]);
/** The file on screen was gone to rather than looked over in the listing: the next one looked over does not take its
 * place in the history. */
let jumped = false;
/** The line the text of the file on screen is to be scrolled to, when back or forward stay in it. */
export const seeking = signal<{ path: string; line: number } | null>(null);
/** Moves when a file on screen has a place to show, see `Memory.landing`. */
export const landed = signal(0);
/** Kinds and paks the listing is narrowed to; a new place starts unfiltered. */
const filter = signal<QueryFilter | null>(null);
const searchOptions = signal<SearchOptions>({ regex: false, caseSensitive: false });
/** What the search field does: narrow the folder on screen keeping its tree (`filter`), or list matches from the whole
 * archive flat (`search`). Kept between runs. */
export type SearchMode = "filter" | "search";
const searchMode = signal<SearchMode>("filter");
const SEARCH_MODE_KEY = "searchMode";
Storage.getItem(SEARCH_MODE_KEY)
  .then((saved) => saved === "search" && searchMode.set("search"))
  .catch(() => {});
/** The text the folder on screen is narrowed to; empty when it is not. */
const textFilter = signal("");
/** While a filter is on: the folders that were open before it, restored when it ends, and the filter whose matches were
 * last opened, so each is opened once. */
let filtering: { folder: number; before: readonly number[]; opened: string | null } | null = null;
/** Folders with matches a filter opens by itself; with more, the user opens them. */
const AUTO_EXPAND = 64;
const sort = signal<Sort>({ key: "name", descending: false });
/** The listing on screen; its selection lives in Rust. */
const listing = signal<Listing | null>(null);
/** Mirrors of the listing's selection: how many rows, and a counter that moves on every change so rows reload. */
const selectedCount = signal(0);
const selectionRevision = signal(0);
/** The row to scroll to and put the keyboard cursor on, after a listing loads or a path is entered; `keyboard: false`
 * leaves the keyboard where it is (stepping through files in the viewer). */
const focusRequest = signal<{ row: number; select: boolean; keyboard?: boolean } | null>(null);
/** The node to select and scroll to once the next listing loads (where we came from, or what was selected). */
const pendingFocus = signal<number | null>(null);
/** What was selected in each visited folder, restored when going back to it. */
const focusMemory = new Map<number, number>();
/** The folders opened in place in each visited folder's listing, kept while the archive is open. */
const expansions = signal(new Map<number, readonly number[]>());
/** How each place was first shown: thumbnails when most of its own files are textures and models, rows otherwise. Decided once, by
 * the place's first listing, so a listing reloaded for the view it chose does not change it. */
const autoViews = signal(new Map<string, ViewMode>());
/** The view the user chose for a place, kept while the archive is open; it overrides the automatic one there only. */
const chosenViews = signal(new Map<string, ViewMode>());
/** Set while a folder opens or closes in place: the next listing keeps the scroll, and the keyboard cursor follows the
 * selection only when asked (the arrow keys, or a selection that passed to the folder closed around it). */
let reshape: { follow: boolean } | null = null;

/** The search of what the files hold has the place of the listing. */
const textSearching = signal(false);
export const isTextSearching = () => textSearching();
/** Moves when the search is asked for, on screen or not. */
export const searchAsked = signal(0);
export function openSearch(open: boolean) {
  if (open && archive() == null) return;
  if (open) {
    setFull(false);
    searchAsked.set(untracked(searchAsked) + 1);
  }
  textSearching.set(open);
}

export const currentArchive = () => archive();
export const isOpening = () => opening();
export const lastOpenError = () => openError();
export const currentPlace = () => place();
/** The folder on screen, `null` while the listing is a pak's files or a search. */
export const currentFolder = () => {
  const current = place();
  return "folder" in current ? current.folder : null;
};
/** The folders opened in place in the folder on screen; none for a pak's files, a search or thumbnails. */
export const currentExpanded = (): readonly number[] => {
  const folder = currentFolder();
  return folder == null || currentView() === "grid" ? NONE : (expansions().get(folder) ?? NONE);
};

export type ViewMode = "list" | "grid";
/** A place as the user's choice of view is kept: one for all searches, so refining the text keeps it. */
const choiceKey = (p: Place) => ("folder" in p ? `folder:${p.folder}` : "pak" in p ? `pak:${p.pak}` : "search");
/** A place as its automatic view is decided: each search by its text, as its results differ. */
const autoKey = (p: Place) => ("search" in p ? `search:${p.search.regex}:${p.search.caseSensitive}:${p.search.text}` : choiceKey(p));
/** Rows or thumbnails: the user's choice for this place, else what its first listing decided. */
export const currentView = (): ViewMode => {
  const p = place();
  return chosenViews().get(choiceKey(p)) ?? autoViews().get(autoKey(p)) ?? "list";
};
/** Shows the place on screen as rows or thumbnails, here only. */
export function setView(mode: ViewMode) {
  const key = choiceKey(place());
  if (currentView() !== mode) chosenViews.update((all) => new Map(all).set(key, mode));
}
/** Share of a place's own files that are textures and models from which it opens as thumbnails. */
const GRID_SHARE = 0.5;
const NONE: readonly number[] = [];
export const currentFilter = () => filter();
export const currentSearchMode = () => searchMode();
export const currentTextFilter = () => textFilter();
/** What the listing is narrowed to: kinds and paks, and in a folder or a pak the filter text. */
export const currentQueryFilter = (): QueryFilter | null => {
  const f = filter();
  const text = textFilter();
  if (!f && !text) return null;
  const match: TextMatch | null = text ? { text, ...searchOptions() } : null;
  return { kinds: f?.kinds ?? [], paks: f?.paks ?? [], text: match };
};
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
  const started = Date.now();
  try {
    const { choice, ready } = await planList(paths);
    const opened = await Archive.open(paths, ready);
    originalPaks = opened.paks;
    clearTabs();
    closeUses();
    show(opened, opened.root);
    console.info(`open: ${paths.join(", ")}: ${opened.paks.length} paks, ${opened.naming.totalFiles} files, ${Date.now() - started} ms`);
    if (ready) logNaming(opened);
    if (choice && !ready) void useList(choice);
    else if (choice) void checkListUpdate(choice);
  } catch (error) {
    console.error(`open: ${paths.join(", ")}`, error);
    openError.set(error instanceof Error ? error.message : String(error));
  } finally {
    opening.set(false);
  }
}

/** Asks for a game folder and opens it. */
export async function openFolder() {
  const folder = await Desktop.pickFolder(null);
  if (folder) await openPaths([folder]);
}

/** Asks for pak files and opens them. */
export async function openPakFiles() {
  const paks = await Desktop.pickPaks();
  if (paks) await openPaths(paks);
}

/** Puts `next` on screen at `node`, with fresh history and selection: node IDs of another tree mean nothing here. The
 * tabs stay when it is the archive on screen changed. */
function show(next: Archive, node: number, target: Place = { folder: node }) {
  filtering = null;
  jumped = false;
  focusMemory.clear();
  clearLinks();
  clearTextSearch();
  const before = archive();
  batch(() => {
    if (before) carryTabs(before, next);
    expansions.set(new Map());
    autoViews.set(new Map());
    chosenViews.set(new Map());
    textFilter.set("");
    archive.set(next);
    place.set(target);
    filter.set(null);
    backStack.set([]);
    forwardStack.set([]);
    pendingFocus.set(null);
    setListing(null);
  });
}

/** Names the open archive with `list`, staying in the same folder when the new names still have it. */
async function applyList(list: ReadyList) {
  const session = originalPaks;
  await rebuilding();
  if (session !== originalPaks) return;
  const current = archive();
  if (current == null) return;
  const folder = currentFolder();
  const path = folder == null ? "" : current.path(folder);
  const next = await current.withFileList(list);
  if (archive() !== current || rebuilding()) {
    if (session === originalPaks) await applyList(list);
    return;
  }
  logNaming(next);
  show(next, next.resolve(path) ?? next.root);
}

const logNaming = ({ naming }: Archive) =>
  console.info(`names: ${naming.choiceId}: ${naming.namedFiles} of ${naming.totalFiles} files named`);

/** Gets `choice` (from the cache or the network) and names the open archive with it. */
export const useList = (choice: ListChoice) => getList(choice, applyList);

/** Applies the newer version of the list that a background check found. */
export async function applyListUpdate() {
  const ready = takeListUpdate();
  if (ready) await applyList(ready);
}

let originalPaks: string[] = [];
export const rebuilding = signal<Promise<void> | null>(null);
export function defaultOrder() {
  const paths = archive()?.paks ?? [];
  return paths.map((_, i) => i).sort((a, b) => originalPaks.indexOf(paths[a]) - originalPaks.indexOf(paths[b]));
}

/** Changes the order of the open archive's paks: pak `index` moves up, down or `to` a place, leaves the list, or every
 * pak goes back to the order it was opened in. */
export function changePak(index: number, action: "up" | "down" | "remove" | "reset" | { to: number }) {
  const current = archive();
  if (!current || rebuilding()) return;
  const order = action === "reset" ? defaultOrder() : current.paks.map((_, i) => i);
  if (action === "remove") order.splice(index, 1);
  if (action === "up" || action === "down" || typeof action === "object") {
    const to = typeof action === "object" ? action.to : index + (action === "up" ? -1 : 1);
    if (to === index || to < 0 || to >= order.length) return;
    order.splice(to, 0, ...order.splice(index, 1));
  }
  if (!order.length) return closeArchive();
  rebuilding.set(current.reordered(order).then((next) => {
    if (archive() !== current) return;
    const here = place();
    const node = "folder" in here ? next.resolve(current.path(here.folder)) : null;
    const folder = node != null && next.row(node)?.isDir ? node : next.root;
    const pak = "pak" in here ? order.indexOf(here.pak) : -1;
    show(next, folder, pak >= 0 ? { pak } : "search" in here ? here : { folder });
  }).catch((error) => console.error("Pak", error)).finally(() => rebuilding.set(null)));
}

export function closeArchive() {
  originalPaks = [];
  clearListState();
  clearLinks();
  closeUses();
  clearTextSearch();
  setSearchWords("");
  filtering = null;
  batch(() => {
    textSearching.set(false);
    clearTabs();
    expansions.set(new Map());
    autoViews.set(new Map());
    chosenViews.set(new Map());
    archive.set(null);
    filter.set(null);
    textFilter.set("");
    backStack.set([]);
    forwardStack.set([]);
    setListing(null);
  });
}

function moveTo(next: Place, focus: number | null) {
  reshape = null;
  const from = currentFolder();
  const first = listing()?.firstSelected();
  if (from != null && first != null) focusMemory.set(from, first);
  endTextFilter();
  batch(() => {
    textSearching.set(false);
    place.set(next);
    filter.set(null);
    setListing(null);
    pendingFocus.set(focus ?? ("folder" in next ? focusMemory.get(next.folder) : null) ?? null);
  });
}

/** Where we are, to come back to. */
function hereStop(): Stop {
  const file = activeTab()?.path ?? null;
  const memory = file == null ? null : memoryOf(file);
  return { place: place(), file, line: memory?.text?.line ?? null, list: memory?.list ?? null };
}

/** Puts where we are in the history before leaving it. */
export function remember() {
  backStack.update((stack) => [...stack, hereStop()]);
  forwardStack.set([]);
}

/** Goes to `next`, remembering where we were. */
function go(next: Place, focus: number | null = null) {
  remember();
  jumped = false;
  moveTo(next, focus);
}

/** Shows what a stop of the history had on screen; a file whose tab is closed comes back in the temporary one. */
function goToStop(stop: Stop) {
  batch(() => {
    if (JSON.stringify(stop.place) !== JSON.stringify(place())) moveTo(stop.place, null);
    const current = archive();
    const node = stop.file == null || !current ? null : tabNode(current, stop.file);
    if (stop.file == null || node == null) return;
    const memory = memoryOf(stop.file);
    const { text } = memory;
    if (memory.list !== stop.list) {
      memory.list = stop.list;
      landed.set(landed() + 1);
    }
    if (text && stop.line != null) {
      text.line = stop.line;
      if (activeTab()?.path === stop.file) seeking.set({ path: stop.file, line: stop.line });
    }
    showFile({ node, path: stop.file }, false);
  });
  jumped = true;
}

const pathOf = (node: number) => ({ node, path: archive()!.path(node) });

/** Shows a file of the listing in the temporary tab, unless it has its own. */
function lookAt(node: number) {
  const file = pathOf(node);
  if (activeTab()?.path === file.path) return;
  if (jumped) remember();
  jumped = false;
  noteRecent(file.path);
  showFile(file, false);
}

/** Goes to a file from somewhere else than the listing, in a tab that stays. */
export function goToFile(node: number) {
  const file = pathOf(node);
  noteRecent(file.path);
  if (activeTab()?.path === file.path) return keepActive();
  remember();
  jumped = true;
  showFile(file, true);
}

/** Lists all objects of `type` in a tab. */
export function openTable(type: string) {
  const path = tablePath(type);
  if (activeTab()?.path === path) return;
  remember();
  jumped = true;
  showFile({ node: -1, path }, true);
}

/** Goes to an open file's tab, as it is. */
export function goToTab(path: string) {
  const tab = allTabs().find((one) => one.path === path);
  if (!tab || activeTab()?.path === path) return;
  remember();
  jumped = true;
  if (tableType(path) == null) noteRecent(path);
  showFile(tab, false);
}

/** Goes to the tab after the one on screen, or before it, round at the ends. */
export function stepTab(step: 1 | -1) {
  const tabs = allTabs();
  const at = tabs.findIndex((tab) => tab.path === activeTab()?.path);
  if (at >= 0) goToTab(tabs[(at + step + tabs.length) % tabs.length].path);
}

/** Opens a file's tab without leaving what is on screen. */
export function openBehind(node: number) {
  // Behind nothing it would not show at all.
  if (!activeTab()) return goToFile(node);
  const file = pathOf(node);
  noteRecent(file.path);
  addTab(file, true);
}

/** Has a file show a place in it the next time it is on screen. */
function aim(target: LinkTarget) {
  const memory = memoryOf(target.path);
  memory.landing = target;
  memory.list = null;
  memory.mode = "content";
  // A search could leave the message out.
  if (target.kind === "message") memory.query = "";
}

/** Shows a place in a file in the temporary tab, as going through a list of places does. */
export function lookAtTarget(target: LinkTarget) {
  aim(target);
  if (activeTab()?.path === target.path) landed.set(landed() + 1);
  else lookAt(target.node);
}

/** Goes to a place in a file, on screen or not. */
export function goToTarget(target: LinkTarget, behind = false) {
  goToPlace(target, behind, aim);
}

/** Shows a list of objects in a file as a table. */
export function goToList(list: LinkTarget, behind = false) {
  goToPlace(list, behind, () => {
    const memory = memoryOf(list.path);
    memory.list = list;
    memory.mode = "content";
  });
}

function goToPlace(target: LinkTarget, behind: boolean, aim: (target: LinkTarget) => void) {
  if (activeTab()?.path === target.path) {
    rememberLine();
    aim(target);
    landed.set(landed() + 1);
  } else {
    aim(target);
    (behind ? openBehind : goToFile)(target.node);
  }
}

/** Goes to another line of the file on screen: back comes to this one. */
export function rememberLine() {
  keepActive();
  remember();
  jumped = true;
}

export function reopenClosed() {
  const current = archive();
  if (current) reopenTab(current);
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
  forwardStack.update((f) => [...f, hereStop()]);
  backStack.set(stack.slice(0, -1));
  goToStop(stack[stack.length - 1]);
}

export function goForward() {
  const stack = forwardStack();
  if (stack.length === 0) return;
  backStack.update((b) => [...b, hereStop()]);
  forwardStack.set(stack.slice(0, -1));
  goToStop(stack[stack.length - 1]);
}

/** Ends the search on screen: back to the place it started from, whatever files were gone to in it. */
function leaveSearch() {
  const stack = backStack();
  let from = stack.length - 1;
  while (from >= 0 && "search" in stack[from].place) from--;
  backStack.set(stack.slice(0, Math.max(0, from)));
  moveTo(from < 0 ? { folder: archive()?.root ?? 0 } : stack[from].place, null);
}

export const canGoUp = () => {
  const folder = currentFolder();
  return folder != null && archive()?.parent(folder) != null;
};

/** Goes to the folder that lists this one and selects the folder we left. */
export function goUp() {
  const from = currentFolder();
  const parent = from == null ? null : archive()?.folderAbove(from);
  if (from == null || parent == null) return;
  go({ folder: parent }, from);
}

/** Shows `node` where it lives: a folder opens, a file opens its folder with the file selected, and shows. */
export function reveal(node: number) {
  const current = archive();
  if (current == null) return;
  if (current.row(node)?.isDir) {
    navigate(node);
    return;
  }
  setFull(false);
  textSearching.set(false);
  const parent = current.parent(node) ?? current.root;
  if (parent !== currentFolder()) {
    go({ folder: parent }, node);
    lookAt(node);
    return;
  }
  lookAt(node);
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

/** Whether `text` is the whole path of a file the place on screen does not have. */
function isElsewhere(text: string) {
  const all = archive();
  const node = /[\\/]/.test(text) ? all?.resolve(text.trim()) : null;
  if (!all || node == null || all.row(node)?.isDir) return false;
  const folder = currentFolder();
  return folder == null || (folder !== all.root && !all.path(node).startsWith(`${all.path(folder)}/`));
}

/** What the search field typed: a filter of the folder on screen, or in the `search` mode (or refining a search on
 * screen, or for the path of a file elsewhere) a search of the whole archive. */
export function search(text: string) {
  if (searchMode() === "filter" && !("search" in place()) && !isElsewhere(text)) setTextFilter(text);
  else searchArchive(text);
}

/** Searches the whole archive for `text`. Typing more refines the search on screen instead of adding history, and
 * clearing the text returns to where the search started. */
function searchArchive(text: string) {
  const current = place();
  const searching = "search" in current;
  if (text === "") {
    if (searching) leaveSearch();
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
  if ("search" in current) searchArchive(current.search.text);
}

/** Narrows the folder on screen to what `text` matches, keeping its tree; empty text ends the filter. A filter starts
 * from the folders open now and gives them back when it ends. */
function setTextFilter(text: string) {
  textSearching.set(false);
  if (text === "") {
    endTextFilter();
    return;
  }
  const folder = currentFolder();
  if (folder != null && filtering?.folder !== folder) filtering = { folder, before: expansions().get(folder) ?? NONE, opened: null };
  textFilter.set(text);
}

function endTextFilter() {
  const was = filtering;
  filtering = null;
  batch(() => {
    textFilter.set("");
    if (was) expansions.update((all) => new Map(all).set(was.folder, was.before));
  });
}

/** Switches what the search field does, carrying the text over: a filter becomes a search of the archive, and a search
 * on screen becomes a filter of the folder it started from. */
export function setSearchMode(mode: SearchMode) {
  if (searchMode() === mode) return;
  searchMode.set(mode);
  Storage.setItem(SEARCH_MODE_KEY, mode).catch(() => {});
  const current = place();
  if (mode === "search") {
    const text = textFilter();
    endTextFilter();
    if (text) searchArchive(text);
  } else if ("search" in current) {
    const text = current.search.text;
    leaveSearch();
    setTextFilter(text);
  }
}

/** Opens the folders with matches once per filter, when there are few enough to read through. */
function openMatches(next: Listing) {
  const folder = currentFolder();
  const text = textFilter();
  if (!filtering || folder !== filtering.folder || !text || currentView() === "grid") return;
  const key = JSON.stringify([text, searchOptions()]);
  if (filtering.opened === key) return;
  filtering.opened = key;
  const folders = next.matchedFolders(AUTO_EXPAND);
  if (!folders || folders.length === 0) return;
  const open = new Set([...filtering.before, ...folders]);
  expansions.update((all) => new Map(all).set(folder, [...open]));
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
  if (next) {
    const key = autoKey(place());
    if (!autoViews().has(key)) autoViews.update((all) => new Map(all).set(key, next.thumbnailShare >= GRID_SHARE ? "grid" : "list"));
  }
  listing.set(next);
  selectedCount.set(next?.selectedCount ?? 0);
  selectionRevision.update((n) => n + 1);
}

/** Takes the listing off screen when the place has none to show (its query failed). */
export const dropListing = () => setListing(null);

/** Puts a freshly loaded listing on screen. A re-sort keeps its selection (Rust carried it over by node), and the
 * keyboard cursor goes to the anchor; a folder just entered selects where we came from, else starts at the top. */
export function showListing(next: Listing) {
  openMatches(next);
  const reshaped = reshape;
  reshape = null;
  if (reshaped) {
    const anchor = next.anchorRow;
    batch(() => {
      setListing(next);
      if (reshaped.follow && anchor != null) focusRequest.set({ row: anchor, select: next.selectedCount === 1 });
    });
    return;
  }
  const focus = takePendingFocus();
  const row = focus == null ? null : next.selectNode(focus);
  const kept = row == null ? next.anchorRow : null;
  // Results of text being typed come in while the user types: the keyboard stays in the search field.
  const keyboard = !("search" in place()) && textFilter() === "";
  batch(() => {
    setListing(next);
    focusRequest.set(
      row != null
        ? { row, select: true, keyboard }
        : { row: kept ?? 0, select: false, keyboard },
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

/** The only row selected, `null` when none or several are. */
export const selectedRow = (): Row | null => {
  selectionRevision();
  const current = listing();
  const row = selectedCount() === 1 ? current?.anchorRow : null;
  return current && row != null && current.isSelected(row) ? (current.rows(row, row + 1)[0] ?? null) : null;
};

/** Selects one row, and shows it when it is a file. A plain press reports both a selection change and a press; the second
 * is a no-op. */
export const selectRow = (row: number) => {
  const current = listing();
  if (!current) return;
  if (!(selectedCount() === 1 && current.anchorRow === row && current.isSelected(row))) changeSelection((l) => l.select(row));
  const target = current.rows(row, row + 1)[0];
  if (target && !target.isDir) lookAt(target.node);
};
export const toggleRow = (row: number) => changeSelection((l) => l.toggle(row));
export const extendSelection = (row: number) => changeSelection((l) => l.extend(row));
export const selectAll = () => changeSelection((l) => l.selectAll());
/** Starts a drag's box over the rows: it adds to the selection with `additive`, else replaces it. */
export const beginBox = (additive: boolean) => listing()?.beginBox(additive);
/** Selects rows `start` up to `end` besides what the box began on. */
export const boxSelect = (start: number, end: number) => changeSelection((l) => l.boxTo(start, end));
export const clearSelection = () => changeSelection((l) => l.clearSelection());

/** Files written to a folder the user picks: an export, a repack, a sound bank's media. Existing files it would
 * replace are found by `scan` and asked about once; `run` leaves the ones at the indexes in `skip`. */
export interface OutputTask {
  scan(): Promise<number | null>;
  conflicts(start: number, end: number): ExportConflict[];
  run(skip: number[], onProgress: (status: ExportStatus) => void): Promise<ExportSummary>;
  cancel(): void;
}

export type ExportState =
  | { phase: "choosing" }
  /** Asking whether the other parts of the files go along. */
  | { phase: "otherParts"; files: OtherPart[] }
  /** Asking which existing files to replace: `count` conflicts, read from `job`. */
  | { phase: "conflicts"; job: OutputTask; count: number }
  /** `status` is `null` while the destination is looked over. */
  | { phase: "running"; job: OutputTask; status: ExportStatus | null }
  | { phase: "done"; summary: ExportSummary }
  | { phase: "failed"; error: string };

const exportState = signal<ExportState | null>(null);
export const currentExport = () => exportState();
export const isExporting = () => {
  const phase = exportState()?.phase;
  return phase === "choosing" || phase === "otherParts" || phase === "conflicts" || phase === "running";
};

/** The folder the last export went to, where the next one's folder picker starts. */
const EXPORT_FOLDER_KEY = "exportFolder";
/** Hears the conflict dialog's answer: the conflicts to leave as they are, or `null` to stop. */
let answerConflicts: ((skip: number[] | null) => void) | null = null;

export function selectionIsBanks() {
  selectionRevision();
  return selectedCount() > 0 && listing()?.selectionIsBanks();
}

export async function exportBanks(format: AudioFormat) {
  const current = listing();
  const source = archive();
  if (!source || !current || !selectionIsBanks() || isExporting()) return;
  const nodes = current.selectedNodes();
  await writeOutput(async (dest) => source.exportBanks(nodes, dest, format));
}

/** Exports what is selected now: the selection is frozen before asking where to. */
export async function exportSelection(layout: ExportLayout = "selection", format: ExportFormat = "raw") {
  const current = listing();
  if (current == null || selectedCount() === 0 || isExporting()) return;
  const job = current.exportSelection(layout, format);
  const game = format === "json" ? currentGame() : null;
  if (game) job.readBy(game);
  const before = exportState();
  try {
    if ((await decideOtherParts(job)) === "stop") return;
  } finally {
    exportState.set(before);
  }
  await writeOutput(async (dest) => ({
    scan: () => job.scan(dest),
    conflicts: (start, end) => job.conflicts(start, end),
    run: async (skip, onProgress) => {
      if (game) await needTypes(game);
      return job.run(dest, skip, onProgress);
    },
    cancel: () => {
      if (game) cancelTypes();
      job.cancel();
    },
  }));
}

/** Downloads the types of `game` unless they are there. */
async function needTypes(game: string) {
  if (FileLists.hasTypes(game)) return;
  await getTypes(game);
  const error = typesError(game);
  if (error) throw new Error(error);
}

/** Hears the dialog's answer about the other parts, `null` to stop. */
let answerOtherParts: ((answer: { include: boolean; remember: boolean } | null) => void) | null = null;
export const resolveOtherParts = (answer: { include: boolean; remember: boolean } | null) => answerOtherParts?.(answer);

/** Takes the files' other parts along or leaves them, as the settings say or the user answers. */
async function decideOtherParts(job: Export): Promise<"go" | "stop"> {
  const choice = settings().otherParts;
  if (choice === "with") job.includeOtherParts();
  if (choice !== "ask") return "go";
  exportState.set({ phase: "choosing" });
  const files = await job.otherParts();
  if (files.length === 0) return "go";
  const answer = await new Promise<{ include: boolean; remember: boolean } | null>((resolve) => {
    answerOtherParts = (given) => {
      answerOtherParts = null;
      resolve(given);
    };
    exportState.set({ phase: "otherParts", files });
  });
  if (!answer) return "stop";
  if (answer.include) job.includeOtherParts();
  if (answer.remember) updateSettings({ otherParts: answer.include ? "with" : "without" });
  return "go";
}

/** Asks for a folder, makes the task for it with `prepare`, asks once about the existing files it would replace, then
 * writes in the background, its progress in the export capsule. One runs at a time. */
export async function writeOutput(prepare: (dest: string) => Promise<OutputTask>) {
  if (isExporting()) return;
  const before = exportState();
  exportState.set({ phase: "choosing" });
  try {
    const dest = await Desktop.pickFolder(await Storage.getItem(EXPORT_FOLDER_KEY).catch(() => null));
    if (dest == null) {
      exportState.set(before);
      return;
    }
    Storage.setItem(EXPORT_FOLDER_KEY, dest).catch((error) => console.error("export: folder not kept", error));
    const job = await prepare(dest);
    exportState.set({ phase: "running", job, status: null });
    const count = await job.scan();
    // Cancelled while scanning, or in the conflict dialog: nothing was written.
    const skip = count == null ? null : count > 0 ? await askConflicts(job, count) : [];
    if (skip == null) {
      exportState.set(before);
      return;
    }
    exportState.set({ phase: "running", job, status: null });
    const started = Date.now();
    const summary = await job.run(skip, (status) => exportState.set({ phase: "running", job, status }));
    exportState.set({ phase: "done", summary });
    const { files, skipped, failedCount, failures, incomplete, cancelled } = summary;
    console.info(`export: ${dest}: ${files} written, ${skipped} skipped, ${failedCount} failed${cancelled ? ", cancelled" : ""}, ${Date.now() - started} ms`);
    for (const problem of [...failures, ...incomplete]) console.warn(`export: ${problem.path}: ${problem.error}`);
  } catch (error) {
    console.error("export", error);
    exportState.set({ phase: "failed", error: error instanceof Error ? error.message : String(error) });
  }
}

function askConflicts(job: OutputTask, count: number) {
  return new Promise<number[] | null>((resolve) => {
    answerConflicts = (skip) => {
      answerConflicts = null;
      resolve(skip);
    };
    exportState.set({ phase: "conflicts", job, count });
  });
}

/** The conflict dialog's answer: the conflicts (by index) to leave as they are, or `null` to stop the export. */
export const resolveConflicts = (skip: number[] | null) => answerConflicts?.(skip);

/** Whether the selection holds a texture, or a folder that may: what an export as PNG writes. */
export const selectionHasTextures = () => selectedCount() > 0 && (listing()?.selectionHasTextures() ?? false);

/** Whether the selection holds a model, or a folder that may: what an export as glTF or FBX writes. */
export const selectionHasModels = () => selectedCount() > 0 && (listing()?.selectionHasModels() ?? false);

/** Whether the selection holds a scene, a prefab, user data or a folder, which may, of a game whose types there are:
 * what an export as JSON writes. */
export const selectionHasObjects = () => selectedCount() > 0 && typesUrl(currentGame()) != null && (listing()?.selectionHasObjects() ?? false);

/** Copies the archive paths of the selected rows, one per line. */
export async function copySelectedPaths() {
  const paths = listing()?.selectedPaths() ?? [];
  if (paths.length > 0) await Clipboard.writeText(paths.join("\n"));
}

export function cancelExport() {
  const state = exportState();
  if (state?.phase === "running") state.job.cancel();
}

export const dismissExport = () => exportState.set(null);

/** Opens folder `node` in place in the folder on screen, or closes it; its own opened folders stay as they were.
 * `follow` moves the keyboard cursor to the selection once the listing changes. */
export function setExpanded(node: number, open: boolean, follow = false) {
  const folder = currentFolder();
  if (folder == null) return;
  const now = currentExpanded();
  if (now.includes(node) === open) return;
  const next = open ? [...now, node] : now.filter((n) => n !== node);
  reshape = { follow };
  expansions.update((all) => new Map(all).set(folder, next));
}

/** Whether a row draws as a thumbnail: a texture or a model. */
export const hasThumbnail = (row: Row | undefined) => row?.kind === "tex" || row?.kind === "mesh";

/** Shows the file of row `row` over the whole window. */
export function viewRow(row: number) {
  if (listing()?.rows(row, row + 1)[0]?.isDir !== false) return;
  selectRow(row);
  setFull(true);
}

/** Gives the listing its room back, and the keyboard at the file shown. */
export function endFull() {
  if (!isFull()) return;
  const node = activeTab()?.node;
  const row = node == null ? null : listing()?.rowOf(node);
  batch(() => {
    setFull(false);
    if (row != null) focusRequest.set({ row, select: true });
  });
}

/** Gives the listing the keyboard, where it was. */
export const focusListing = () => focusRequest.set({ row: listing()?.anchorRow ?? 0, select: false });

const viewable = new WeakMap<Listing, readonly number[]>();

/** Shows the listing's file before (`-1`) or after the one on screen, among those with something to view. */
export function stepFile(step: 1 | -1) {
  const current = listing();
  const node = activeTab()?.node;
  const from = node == null ? null : current?.rowOf(node);
  if (!current || from == null) return;
  if (!viewable.has(current)) viewable.set(current, current.viewableRows());
  const rows = viewable.get(current)!;
  const after = rows.findIndex((row) => row > from);
  const next = step > 0 ? rows[after] : rows.slice(0, after < 0 ? undefined : after).filter((row) => row < from).at(-1);
  if (next == null) return;
  batch(() => {
    selectRow(next);
    focusRequest.set({ row: next, select: true, keyboard: false });
  });
}
