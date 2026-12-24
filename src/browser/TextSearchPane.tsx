// The search of what the files hold, in the place of the listing: file by file what was found, each place shown in the
// viewer beside it. From the field the arrows go through the places, and Return goes to the one on screen.
import { Clipboard, computed, effect, keymap, List, signal, Text, token, untracked, View, type InputRef, type ListRef, type ReadonlyListSource } from "nsh";
import { ContextMenu, Input } from "nsh/base";
import { t } from "nsh/i18n";
import type { Archive, FoundLine, TextScope } from "ree-native";

import { MenuSeparator, menuPopup } from "@/components/ui/menu";
import { fieldText, fieldTextClass } from "@/lib/ui/field-look";
import { File, Icon, Search, X } from "@/lib/ui/icons";
import { colors } from "@/lib/ui/theme";
import { askUses } from "../links";
import { currentGame } from "../lists";
import { focusListing, goToTarget, lookAtTarget, openSearch, reveal, searchAsked } from "../store";
import { searchResults, searchScope, searchText, searchWords, setSearchScope, setSearchWords } from "../textSearch";
import { typesArrived, typesUrl } from "../types";
import { Segmented } from "../ui/segmented";
import { ToolbarButton } from "../ui/toolbar";
import { ROW_HEIGHT } from "./contentsParts";
import { ShortcutItem } from "./ExportItems";
import { Marked } from "./FindBar";
import { formatCount } from "./format";
import { languageName, wantedLanguages } from "./languages";
import { TypesOffer } from "./TypesOffer";
import { focusViewer } from "./viewerParts";
import { hint } from "../ui/hint";

/** From the last key to the search. */
const PAUSE = 250;
/** Lines read from Rust in one call. */
const BLOCK = 64;

/** One blank for any, as the excerpts have them. */
const plain = (text: string) => text.trim().split(/\s+/).join(" ");

export function TextSearchPane(props: { archive: Archive }) {
  let input: InputRef | null = null;
  let list: ListRef | null = null;
  const focused = signal(false);
  /** The line gone to last. */
  const at = signal(-1);
  effect(() => {
    void searchAsked();
    input?.focus();
  });
  effect(() => {
    const [archive, text, scope, languages, game, types] = [props.archive, plain(searchWords()), searchScope(), wantedLanguages(), currentGame(), typesArrived()];
    const timer = setTimeout(() => void searchText(archive, text, scope, languages, game, types).catch((error) => console.error("text search", error)), PAUSE);
    return () => clearTimeout(timer);
  });
  const task = computed(() => searchResults()?.task ?? null);
  /** Of one search the lines there are only grow in number. */
  const cache = computed(() => {
    void task();
    return new Map<number, FoundLine>();
  });
  const lines = computed<ReadonlyListSource<FoundLine>>(() => {
    const [now, rows] = [searchResults(), cache()];
    const length = now?.length ?? 0;
    return {
      length,
      at(at) {
        if (!rows.has(at)) {
          const start = at - (at % BLOCK);
          now!.task.rows(start, Math.min(length, start + BLOCK)).forEach((row, k) => rows.set(start + k, row));
        }
        return rows.get(at)!;
      },
    };
  });
  let shown = untracked(task);
  effect(() => {
    if (task() === shown) return;
    shown = task();
    at.set(-1);
    list?.scrollToOffset({ offset: 0, animated: false });
  });
  const show = (line: number, how: "look" | "go" | "behind") => {
    const target = task()?.target(line);
    if (!target) return;
    at.set(line);
    if (how === "look") lookAtTarget(target);
    else goToTarget(target, how === "behind");
  };
  const step = (by: 1 | -1) => {
    const next = task()?.placeFrom(at() + by, by > 0);
    if (next == null) return;
    list?.scrollToIndex({ index: next, viewPosition: 0.5, animated: false });
    show(next, "look");
  };
  const enter = () => {
    if (at() < 0) return step(1);
    show(at(), "go");
    focusViewer();
  };
  const close = () => {
    openSearch(false);
    focusListing();
  };
  effect(() => {
    if (!focused()) return;
    const steps = keymap.bind({ up: () => step(-1), down: () => step(1) }, { when: "always", overFocused: true, repeat: true });
    const keys = keymap.bind({ enter, "mod+enter": () => show(at(), "behind"), escape: close }, { when: "always", overFocused: true });
    return () => {
      steps();
      keys();
    };
  });
  const missingTypes = () => {
    const now = searchResults();
    return now?.end && now.task.needsTypes && typesUrl(currentGame()) != null ? currentGame() : null;
  };
  const summary = () => {
    const now = searchResults();
    if (!now) return "";
    if (!now.length) return now.end ? t("contents.none") : "";
    const count = `${formatCount(now.task.count)}${now.end === "full" ? "+" : ""}`;
    return t("textSearch.found", { count, files: formatCount(now.task.fileCount) });
  };
  const progress = () => {
    const now = searchResults();
    return now && !now.end ? t("textSearch.running", { percent: Math.floor(now.done * 100) }) : now?.end === "full" ? t("textSearch.more") : "";
  };
  return (
    <View class="flex-1" onFocusIn={() => focused.set(true)} onFocusOut={() => focused.set(false)}>
      <View class="h-12 flex-row items-center gap-1 pe-3 ps-3">
        <View class="h-8 flex-1 flex-row items-center rounded-lg border border-transparent bg-field ps-2.5 focus-within:border-primary focus-within:bg-background">
          <Icon icon={Search} size={14} tint={colors.mutedForeground} />
          <Input
            autoCorrect={false}
            ref={(ref) => { input = ref; }}
            class={`h-8 flex-1 px-2 ${fieldTextClass()}`}
            style={fieldText()}
            accessibilityLabel={t("textSearch.label")}
            placeholder={t("textSearch.label")}
            value={searchWords()}
            onChange={({ value }) => setSearchWords(value)}
          />
        </View>
        <ToolbarButton icon={X} label={t("textSearch.close")} onPress={close} />
      </View>
      <View class="h-9 px-3">
        <Segmented<TextScope>
          label={t("textSearch.scope")}
          value={searchScope()}
          options={(["all", "messages", "values", "names"] as const).map((value) => ({ value, label: t(`textSearch.in.${value}`) }))}
          onChange={setSearchScope}
        />
      </View>
      <If when={missingTypes()}>{(game) => <TypesOffer game={game()} />}</If>
      <List ref={(ref) => { list = ref; }} class="flex-1" each={lines()} estimatedItemSize={ROW_HEIGHT} keyExtractor={(_, index) => String(index)}>
        {(line, index) => (
          <FoundRow
            line={line()}
            words={searchResults()?.words ?? ""}
            at={index() === at()}
            focused={focused()}
            onPress={(how) => show(index(), how)}
            onReveal={() => {
              const target = task()?.target(index());
              if (target) reveal(target.node);
            }}
          />
        )}
      </List>
      <View class="h-7 flex-row items-center gap-3 px-4">
        <Text class="shrink text-(length:--text-small) text-subtle line-clamp-1">{summary()}</Text>
        <View class="flex-1" />
        <Text class="text-(length:--text-small) text-subtle">{progress()}</Text>
      </View>
    </View>
  );
}

function FoundRow(props: { line: FoundLine; words: string; at: boolean; focused: boolean; onPress: (how: "look" | "go" | "behind") => void; onReveal: () => void }) {
  const line = () => props.line;
  const isFile = () => line().kind === "file";
  const isName = () => line().kind === "field" || line().kind === "type";
  /** What was found, and what it belongs to. */
  const main = () => (isFile() ? line().name.split("/").at(-1)! : line().kind === "field" ? line().name : line().kind === "type" ? line().typeName : line().text || "—");
  const of = () => (isFile() ? line().name.split("/").slice(0, -1).join("/") : line().kind === "field" ? line().typeName : line().kind === "type" ? t("textSearch.type") : line().name);
  const details = () => {
    const { kind, name, text, typeName, language } = line();
    if (kind === "file") return name;
    return [kind === "value" || kind === "field" ? `${typeName}.${name}` : name || typeName, text, language != null ? languageName(language) : ""].filter(Boolean).join("\n");
  };
  const chrome = menuPopup();
  const look = () => (props.at ? (props.focused ? "bg-selected" : "bg-hover") : "hover:bg-hover");
  return (
    <ContextMenu
      {...chrome}
      trigger={
        <View
          role="button"
          accessibilityLabel={main()}
          tooltip={hint(details())}
          class={`mx-2 flex-row items-center gap-2 rounded-lg pe-2 ${isFile() ? "ps-2" : "ps-7"} ${look()}`}
          style={{ height: ROW_HEIGHT }}
          onPress={({ modifiers, clickCount }) => props.onPress(modifiers.control || modifiers.platform ? "behind" : clickCount === 2 ? "go" : "look")}
          onMouseUp={({ button }) => { if (button === "middle") props.onPress("behind"); }}
        >
          <If when={isFile()} else={
            <>
              <Marked class={`min-w-0 flex-1 text-foreground line-clamp-1 ${isName() ? "font-mono text-(length:--text-small)" : "text-(length:--text-body)"}`} name={main()} mark={props.words} />
              <View class="shrink" style={{ maxWidth: "38%" }}>
                <Marked class={`text-(length:--text-small) text-subtle line-clamp-1 ${line().kind === "type" ? "" : "font-mono"}`} name={of()} mark={line().kind === "type" ? null : props.words} />
              </View>
            </>
          }>
            <Icon icon={File} size={14} weight={1.5} tint={token("muted-foreground") as string} />
            <Text class="shrink-0 text-(length:--text-body) text-foreground line-clamp-1" style={{ maxWidth: "70%" }}>{main()}</Text>
            <Text class="min-w-0 flex-1 text-(length:--text-small) text-subtle line-clamp-1" style={{ textOverflow: "ellipsis-start" }}>{of()}</Text>
            <Text class="shrink-0 text-(length:--text-small) text-subtle">{formatCount(line().count)}</Text>
          </If>
        </View>
      }
    >
      <ShortcutItem label={t("textSearch.open")} onSelect={() => props.onPress("go")} />
      <If when={line().guid}>{(guid) => <ShortcutItem label={t("links.find")} onSelect={() => { props.onPress("look"); askUses(guid(), line().text || line().name); }} />}</If>
      <MenuSeparator />
      <If when={isFile()} else={<ShortcutItem label={t("contents.copy")} onSelect={() => void Clipboard.writeText(line().text || line().name || line().typeName)} />}>
        <ShortcutItem label={t("browser.copyPath")} onSelect={() => void Clipboard.writeText(line().name)} />
      </If>
      <If when={line().kind === "message" ? line().guid : null}>{(guid) => <ShortcutItem label={t("links.copyGuid")} onSelect={() => void Clipboard.writeText(guid())} />}</If>
      <ShortcutItem label={t("browser.showInFolder")} onSelect={props.onReveal} />
    </ContextMenu>
  );
}
