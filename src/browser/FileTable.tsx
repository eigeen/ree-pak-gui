// The listing of the current place: a virtualized list that asks Rust for the rows it shows. A folder's listing is an
// outline, as Finder's list view: a folder opens in place with its items under it, pushing the rows past them down.
// A flat listing (a pak's files, a search) adds the folder each row is in.
//
// It is nsh's `List` and not its `DataTable`: the table lays its rows out at once, while a list keyed by node moves
// each row's cell, so a folder opening in place animates as one push (`LayoutAnimation`).
import {
  createAnimatedValue,
  effect,
  keymap,
  LayoutAnimation,
  List,
  reduceMotion,
  Scroll,
  signal,
  Text,
  token,
  untracked,
  View,
  type AnimatedNode,
  type JSX,
  type ListRef,
  type ReadonlyListSource,
  type ViewRef,
} from "nsh";
import { Button as BaseButton, ContextMenu, Scrollbar } from "nsh/base";
import { t } from "nsh/i18n";
import type { Listing, Row, SortKey } from "ree-native";

import { menuPopup, MenuSeparator } from "@/components/ui/menu";
import { ChevronDown, ChevronRight, ChevronUp, File, Folder, Icon } from "@/lib/ui/icons";
import { EASING_BEZIERS } from "@/lib/ui/schema";
import { animate, EASINGS, motion } from "@/lib/ui/theme";
import {
  clearSelection,
  copySelectedPaths,
  currentArchive,
  currentQueryFilter,
  currentListing,
  currentPlace,
  currentSearchOptions,
  currentSort,
  currentTextFilter,
  extendSelection,
  requestedFocus,
  reveal,
  selectionChanged,
  selectRow,
  setExpanded,
  toggleRow,
  toggleSort,
  viewRow,
  goToFile,
} from "../store";
import { ExportItems, shortcutLabel, ShortcutItem } from "./ExportItems";
import { formatSize, itemCount } from "./format";
import { createBoxSelect } from "./boxSelect";
import { listingError } from "./listing";
import { turns } from "../ui/motion";
import { SCROLLBAR_SIZE, VERTICAL_BAR } from "../ui/scrollbars";
import { isBookmarked, toggleBookmark } from "../bookmarks";
import { createHoverPreview, HoverPreview } from "./HoverPreview";
import { createFind, FindBar, FindMarks, Marked } from "./FindBar";

export function FileTable() {
  let list: ListRef | undefined;
  /** The list again, for its scroll bar. */
  const scroller = signal<ListRef | undefined>(undefined);
  let host: ViewRef | undefined;
  const listing = currentListing;

  // What the list shows: a snapshot of the listing, made again when the listing changes. A folder opened or closed
  // in place names the rows that came or went, so the list moves the rest instead of starting over. The selection is
  // read by each row in view, so selecting rebuilds nothing.
  const shown = signal<Snapshot | null>(null);
  /** The folder last opened or closed here, so the next listing knows which rows came or went. */
  let toggled: { node: number; open: boolean } | null = null;

  // The items of a folder opening show as an edge passing down over them, as fast as the rows past them are pushed:
  // where rows are pushed their top edge is that edge, and past the last row the items show the same way. A folder
  // with no rows past it closes the other way, the edge going up, before its items leave.
  const edge = createAnimatedValue(1);
  const fold = signal<Fold | null>(null);
  /** The rows `from` to `to`, as many shown at once as fit in view, that an edge passes over. */
  const foldOver = (from: number, to: number): Fold => ({ from, to, span: Math.max(1, Math.min(to - from, Math.ceil(viewport / ROW_HEIGHT))) });
  /** A row's opacity while an edge passes over it. */
  const fade = (row: number) => {
    const now = fold();
    if (!now || row < now.from || row >= now.to) return undefined;
    const at = Math.min(row - now.from, now.span - 1);
    return edge.interpolate({ inputRange: [at / now.span, (at + 1) / now.span], outputRange: [0, 1], extrapolate: "clamp" as const });
  };

  effect(() => {
    const next = listing();
    untracked(() => {
      const before = shown()?.listing;
      const change = toggled;
      toggled = null;
      let splice: Splice | undefined;
      if (next && before && change) {
        const within = change.open ? next : before;
        const row = within.rowOf(change.node);
        const count = row == null ? 0 : within.subtreeEnd(row) - row - 1;
        // Two folders toggled before the first listing came: the rows moved by more than this one span, so no
        // splice describes them.
        if (row != null && next.length - before.length === (change.open ? count : -count)) {
          splice = change.open ? [row + 1, 0, count] : [row + 1, count, 0];
          if (count > 0 && !reduceMotion()) {
            LayoutAnimation.configureNext(pushing());
            if (change.open) {
              edge.set(0);
              fold.set(foldOver(row + 1, row + 1 + count));
              void animate(edge, 1, enter()).then(() => fold.set(null));
            }
          }
        }
      }
      cursor = next?.anchorRow ?? null;
      shown.set(next ? snapshot(next, splice) : null);
    });
  });
  /** The row the keyboard is on: the last one pressed or moved to. */
  let cursor: number | null = null;
  /** Where the list is scrolled and how tall its viewport is, to bring a row into view only when it is not. */
  let offset = 0;
  let viewport = 0;

  /** Scrolls row `row` into view, as little as it takes. */
  const bringIntoView = (row: number) => {
    // Not laid out yet: the first layout brings the cursor in.
    if (viewport === 0) return;
    const top = row * ROW_HEIGHT;
    if (top < offset) list?.scrollToOffset({ offset: top, animated: false });
    else if (top + ROW_HEIGHT > offset + viewport) list?.scrollToOffset({ offset: top + ROW_HEIGHT - viewport, animated: false });
  };

  effect(() => {
    const focus = requestedFocus();
    if (focus == null) return;
    untracked(() => {
      cursor = focus.row;
      if (listing()?.length) bringIntoView(focus.row);
      if (focus.keyboard !== false) host?.focus();
    });
  });

  // A drag over the rows selects the ones its box spans; the keyboard goes on from the row it ended on.
  const box = createBoxSelect(
    {
      rowHeight: ROW_HEIGHT,
      offset: () => offset,
      viewport: () => viewport,
      scrollTo: (next) => {
        offset = next;
        list?.scrollToOffset({ offset: next, animated: false });
      },
    },
    (row) => {
      cursor = row;
      host?.focus();
    },
  );

  const preview = createHoverPreview();

  /** Whether row `row` is selected (none past either end), read again when the selection changes. */
  const isSelected = (row: number) => {
    selectionChanged();
    const listing = shown()?.listing;
    return listing != null && row >= 0 && row < listing.length && listing.isSelected(row);
  };

  const rowAt = (row: number): Row | undefined => {
    const now = shown();
    return now && row < now.listing.length ? now.at(row) : undefined;
  };

  // A folder opens, a file stays in a tab of its own.
  const open = (row: number) => {
    const target = rowAt(row);
    if (target) target.isDir ? reveal(target.node) : goToFile(target.node);
  };

  /** Opens folder row `row` in place or closes it; `follow` keeps the keyboard cursor on the selection (the arrows). */
  const toggleFolder = (row: number, follow: boolean) => {
    const current = listing();
    const target = rowAt(row);
    if (!current || current.flat || !target?.isDir) return;
    const end = current.subtreeEnd(row);
    const anchor = current.anchorRow;
    // A selection inside a folder that closes passes to the folder: the cursor goes with it.
    const inside = anchor != null && anchor > row && anchor < end;
    const commit = () => {
      toggled = { node: target.node, open: !target.expanded };
      setExpanded(target.node, !target.expanded, follow || (target.expanded && inside));
    };
    // No rows past it move up over its items: they go first, the edge going up.
    if (!target.expanded || end < current.length || end === row + 1 || reduceMotion() || fold()) {
      commit();
      return;
    }
    edge.set(1);
    fold.set(foldOver(row + 1, end));
    void animate(edge, 0, exit()).then(() => {
      // The listing changed under the motion (another place, a re-sort): the folder is no longer this one to close.
      if (listing() === current) commit();
      fold.set(null);
    });
  };

  /** Moves the keyboard to row `row`: it alone is selected, or with `extend` the rows from the anchor to it. */
  const moveTo = (row: number, extend = false) => {
    const length = listing()?.length ?? 0;
    if (length === 0) return;
    const next = Math.max(0, Math.min(length - 1, row));
    cursor = next;
    if (extend) extendSelection(next);
    else selectRow(next);
    bringIntoView(next);
  };
  const by = (rows: number, extend = false) => () => moveTo(cursor == null ? 0 : cursor + rows, extend);
  const finder = createFind(listing, () => cursor, (row) => moveTo(row));
  // As in Directory Opus, typing over the list finds in it, without a press to give it the focus first; a text field with
  // the focus keeps its keys.
  const hovered = signal(false);
  effect(() => {
    if (!hovered() || finder.found()) return;
    const off = Object.entries(TYPED).map(([keystroke, char]) =>
      keymap.bind(keystroke, () => untracked(() => !finder.found() && finder.open(char)), { when: "notEditing" }),
    );
    return () => off.forEach((unbind) => unbind());
  });
  // The text the names are marked with: what is being found, else the filter or the search, when it is plain text.
  const mark = () => {
    const finding = finder.found();
    if (finding) return finding.text || null;
    if (currentSearchOptions().regex) return null;
    const place = currentPlace();
    return ("search" in place ? place.search.text : currentTextFilter()) || null;
  };
  const pageRows = () => Math.max(1, Math.floor(viewport / ROW_HEIGHT) - 1);

  // Right opens the folder at the cursor; Left closes it, or goes to the folder the row is listed under.
  const step = (key: "left" | "right") => {
    const current = listing();
    if (!current || current.flat || cursor == null || current.selectedCount === 0) return;
    const target = rowAt(cursor);
    if (target?.isDir && target.expanded === (key === "left")) {
      toggleFolder(cursor, true);
      return;
    }
    const parent = key === "left" ? current.parentRow(cursor) : null;
    if (parent != null) moveTo(parent);
  };

  // The keys act on the list while it has the focus; the list would scroll with the arrows otherwise.
  const focused = signal(false);
  effect(() => {
    if (!focused()) return;
    return keymap.bind(
      {
        up: by(-1),
        down: by(1),
        "shift+up": by(-1, true),
        "shift+down": by(1, true),
        pageup: () => by(-pageRows())(),
        pagedown: () => by(pageRows())(),
        home: () => moveTo(0),
        end: () => moveTo(Number.MAX_SAFE_INTEGER),
        "shift+home": () => moveTo(0, true),
        "shift+end": () => moveTo(Number.MAX_SAFE_INTEGER, true),
        enter: () => cursor != null && open(cursor),
        space: () => cursor != null && viewRow(cursor),
        left: () => step("left"),
        right: () => step("right"),
        escape: clearSelection,
        "mod+c": () => void copySelectedPaths(),
      },
      { when: "notEditing", overFocused: true },
    );
  });

  /** A press on row `row`: alone, with the toggle modifier, or extending from the anchor; twice opens it. */
  const press = (row: number, event: { modifiers: { control: boolean; platform: boolean; shift: boolean }; clickCount: number }) => {
    host?.focus();
    preview.hide();
    if (event.clickCount === 2) {
      open(row);
      return;
    }
    cursor = row;
    if (event.modifiers.control || event.modifiers.platform) toggleRow(row);
    else if (event.modifiers.shift) extendSelection(row);
    else selectRow(row);
  };

  /** A context menu opens on row `row`: it acts on the selection, which takes the row unless it holds it already. */
  const menuOn = (row: number) => {
    host?.focus();
    preview.hide();
    if (isSelected(row)) return;
    cursor = row;
    selectRow(row);
  };

  const layout = (): Layout => (!listing()?.flat ? "folder" : "pak" in currentPlace() ? "pak" : "search");

  // Every column sorts by a press of its title; the title shows a chevron only for the column sorted by. The folder
  // column sorts by nothing of its own: a press of its title sorts by name. A pak's own files all come from that pak,
  // so its listing has no pak column. Every column keeps the width it is dragged to while the app runs, the ones after
  // it moving along; past the table's width the columns scroll sideways. Until it is dragged, the name column takes
  // what the others leave of the table. A narrow table leaves out the last columns first, down to the name alone.
  const widths = signal<Record<string, number>>({});
  const table = signal({ width: 0, height: 0 });
  const tableWidth = () => table().width;
  const columns = (): Column[] => {
    const now = layout();
    const flat = now !== "folder";
    const search = now === "search";
    const width = (key: string, initial: number) => widths()[`${now}.${key}`] ?? initial;
    const all: (Column & { leaves: number })[] = [
      ...(flat ? [{ key: "folder", title: t("browser.column.folder"), width: width("folder", search ? 130 : 200), leaves: 3 }] : []),
      { key: "kind", title: t("browser.column.kind"), width: width("kind", flat ? 64 : 80), leaves: 2 },
      { key: "size", title: t("browser.column.size"), width: width("size", flat ? 80 : 90), end: true, leaves: 1 },
      ...(now === "pak" ? [] : [{ key: "pak", title: t("browser.column.pak"), width: width("pak", search ? 130 : 170), leaves: 0 }]),
    ];
    let rest = all;
    while (rest.length && 2 * INSET + LEAST_NAME + rest.reduce((sum, column) => sum + column.width, 0) > tableWidth()) {
      const first = Math.min(...rest.map(({ leaves }) => leaves));
      rest = rest.filter(({ leaves }) => leaves !== first);
    }
    const left = tableWidth() - 2 * INSET - rest.reduce((sum, column) => sum + column.width, 0);
    const name = widths()[`${now}.name`] ?? Math.max(MIN_COLUMN, Math.floor(left));
    return [{ key: "name", title: t("browser.column.name"), width: name }, ...rest];
  };
  const contentWidth = () => Math.max(tableWidth(), columns().reduce((sum, column) => sum + column.width, 2 * INSET));
  const sideways = () => contentWidth() > tableWidth();
  const resize = (key: string, width: number) =>
    widths.update((all) => ({ ...all, [`${layout()}.${key}`]: Math.max(MIN_COLUMN, Math.round(width)) }));

  const emptyText = () => {
    const place = currentPlace();
    const error = listingError();
    if (error !== undefined) return "search" in place && place.search.regex ? t("search.invalid") : String(error);
    if (listing() == null) return t("browser.loading");
    if (currentQueryFilter()) return t("filter.empty");
    return "folder" in place ? t("browser.empty") : t("search.empty");
  };

  return (
    <View
      ref={(ref) => {
        host = ref;
      }}
      class="flex-1"
      focusable
      accessibilityLabel={t("browser.table")}
      onFocusIn={() => focused.set(true)}
      onFocusOut={() => focused.set(false)}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => {
        hovered.set(false);
        preview.hide();
      }}
      onKeyDown={(event) => {
        const { control, platform, alt, altGraph } = event.modifiers;
        if (finder.found() || event.defaultPrevented || ((control || alt) && !altGraph) || platform) return;
        if (event.key.length === 1 && event.key !== " ") finder.open(event.key);
      }}
    >
      <Scroll
        horizontal
        class="flex-1"
        onLayout={(event) => table.set({ width: event.bounds.size.width, height: event.bounds.size.height })}
      >
        <View style={{ width: contentWidth(), height: Math.max(0, table().height - (sideways() ? SCROLLBAR_SIZE : 0)) }}>
          <Header columns={columns()} outline={layout() === "folder"} onResize={resize} />
          <View ref={box.setHost} class="flex-1 overflow-hidden" {...box.handlers}>
            <List
              ref={(ref) => {
                list = ref;
                scroller.set(ref ?? undefined);
              }}
              class="flex-1"
              scrollbar={false}
              each={shown() ?? NO_ROWS}
              keyExtractor={(row) => String(row.node)}
              estimatedItemSize={ROW_HEIGHT}
              onScroll={(event) => {
                offset = event.offset.y;
              }}
              onLayout={(event) => {
                const first = viewport === 0;
                viewport = event.bounds.size.height;
                if (first && cursor != null) bringIntoView(cursor);
              }}
              empty={
                <View class="flex-1 items-center justify-center py-16">
                  <Text class="text-(length:--text-body) text-muted-foreground">{emptyText()}</Text>
                </View>
              }
            >
              {(row, index) => (
                <RowView
                  row={row()}
                  index={index()}
                  selected={isSelected(index())}
                  joinsAbove={isSelected(index() - 1)}
                  joinsBelow={isSelected(index() + 1)}
                  opacity={fade(index())}
                  columns={columns()}
                  outline={layout() === "folder"}
                  mark={mark()}
                  onPress={(event) => press(index(), event)}
                  onToggle={() => toggleFolder(index(), false)}
                  onEnter={(at) => preview.enter(row(), at)}
                  onLeave={() => preview.leave(row())}
                  onMenu={() => menuOn(index())}
                  menu={() => <RowMenu row={row()} flat={layout() !== "folder"} />}
                />
              )}
            </List>
            <If when={box.rect()}>
              {(rect) => (
                <View class="absolute rounded border border-primary" style={{ left: rect().x, top: rect().y, width: rect().width, height: rect().height, pointerEvents: "none" }}>
                  <View class="absolute inset-0 bg-selected" />
                </View>
              )}
            </If>
          </View>
        </View>
      </Scroll>
      {/* At the table's edge, not the list's, which can be off to the right with the columns. */}
      <View class="absolute end-0" style={{ top: HEADER, bottom: sideways() ? SCROLLBAR_SIZE : 0, width: SCROLLBAR_SIZE }}>
        <Scrollbar scroll={scroller()} accessibilityLabel={t("browser.scrollbar")} mode="always" minThumbLength={32} {...VERTICAL_BAR} />
      </View>
      <If when={preview.shown()}>
        {(now) => <HoverPreview archive={currentArchive()!} node={now().node} at={now().at} />}
      </If>
      <If when={finder.found()}>
        {(found) => (
          <>
            <FindMarks rows={found().rows} length={listing()?.length ?? 0} rowHeight={ROW_HEIGHT} top={HEADER} height={Math.max(0, table().height - HEADER - (sideways() ? SCROLLBAR_SIZE : 0))} />
            <FindBar
              found={found()}
              onChange={finder.change}
              onStep={finder.step}
              onClose={() => {
                finder.close();
                host?.focus();
              }}
            />
          </>
        )}
      </If>
    </View>
  );
}

/** The column titles: a press sorts, a drag of a title's end edge resizes its column, the columns after it moving along. */
function Header(props: { columns: Column[]; outline: boolean; onResize: (key: string, width: number) => void }) {
  return (
    <View class="flex-row" style={{ height: HEADER, paddingHorizontal: INSET }}>
      <Each of={props.columns.map((column) => column.key)}>
        {(key) => {
          // By key: a column's cell outlives the width it is dragged to, and so does the drag.
          const column = () => byKey(props.columns, key());
          const sorted = () => (currentSort().key === column().key ? currentSort() : null);
          const chevron = () => {
            const sort = sorted();
            return sort ? <Icon icon={sort.descending ? ChevronDown : ChevronUp} size={12} tint={token("foreground") as string} /> : null;
          };
          let from: { x: number; key: string; width: number } | null = null;
          return (
            <View style={cellBox(column())} class="flex-row">
              <BaseButton
                accessibilityLabel={column().title}
                style={column().key === "name" ? { paddingStart: props.outline ? NAME_TEXT_OUTLINE : NAME_TEXT_FLAT } : undefined}
                onPress={() => toggleSort((column().key === "folder" ? "name" : column().key) as SortKey)}
                class={`flex-1 flex-row items-center gap-1 pe-2 ${column().key !== "name" ? "ps-2" : ""} ${column().end ? "justify-end" : ""}`}
              >
                {column().end && chevron()}
                <Text class={`text-(length:--text-small) line-clamp-1 ${sorted() ? "text-foreground" : "text-subtle"}`}>{column().title}</Text>
                {!column().end && chevron()}
              </BaseButton>
              <View
                accessibilityLabel={t("browser.resizeColumn")}
                class="group w-1.5 items-center"
                style={{ cursor: "col-resize" }}
                onStartShouldSetResponder={() => true}
                onResponderGrant={(event) => {
                  from = { x: event.pageX, key: column().key, width: column().width };
                  return true;
                }}
                onResponderMove={(event) => from && props.onResize(from.key, from.width + event.pageX - from.x)}
                onResponderRelease={() => {
                  from = null;
                }}
              >
                <View class="my-2 w-px flex-1 bg-transparent group-hover:bg-input group-active:bg-primary" />
              </View>
            </View>
          );
        }}
      </Each>
    </View>
  );
}

/** One row: the pointer's wash or the selection behind it, and a cell per column. An outline indents the name by depth, the
 * disclosure in the indent so the icons of one level line up whether they open or not. */
function RowView(props: {
  row: Row;
  index: number;
  selected: boolean;
  /** The rows above and below are selected too: one selection, rounded at its ends only. */
  joinsAbove: boolean;
  joinsBelow: boolean;
  /** While a folder opens or closes over it. */
  opacity: AnimatedNode | undefined;
  columns: Column[];
  outline: boolean;
  /** Text to mark in the name. */
  mark: string | null;
  onPress: (event: { modifiers: { control: boolean; platform: boolean; shift: boolean }; clickCount: number }) => void;
  onToggle: () => void;
  /** The pointer came onto it, with where in the window its preview goes, or left it. */
  onEnter: (at: { x: number; y: number }) => void;
  onLeave: () => void;
  /** Its context menu is opening. */
  onMenu: () => void;
  menu: () => JSX.Element;
}) {
  const selected = () => props.selected;
  const text = (key: string) => {
    const row = props.row;
    if (key === "folder") return row.folder;
    if (key === "kind") return row.isDir ? itemCount(row.childCount) : row.kind;
    if (key === "size") return formatSize(row.size);
    // As the sidebar names them: `re_chunk_000`, a patch with its full name.
    if (key === "pak") return row.pak.replace(/\.pak$/i, "");
    return row.name;
  };
  const body = (
    // Opaque under its wash: a row moving down covers the rows fading in where a folder opened.
    <View
      class="bg-background"
      style={{ height: ROW_HEIGHT, paddingHorizontal: INSET, opacity: props.opacity ?? 1 }}
      onPress={props.onPress}
      onMouseEnter={({ position, pagePosition, pressedButton }) => {
        // A drag passing over, of the scroll bar or a box, rests on nothing.
        if (pressedButton) return;
        // Past the names, so the rows around stay readable, but not far from the pointer in a wide window.
        const name = byKey(props.columns, "name").width + INSET - position.x;
        props.onEnter({ x: pagePosition.x + Math.max(0, Math.min(name, PREVIEW_REACH)), y: pagePosition.y });
      }}
      onMouseLeave={props.onLeave}
    >
      <View
        class={`flex-1 flex-row items-center ${selected() ? "bg-selected" : "hover:bg-hover"}`}
        style={{
          borderTopLeftRadius: selected() && props.joinsAbove ? 0 : RADIUS,
          borderTopRightRadius: selected() && props.joinsAbove ? 0 : RADIUS,
          borderBottomLeftRadius: selected() && props.joinsBelow ? 0 : RADIUS,
          borderBottomRightRadius: selected() && props.joinsBelow ? 0 : RADIUS,
        }}
      >
        <Each of={props.columns.map((column) => column.key)}>
          {(key) => {
            const column = () => byKey(props.columns, key());
            return column().key === "name" ? (
              <View
                style={[cellBox(column()), { paddingStart: props.outline ? OUTLINE_START + props.row.depth * INDENT : NAME_START }]}
                class="flex-row items-center gap-1.5 overflow-hidden pe-2"
              >
                <If when={props.outline}>
                  <If when={props.row.isDir} else={<View class="me-[-4px] w-[26px]" />}>
                    <BaseButton
                      accessibilityLabel={props.row.expanded ? t("browser.collapse") : t("browser.expand")}
                      onPress={props.onToggle}
                      class="group me-[-4px] h-full w-[26px] items-center justify-center"
                    >
                      <View class="h-5 w-5 items-center justify-center rounded group-hover:bg-pressed group-active:bg-input">
                        <View class={`${props.row.expanded ? "rotate-90" : ""} ${turns()}`}>
                          <Icon icon={ChevronRight} size={12} weight={2} tint={token("muted-foreground") as string} />
                        </View>
                      </View>
                    </BaseButton>
                  </If>
                </If>
                <Icon
                  icon={props.row.isDir ? Folder : File}
                  size={16}
                  weight={1.5}
                  tint={token(props.row.isDir ? "muted-foreground" : "subtle") as string}
                />
                <Marked class={"flex-1 text-(length:--text-body) text-foreground line-clamp-1"} name={props.row.name} mark={props.mark} />
              </View>
            ) : (
              <View style={cellBox(column())} class="flex-row items-center overflow-hidden px-2">
                <Text class={`flex-1 text-(length:--text-small) text-subtle line-clamp-1 ${column().end ? "text-end" : ""}`}>
                  {text(column().key)}
                </Text>
              </View>
            );
          }}
        </Each>
      </View>
    </View>
  );
  const chrome = menuPopup();
  return (
    <ContextMenu
      trigger={body}
      onOpenChange={({ open }) => open && props.onMenu()}
      popupStyle={chrome.popupStyle}
      popupStartingStyle={chrome.popupStartingStyle}
      popupEndingStyle={chrome.popupEndingStyle}
      backdropStyle={chrome.backdropStyle}
    >
      {props.menu()}
    </ContextMenu>
  );
}

/** What a row's context menu offers for the selection; `row` is the one it opened on. */
export function RowMenu(props: { row: Row; flat: boolean }) {
  return (
    <>
      <If when={!props.row.isDir}>
        <ShortcutItem label={t("viewer.open")} keys={t("viewer.openKey")} onSelect={() => goToFile(props.row.node)} />
        <MenuSeparator />
      </If>
      <If when={props.row.isDir}>
        <ShortcutItem
          label={isBookmarked(props.row.node) ? t("bookmarks.remove") : t("bookmarks.add")}
          onSelect={() => toggleBookmark(props.row.node)}
        />
        <MenuSeparator />
      </If>
      <ExportItems />
      <MenuSeparator />
      <ShortcutItem label={t("browser.copyPath")} keys={shortcutLabel("C")} onSelect={() => void copySelectedPaths()} />
      <If when={props.flat}>
        <ShortcutItem label={t("browser.showInFolder")} onSelect={() => reveal(props.row.node)} />
      </If>
    </>
  );
}

const byKey = (columns: Column[], key: string) => columns.find((column) => column.key === key)!;

/** A column's box in the title row and in each row: the name and folder columns share what is left over. */
function cellBox(column: Column) {
  return { width: column.width, flexShrink: 0 };
}

/** A snapshot of a listing as the list reads it: rows fetched a block at a time, as they come into view. */
type Snapshot = ReadonlyListSource<Row> & { readonly listing: Listing };
/** Where rows came or went in the previous snapshot: at, removed, inserted. */
type Splice = readonly [number, number, number];

function snapshot(listing: Listing, splice: Splice | undefined): Snapshot {
  const cache = new Map<number, Row>();
  return {
    listing,
    length: listing.length,
    at(index) {
      let row = cache.get(index);
      if (!row) {
        const start = index - (index % BLOCK);
        listing.rows(start, start + BLOCK).forEach((r, k) => cache.set(start + k, r));
        row = cache.get(index)!;
      }
      return row;
    },
    spliceFrom: () => splice,
  };
}

/** The push of a folder opening or closing: the rows past it move as one, its items fading out (they show by `fade`). */
function pushing() {
  return {
    duration: motion.default.duration,
    update: { type: "bezier" as const, bezier: [...EASING_BEZIERS["out-quint"]] as [number, number, number, number] },
    delete: {
      type: "bezier" as const,
      bezier: [...EASING_BEZIERS.linear] as [number, number, number, number],
      property: "opacity" as const,
      duration: motion.fast.duration,
    },
  };
}

const enter = () => ({ duration: motion.default.duration, timingFunction: EASINGS["out-quint"] });
const exit = () => ({ duration: motion.fast.duration, timingFunction: EASINGS.linear });

/** The rows an edge passes over as a folder opens or closes, `span` of them shown at once. */
type Fold = { from: number; to: number; span: number };

type Column = { key: string; title: string; width: number; end?: boolean };

/** A folder's listing; a search's, flat with the folder of each file; a pak's, flat with no pak column. */
type Layout = "folder" | "search" | "pak";

const NO_ROWS: readonly Row[] = [];
/** Rows read from Rust in one call. */
const BLOCK = 64;
const ROW_HEIGHT = 28;
/** The farthest from the pointer a row's preview goes. */
const PREVIEW_REACH = 220;
/** A row's wash and the selection sit this far in from the list's sides, with these corners. */
const INSET = 8;
/** The title row's height. */
const HEADER = 28;
/** The keys that start a find over the list, and the text each types: letters, digits and what file names hold. */
const TYPED: Record<string, string> = (() => {
  const keys: Record<string, string> = { minus: "-", "shift+minus": "_", ".": "." };
  for (const c of "abcdefghijklmnopqrstuvwxyz") {
    keys[c] = c;
    keys[`shift+${c}`] = c.toUpperCase();
  }
  for (const c of "0123456789") keys[c] = c;
  return keys;
})();
const RADIUS = 8;
/** Where a name cell's content starts, and where its text does (the name title lines up with it): past the icon (16)
 * and, in an outline, the disclosure (26, 2 from the icon); the text is 6 from the icon. */
const NAME_START = 6;
const OUTLINE_START = 2;
const NAME_TEXT_OUTLINE = OUTLINE_START + 26 + 2 + 16 + 6;
const NAME_TEXT_FLAT = NAME_START + 16 + 6;
/** How far each level of an outline is indented, in points. */
const INDENT = 16;
/** The least the name keeps while there are other columns. */
const LEAST_NAME = 200;
/** The narrowest a column is dragged to. */
const MIN_COLUMN = 48;
