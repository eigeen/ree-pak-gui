// The listing of the current place as thumbnails, as a file manager's icon view: textures show their image, folders
// and other files their icon. Selection, the keyboard and the context menu work as in the rows.
import { effect, keymap, List, signal, Text, token, untracked, View, type ListRef, type ReadonlyListSource, type ViewRef } from "nsh";
import { ContextMenu } from "nsh/base";
import { t } from "nsh/i18n";
import type { Archive, Listing, Row, Texture } from "ree-native";
import { TextureImage } from "ree-native";

import { menuPopup } from "@/components/ui/menu";
import { File, Folder, Icon } from "@/lib/ui/icons";
import {
  clearSelection,
  copySelectedPaths,
  currentArchive,
  currentFilter,
  currentListing,
  currentPlace,
  extendSelection,
  openViewer,
  requestedFocus,
  reveal,
  selectionChanged,
  selectRow,
  toggleRow,
} from "../store";
import { RowMenu } from "./FileTable";
import { listingError } from "./listing";
import { cachedThumbnail, requestThumbnail } from "./thumbnails";

export function ThumbnailGrid() {
  let list: ListRef | undefined;
  let host: ViewRef | undefined;
  const listing = currentListing;
  const width = signal(0);
  const columns = () => Math.max(1, Math.floor((width() - 2 * INSET) / TILE_WIDTH));
  /** Where the grid is scrolled and how tall its viewport is, to bring a tile into view only when it is not. */
  let offset = 0;
  let viewport = 0;
  /** The tile the keyboard is on. */
  let cursor: number | null = null;

  const source = (): ReadonlyListSource<Row> & { listing: Listing } => {
    const current = listing();
    const cache = new Map<number, Row>();
    return {
      listing: current!,
      length: current?.length ?? 0,
      at(index) {
        let row = cache.get(index);
        if (!row) {
          const start = index - (index % BLOCK);
          current!.rows(start, start + BLOCK).forEach((r, k) => cache.set(start + k, r));
          row = cache.get(index)!;
        }
        return row;
      },
    };
  };

  const bringIntoView = (row: number) => {
    // Not laid out yet: the first layout brings the cursor in.
    if (viewport === 0) return;
    const top = Math.floor(row / columns()) * TILE_HEIGHT;
    if (top < offset) list?.scrollToOffset({ offset: top, animated: false });
    else if (top + TILE_HEIGHT > offset + viewport) list?.scrollToOffset({ offset: top + TILE_HEIGHT - viewport, animated: false });
  };

  effect(() => {
    const focus = requestedFocus();
    if (focus == null) return;
    untracked(() => {
      cursor = focus.row;
      if (listing()?.length) bringIntoView(focus.row);
      if (focus.keyboard !== false && !("search" in currentPlace())) host?.focus();
    });
  });

  const isSelected = (row: number) => {
    selectionChanged();
    const current = listing();
    return current != null && row < current.length && current.isSelected(row);
  };

  const rowAt = (row: number) => {
    const current = listing();
    return current && row >= 0 && row < current.length ? current.rows(row, row + 1)[0] : undefined;
  };

  // A folder opens, a texture opens in the viewer; in a flat listing another file opens its folder.
  const open = (row: number) => {
    const target = rowAt(row);
    if (target?.kind === "tex") openViewer(row);
    else if (target && (target.isDir || listing()?.flat)) reveal(target.node);
  };

  const moveTo = (row: number, extend = false) => {
    const length = listing()?.length ?? 0;
    if (length === 0) return;
    const next = Math.max(0, Math.min(length - 1, row));
    cursor = next;
    if (extend) extendSelection(next);
    else selectRow(next);
    bringIntoView(next);
  };
  const by = (tiles: () => number, extend = false) => () => moveTo(cursor == null ? 0 : cursor + tiles(), extend);
  const one = () => 1;
  const back = () => -1;
  const down = () => columns();
  const up = () => -columns();

  const focused = signal(false);
  effect(() => {
    if (!focused()) return;
    return keymap.bind(
      {
        left: by(back),
        right: by(one),
        up: by(up),
        down: by(down),
        "shift+left": by(back, true),
        "shift+right": by(one, true),
        "shift+up": by(up, true),
        "shift+down": by(down, true),
        home: () => moveTo(0),
        end: () => moveTo(Number.MAX_SAFE_INTEGER),
        enter: () => cursor != null && open(cursor),
        space: () => cursor != null && openViewer(cursor),
        escape: clearSelection,
        "mod+c": () => void copySelectedPaths(),
      },
      { when: "notEditing", overFocused: true },
    );
  });

  const press = (row: number, event: { modifiers: { control: boolean; platform: boolean; shift: boolean }; clickCount: number }) => {
    host?.focus();
    if (event.clickCount === 2) {
      open(row);
      return;
    }
    cursor = row;
    if (event.modifiers.control || event.modifiers.platform) toggleRow(row);
    else if (event.modifiers.shift) extendSelection(row);
    else selectRow(row);
  };

  const menuOn = (row: number) => {
    host?.focus();
    if (isSelected(row)) return;
    cursor = row;
    selectRow(row);
  };

  const emptyText = () => {
    const place = currentPlace();
    const error = listingError();
    if (error !== undefined) return "search" in place && place.search.regex ? t("search.invalid") : String(error);
    if (listing() == null) return t("browser.loading");
    if (currentFilter()) return t("filter.empty");
    return "folder" in place ? t("browser.empty") : t("search.empty");
  };

  return (
    <View
      ref={(ref) => {
        host = ref;
      }}
      class="flex-1"
      focusable
      accessibilityLabel={t("browser.grid")}
      onFocusIn={() => focused.set(true)}
      onFocusOut={() => focused.set(false)}
      onLayout={(event) => width.set(event.bounds.size.width)}
    >
      <If when={width() > 0}>
        <List
          ref={(ref) => {
            list = ref;
          }}
          class="flex-1"
          each={listing() ? source() : NO_ROWS}
          keyExtractor={(row) => String(row.node)}
          numColumns={columns()}
          estimatedItemSize={TILE_HEIGHT}
          contentStyle={{ paddingHorizontal: INSET }}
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
              <Text class="text-[13px] text-muted-foreground">{emptyText()}</Text>
            </View>
          }
        >
          {(row, index) => (
            <Tile
              archive={currentArchive()!}
              row={row()}
              width={(width() - 2 * INSET) / columns()}
              selected={isSelected(index())}
              onPress={(event) => press(index(), event)}
              onMenu={() => menuOn(index())}
              flat={listing()?.flat ?? false}
            />
          )}
        </List>
      </If>
    </View>
  );
}

/** One item: its thumbnail or icon on a square, its name under it. A selected item's square and name take the
 * selection's colors, as Finder's icon view. */
function Tile(props: {
  archive: Archive;
  row: Row;
  width: number;
  selected: boolean;
  onPress: (event: { modifiers: { control: boolean; platform: boolean; shift: boolean }; clickCount: number }) => void;
  onMenu: () => void;
  flat: boolean;
}) {
  const body = (
    <View class="items-center gap-1.5 pt-2" style={{ width: props.width, height: TILE_HEIGHT }} onPress={props.onPress}>
      <View
        class={`items-center justify-center rounded-lg ${props.selected ? "bg-hover" : ""}`}
        style={{ width: THUMB + 8, height: THUMB + 8 }}
      >
        <If
          when={props.row.kind === "tex"}
          else={
            <Icon
              icon={props.row.isDir ? Folder : File}
              size={props.row.isDir ? 56 : 44}
              weight={1}
              tint={(props.row.isDir ? token("primary") : token("muted-foreground")) as string}
            />
          }
        >
          <Thumbnail archive={props.archive} node={props.row.node} />
        </If>
      </View>
      <View class={`max-w-full rounded px-1.5 ${props.selected ? "bg-selection" : ""}`}>
        <Text class={`text-center text-[13px] line-clamp-2 ${props.selected ? "text-selection-foreground" : "text-foreground"}`}>
          {props.row.name}
        </Text>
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
      <RowMenu node={props.row.node} flat={props.flat} />
    </ContextMenu>
  );
}

/** A texture's thumbnail, decoded while the tile is in view; its icon until then, or when it cannot be. */
function Thumbnail(props: { archive: Archive; node: number }) {
  const texture = signal<Texture | null | undefined>(undefined);
  effect(() => {
    const { archive, node } = props;
    texture.set(cachedThumbnail(archive, node));
    if (untracked(texture) !== undefined) return;
    return requestThumbnail(archive, node, (decoded) => {
      if (props.node === node) texture.set(decoded);
    });
  });
  return (
    <If when={texture()} else={<Icon icon={File} size={44} weight={1} tint={token("muted-foreground") as string} />}>
      {(tex) => <TextureImage texture={tex().key} style={{ width: THUMB, height: THUMB, objectFit: "contain" }} />}
    </If>
  );
}

const NO_ROWS: readonly Row[] = [];
const BLOCK = 64;
/** A thumbnail's square, in points, and a tile's box: the square, a gap and two lines of name. */
const THUMB = 96;
const TILE_WIDTH = 124;
const TILE_HEIGHT = 156;
const INSET = 10;
