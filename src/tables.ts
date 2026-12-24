// The tables of all objects of a type, one for a tab, and of the lists in a file: read once, and kept as they were left
// while their tab is open.
import { batch, signal, untracked, type Signal } from "nsh";
import type { Archive, LinkTarget, ObjectTable, ObjectText, TableColumn, TableColumnId, TableScan, TableSource, TableTarget } from "ree-native";

import { linksOf, readLinks } from "./links";
import { allTabs, tablePath } from "./tabs";

export type TableSort = { by: TableColumnId; descending: boolean };

/** A table and how it is left. */
export interface OpenTable {
  /** The path of the tab it is in. */
  readonly tab: string;
  readonly key: string;
  readonly archive: Archive;
  readonly task: Pick<TableScan, "run" | "done" | "cancel">;
  /** From 0 to 1. */
  readonly done: Signal<number>;
  /** `undefined` while it is read, `null` when it could not be. */
  readonly table: Signal<ObjectTable | null | undefined>;
  readonly sources: Signal<readonly TableSource[]>;
  /** The keys of the columns that show. */
  readonly shown: Signal<ReadonlySet<string>>;
  /** The key of the column that stays while the others scroll, unless it is hidden. */
  readonly fixed: Signal<string | null>;
  readonly query: Signal<string>;
  readonly sort: Signal<TableSort | null>;
  /** Moves when other rows show, or the same in other words. */
  readonly revision: Signal<number>;
  /** The first row in view. */
  top: number;
}

const LOOK = 100;
/** By the path of the tab, those of lists with which one. */
const open = new Map<string, OpenTable>();

export const columnKey = ({ source, column }: TableColumnId) => `${source}:${column}`;
/** The columns in their order: the fixed one, then the others, those of a joined table after the one it is joined by. */
export function allColumns(of: OpenTable): TableColumn[] {
  const beside = (source: TableSource): TableColumn[] => source.columns.flatMap((column) => [
    column,
    ...of.sources().filter(({ from }) => from && columnKey(from) === columnKey(column.id)).flatMap(beside),
  ]);
  const all = of.sources().slice(0, 1).flatMap(beside);
  const isFixed = ({ id }: TableColumn) => columnKey(id) === of.fixed();
  return [...all.filter(isFixed), ...all.filter((column) => !isFixed(column))];
}
export const isShown = (of: OpenTable, { id }: TableColumn) => of.shown().has(columnKey(id));
export const shownColumns = (of: OpenTable): TableColumn[] => allColumns(of).filter((column) => isShown(of, column));

/** The table of the objects of `type`, read when it is not yet. */
export const tableOf = (archive: Archive, type: string, game: string, types: number) =>
  opened(tablePath(type), tablePath(type), archive, JSON.stringify([game, types]), () => archive.tableScan(type, game));

/** The table of a list of objects in the file `source` is the text of. */
export const listOf = (archive: Archive, source: ObjectText, list: LinkTarget, game: string, types: number) =>
  opened(`${list.path}\n${list.index}`, list.path, archive, JSON.stringify([game, types]), () => ({ run: () => source.listTable(list, game), done: 0, cancel() {} }));

function opened(id: string, tab: string, archive: Archive, key: string, start: () => OpenTable["task"]): OpenTable {
  const kept = new Set(untracked(allTabs).map(({ path }) => path));
  for (const [other, one] of open) {
    if (!kept.has(one.tab)) {
      one.task.cancel();
      open.delete(other);
    }
  }
  const known = open.get(id);
  if (known && known.archive === archive && known.key === key) return known;
  known?.task.cancel();
  const task = start();
  const own: OpenTable = {
    tab, key, archive, task, done: signal(0), table: signal(undefined), sources: signal([]), shown: signal(new Set()), fixed: signal("0:0"),
    query: signal(known ? untracked(known.query) : ""), sort: signal(null), revision: signal(0), top: 0,
  };
  open.set(id, own);
  void read(own);
  return own;
}

async function read(own: OpenTable) {
  const timer = setInterval(() => own.done.set(own.task.done), LOOK);
  const started = Date.now();
  try {
    const table = await own.task.run();
    batch(() => {
      if (table) take(own, table, 0);
      own.table.set(table);
    });
    if (table) console.info(`table: ${table.count} objects in ${Date.now() - started} ms`);
  } catch (error) {
    console.error("table", error);
    own.table.set(null);
  } finally {
    clearInterval(timer);
  }
}

/** Shows what there is in the table with the number `source`: the columns not all alike, or all of a table that has no such. */
function take(own: OpenTable, table: ObjectTable, source: number) {
  const sources = table.sources();
  const columns = sources.find((one) => one.source === source)?.columns ?? [];
  const varied = columns.filter(({ varies }) => varies);
  own.sources.set(sources);
  own.shown.update((shown) => new Set([...shown, ...(varied.length ? varied : columns).map(({ id }) => columnKey(id))]));
}

/** Has values show by their names: at once those told by numbers, those of GUIDs when it is known where they lead. */
export async function nameTable(own: OpenTable, languages: number[], isCurrent: () => boolean) {
  const table = untracked(own.table);
  if (!table) return;
  const name = async (links: ReturnType<typeof linksOf>) => {
    await table.name(links, languages);
    if (!isCurrent()) return;
    batch(() => {
      own.sources.set(table.sources());
      own.revision.update((revision) => revision + 1);
    });
  };
  const links = untracked(() => linksOf(own.archive));
  await name(links);
  const hasGuids = untracked(() => allColumns(own)).some(({ of, namesOthers }) => namesOthers && of == null);
  if (links || !hasGuids) return;
  const read = await readLinks(own.archive);
  if (read && isCurrent()) await name(read);
}

export async function arrangeTable(own: OpenTable, isCurrent: () => boolean) {
  const table = own.table();
  const [query, sort, columns] = [own.query(), own.sort(), shownColumns(own).map(({ id }) => id)];
  if (!table) return;
  await table.arrange(query, columns, sort?.by ?? null, sort?.descending ?? false);
  if (isCurrent()) own.revision.update((revision) => revision + 1);
}

/** Puts the objects of another table beside those a column names; tells whether there are any. */
export async function joinTable(own: OpenTable, from: TableColumnId, target: TableTarget): Promise<boolean> {
  const table = untracked(own.table);
  const source = await table?.join(from, target);
  if (table == null || source == null) return false;
  batch(() => {
    take(own, table, source);
    // Its own number is what it is joined by.
    const key = own.sources().find((one) => one.source === source)?.columns.find(({ path }) => path === target.key);
    if (key) showColumn(own, key.id, false);
  });
  return true;
}

export function leaveTable(own: OpenTable, source: number) {
  const table = untracked(own.table);
  if (!table) return;
  table.leave(source);
  batch(() => {
    own.sources.set(table.sources());
    const left = new Set(allColumns(own).map(({ id }) => columnKey(id)));
    own.shown.update((shown) => new Set([...shown].filter((key) => left.has(key))));
    const sort = own.sort();
    if (sort && !left.has(columnKey(sort.by))) own.sort.set(null);
  });
}

export const showColumn = (own: OpenTable, id: TableColumnId, show: boolean) => own.shown.update((shown) => {
  const next = new Set(shown);
  if (show) next.add(columnKey(id));
  else next.delete(columnKey(id));
  return next;
});
