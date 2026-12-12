// The browser of an open archive, in three panes: the sidebar's folders or paks, the listing with its search and
// filters, and the inspector of what is selected.
import { effect, keymap, signal, Text, token, untracked, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { openPack } from "../pack/PackDialog";
import { ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Button as BaseButton, Input, Toggle } from "nsh/base";
import { ChevronDown, ChevronLeft, ChevronRight, Ellipsis, Folder, Icon, Search, type IconSource } from "@/lib/ui/icons";
import { focusRingClass } from "@/lib/ui/feedback";
import { fieldText, fieldTextClass } from "@/lib/ui/field-look";
import { colors } from "@/lib/ui/theme";
import { openSettings } from "../settings/SettingsWindow";
import { CaseSensitive, Download, LayoutGrid, List, Regex, Sliders } from "../ui/glyphs";
import { fades, sinks } from "../ui/press";
import { Capsule, CapsuleButton, CapsuleDivider } from "../ui/toolbar";
import {
  canGoBack,
  canGoForward,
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
  navigate,
  openFolder,
  openPakFiles,
  search,
  selectAll,
  selectionSize,
  setSearchOptions,
  setSearchMode,
  setView,
  viewerState,
  type ViewMode,
} from "../store";
import { ArchiveCard } from "./ArchiveCard";
import { ExportItems } from "./ExportItems";
import { FileTable } from "./FileTable";
import { FilterMenus } from "./FilterMenus";
import { Inspector } from "./Inspector";
import { loadListings } from "./listing";
import { PakList } from "./PakList";
import { ThumbnailGrid } from "./ThumbnailGrid";
import { Viewer } from "./Viewer";
import { ModelStage, modelStage } from "./ModelView";
import { archiveTitle, formatCount, isSingular } from "./format";

/** Where the listing is, always in view: every folder from the archive down, each a press away (the middle ones
 * fold into a menu when the trail is long); a pak's files or a search name themselves. Then how many items the
 * listing holds or are selected. */
function Trail(props: { count: number }) {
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
  const inTrail = () => "pak" in currentPlace() || folders().length > 1;
  const separator = () => <Icon icon={ChevronRight} size={12} tint={colors.mutedForeground} />;
  const step = (node: number) => (
    <>
      <BaseButton accessibilityLabel={name(node)} onPress={() => navigate(node)} class={`shrink rounded-md px-1.5 py-0.5 hover:bg-hover active:bg-pressed ${fades()}`}>
        <Text class="text-[13px] text-muted-foreground line-clamp-1">{name(node)}</Text>
      </BaseButton>
      {separator()}
    </>
  );
  return (
    <View role="navigation" accessibilityLabel={t("browser.trail")} class="min-w-24 flex-1 flex-row items-center gap-0.5">
      <If when={"pak" in currentPlace()}>
        <Text class="px-1.5 text-[13px] text-muted-foreground">{t("sidebar.paks")}</Text>
        {separator()}
      </If>
      <Each of={head()}>{(node) => step(node())}</Each>
      <If when={folded().length > 0}>
        <Menu>
          <MenuTrigger>
            <BaseButton accessibilityLabel={t("browser.ancestors")} class={`rounded-md px-1.5 py-0.5 hover:bg-hover active:bg-pressed ${fades()}`}>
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
      {/* At the end of a trail the place reads at the trail's size, its weight and ink set it apart, so the
          steps share one baseline; alone it is the title. */}
      <Text
        class={`shrink px-1.5 text-foreground line-clamp-1 ${inTrail() ? "text-[13px] font-semibold" : "text-[15px] font-bold"}`}
      >
        {current()}
      </Text>
      <View class="flex-1" />
      <Text class="text-[13px] text-muted-foreground">
        {selectionSize() > 0
          ? t("browser.selected", { count: formatCount(selectionSize()) })
          : isSingular(props.count)
            ? t("browser.items.one")
            : t("browser.items.other", { count: formatCount(props.count) })}
      </Text>
    </View>
  );
}

/** Folders the trail shows before folding the middle ones into a menu. */
const TRAIL_MAX = 5;

/** Filters the folder on screen, or searches the whole archive, as the user types; Return on a path the archive has goes
 * there instead. */
function SearchField() {
  const draft = signal("");
  // The field shows the search on screen, and empties when the listing is no longer one.
  effect(() => {
    const place = currentPlace();
    const filterText = currentTextFilter();
    untracked(() => draft.set("search" in place ? place.search.text : filterText));
  });
  const options = currentSearchOptions;
  return (
    <View class={`h-8 flex-1 flex-row items-center rounded-full bg-field ps-3 pe-1 ${focusRingClass("focus-within")}`}>
      <Icon icon={Search} size={14} tint={colors.mutedForeground} />
      <Input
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
      tooltip={props.label}
      pressed={props.pressed}
      onChange={({ pressed }) => props.onChange(pressed)}
      class={`group h-6 w-7 items-center justify-center rounded-full hover:bg-hover active:bg-pressed aria-pressed:bg-selection ${sinks()}`}
    >
      <Icon icon={props.icon} size={15} tint={(props.pressed ? token("selection-foreground") : colors.mutedForeground) as string} />
    </Toggle>
  );
}

/** Rows or thumbnails for the place on screen. */
function ViewSwitch() {
  const choice = (mode: ViewMode, icon: IconSource, label: string) => (
    <Toggle
      accessibilityLabel={label}
      tooltip={label}
      pressed={currentView() === mode}
      onChange={() => setView(mode)}
      class={`h-6 w-7.5 items-center justify-center rounded-full hover:bg-hover active:bg-pressed aria-pressed:bg-raised aria-pressed:shadow-sm ${sinks()}`}
    >
      <Icon icon={icon} size={15} tint={colors.foreground} />
    </Toggle>
  );
  return (
    <Capsule label={t("browser.view")}>
      {choice("list", List, t("browser.viewList"))}
      {choice("grid", LayoutGrid, t("browser.viewGrid"))}
    </Capsule>
  );
}

function Toolbar(props: { count: number }) {
  return (
    <View class="h-13 flex-row items-center gap-3 px-3">
      <Capsule label={t("browser.navigation")}>
        <CapsuleButton icon={ChevronLeft} label={t("browser.back")} disabled={!canGoBack()} onPress={goBack} />
        <CapsuleDivider />
        <CapsuleButton icon={ChevronRight} label={t("browser.forward")} disabled={!canGoForward()} onPress={goForward} />
      </Capsule>
      <Trail count={props.count} />
      <ViewSwitch />
      {/* Exports the selection as picked; the other way waits behind the chevron. The gap between the halves is the
          toolbar showing through. */}
      <View class="flex-row gap-px">
        <Button
          icon={Download}
          class="rounded-e-none"
          disabled={selectionSize() === 0 || isExporting()}
          onPress={() => void exportSelection()}
        >
          {t("browser.export")}
        </Button>
        <Menu>
          <MenuTrigger>
            <Button
              icon={ChevronDown}
              class="w-7 rounded-s-none px-0"
              accessibilityLabel={t("export.ways")}
              tooltip={t("export.ways")}
              disabled={selectionSize() === 0 || isExporting()}
            />
          </MenuTrigger>
          <MenuContent align="end" minWidth={220}>
            <ExportItems />
          </MenuContent>
        </Menu>
      </View>
      <BaseButton
        accessibilityLabel={t("settings.title")}
        tooltip={t("settings.title")}
        onPress={openSettings}
        class={`h-8 w-8 items-center justify-center rounded-md hover:bg-hover active:bg-pressed ${sinks()}`}
      >
        <Icon icon={Sliders} size={16} tint={colors.foreground} />
      </BaseButton>
      <Menu>
        <MenuTrigger>
          <BaseButton accessibilityLabel={t("browser.more")} tooltip={t("browser.more")} class={`h-8 w-8 items-center justify-center rounded-md hover:bg-hover active:bg-pressed ${sinks()}`}>
            <Icon icon={Ellipsis} size={16} tint={colors.foreground} />
          </BaseButton>
        </MenuTrigger>
        <MenuContent minWidth={200}>
          <MenuItem onSelect={() => void openFolder()}>{t("welcome.openFolder")}</MenuItem>
          <MenuItem onSelect={() => void openPakFiles()}>{t("welcome.openPaks")}</MenuItem>
          <MenuItem onSelect={openPack}>{t("pack.open")}</MenuItem>
          <MenuSeparator />
          <MenuItem onSelect={closeArchive}>{t("browser.close")}</MenuItem>
        </MenuContent>
      </Menu>
    </View>
  );
}

/** The archive, then where to look in it: all of its files (as folders), or the files one pak provides. */
function Sidebar() {
  const archive = () => currentArchive()!;
  const browsing = () => currentFolder() != null;
  return (
    <View class="flex-1 gap-2.5 bg-sidebar pt-2.5">
      <View class="px-2.5">
        <ArchiveCard />
      </View>
      <View class="px-2.5">
        <BaseButton
          accessibilityLabel={t("sidebar.all")}
          onPress={() => navigate(archive().root)}
          class={`h-[30px] flex-row items-center gap-2 rounded-md px-2 hover:bg-hover active:bg-pressed ${fades()} ${browsing() ? "bg-sidebar-selected" : ""}`}
        >
          <Icon icon={Folder} size={16} weight={1.5} tint={(browsing() ? token("primary") : token("muted-foreground")) as string} />
          <Text class="flex-1 text-[13px] font-medium text-foreground line-clamp-1">{t("sidebar.all")}</Text>
          <Text class="text-xs text-muted-foreground">{formatCount(archive().row(archive().root)?.fileCount ?? 0)}</Text>
        </BaseButton>
      </View>
      <Text class="px-[18px] pt-1 text-xs font-medium text-muted-foreground">{t("sidebar.paks")}</Text>
      <PakList />
    </View>
  );
}

/** Pane widths the user dragged to, kept while the app runs. */
const paneSizes = signal<number[]>([240, 0, 300]);

export function Browser() {
  loadListings();
  /** How many items the place holds: a folder's own, not those of the folders opened in it. */
  const count = () => currentListing()?.itemCount ?? 0;
  keymap.bind(
    {
      "alt+left": goBack,
      "alt+right": goForward,
      "alt+up": goUp,
      backspace: goUp,
      "mod+a": selectAll,
      "mod+e": () => void exportSelection(),
      "mod+shift+e": () => void exportSelection("fullPath"),
      "mod+1": () => setView("list"),
      "mod+2": () => setView("grid"),
    },
    { when: "notEditing" },
  );

  return (
    <View class="flex-1 bg-background">
      <ResizablePanelGroup
        class="flex-1"
        handleAccessibilityLabel={t("browser.resize")}
        onResize={({ sizes }) => paneSizes.set(sizes)}
      >
        <ResizablePanel size={paneSizes()[0]} minSize={180} maxSize={420} fixed>
          <Sidebar />
        </ResizablePanel>
        <ResizablePanel minSize={360}>
          <Toolbar count={count()} />
          <View class="flex-row items-center gap-2 px-3 pb-2">
            <SearchField />
            <FilterMenus />
          </View>
          <If when={currentView() === "grid"} else={<FileTable />}>
            <ThumbnailGrid />
          </If>
        </ResizablePanel>
        <ResizablePanel size={paneSizes()[2]} minSize={220} maxSize={560} fixed>
          <Inspector />
        </ResizablePanel>
      </ResizablePanelGroup>
      <If when={viewerState()}>
        <Viewer />
      </If>
      <If when={modelStage()}>{(session) => <ModelStage session={session()} />}</If>
    </View>
  );
}
