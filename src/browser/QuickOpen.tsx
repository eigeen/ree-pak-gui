// Finding a file by its name over the browser, from the keyboard: the arrows show each in the temporary tab, Return stays
// with it, with Ctrl it opens behind, and Escape puts back what was on screen. Before anything is typed, the files opened last.
import { effect, keymap, List, resource, signal, Text, token, untracked, View, type InputRef, type ListRef } from "nsh";
import { Input } from "nsh/base";
import { t } from "nsh/i18n";
import type { Archive, Row } from "ree-native";

import { fieldText, fieldTextClass } from "@/lib/ui/field-look";
import { File, Icon, Search } from "@/lib/ui/icons";
import { surfaceShadow } from "@/lib/ui/theme";
import { currentArchive, focusListing, goToFile, openBehind } from "../store";
import { activeTab, recentFiles, showFile, snapshotTabs } from "../tabs";
import { Marked } from "./FindBar";
import { focusViewer, viewerHasKeys } from "./viewerParts";

const WIDTH = 600;
const ROW = 32;
/** Rows in view, and the most there are. */
const SHOWN = 12;
const FOUND = 100;

const open = signal(false);
export const openQuick = () => open.set(currentArchive() != null);

export function QuickOpen() {
  return <If when={open() ? currentArchive() : null}>{(archive) => <Finder archive={archive()} />}</If>;
}

function Finder(props: { archive: Archive }) {
  let input: InputRef | null = null;
  let list: ListRef | null = null;
  const restore = snapshotTabs();
  const fromViewer = untracked(viewerHasKeys);
  const text = signal("");
  const at = signal(0);
  /** The files opened last, but for the one on screen. */
  const recent = untracked(() => recentFiles().filter((path) => path !== activeTab()?.path)).flatMap((path): Row[] => {
    const node = props.archive.resolve(path);
    const row = node == null ? null : props.archive.row(node);
    return row ? [row] : [];
  });
  const found = resource(() => text().trim(), async (words) => (words ? props.archive.findFiles(words, FOUND) : recent));
  const rows = () => found() ?? [];
  /** Names more than one of the files has, which say where each is. */
  const repeated = () => {
    const seen = new Set<string>();
    return new Set(rows().flatMap(({ name }) => (seen.has(name) ? [name] : (seen.add(name), []))));
  };
  const folderOf = (row: Row) => props.archive.path(row.node).split("/").slice(0, -1).join("/");
  effect(() => {
    void found();
    at.set(0);
    list?.scrollToOffset({ offset: 0, animated: false });
  });
  effect(() => input?.focus());

  const close = () => {
    restore();
    open.set(false);
  };
  const cancel = () => {
    close();
    if (fromViewer) focusViewer();
    else focusListing();
  };
  const choose = (row: Row | undefined, behind = false) => {
    if (!row) return;
    close();
    if (behind) {
      openBehind(row.node);
      return fromViewer ? focusViewer() : focusListing();
    }
    goToFile(row.node);
    focusViewer();
  };
  const step = (by: number) => {
    const next = Math.max(0, Math.min(rows().length - 1, at() + by));
    const row = rows()[next];
    if (!row) return;
    at.set(next);
    list?.scrollToIndex({ index: next, viewPosition: 0.5, animated: false });
    showFile({ node: row.node, path: props.archive.path(row.node) }, false);
  };
  keymap.bind({ up: () => step(-1), down: () => step(1) }, { when: "always", overFocused: true, repeat: true });
  keymap.bind({ enter: () => choose(rows()[at()]), "mod+enter": () => choose(rows()[at()], true), escape: cancel }, { when: "always", overFocused: true });

  return (
    <View class="absolute inset-0 items-center" onPress={cancel}>
      <View
        class="overflow-hidden rounded-xl bg-popover"
        style={{ width: WIDTH, maxWidth: "90%", marginTop: 56, boxShadow: surfaceShadow("modal") }}
        onPress={() => input?.focus()}
      >
        <View class="h-11 flex-row items-center gap-2 px-4">
          <Icon icon={Search} size={14} tint={token("muted-foreground") as string} />
          <Input
            autoCorrect={false}
            ref={(ref) => { input = ref; }}
            class={`h-11 flex-1 ${fieldTextClass()}`}
            style={fieldText()}
            accessibilityLabel={t("quick.label")}
            placeholder={t("quick.label")}
            value={text()}
            onChange={({ value }) => text.set(value)}
          />
        </View>
        <If when={rows().length} else={
          <If when={text().trim() && !found.loading()}>
            <Text class="px-4 pb-4 text-(length:--text-body) text-muted-foreground">{t("quick.empty")}</Text>
          </If>
        }>
          <View class="px-1.5 pb-1.5">
            <List
              ref={(ref) => { list = ref; }}
              style={{ height: Math.min(SHOWN, rows().length) * ROW }}
              each={rows()}
              keyExtractor={(row) => String(row.node)}
              estimatedItemSize={ROW}
            >
              {(row, index) => (
                <View
                  accessibilityLabel={row().name}
                  class={`flex-row items-center gap-2 rounded-lg px-2.5 ${index() === at() ? "bg-selected" : "hover:bg-hover"}`}
                  style={{ height: ROW }}
                  onPress={({ modifiers }) => choose(row(), modifiers.control || modifiers.platform)}
                >
                  <Icon icon={File} size={14} weight={1.5} tint={token("muted-foreground") as string} />
                  <Marked class="shrink-0 text-(length:--text-body) text-foreground line-clamp-1" name={row().name} mark={/\s/.test(text().trim()) ? null : text().trim() || null} />
                  <Text class="flex-1 text-(length:--text-small) text-subtle line-clamp-1" style={{ textOverflow: "ellipsis-start" }}>{repeated().has(row().name) ? folderOf(row()) : ""}</Text>
                </View>
              )}
            </List>
          </View>
        </If>
      </View>
    </View>
  );
}
