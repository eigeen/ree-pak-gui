// The listing of the current place: a virtualized table that asks Rust for the rows in view. A flat listing (a pak's
// files, a search) adds the folder each row is in.
import { effect, Text, token, untracked, View, resource, signal } from "nsh";
import { DataTable, type DataTablePress, type DataTableRef } from "nsh/base";
import { ChevronDown, ChevronUp, File, Folder, Icon } from "@/lib/ui/icons";
import { t } from "nsh/i18n";
import type { Row, SortKey } from "ree-native";

import {
  clearSelection,
  currentArchive,
  currentFilter,
  currentListing,
  currentPlace,
  currentSort,
  dropListing,
  extendSelection,
  requestedFocus,
  reveal,
  selectionChanged,
  selectRow,
  showListing,
  toggleRow,
  toggleSort,
} from "../store";
import { formatSize } from "./format";

/** Rows fetched beyond those in view, so a short scroll needs no new fetch. */
const PAGE_MARGIN = 100;

export function FileTable(props: { onLength?: (length: number) => void }) {
  let table: DataTableRef | undefined;
  const page = signal<{ start: number; rows: Row[] }>({ start: 0, rows: [] });

  // Loads the place's listing; it reaches the screen only through `showListing`, so nothing acts on a listing that
  // a newer place, filter or sort has replaced. The listing on screen goes along: Rust keeps its selection when the
  // source and filter are the same (a re-sort).
  const loaded = resource(
    () => {
      const archive = currentArchive();
      return archive ? { archive, place: currentPlace(), filter: currentFilter(), sort: currentSort() } : null;
    },
    ({ archive, place, filter, sort }) => archive.query(place, filter, sort.key, sort.descending, untracked(currentListing)),
  );
  effect(() => {
    const next = loaded();
    if (loaded.loading()) return;
    // A failed query (a pattern that is not a regular expression) leaves no stale rows behind its message.
    if (loaded.error() !== undefined) untracked(dropListing);
    else if (next) untracked(() => showListing(next));
  });
  const listing = currentListing;

  effect(() => props.onLength?.(listing()?.length ?? 0));

  /** Fetches rows `from` to `to` with a margin around them, in one call. */
  const loadRows = (from: number, to: number) => {
    const current = listing();
    if (!current) return;
    const start = Math.max(0, from - PAGE_MARGIN);
    page.set({ start, rows: current.rows(start, to + PAGE_MARGIN) });
  };

  // The selection changed: fetch the same page again for its marks (one call, the page's rows only).
  effect(() => {
    selectionChanged();
    untracked(() => {
      const current = listing();
      const { start, rows } = page();
      if (current && rows.length > 0) page.set({ start, rows: current.rows(start, start + rows.length) });
    });
  });

  effect(() => {
    const focus = requestedFocus();
    if (focus == null) return;
    untracked(() => {
      loadRows(focus.row, focus.row);
      if (focus.select) table?.select({ row: focus.row });
      else if (listing()?.length) table?.scrollToRow(focus.row, false);
      // Search results come in while the user types: the keyboard stays in the search field.
      if (!("search" in currentPlace())) table?.focus();
    });
  });

  const rowAt = (row: number): Row | undefined => page().rows[row - page().start];

  // A folder opens; in a flat listing a file opens its folder too, with the file selected.
  const open = (row: number) => {
    const target = rowAt(row);
    if (target && (target.isDir || listing()?.flat)) reveal(target.node);
  };

  const press = (event: DataTablePress) => {
    if (event.control || event.shift) {
      if (event.control) toggleRow(event.row);
      else extendSelection(event.row);
      // The table leaves modifier presses to the app; move its keyboard cursor too (no selection event).
      table?.select({ row: event.row });
    } else {
      selectRow(event.row);
    }
  };

  // Every column sorts by a press of its title; the title shows a chevron only for the column sorted by.
  // The folder column sorts by nothing of its own: a press of its title sorts by name. A pak's own files all come
  // from that pak, so its listing has no pak column. A search's columns fit the listing's default width (the
  // window's 1280 points less both side panes); the name and folder columns take what is left over.
  const columns = (layout: Layout) => {
    const flat = layout !== "folder";
    const search = layout === "search";
    return [
      { key: "name", title: t("browser.column.name"), width: search ? 200 : flat ? 240 : 280, grow: 1 },
      ...(flat ? [{ key: "folder", title: t("browser.column.folder"), width: search ? 150 : 200, grow: 1 }] : []),
      { key: "kind", title: t("browser.column.kind"), width: flat ? 64 : 80 },
      { key: "size", title: t("browser.column.size"), width: flat ? 80 : 90, align: "end" as const },
      ...(layout === "pak" ? [] : [{ key: "pak", title: t("browser.column.pak"), width: search ? 170 : 200 }]),
    ];
  };

  const data = () =>
    page().rows.map((row) => ({
      name: row.name,
      folder: row.folder,
      kind: row.isDir ? t("browser.kind.folder") : row.kind,
      size: formatSize(row.size),
      // As the sidebar names them: `re_chunk_000`, a patch with its full name.
      pak: row.pak.replace(/\.pak$/i, ""),
    }));

  const emptyText = () => {
    const place = currentPlace();
    if (loaded.error() !== undefined) return "search" in place && place.search.regex ? t("search.invalid") : String(loaded.error());
    if (listing() == null) return t("browser.loading");
    if (currentFilter()) return t("filter.empty");
    return "folder" in currentPlace() ? t("browser.empty") : t("search.empty");
  };

  // Each layout has its own columns; the table is made again for each, as it keeps its columns by position.
  const view = (layout: Layout) => (
    <DataTable
      ref={(ref) => {
        table = ref;
      }}
      columns={columns(layout)}
      data={data()}
      dataStart={page().start}
      rowCount={listing()?.length ?? 0}
      rowHeight={28}
      fontSize={13}
      columnSelectable={false}
      selectOnModifierPress={false}
      movableColumns={false}
      sort={{ key: currentSort().key, direction: currentSort().descending ? "descending" : "ascending" }}
      rowClasses={page().rows.map((row) => (row.selected ? "bg-selection" : ""))}
      class="flex-1"
      // Finder's list: rows run edge to edge (a run of selected rows is one block), a hairline under the titles,
      // quiet stripes, the selection in the accent. The name column keeps the room the edge no longer gives.
      classes={{
        header: "border-b border-border",
        headerCell: "px-0",
        rowOdd: "bg-stripe",
        rowSelected: "bg-selection",
        cell: "px-0",
        resizeHandle: "bg-transparent group-hover:bg-border group-active:bg-primary",
      }}
      accessibilityLabel={t("browser.table")}
      onVisibleRowsChange={({ range }) => {
        const { start, rows } = page();
        if (range.start < start || range.end > start + rows.length) loadRows(range.start, range.end);
      }}
      onSelectionChange={({ selection }) => {
        if (selection?.row != null) selectRow(selection.row);
        else if (selection == null) clearSelection();
      }}
      onRowPress={press}
      onRowActivate={({ row }) => open(row)}
      onDoublePress={({ target }) => target.row != null && open(target.row)}
      onColumnPress={({ column }) => {
        const key = columns(layout)[column].key;
        toggleSort((key === "folder" ? "name" : key) as SortKey);
      }}
      renderHeaderCell={(header) => {
        const end = header.key === "size";
        const chevron = header.sort ? (
          <Icon icon={header.sort === "descending" ? ChevronDown : ChevronUp} size={12} tint={token("foreground") as string} />
        ) : null;
        return (
          <View class={`flex-1 flex-row items-center gap-1 pe-2 ${header.key === "name" ? "ps-4" : "ps-2"} ${end ? "justify-end" : ""}`}>
            {end && chevron}
            <Text class={`text-xs line-clamp-1 ${header.sort ? "text-foreground" : "text-muted-foreground"}`}>{header.title}</Text>
            {!end && chevron}
          </View>
        );
      }}
      renderCell={(cell) => {
        const row = rowAt(cell.row);
        // A selected row is the accent: its text and icon turn to the accent's own ink.
        const ink = row?.selected ? "text-selection-foreground" : cell.key === "name" ? "text-foreground" : "text-muted-foreground";
        return cell.key === "name" ? (
          <View class="flex-1 flex-row items-center gap-1.5 ps-4 pe-2">
            <Icon
              icon={row?.isDir ? Folder : File}
              size={16}
              weight={1.5}
              tint={(row?.selected ? token("selection-foreground") : row?.isDir ? token("primary") : token("muted-foreground")) as string}
            />
            <Text class={`flex-1 text-[13px] line-clamp-1 ${ink}`}>{cell.text}</Text>
          </View>
        ) : (
          <View class={`flex-1 flex-row items-center px-2 ${cell.key === "size" ? "justify-end" : ""}`}>
            <Text class={`text-[13px] line-clamp-1 ${ink}`}>{cell.text}</Text>
          </View>
        );
      }}
      empty={
        <View class="flex-1 items-center justify-center">
          <Text class="text-[13px] text-muted-foreground">{emptyText()}</Text>
        </View>
      }
    />
  );

  const layout = (): Layout => (!listing()?.flat ? "folder" : "pak" in currentPlace() ? "pak" : "search");
  return (
    <If when={layout() !== "folder"} else={view("folder")}>
      <If when={layout() === "pak"} else={view("search")}>
        {view("pak")}
      </If>
    </If>
  );
}

/** A folder's listing; a search's, flat with the folder of each file; a pak's, flat with no pak column. */
type Layout = "folder" | "search" | "pak";
