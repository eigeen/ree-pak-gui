// The browser of an open archive. The top bar says where the listing is and searches; the sidebar on the frame holds
// the places; on the paper are the listing with its filters and how much there is, and the viewer beside it.
import { appInfo, effect, keymap, signal, Text, token, untracked, View, type InputRef } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { openPack } from "../pack/PackDialog";
import { ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Button as BaseButton, Input, Toggle } from "nsh/base";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Ellipsis, Folder, Icon, PanelLeft, Search, type IconSource } from "@/lib/ui/icons";
import { fieldText, fieldTextClass } from "@/lib/ui/field-look";
import { colors } from "@/lib/ui/theme";
import { LogButton } from "../logs/LogPanel";
import { openSettings } from "../settings/SettingsWindow";
import { resizePane, settings, updateSettings, type ThumbnailSize } from "../settings/store";
import { isBookmarked, toggleBookmark } from "../bookmarks";
import { Logo } from "../ui/Logo";
import { Bookmark, CaseSensitive, Download, FileSearch, LayoutGrid, List, Regex, Sliders } from "../ui/glyphs";
import { Controls, Paper, TopBar } from "../ui/chrome";
import { Segmented } from "../ui/segmented";
import { iconButton, ToolbarButton } from "../ui/toolbar";
import {
  canGoBack,
  canGoForward,
  canGoUp,
  closeArchive,
  currentArchive,
  currentFolder,
  currentListing,
  currentPlace,
  currentView,
  currentSearchOptions,
  currentSearchMode,
  currentTextFilter,
  goBack,
  goForward,
  goToPath,
  goUp,
  exportSelection,
  isExporting,
  isTextSearching,
  navigate,
  openFolder,
  openPakFiles,
  openSearch,
  search,
  selectAll,
  selectionSize,
  setSearchOptions,
  setSearchMode,
  setView,
  reopenClosed,
  selectedRow,
  stepTab,
  type ViewMode,
} from "../store";
import { ArchiveCard } from "./ArchiveCard";
import { ExportItems } from "./ExportItems";
import { FileTable } from "./FileTable";
import { FilterMenus } from "./FilterMenus";
import { loadListings } from "./listing";
import { Places } from "./Places";
import { ThumbnailGrid } from "./ThumbnailGrid";
import { TextSearchPane } from "./TextSearchPane";
import { Viewer } from "./Viewer";
import { openQuick, QuickOpen } from "./QuickOpen";
import { activeTab, closeTab, isFull } from "../tabs";
import { archiveTitle, formatCount, formatSize, itemCount } from "./format";
import { hint } from "../ui/hint";

/** Where the listing is, always in view: every folder from the archive down, each a press away (the middle ones
 * fold into a menu when the trail is long); a pak's files or a search name themselves. */
function Trail() {
  const archive = () => currentArchive()!;
  const name = (node: number) => (node === archive().root ? archiveTitle(archive()) : (archive().row(node)?.name ?? ""));
  /** The folders from the archive down to the one on screen. */
  const folders = () => {
    const folder = currentFolder();
    if (folder == null) return [];
    const nodes = [folder];
    for (let p = archive().parent(folder); p != null; p = archive().parent(p)) nodes.unshift(p);
    return nodes;
  };
  const head = () => {
    const all = folders();
    return all.length > TRAIL_MAX ? all.slice(0, 1) : all.slice(0, -1);
  };
  const folded = () => {
    const all = folders();
    return all.length > TRAIL_MAX ? all.slice(1, -(TRAIL_MAX - 2)) : [];
  };
  const tail = () => {
    const all = folders();
    return all.length > TRAIL_MAX ? all.slice(-(TRAIL_MAX - 2), -1) : [];
  };
  const current = () => {
    const place = currentPlace();
    if ("folder" in place) return name(place.folder);
    if ("pak" in place) return archive().pakSummaries()[place.pak]?.name ?? "";
    return t("search.title");
  };
  const separator = () => <Icon icon={ChevronRight} size={12} tint={colors.mutedForeground} />;
  const step = (node: number) => (
    <>
      <BaseButton accessibilityLabel={name(node)} onPress={() => navigate(node)} class="h-7 shrink justify-center rounded-lg px-1.5 hover:bg-hover active:bg-pressed">
        <Text class="text-(length:--text-body) text-muted-foreground line-clamp-1">{name(node)}</Text>
      </BaseButton>
      {separator()}
    </>
  );
  return (
    <View role="navigation" accessibilityLabel={t("browser.trail")} class="shrink flex-row items-center">
      <If when={"pak" in currentPlace()}>
        <Text class="px-1.5 text-(length:--text-body) text-muted-foreground">{t("sidebar.paks")}</Text>
        {separator()}
      </If>
      <Each of={head()}>{(node) => step(node())}</Each>
      <If when={folded().length > 0}>
        <Menu>
          <MenuTrigger>
            <BaseButton accessibilityLabel={t("browser.ancestors")} tooltip={hint(t("browser.ancestors"))} class="h-7 justify-center rounded-lg px-1.5 hover:bg-hover active:bg-pressed">
              <Icon icon={Ellipsis} size={14} tint={colors.mutedForeground} />
            </BaseButton>
          </MenuTrigger>
          <MenuContent>
            <Each of={folded()}>
              {(node) => (
                <MenuItem icon={Folder} onSelect={() => navigate(node())}>
                  {name(node())}
                </MenuItem>
              )}
            </Each>
          </MenuContent>
        </Menu>
        {separator()}
      </If>
      <Each of={tail()}>{(node) => step(node())}</Each>
      <Text class="max-w-56 min-w-12 shrink px-1.5 text-(length:--text-body) font-semibold text-foreground line-clamp-1">{current()}</Text>
      <If when={bookmarkable()}>{(node) => <BookmarkButton node={node()} />}</If>
    </View>
  );
}

/** The folder on screen, unless it is the archive's own. */
const bookmarkable = () => {
  const folder = currentFolder();
  return folder != null && folder !== currentArchive()?.root ? folder : null;
};

/** Keeps the folder on screen in the sidebar, or takes it out. */
function BookmarkButton(props: { node: number }) {
  const label = () => (isBookmarked(props.node) ? t("bookmarks.remove") : t("bookmarks.add"));
  return (
    <BaseButton accessibilityLabel={label()} tooltip={hint(label())} onPress={() => toggleBookmark(props.node)} class={iconButton("sm")}>
      <Icon icon={Bookmark} size={14} tint={(isBookmarked(props.node) ? token("accent-text") : colors.mutedForeground) as string} />
    </BaseButton>
  );
}

/** Folders the trail shows before folding the middle ones into a menu. */
const TRAIL_MAX = 5;

/** Filters the folder on screen, or searches the whole archive, as the user types; Return on a path the archive has goes
 * there instead. */
function SearchField() {
  let input: InputRef | null = null;
  // A file on screen with a field of its own binds this after, and takes it.
  effect(() => keymap.bind({ "mod+f": () => input?.focus() }));
  const draft = signal("");
  // The field shows the search on screen, and empties when the listing is no longer one.
  effect(() => {
    const place = currentPlace();
    const filterText = currentTextFilter();
    untracked(() => draft.set("search" in place ? place.search.text : filterText));
  });
  const options = currentSearchOptions;
  return (
    <View class="h-8 flex-1 flex-row items-center rounded-lg border border-transparent bg-field ps-2.5 pe-1 focus-within:border-primary focus-within:bg-background">
      <Icon icon={Search} size={14} tint={colors.mutedForeground} />
      <Input
        autoCorrect={false}
        ref={(ref) => { input = ref; }}
        class={`h-8 flex-1 px-2 ${fieldTextClass()}`}
        style={fieldText()}
        accessibilityLabel={t("search.label")}
        placeholder={currentSearchMode() === "search" ? t("search.placeholder") : t("search.filterPlaceholder")}
        value={draft()}
        onChange={({ value }) => {
          draft.set(value);
          search(value);
        }}
        onSubmit={({ text }) => void goToPath(text)}
      />
      <OptionToggle
        icon={CaseSensitive}
        label={t("search.caseSensitive")}
        pressed={options().caseSensitive}
        onChange={(caseSensitive) => setSearchOptions({ ...options(), caseSensitive })}
      />
      <OptionToggle
        icon={Regex}
        label={t("search.regex")}
        pressed={options().regex}
        onChange={(regex) => setSearchOptions({ ...options(), regex })}
      />
      <OptionToggle
        icon={List}
        label={t("search.wholeArchive")}
        pressed={currentSearchMode() === "search"}
        onChange={(flat) => setSearchMode(flat ? "search" : "filter")}
      />
    </View>
  );
}

function OptionToggle(props: { icon: IconSource; label: string; pressed: boolean; onChange: (pressed: boolean) => void }) {
  return (
    <Toggle
      accessibilityLabel={props.label}
      tooltip={hint(props.label)}
      pressed={props.pressed}
      onChange={({ pressed }) => props.onChange(pressed)}
      class="h-6 w-6 items-center justify-center rounded hover:bg-hover active:bg-pressed aria-pressed:bg-selected"
    >
      <Icon icon={props.icon} size={15} tint={(props.pressed ? token("accent-text") : colors.mutedForeground) as string} />
    </Toggle>
  );
}

/** Rows or thumbnails for the place on screen. */
function ViewSwitch() {
  return (
    <Segmented<ViewMode>
      label={t("browser.view")}
      value={currentView()}
      options={[
        { value: "list", label: t("browser.viewList"), icon: List },
        { value: "grid", label: t("browser.viewGrid"), icon: LayoutGrid },
      ]}
      onChange={setView}
    />
  );
}

const sidebarShown = () => settings().sidebarOpen && !isFull();
const toggleSidebar = () => updateSettings({ sidebarOpen: !settings().sidebarOpen });

/** Where the listing is and the search, over the whole width; the search stays the paper's end while the trail gives
 * way. */
function Bar() {
  return (
    <TopBar>
      <View class="flex-row items-center gap-2 px-4" style={sidebarShown() ? { width: settings().sidebarWidth } : {}}>
        <Logo />
        <Text class="flex-1 text-(length:--text-item) font-semibold text-foreground line-clamp-1">{appInfo().name}</Text>
      </View>
      <Controls>
        <ToolbarButton icon={PanelLeft} label={settings().sidebarOpen ? t("browser.hideSidebar") : t("browser.showSidebar")} onPress={toggleSidebar} />
        <ToolbarButton icon={ChevronLeft} label={t("browser.back")} disabled={!canGoBack()} onPress={goBack} />
        <ToolbarButton icon={ChevronRight} label={t("browser.forward")} disabled={!canGoForward()} onPress={goForward} />
        <ToolbarButton icon={ChevronUp} label={t("browser.up")} disabled={!canGoUp()} onPress={goUp} />
      </Controls>
      <Controls class="ms-1 min-w-24 shrink">
        <Trail />
      </Controls>
      <View class="min-w-6 flex-1" />
      <Controls class="w-[340px] min-w-32 shrink pe-2">
        <SearchField />
      </Controls>
      <Controls>
        <ToolbarButton icon={FileSearch} label={t("textSearch.openKey")} onPress={() => openSearch(!isTextSearching())} />
        <ToolbarButton icon={Sliders} label={t("settings.title")} onPress={openSettings} />
        <Menu>
          <MenuTrigger>
            <BaseButton accessibilityLabel={t("browser.more")} tooltip={hint(t("browser.more"))} class={iconButton()}>
              <Icon icon={Ellipsis} size={16} tint={colors.mutedForeground} />
            </BaseButton>
          </MenuTrigger>
          <MenuContent align="end" minWidth={200}>
            <MenuItem onSelect={() => void openFolder()}>{t("welcome.openFolder")}</MenuItem>
            <MenuItem onSelect={() => void openPakFiles()}>{t("welcome.openPaks")}</MenuItem>
            <MenuItem onSelect={openPack}>{t("pack.open")}</MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={closeArchive}>{t("browser.close")}</MenuItem>
          </MenuContent>
        </Menu>
      </Controls>
    </TopBar>
  );
}

const LEAST_LIST = 220;
const LEAST_VIEWER = 360;
/** The listing's widths from which its tools have room for more. */
const ROOM = { export: 380, pak: 320, sizes: 540 };

/** What the listing leaves out, how it shows, and what to do with the selection. */
function Toolbar(props: { width: number }) {
  return (
    <View class="h-12 flex-row items-center gap-1 pe-3 ps-2">
      <FilterMenus pak={props.width >= ROOM.pak} />
      <View class="flex-1" />
      <If when={currentView() === "grid" && props.width >= ROOM.sizes}>
        <Segmented<ThumbnailSize>
          class="me-1"
          label={t("browser.thumbnailSize")}
          value={settings().thumbnails}
          options={[
            { value: "small", label: t("browser.small") },
            { value: "medium", label: t("browser.medium") },
            { value: "large", label: t("browser.large") },
          ]}
          onChange={(thumbnails) => updateSettings({ thumbnails })}
        />
      </If>
      <ViewSwitch />
      {/* Exports the selection as picked; the other way waits behind the chevron. The gap between the halves is the
          paper showing through. */}
      <View class="ms-2 flex-row gap-px">
        <Button
          icon={Download}
          class="rounded-e-none"
          accessibilityLabel={t("browser.export")}
          tooltip={hint(props.width >= ROOM.export ? undefined : t("browser.export"))}
          disabled={selectionSize() === 0 || isExporting()}
          onPress={() => void exportSelection()}
        >
          {props.width >= ROOM.export ? t("browser.export") : null}
        </Button>
        <Menu>
          <MenuTrigger>
            <Button
              icon={ChevronDown}
              class="w-7 rounded-s-none px-0"
              accessibilityLabel={t("export.ways")}
              tooltip={hint(t("export.ways"))}
              disabled={selectionSize() === 0 || isExporting()}
            />
          </MenuTrigger>
          <MenuContent align="end" minWidth={220}>
            <ExportItems />
          </MenuContent>
        </Menu>
      </View>
    </View>
  );
}

/** At the foot of the listing: how many items it holds, and how many of them are selected, or what the filter leaves in
 * the folder selected; the log is at its end. */
function StatusBar() {
  /** The place's own items, not those of the folders opened in it. */
  const count = () => currentListing()?.itemCount ?? 0;
  const selected = () => {
    const row = selectedRow();
    const totals = row?.isDir ? currentListing()?.folderTotals(row.node) : null;
    return totals
      ? t("browser.holds", { count: formatCount(totals.files), size: formatSize(totals.size) })
      : t("browser.selected", { count: formatCount(selectionSize()) });
  };
  return (
    <View class="h-7 flex-row items-center gap-4 ps-4 pe-2">
      <Text class="text-(length:--text-small) text-subtle">
        {itemCount(count())}
      </Text>
      <If when={selectionSize() > 0}>
        <Text class="shrink text-(length:--text-small) text-subtle line-clamp-1">
          {selected()}
        </Text>
      </If>
      <View class="flex-1" />
      <LogButton />
    </View>
  );
}

/** The archive, then where to look in it. */
function Sidebar() {
  return (
    <View class="flex-1 gap-1">
      <View class="px-2">
        <ArchiveCard />
      </View>
      <Places />
    </View>
  );
}

export function Browser() {
  loadListings();
  keymap.bind(
    {
      "alt+up": goUp,
      backspace: goUp,
      "mod+a": selectAll,
      "mod+e": () => void exportSelection(),
      "mod+shift+e": () => void exportSelection("fullPath"),
      "mod+d": () => {
        const node = bookmarkable();
        if (node != null) toggleBookmark(node);
      },
      "mod+1": () => setView("list"),
      "mod+2": () => setView("grid"),
    },
    { when: "notEditing" },
  );
  // From a field or a text, too.
  keymap.bind({
    "alt+left": goBack,
    "alt+right": goForward,
    "mod+p": openQuick,
    "mod+shift+f": () => openSearch(true),
    "mod+b": toggleSidebar,
    "mod+w": () => {
      const tab = activeTab();
      if (tab) closeTab(tab.path);
    },
    "mod+shift+t": reopenClosed,
    "ctrl+tab": () => stepTab(1),
    "ctrl+shift+tab": () => stepTab(-1),
  }, { overFocused: true });
  const listWidth = signal(0);
  /** The width the listing and the viewer share; in a narrow window the listing gives way first. */
  const room = signal(Infinity);

  return (
    <View
      class="flex-1"
      onMouseUp={({ button }) => {
        if (button === "back") goBack();
        else if (button === "forward") goForward();
      }}
    >
      <Bar />
      <ResizablePanelGroup
        class="flex-1"
        handleClass="bg-transparent"
        handleAccessibilityLabel={t("browser.resize")}
        onResize={({ sizes }) => { if (sizes.length === 2) resizePane({ sidebarWidth: sizes[0] }); }}
      >
        <ResizablePanel size={settings().sidebarWidth} minSize={180} maxSize={420} fixed visible={sidebarShown()}>
          <Sidebar />
        </ResizablePanel>
        <ResizablePanel minSize={600}>
          <Paper class={sidebarShown() ? "mb-1.5 me-1.5" : "mx-1.5 mb-1.5"}>
            <ResizablePanelGroup
              class="flex-1"
              handleAccessibilityLabel={t("browser.resize")}
              onLayout={({ bounds }) => room.set(bounds.size.width)}
              onResize={({ sizes }) => { if (sizes.length === 2) resizePane({ listWidth: sizes[0] }); }}
            >
              <ResizablePanel size={Math.max(LEAST_LIST, Math.min(settings().listWidth, room() - LEAST_VIEWER))} minSize={LEAST_LIST} fixed visible={!isFull()} onLayout={({ bounds }) => listWidth.set(bounds.size.width)}>
                <If when={isTextSearching() ? currentArchive() : null} else={
                  <>
                    <Toolbar width={listWidth()} />
                    <If when={currentView() === "grid"} else={<FileTable />}>
                      <ThumbnailGrid />
                    </If>
                    <StatusBar />
                  </>
                }>
                  {(archive) => <TextSearchPane archive={archive()} />}
                </If>
              </ResizablePanel>
              <ResizablePanel minSize={LEAST_VIEWER}>
                <Viewer />
              </ResizablePanel>
            </ResizablePanelGroup>
          </Paper>
        </ResizablePanel>
      </ResizablePanelGroup>
      <QuickOpen />
    </View>
  );
}
