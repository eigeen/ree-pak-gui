// Asked before an export whose files have their other part (plain or `streaming`) outside the selection: those files as
// a tree, to go along or not.
import { computed, effect, signal, Text, untracked, View } from "nsh";
import { Dialog } from "nsh/base";
import { t } from "nsh/i18n";
import type { OtherPart } from "ree-native";

import { Button } from "@/components/ui/button";
import { Tree, TreeRow, treeRowHeight, type TreeItem } from "@/components/ui/tree";
import { CheckBox } from "../ui/CheckBox";
import { DIALOG, dialogShadow, VEIL } from "../ui/chrome";
import { currentExport, resolveOtherParts } from "../store";
import { formatCount, formatSize } from "./format";

export function OtherPartsDialog() {
  const asking = () => {
    const state = currentExport();
    return state?.phase === "otherParts" ? state.files : null;
  };
  // Kept while the dialog fades out.
  let last: OtherPart[] = [];
  const shown = computed(() => {
    const now = asking();
    if (now) last = now;
    return last;
  });
  const tree = computed(() => folderTree(shown()));
  const expanded = signal<string[]>([]);
  const remember = signal(false);
  effect(() => {
    if (!asking()) return;
    const { open } = tree();
    untracked(() => {
      expanded.set(open);
      remember.set(false);
    });
  });
  const answer = (include: boolean) => resolveOtherParts({ include, remember: remember() });
  return (
    <Dialog
      open={asking() != null}
      animation="fade"
      accessibilityLabel={t("otherParts.label")}
      onOpenChange={({ open }) => !open && resolveOtherParts(null)}
      backdropClass={VEIL}
      class={`max-h-[90%] w-[600px] ${DIALOG}`}
      style={dialogShadow()}
    >
      <Text class="px-5 pt-4 pb-3 text-(length:--text-title) font-semibold text-foreground">
        {t("otherParts.title", { count: formatCount(shown().length), size: formatSize(tree().sizes.get("") ?? 0) })}
      </Text>
      <Tree
        accessibilityLabel={t("otherParts.label")}
        class="shrink bg-transparent"
        listClass="px-3.5 py-0"
        style={{ height: Math.min(tree().rows, ROWS) * treeRowHeight(), borderWidth: 0, borderRadius: 0 }}
        items={tree().items}
        expanded={expanded()}
        onExpandedChange={expanded.set}
        renderItem={(entry) => <TreeRow entry={entry} detail={formatSize(tree().sizes.get(entry.id) ?? 0)} />}
      />
      <View class="mt-3 flex-row items-center gap-2 border-t border-border px-5 py-3">
        <View class="-ms-1.5 flex-1 flex-row items-center">
          <CheckBox label={t("otherParts.remember")} checked={remember()} onPress={() => remember.set(!remember())} />
          <Text class="text-(length:--text-body) text-foreground" onPress={() => remember.set(!remember())}>{t("otherParts.remember")}</Text>
        </View>
        <Button variant="ghost" onPress={() => resolveOtherParts(null)}>{t("conflicts.cancel")}</Button>
        <Button variant="outline" onPress={() => answer(false)}>{t("otherParts.without")}</Button>
        <Button onPress={() => answer(true)}>{t("otherParts.with")}</Button>
      </View>
    </Dialog>
  );
}

/** The files under their folders, a folder holding a single one written with it on one row. */
function folderTree(files: OtherPart[]) {
  const top: Branch = { id: "", folders: new Map(), files: [] };
  const sizes = new Map([["", 0]]);
  const add = (id: string, size: number) => sizes.set(id, (sizes.get(id) ?? 0) + size);
  for (const { path, size } of files) {
    let at = top;
    add("", size);
    for (const name of path.split("/").slice(0, -1)) {
      const id = at.id ? `${at.id}/${name}` : name;
      let next = at.folders.get(name);
      if (!next) at.folders.set(name, (next = { id, folders: new Map(), files: [] }));
      add(id, size);
      at = next;
    }
    at.files.push(path);
    add(path, size);
  }
  const folders: string[] = [];
  const item = (branch: Branch, label: string): TreeItem => {
    if (branch.files.length === 0 && branch.folders.size === 1) {
      const [[name, only]] = branch.folders;
      return item(only, `${label}/${name}`);
    }
    folders.push(branch.id);
    return { id: branch.id, label, children: children(branch) };
  };
  const children = (branch: Branch): TreeItem[] => [
    ...[...branch.folders].map(([name, folder]) => item(folder, name)),
    ...branch.files.map((path) => ({ id: path, label: path.slice(path.lastIndexOf("/") + 1) })),
  ];
  const items = children(top);
  // A long one starts with the top folders open: what is in it can be seen without scrolling through it all.
  const open = files.length <= OPEN_FILES ? folders : items.map((each) => each.id);
  const rows =
    files.length <= OPEN_FILES
      ? folders.length + files.length
      : items.reduce((sum, each) => sum + 1 + (each.children?.length ?? 0), 0);
  return { items, open, rows, sizes };
}

type Branch = { id: string; folders: Map<string, Branch>; files: string[] };

/** Rows shown at once; more scroll. */
const ROWS = 14;
/** Up to this many files, every folder starts open. */
const OPEN_FILES = 200;
