// All objects of a type, or those of a list in a file, as a table: the columns that differ, others to pick, and beside a
// number or a GUID the fields of what it is of. Twice on a cell goes to its place in its file, or to the table of the
// list in it.
import { Clipboard, cleanup, computed, effect, keymap, signal, Text, untracked, View, type ViewRef } from "nsh";
import { Button as BaseButton, Menu as BaseMenu, type DataTableCellClass, type DataTableColumn, type DataTableRef, type DataTableSelection } from "nsh/base";
import { t } from "nsh/i18n";
import type { Archive, LinkTarget, ListStep, ObjectTable, ObjectText, TableCells, TableColumn, TablePlace } from "ree-native";

import { DataTable } from "@/components/ui/data-table";
import { MenuSeparator, menuPopup } from "@/components/ui/menu";
import { askUses } from "../links";
import { currentGame } from "../lists";
import { DEFAULT_SIZES, fontOf } from "../settings/fonts";
import { settings } from "../settings/store";
import { endFull, goToFile, goToList, goToTarget, lookAtTarget } from "../store";
import { allColumns, arrangeTable, columnKey, isShown, listOf, nameTable, showColumn, shownColumns, tableOf, type OpenTable } from "../tables";
import { isFull, setFull, typeName } from "../tabs";
import { typesArrived } from "../types";
import { Maximize, Minimize } from "../ui/glyphs";
import { ToolbarButton } from "../ui/toolbar";
import { Bar, countOf } from "./contentsParts";
import { ShortcutItem, shortcutLabel } from "./ExportItems";
import { formatCount, itemCount } from "./format";
import { wantedLanguages } from "./languages";
import { ColumnsButton, type ColumnsPage } from "./TableColumns";
import { menuPlace, useTools, type MenuPlace } from "./viewerParts";

/** Rows read in one call: those in view, and as many around them. */
const PAGE = 120;
const ROW_HEIGHT = 28;
/** How wide a column gets by itself, its room beside a text, and beside the title with its sort button. */
const WIDEST = 320;
const PADDING = 20;
const TITLE_PADDING = 40;
/** The rows whose texts tell how wide. */
const MEASURED = 200;
/** How wide `text` is in points of `size`, near enough: a wide character is as wide as high, others a little over half of it. */
const widthOf = (text: string, size: number) => {
  let width = 0;
  for (const char of text) width += char >= "\u2e80" ? size : size * 0.58;
  return width;
};

/** The row of the cell selected, from edge to edge, and its column, fainter but for the title. */
const ROW_LIT = "bg-primary/15";
const COLUMN_LIT = { cellClass: "bg-primary/5", headerClass: "bg-primary/20 text-foreground" };
const TABLE_CLASSES = {
  cellSelected: "border border-primary bg-primary/15 px-[7px]",
  selectionFill: "bg-primary/10",
  selectionOutline: "border border-primary",
  rowHeaderHighlighted: "text-foreground",
};

const KIND_CLASS: Record<TableCells["kinds"][number][number], string | null> = {
  plain: null,
  enum: "text-code-enum",
  message: "text-code-guid",
  guid: "text-code-guid",
  file: "text-accent-text",
  objects: "text-muted-foreground",
};

export function TableView(props: { archive: Archive; type: string }) {
  const own = computed(() => {
    const game = currentGame();
    return game == null ? null : tableOf(props.archive, props.type, game, typesArrived());
  });
  const message = () => {
    const now = own();
    if (now == null) return t("table.needsTypes");
    const table = now.table();
    if (table === undefined) return t("table.reading", { percent: Math.floor(now.done() * 100) });
    return table === null ? t("table.needsTypes") : null;
  };
  return (
    <If when={message()} else={<Each of={[own()!]}>{(now) => <Rows own={now()} table={now().table()!} />}</Each>}>
      {(text) => (
        <View class="flex-1 items-center justify-center">
          <Text class="text-(length:--text-body) text-muted-foreground">{text()}</Text>
        </View>
      )}
    </If>
  );
}

/** A list in the file on screen as a table, in place of the text `source`. */
export function ListTable(props: { archive: Archive; source: ObjectText; list: LinkTarget }) {
  const own = computed(() => {
    const game = currentGame();
    return game == null ? null : listOf(props.archive, props.source, props.list, game, typesArrived());
  });
  // One of more than one type is no table: the text shows it.
  effect(() => { if (own()?.table() === null) untracked(() => lookAtTarget(props.list)); });
  return (
    <>
      <Trail steps={props.source.trail(props.list)} list={props.list} />
      <Each of={own()?.table() ? [own()!] : []}>{(now) => <Rows own={now()} table={now().table()!} isList />}</Each>
    </>
  );
}

const STEP = "h-6 shrink-0 justify-center rounded-md px-1.5 hover:bg-hover active:bg-pressed";

/** What the list is in, each step to go to: another list as a table, the rest in the text. Of a long one the end shows. */
function Trail(props: { steps: ListStep[]; list: LinkTarget }) {
  return (
    <View class="h-8 flex-row items-center gap-0.5 pb-1 pe-2 ps-3">
      <View class="min-w-0 flex-1 flex-row items-center justify-end gap-0.5 overflow-hidden">
        <Each of={props.steps}>
          {(step, at) => (
            <>
              <If when={at() > 0}><Text class="shrink-0 text-(length:--text-small) text-subtle">/</Text></If>
              <If when={at() < props.steps.length - 1} else={<Text class="me-auto shrink-0 px-1.5 text-(length:--text-small) text-foreground">{step().name}</Text>}>
                <BaseButton class={STEP} accessibilityLabel={step().name} onPress={() => (step().isList ? goToList : goToTarget)(step().at)}>
                  <Text class="text-(length:--text-small) text-muted-foreground">{step().name}</Text>
                </BaseButton>
              </If>
            </>
          )}
        </Each>
      </View>
      <BaseButton class={STEP} accessibilityLabel={t("table.text")} onPress={() => goToTarget(props.list)}>
        <Text class="text-(length:--text-small) text-accent-text">{t("table.text")}</Text>
      </BaseButton>
    </View>
  );
}

type MenuAt = MenuPlace & { column: TableColumn; place: TablePlace | null };

/** The table, with its tools above it or, for a list of a file, in the file's own row. */
function Rows(props: { own: OpenTable; table: ObjectTable; isList?: boolean }) {
  const { own, table, isList } = untracked(() => props);
  let host: ViewRef;
  let grid: DataTableRef;
  /** All columns, those that do not show too: the table keeps their places. */
  const columns = computed(() => allColumns(own));
  const shown = computed(() => shownColumns(own));
  effect(() => {
    const wanted = wantedLanguages();
    let gone = false;
    nameTable(own, wanted, () => !gone).catch((error) => console.error("table", error));
    return () => { gone = true; };
  });
  effect(() => {
    let gone = false;
    arrangeTable(own, () => !gone).catch((error) => console.error("table", error));
    return () => { gone = true; };
  });

  const from = signal(untracked(() => Math.max(0, own.top - PAGE)));
  const page = computed(() => {
    void own.revision();
    const ids = shown().map(({ id }) => id);
    const keys = ids.map(columnKey);
    const places = new Map(columns().map(({ id }, at) => [columnKey(id), at]));
    const cells = table.cells(from(), from() + 3 * PAGE, ids);
    const classes: DataTableCellClass[] = [];
    const rows = cells.rows.map((texts, row) => Object.fromEntries(texts.map((text, at) => {
      const kind = cells.kinds[row][at];
      const look = KIND_CLASS[kind];
      if (look) classes.push({ row: from() + row, column: places.get(keys[at])!, class: look });
      return [keys[at], kind === "objects" ? itemCount(Number(text)) : text];
    })));
    return { rows, classes, length: table.length };
  });

  /** The titles: the last field of a path, or all of it where two would be alike. */
  const titles = computed(() => {
    const last = (path: string) => path.split(".").at(-1)!;
    const count = new Map<string, number>();
    const key = ({ id, path }: TableColumn) => `${id.source} ${last(path)}`;
    for (const column of columns()) count.set(key(column), (count.get(key(column)) ?? 0) + 1);
    return columns().map((column) => (count.get(key(column)) === 1 ? last(column.path) : column.path));
  });
  // The table's own `autoFit` fails when its rows change with its columns.
  const widths = computed(() => {
    const size = settings().fontSizes.table;
    const cells = table.cells(0, MEASURED, columns().map(({ id }) => id)).rows;
    return titles().map((title, at) => {
      // A few long ones do not make all the others far apart.
      const texts = cells.map((row) => widthOf(row[at], size) + PADDING).sort((a, b) => a - b);
      return Math.min((WIDEST * size) / DEFAULT_SIZES.table, Math.ceil(Math.max(widthOf(title, size) + TITLE_PADDING, texts[Math.floor(texts.length * 0.95)] ?? 0)));
    });
  });
  const definitions = computed((): DataTableColumn[] => columns().map((column, at) => ({
    key: columnKey(column.id),
    title: titles()[at],
    align: column.isNumeric && column.of == null ? "end" : "start",
    sortable: true,
    fixed: columnKey(column.id) === own.fixed(),
    hidden: !isShown(own, column),
    width: widths()[at],
    fitPadding: PADDING,
    minWidth: 48,
  })));
  /** Over the columns of joined tables their name; the tab has that of the first. */
  const groups = computed(() => {
    const sources = own.sources();
    if (sources.length < 2) return [];
    const spans: { source: number; label: string; span: number }[] = [];
    shown().forEach(({ id: { source } }, at) => {
      const last = spans.at(-1);
      // The fixed column scrolls apart from what is beside it.
      if (last?.source === source && !(at === 1 && columnKey(shown()[0].id) === own.fixed())) last.span++;
      else spans.push({ source, label: source ? typeName(sources.find((one) => one.source === source)!.typeName) : "", span: 1 });
    });
    return [spans.map(({ label, span }) => ({ label, span }))];
  });

  const selected = signal<DataTableSelection | null>(null);
  /** The rows and columns selected, ends included. */
  const range = () => {
    const now = selected();
    if (!now || !columns().length) return null;
    const last = columns().length - 1;
    if (now.range) {
      const { start, end } = now.range;
      return { rows: [Math.min(start.row, end.row), Math.max(start.row, end.row)], columns: [Math.min(start.column, end.column), Math.max(start.column, end.column)] };
    }
    if (now.row != null) return { rows: [now.row, now.row], columns: now.column == null ? [0, last] : [now.column, now.column] };
    return now.column == null ? null : { rows: [0, table.length - 1], columns: [now.column, now.column] };
  };
  const cross = computed(() => {
    const now = selected();
    return now?.row != null && now.column != null ? { row: now.row, column: now.column } : null;
  });
  const crossedColumns = computed(() => definitions().map((one, at) => (at === cross()?.column ? { ...one, ...COLUMN_LIT } : one)));
  const crossedRows = computed(() => {
    const at = (cross()?.row ?? -1) - from();
    return at < 0 || at >= page().rows.length ? [] : [...Array<string>(at).fill(""), ROW_LIT];
  });
  const copy = () => {
    const now = untracked(range);
    if (!now) return;
    const picked = untracked(columns).slice(now.columns[0], now.columns[1] + 1).filter((column) => isShown(own, column)).map(({ id }) => id);
    void Clipboard.writeText(table.copied(now.rows[0], now.rows[1] + 1, picked));
  };
  const placeAt = (row: number, column: number) => {
    const at = untracked(columns)[column];
    return at ? table.place(row, at.id) : null;
  };
  /** The cell last picked, for the line that says all of it. */
  const picked = computed(() => {
    void own.revision();
    const now = selected();
    const row = now?.range?.end.row ?? now?.row;
    const column = now?.range?.end.column ?? now?.column;
    if (row == null || column == null || row >= table.length) return null;
    const at = columns()[column];
    const place = at && table.place(row, at.id);
    return at && place ? { column: at, place } : null;
  });
  const go = (place: TablePlace | null, behind = false) => { if (place) (place.isList ? goToList : goToTarget)(place.at, behind); };
  const focused = signal(false);
  effect(() => {
    if (!focused()) return;
    return keymap.bind({
      "mod+c": copy,
      "mod+enter": () => go(untracked(picked)?.place ?? null, true),
    }, { overFocused: true });
  });
  /** The table keeps the columns it has in their order: in another it is a new one. */
  const order = computed(() => columns().map(({ id }) => columnKey(id)).join());
  const start = (ref: DataTableRef) => {
    grid = ref;
    selected.set(null);
    const { top } = own;
    if (top) queueMicrotask(() => ref.scrollToRow(top, false));
  };

  const panel = signal<ColumnsPage | null>(null);
  const menu = signal<MenuAt | null>(null);
  const join = (column: TableColumn) => panel.set({ join: column });
  /** Has the column a table was joined by in view, with what is beside it now. */
  const joined = ({ id }: TableColumn) => setTimeout(() => grid.scrollToColumn(columnKey(id), false));
  cleanup(() => menu.set(null));
  const tools = () => (
    <Bar query={own.query} count={(void own.revision(), countOf(table.length, table.count))}>
      <ColumnsButton own={own} page={panel()} onPage={(next) => panel.set(next)} onJoined={joined} />
    </Bar>
  );
  if (isList) useTools(tools);
  return (
    <>
      <If when={!isList}>
        <View class="h-9 flex-row items-center gap-1 pe-2 pb-2 ps-3">
          {tools()}
          <ToolbarButton size="sm" icon={isFull() ? Minimize : Maximize} label={isFull() ? t("viewer.restore") : t("viewer.fill")} onPress={() => (isFull() ? endFull() : setFull(true))} />
        </View>
      </If>
      <If when={!table.whole}>
        <Text class="px-4 pb-2 text-(length:--text-small) text-muted-foreground">{t("table.part", { count: formatCount(table.count) })}</Text>
      </If>
      <View ref={(ref) => { host = ref!; }} class="flex-1" onFocusIn={() => focused.set(true)} onFocusOut={() => focused.set(false)}>
        <Each of={[order()]}>{() => <DataTable
          ref={start}
          class="flex-1"
          style={{ borderWidth: 0, borderRadius: 0 }}
          accessibilityLabel={props.own.sources()[0]?.typeName}
          columns={crossedColumns()}
          rowClasses={crossedRows()}
          classes={TABLE_CLASSES}
          groups={groups()}
          data={page().rows}
          dataStart={from()}
          rowCount={page().length}
          cellClasses={page().classes}
          rowHeight={Math.round((ROW_HEIGHT * settings().fontSizes.table) / DEFAULT_SIZES.table)}
          fontSize={settings().fontSizes.table}
          fontFamily={fontOf("table", settings().fonts)}
          cellSelectable
          cellRangeSelectable
          movableColumns={false}
          sort={own.sort() ? { key: columnKey(own.sort()!.by), direction: own.sort()!.descending ? "descending" : "ascending" } : null}
          onSortChange={({ sort }) => {
            const by = sort && columns().find(({ id }) => columnKey(id) === sort.key);
            own.sort.set(by ? { by: by.id, descending: sort!.direction === "descending" } : null);
          }}
          onSelectionChange={(next) => selected.set(next)}
          onDoublePress={({ target }) => { if (target.row != null && target.column != null) go(placeAt(target.row, target.column)); }}
          onRowActivate={() => go(untracked(picked)?.place ?? null)}
          onVisibleRowsChange={({ range: { start, end } }) => {
            own.top = start;
            if (start < from() || end > from() + 3 * PAGE) from.set(Math.max(0, start - PAGE));
          }}
          onContextMenu={async ({ row, column, x, y }) => {
            const at = column == null ? null : columns()[column];
            const place = await host.measure();
            if (at && place) menu.set({ ...menuPlace(place, x, y), column: at, place: row == null ? null : table.place(row, at.id) });
          }}
          empty={<Text class="px-4 py-2 text-(length:--text-small) text-subtle">{t("contents.none")}</Text>}
        />}</Each>
        <If when={menu()}>
          {(now) => (
            <CellMenu
              at={now()}
              onClose={() => { menu.set(null); grid.clearMenuTarget(); }}
              onOpen={() => go(now().place)}
              onGo={() => goToTarget(now().place!.at)}
              onJoin={() => join(now().column)}
              isFixed={columnKey(now().column.id) === own.fixed()}
              onFix={(fix) => own.fixed.set(fix ? columnKey(now().column.id) : null)}
              onHide={() => showColumn(own, now().column.id, false)}
            />
          )}
        </If>
      </View>
      <View class="h-8 flex-row items-center gap-3 px-4">
        <If when={picked()}>
          {(now) => (
            <>
              <Text class="max-w-80 shrink-0 font-mono text-(length:--text-small) text-subtle line-clamp-1">{now().column.path}</Text>
              <View class="flex-1" selectable><Text class="text-(length:--text-small) text-foreground line-clamp-1">{said(now().place, !isList)}</Text></View>
            </>
          )}
        </If>
      </View>
    </>
  );
}

/** All there is to a cell, on one line, with the file it is in when they are of many. */
const said = ({ details, at }: TablePlace, inFile: boolean) => {
  const { value, number, guid, message, file } = details;
  const text = message && guid ? message.text : number != null ? `${value} = ${number}` : value;
  return [text, message?.name, guid, file && file.node == null ? t("contents.missing") : null, inFile ? at.path.split("/").at(-1) : null].filter(Boolean).join("  ·  ").replace(/\s*\n\s*/g, " ");
};

function CellMenu(props: { at: MenuAt; onClose: () => void; onOpen: () => void; onGo: () => void; onJoin: () => void; isFixed: boolean; onFix: (fix: boolean) => void; onHide: () => void }) {
  const chrome = menuPopup();
  const details = () => props.at.place?.details;
  const leads = () => {
    const now = details();
    if (now?.file?.node != null) return { label: t("contents.openFile"), go: () => goToFile(now.file!.node!) };
    return now?.leadsTo ? { label: t(now.message ? "links.openMessage" : "links.open"), go: () => goToTarget(now.leadsTo!) } : null;
  };
  return (
    <BaseMenu
      defaultOpen
      align={props.at.align}
      placement={props.at.side}
      trigger={<View class="absolute" style={{ left: props.at.x, top: props.at.y, width: 1, height: 1 }} />}
      onClose={props.onClose}
      popupStyle={chrome.popupStyle}
      popupStartingStyle={chrome.popupStartingStyle}
      popupEndingStyle={chrome.popupEndingStyle}
      backdropStyle={chrome.backdropStyle}
    >
      <If when={props.at.place}>
        <If when={props.at.place?.isList}><ShortcutItem label={t("table.openList")} keys="Enter" onSelect={props.onOpen} /></If>
        <ShortcutItem label={t("table.goTo")} keys={props.at.place?.isList ? undefined : "Enter"} onSelect={props.onGo} />
        <If when={leads()}>{(now) => <ShortcutItem label={now().label} onSelect={now().go} />}</If>
        <If when={details()?.guid && details()!.others}>
          <ShortcutItem label={t("links.find")} onSelect={() => askUses(details()!.guid!, details()!.message?.text || details()!.message?.name)} />
        </If>
        <MenuSeparator />
        <ShortcutItem label={t("contents.copyValue")} keys={shortcutLabel("C")} onSelect={() => void Clipboard.writeText(details()?.value ?? "")} />
        <MenuSeparator />
      </If>
      <If when={props.at.column.namesOthers}><ShortcutItem label={t("table.join")} onSelect={props.onJoin} /></If>
      <ShortcutItem label={t(props.isFixed ? "table.unfix" : "table.fix")} onSelect={() => props.onFix(!props.isFixed)} />
      <ShortcutItem label={t("table.hide")} onSelect={props.onHide} />
    </BaseMenu>
  );
}
