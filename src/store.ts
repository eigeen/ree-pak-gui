// The app's state: the open archive and where the browser is in it. Rust owns the archive, its listings and their
// selections; this module owns the screen state (place, history, filter, sort), mirrors the selection's count, and
// holds the functions that change them. A place is what the listing shows: a folder, one pak's files, or a search.
import { batch, Clipboard, signal, Storage } from "nsh";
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
import { cancelTypes, getTypes, typesError, typesUrl } from "./types";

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
 * leaves the keyboard where it is (the viewer stepping). */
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
/** The viewer over the browser: the listing's files it steps through, by row, and the one shown. */
const viewer = signal<{ rows: readonly number[]; index: number } | null>(null);
/** Set while a folder opens or closes in place: the next listing keeps the scroll, and the keyboard cursor follows the
 * selection only when asked (the arrow keys, or a selection that passed to the folder closed around it). */
let reshape: { follow: boolean } | null = null;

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

/** Puts `next` on screen at `node`, with fresh history and selection: node IDs of another tree mean nothing here. */
function show(next: Archive, node: number, target: Place = { folder: node }) {
  filtering = null;
  focusMemory.clear();
  batch(() => {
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
  filtering = null;
  batch(() => {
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

export const canGoUp = () => {
  const folder = currentFolder();
  return folder != null && archive()?.parent(folder) != null;
};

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
  // A file named by the one in the viewer is shown where it is.
  viewer.set(null);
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

/** What the search field typed: a filter of the folder on screen, or in the `search` mode (or refining a search on
 * screen) a search of the whole archive. */
export function search(text: string) {
  if (searchMode() === "filter" && !("search" in place())) setTextFilter(text);
  else searchArchive(text);
}

/** Searches the whole archive for `text`. Typing more refines the search on screen instead of adding history, and
 * clearing the text returns to where the search started. */
function searchArchive(text: string) {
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
  if ("search" in current) searchArchive(current.search.text);
}

/** Narrows the folder on screen to what `text` matches, keeping its tree; empty text ends the filter. A filter starts
 * from the folders open now and gives them back when it ends. */
function setTextFilter(text: string) {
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
    goBack();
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
  // The viewer steps through the rows of the listing it opened on.
  if (next !== listing()) viewer.set(null);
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

/** The node the inspector shows: the selected row when exactly one is. */
export const inspectedNode = () => {
  selectionRevision();
  return selectedCount() === 1 ? (listing()?.firstSelected() ?? null) : null;
};

/** Selects one row. A plain press reports both a selection change and a press; the second is a no-op. */
export const selectRow = (row: number) => {
  const current = listing();
  if (current && selectedCount() === 1 && current.anchorRow === row && current.isSelected(row)) return;
  changeSelection((l) => l.select(row));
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

/** What the viewer shows: its row and where it is among the listing's files that open in it; `null` while it is closed. */
export const viewerState = () => {
  const now = viewer();
  return now ? { row: now.rows[now.index], index: now.index, count: now.rows.length } : null;
};

/** Opens the viewer on row `row` when its file has something to view, selecting it; returns whether it has. */
export function openViewer(row: number): boolean {
  const current = listing();
  if (current == null || !isViewable(current.rows(row, row + 1)[0])) return false;
  const rows = current.viewableRows();
  const index = rows.indexOf(row);
  if (index < 0) return false;
  selectRow(row);
  viewer.set({ rows, index });
  return true;
}

/** Opens the viewer on the selected row. */
export function viewSelected() {
  const row = listing()?.anchorRow;
  if (row != null) openViewer(row);
}

/** Whether the file of a row opens in the viewer. */
export const isViewable = (row: Row | undefined) => row != null && (archive()?.isViewable(row.node) ?? false);

/** Whether a row draws as a thumbnail: a texture or a model. */
export const hasThumbnail = (row: Row | undefined) => row?.kind === "tex" || row?.kind === "mesh";

/** Shows the file `step` places away among the listing's that open in the viewer, selecting it; stops at either end. */
export function stepViewer(step: number) {
  const now = viewer();
  if (now == null) return;
  const index = Math.max(0, Math.min(now.rows.length - 1, now.index + step));
  if (index === now.index) return;
  batch(() => {
    viewer.set({ ...now, index });
    selectRow(now.rows[index]);
    focusRequest.set({ row: now.rows[index], select: true, keyboard: false });
  });
}

/** Closes the viewer; the listing takes the keyboard back at the row it showed. */
export function closeViewer() {
  const now = viewer();
  if (now == null) return;
  batch(() => {
    viewer.set(null);
    focusRequest.set({ row: now.rows[now.index], select: true });
  });
}
