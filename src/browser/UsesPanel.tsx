// Everywhere a GUID is, under the viewer: file by file, each place by the type and field it is in. The arrows go through
// them and Return goes to one, the list staying as it is.
import { computed, effect, keymap, List, resource, signal, Text, token, untracked, View, type ListRef, type ReadonlyListSource, type ViewRef } from "nsh";
import { t } from "nsh/i18n";
import type { Archive, LinkLine } from "ree-native";

import { File, Icon, X } from "@/lib/ui/icons";
import { askedUses, closeUses, linksProgress, readLinks } from "../links";
import { goToTarget } from "../store";
import { ToolbarButton } from "../ui/toolbar";
import { ROW_HEIGHT } from "./contentsParts";
import { formatCount } from "./format";
import { focusViewer } from "./viewerParts";

/** Under the line of the first file. */
const FIRST = 1;
/** Lines read from Rust in one call. */
const BLOCK = 64;
/** Blocks waiting for the lines their places are on; of a longer scroll only the last matter. */
const WAITING = 3;

export function UsesPanel(props: { archive: Archive }) {
  let host: ViewRef | null = null;
  let list: ListRef | null = null;
  const focused = signal(false);
  /** The line picked. */
  const at = signal(FIRST);
  const found = resource(
    () => ({ archive: props.archive, guid: askedUses()?.guid ?? null }),
    async ({ archive, guid }) => ({ guid, uses: guid == null ? null : ((await readLinks(archive))?.uses(guid) ?? null) }),
  );
  /** `undefined` until they are found, `null` when they cannot be. */
  const uses = () => (found()?.guid === askedUses()?.guid && !found.loading() ? found()?.uses : undefined);
  const lines = computed<ReadonlyListSource<LinkLine>>(() => {
    const all = uses();
    const cache = new Map<number, LinkLine>();
    return {
      length: all?.length ?? 0,
      at(at) {
        if (!cache.has(at)) {
          const start = at - (at % BLOCK);
          all!.rows(start, start + BLOCK).forEach((row, k) => cache.set(start + k, row));
        }
        return cache.get(at)!;
      },
    };
  });
  /** By block, the lines of the files' text its places are on, found while the rows are already there. */
  const textLines = signal<ReadonlyMap<number, readonly (number | null)[]>>(new Map());
  let waiting: number[] = [];
  let finding = false;
  effect(() => {
    void uses();
    waiting = [];
    textLines.set(new Map());
  });
  const findLines = async (block: number) => {
    if (untracked(textLines).has(block)) return;
    waiting = [...waiting.filter((other) => other !== block), block].slice(-WAITING);
    if (finding) return;
    finding = true;
    for (let next = waiting.pop(); next != null; next = waiting.pop()) {
      const of = untracked(uses);
      if (!of) break;
      const lines = await of.textLines(next * BLOCK, (next + 1) * BLOCK).catch(() => []);
      if (untracked(uses) === of) textLines.update((all) => new Map(all).set(next!, lines));
    }
    finding = false;
  };
  const textLineOf = (row: number) => textLines().get(Math.floor(row / BLOCK))?.[row % BLOCK] ?? null;
  effect(() => {
    if (askedUses() == null) return;
    at.set(FIRST);
    list?.scrollToOffset({ offset: 0, animated: false });
    queueMicrotask(() => host?.focus());
  });
  const close = () => {
    closeUses();
    focusViewer();
  };
  const step = (by: 1 | -1) => {
    const next = uses()?.placeFrom(at() + by, by > 0);
    if (next == null) return;
    at.set(next);
    list?.scrollToIndex({ index: next, viewPosition: 0.5, animated: false });
  };
  const go = (line: number, behind = false) => {
    const target = uses()?.target(line);
    if (!target) return;
    at.set(line);
    goToTarget(target, behind);
  };
  effect(() => {
    if (!focused()) return;
    const steps = keymap.bind({ up: () => step(-1), down: () => step(1) }, { overFocused: true, repeat: true });
    const keys = keymap.bind({ enter: () => go(at()), "mod+enter": () => go(at(), true), escape: close }, { overFocused: true });
    return () => {
      steps();
      keys();
    };
  });
  const message = () => {
    const now = uses();
    if (now === undefined) return linksProgress() == null ? t("browser.loading") : t("links.reading", { percent: Math.floor(linksProgress()! * 100) });
    return now === null ? t("links.needsTypes") : now.count ? null : t("links.none");
  };
  return (
    <View
      ref={(ref) => { host = ref ?? null; }}
      focusable
      accessibilityLabel={t("links.uses")}
      class="flex-1"
      onFocusIn={() => focused.set(true)}
      onFocusOut={() => focused.set(false)}
    >
      <View class="h-9 flex-row items-center gap-2 pe-2 ps-4">
        <Text class="shrink-0 text-(length:--text-body) font-medium text-foreground">{t("links.uses")}</Text>
        <Text class="shrink text-(length:--text-body) text-muted-foreground line-clamp-1">{askedUses()?.title ?? ""}</Text>
        <Text class="shrink-0 text-(length:--text-small) text-subtle">{uses()?.count ? formatCount(uses()!.count) : ""}</Text>
        <View class="flex-1" />
        <ToolbarButton size="sm" icon={X} label={t("links.close")} onPress={close} />
      </View>
      <If when={message()} else={
        <List ref={(ref) => { list = ref; }} class="flex-1" each={lines()} estimatedItemSize={ROW_HEIGHT} keyExtractor={(_, index) => String(index)}>
          {(line, index) => (
            <If when={line().path} else={<UseRow use={line()} line={textLineOf(index())} onShown={() => void findLines(Math.floor(index() / BLOCK))} at={index() === at()} focused={focused()} onPress={(behind) => go(index(), behind)} />}>
              {(path) => <FileLine path={path()} count={line().count} />}
            </If>
          )}
        </List>
      }>
        {(text) => <Text class="px-4 py-1 text-(length:--text-small) text-muted-foreground">{text()}</Text>}
      </If>
    </View>
  );
}

function FileLine(props: { path: string; count: number }) {
  const folder = () => props.path.split("/").slice(0, -1).join("/");
  return (
    <View class="flex-row items-center gap-2 px-4" style={{ height: ROW_HEIGHT }}>
      <Icon icon={File} size={14} weight={1.5} tint={token("muted-foreground") as string} />
      <Text class="shrink-0 text-(length:--text-body) text-foreground line-clamp-1">{props.path.split("/").at(-1)!}</Text>
      <Text class="flex-1 text-(length:--text-small) text-subtle line-clamp-1" style={{ textOverflow: "ellipsis-start" }}>{folder()}</Text>
      <Text class="text-(length:--text-small) text-subtle">{formatCount(props.count)}</Text>
    </View>
  );
}

function UseRow(props: { use: LinkLine; line: number | null; onShown: () => void; at: boolean; focused: boolean; onPress: (behind: boolean) => void }) {
  effect(() => props.onShown());
  const name = () => props.use.field ?? t(props.use.kind === "message" ? "links.message" : "links.object");
  return (
    <View
      role="button"
      accessibilityLabel={name()}
      class={`mx-2 flex-row items-center gap-2 rounded-lg pe-2 ps-8 ${props.at ? (props.focused ? "bg-selected" : "bg-hover") : "hover:bg-hover"}`}
      style={{ height: ROW_HEIGHT }}
      onPress={({ modifiers }) => props.onPress(modifiers.control || modifiers.platform)}
      onMouseUp={({ button }) => { if (button === "middle") props.onPress(true); }}
    >
      <Text class="shrink-0 font-mono text-(length:--text-small) text-foreground line-clamp-1">{name()}</Text>
      <Text class="flex-1 font-mono text-(length:--text-small) text-subtle line-clamp-1">{props.use.typeName ?? ""}</Text>
      <If when={props.use.defines}><Text class="text-(length:--text-small) text-accent-text">{t("links.definition")}</Text></If>
      <Text class="text-(length:--text-small) text-subtle">{props.line == null ? "" : t("links.line", { line: formatCount(props.line + 1) })}</Text>
    </View>
  );
}
