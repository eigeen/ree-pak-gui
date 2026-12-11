// The browser of an open archive, in three panes: the sidebar's folders or paks, the listing with its search and
// filters, and the inspector of what is selected. The task bar below shows a running export.
import { effect, keymap, signal, Text, token, untracked, View } from "nsh";
import { t } from "nsh/i18n";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Button as BaseButton, Toggle } from "nsh/base";
import { ChevronLeft, ChevronRight, Ellipsis, Folder, Icon, Search, type IconSource } from "@/lib/ui/icons";
import { colors } from "@/lib/ui/theme";
import { CaseSensitive, Download, Regex } from "../ui/glyphs";
import { fades, sinks } from "../ui/press";
import { Segmented } from "../ui/segmented";
import { Capsule, CapsuleButton, CapsuleDivider } from "../ui/toolbar";
import {
  canGoBack,
  canGoForward,
  closeArchive,
  currentArchive,
  currentFolder,
  currentPlace,
  currentSearchOptions,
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
} from "../store";
import { ArchiveCard } from "./ArchiveCard";
import { ExportBar } from "./ExportBar";
import { FileTable } from "./FileTable";
import { FilterMenus } from "./FilterMenus";
import { archiveTitle, FolderTree } from "./FolderTree";
import { Inspector } from "./Inspector";
import { PakList } from "./PakList";
import { formatCount, isSingular } from "./format";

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
      <Text class="shrink px-1.5 text-[15px] font-bold text-foreground line-clamp-1">{current()}</Text>
      <View class="flex-1" />
      <Text class="text-xs text-muted-foreground">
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

/** Searches the archive as the user types; Return on a path the archive has goes there instead. */
function SearchField() {
  const draft = signal("");
  // The field shows the search on screen, and empties when the listing is no longer one.
  effect(() => {
    const place = currentPlace();
    untracked(() => draft.set("search" in place ? place.search.text : ""));
  });
  const options = currentSearchOptions;
  return (
    <View class="h-8 flex-1 flex-row items-center rounded-full bg-field ps-3 pe-1">
      <Icon icon={Search} size={14} tint={colors.mutedForeground} />
      <Input
        class="h-8 flex-1 border-0 bg-transparent px-2"
        variant="ghost"
        accessibilityLabel={t("search.label")}
        placeholder={t("search.placeholder")}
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
    </View>
  );
}

function OptionToggle(props: { icon: IconSource; label: string; pressed: boolean; onChange: (pressed: boolean) => void }) {
  return (
    <Toggle
      accessibilityLabel={props.label}
      pressed={props.pressed}
      onChange={({ pressed }) => props.onChange(pressed)}
      class={`group h-6 w-7 items-center justify-center rounded-full hover:bg-hover active:bg-pressed aria-pressed:bg-selection ${sinks()}`}
    >
      <Icon icon={props.icon} size={15} tint={(props.pressed ? token("selection-foreground") : colors.mutedForeground) as string} />
    </Toggle>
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
      <Button icon={Download} disabled={selectionSize() === 0 || isExporting()} onPress={() => void exportSelection()}>
        {t("browser.export")}
      </Button>
      <Menu>
        <MenuTrigger>
          <BaseButton accessibilityLabel={t("browser.more")} tooltip={t("browser.more")} class={`h-8 w-8 items-center justify-center rounded-md hover:bg-hover active:bg-pressed ${sinks()}`}>
            <Icon icon={Ellipsis} size={16} tint={colors.foreground} />
          </BaseButton>
        </MenuTrigger>
        <MenuContent minWidth={200}>
          <MenuItem onSelect={() => void openFolder()}>{t("welcome.openFolder")}</MenuItem>
          <MenuItem onSelect={() => void openPakFiles()}>{t("welcome.openPaks")}</MenuItem>
          <MenuSeparator />
          <MenuItem onSelect={closeArchive}>{t("browser.close")}</MenuItem>
        </MenuContent>
      </Menu>
    </View>
  );
}

type SidebarTab = "folders" | "paks";

function Sidebar() {
  const tab = signal<SidebarTab>("folders");
  // Going to a folder or a pak shows its list; a search leaves the sidebar as it is.
  effect(() => {
    const place = currentPlace();
    if ("folder" in place) tab.set("folders");
    else if ("pak" in place) tab.set("paks");
  });
  return (
    <View class="flex-1 gap-2.5 bg-sidebar pt-2.5">
      <View class="gap-2.5 px-2.5">
        <ArchiveCard />
        <Segmented
          label={t("sidebar.view")}
          value={tab()}
          options={[
            { value: "folders", label: t("sidebar.folders") },
            { value: "paks", label: t("sidebar.paks") },
          ]}
          onChange={(next) => tab.set(next)}
        />
      </View>
      <If when={tab() === "folders"} else={<PakList />}>
        <FolderTree />
      </If>
    </View>
  );
}

/** Pane widths the user dragged to, kept while the app runs. */
const paneSizes = signal<number[]>([240, 0, 300]);

export function Browser() {
  const count = signal(0);
  keymap.bind(
    {
      "alt+left": goBack,
      "alt+right": goForward,
      "alt+up": goUp,
      backspace: goUp,
      "mod+a": selectAll,
      "mod+e": () => void exportSelection(),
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
          <FileTable onLength={(length) => count.set(length)} />
        </ResizablePanel>
        <ResizablePanel size={paneSizes()[2]} minSize={220} maxSize={560} fixed>
          <Inspector />
        </ResizablePanel>
      </ResizablePanelGroup>
      <ExportBar class="justify-end bg-sidebar" />
    </View>
  );
}
