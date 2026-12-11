// The sidebar's folder tree: the archive's folders, loaded a level at a time as they open, following where the
// browser is.
import { effect, signal, Text, token, untracked, View } from "nsh";
import { Tree, type TreeEntry, type TreeItem } from "nsh/base";
import { t } from "nsh/i18n";
import type { Archive, Folder } from "ree-native";

import { ChevronRight, Folder as FolderIcon, Icon } from "@/lib/ui/icons";
import { motionClass } from "@/lib/ui/motion";
import { fades } from "../ui/press";
import { currentArchive, currentFolder, navigate } from "../store";
import { formatCount } from "./format";

export function FolderTree() {
  /** The folders under each loaded folder, by its node. */
  const loaded = signal(new Map<number, Folder[]>());
  const expanded = signal<string[]>([]);
  const counts = new Map<string, number>();

  const load = (archive: Archive, nodes: number[]) => {
    const next = new Map(loaded());
    for (const node of nodes) if (!next.has(node)) next.set(node, archive.folders(node));
    if (next.size !== loaded().size) loaded.set(next);
  };

  // Another archive (or list) starts over at its top level.
  effect(() => {
    const archive = currentArchive();
    untracked(() => {
      counts.clear();
      loaded.set(new Map());
      expanded.set(archive ? [String(archive.root)] : []);
      if (archive) load(archive, [archive.root]);
    });
  });

  // A folder opened from the table shows in the tree: its parents open.
  effect(() => {
    const node = currentFolder();
    untracked(() => {
      const archive = currentArchive();
      if (!archive || node == null) return;
      const parents: number[] = [];
      for (let p = archive.parent(node); p != null; p = archive.parent(p)) parents.push(p);
      load(archive, parents);
      const open = new Set(expanded());
      const missing = parents.map(String).filter((id) => !open.has(id));
      if (missing.length > 0) expanded.set([...expanded(), ...missing]);
    });
  });

  // A press on a folder that is not selected selects it and leaves it open or closed, as Finder does; pressing the
  // selected folder (or Return, Right, Left) opens or closes it. The tree reports such a press as a selection and,
  // in the same moment, an expansion of that folder: that expansion is dropped.
  let justSelected: { id: string; at: number } | null = null;
  const togglesJustSelected = (next: string[]) => {
    const recent = justSelected;
    justSelected = null;
    if (recent == null || Date.now() - recent.at > SAME_PRESS_MS) return false;
    const before = expanded();
    const toggled = next.find((id) => !before.includes(id)) ?? before.find((id) => !next.includes(id));
    return toggled === recent.id;
  };

  const items = (node: number): TreeItem[] =>
    (loaded().get(node) ?? []).map((folder) => {
      const id = String(folder.node);
      counts.set(id, folder.fileCount);
      return { id, label: folder.name, expandable: folder.hasFolders, children: loaded().has(folder.node) ? items(folder.node) : undefined };
    });

  // The top folder is the archive itself, named after the game folder its paks came from.
  const top = (): TreeItem[] => {
    const archive = currentArchive();
    if (!archive) return [];
    const id = String(archive.root);
    counts.set(id, archive.row(archive.root)?.fileCount ?? 0);
    return [{ id, label: archiveTitle(archive), children: items(archive.root) }];
  };

  const row = (entry: TreeEntry) => {
    const selected = () => entry.id === String(currentFolder());
    return (
      <View class="h-[26px] flex-row items-center gap-2 pe-2.5" style={{ paddingStart: 20 + entry.depth * INDENT }}>
        {/* The disclosure sits in the indent, so folders at one level line up whether they open or not. */}
        <If when={entry.folder}>
          <View
            class={`absolute h-full w-3.5 items-center justify-center group-aria-expanded:rotate-90 ${motionClass("transform", "default")}`}
            style={{ start: 4 + entry.depth * INDENT }}
          >
            <Icon icon={ChevronRight} size={10} weight={2.5} tint={token("muted-foreground") as string} />
          </View>
        </If>
        <Icon icon={FolderIcon} size={16} weight={1.5} tint={(selected() ? token("primary") : token("muted-foreground")) as string} />
        <Text class="flex-1 text-[13px] font-medium text-foreground line-clamp-1">{entry.label}</Text>
        <Text class="text-xs text-muted-foreground">{formatCount(counts.get(entry.id) ?? 0)}</Text>
      </View>
    );
  };

  return (
    <Tree
      class="flex-1"
      reveal
      listClass="gap-px px-2.5"
      itemClass={`group rounded-md hover:bg-hover selected:bg-sidebar-selected focus-visible:ring-2 focus-visible:ring-ring ${fades()}`}
      accessibilityLabel={t("sidebar.folders")}
      items={top()}
      expanded={expanded()}
      selected={currentFolder() == null ? null : String(currentFolder())}
      onExpandedChange={({ expanded: next }) =>
        untracked(() => {
          if (togglesJustSelected(next)) return;
          const archive = currentArchive();
          if (archive) load(archive, next.map(Number));
          expanded.set(next);
        })
      }
      onSelectedChange={({ selected }) => {
        justSelected = { id: selected, at: Date.now() };
        navigate(Number(selected));
      }}
      renderItem={row}
    />
  );
}

/** Events of one press arrive together; a key pressed after a selection comes much later. */
const SAME_PRESS_MS = 50;

/** How far each level is indented, in points. */
const INDENT = 14;

/** The folder the first pak sits in (`Dragons Dogma 2`). */
export function archiveTitle(archive: Archive): string {
  const parts = (archive.paks[0] ?? "").split(/[\\/]/);
  return parts.at(-2) ?? parts.at(-1) ?? "";
}
