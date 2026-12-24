// What a file holds, as lists: messages in one language, materials with their textures and parameters, motions, objects,
// or the files it names. A row that names a file goes to it.
import { computed, Clipboard, effect, List, signal, Text, token, untracked, View, type ListRef, type ReadonlyListSource, type Signal } from "nsh";
import { Button as BaseButton, ContextMenu } from "nsh/base";
import { t } from "nsh/i18n";
import type { Archive, Contents, FileReference, MaterialParameter, MessageRow } from "ree-native";

import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuSeparator, menuPopup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu";
import { ChevronDown, ChevronRight, Icon } from "@/lib/ui/icons";
import { Bar, countOf, createSearch, FileRow, holds, Nothing, ROW_HEIGHT } from "./contentsParts";
import { formatCount } from "./format";
import { languageName, pickLanguage, wantedLanguages } from "./languages";
import { askUses } from "../links";
import { currentGame } from "../lists";
import { landed } from "../store";
import { typesUrl } from "../types";
import { keepActive } from "../tabs";
import { ShortcutItem } from "./ExportItems";
import { ObjectsView } from "./ObjectsView";
import { TypesOffer } from "./TypesOffer";
import { useTools, type FileViewState } from "./viewerParts";
import { hint } from "../ui/hint";

/** How long a message gone to stands out. */
const SHOWN = 1500;
/** Messages read from Rust in one call. */
const BLOCK = 64;

/** Objects have the files they name beside them. */
export const namesFiles = (contents: Contents) => contents.kind === "objects" && contents.references().length > 0;

/** What the contents are called: objects, too, when only their types are missing. */
export const contentsLabel = (contents: Contents) => t(`contents.${contents.count ? contents.kind : "objects"}`);

type Props = { archive: Archive; contents: Contents; view: FileViewState; /** With room for columns. */ wide: boolean };

/** The contents, under the offer of the types that would show more of them; in one that holds more than the files it
 * names, those by themselves in the view for them. */
export function ContentsPane(props: Props) {
  const wanted = () => (props.contents.needsTypes && typesUrl(currentGame()) != null ? currentGame() : null);
  return (
    <View class="flex-1">
      <If when={wanted()}>{(game) => <TypesOffer game={game()} />}</If>
      <If when={props.contents.count > 0}><ContentsView {...props} /></If>
    </View>
  );
}

function ContentsView(props: Props) {
  const kind = () => (props.view.mode === "references" ? "references" : props.contents.kind);
  return (
    <If when={kind() === "messages"} else={
      <If when={kind() === "materials"} else={
        <If when={kind() === "motions"} else={
          <If when={kind() === "objects"} else={<References {...props} />}>
            <ObjectsView archive={props.archive} contents={props.contents} view={props.view} />
          </If>
        }>
          <Motions {...props} />
        </If>
      }>
        <Materials {...props} />
      </If>
    }>
      <Messages {...props} />
    </If>
  );
}

function Messages(props: Props) {
  const search = createSearch(() => props.view);
  const { query, onScroll } = search;
  let list: ListRef | null = null;
  const languages = computed(() => props.contents.languages());
  const language = computed(() => {
    const found = wantedLanguages().map((number) => languages().indexOf(number)).find((index) => index >= 0);
    return found ?? 0;
  });
  const matching = computed(() => props.contents.matchingMessages(query().trim(), language()));
  const rows = computed<ReadonlyListSource<MessageRow>>(() => {
    const [contents, indices, index] = [props.contents, matching(), language()];
    const cache = new Map<number, MessageRow>();
    return {
      length: indices.length,
      at(at) {
        if (!cache.has(at)) {
          const start = at - (at % BLOCK);
          contents.messages(indices.slice(start, start + BLOCK), index).forEach((row, k) => cache.set(start + k, row));
        }
        return cache.get(at)!;
      },
    };
  });
  /** The message gone to, for a moment. */
  const shown = signal<number | null>(null);
  effect(() => {
    landed();
    const { memory } = props.view;
    const index = memory.landing?.index;
    if (index == null) return;
    memory.landing = null;
    query.set("");
    // After the list is back at its top for the search that ended.
    const timer = setTimeout(() => {
      list?.scrollToIndex({ index: untracked(matching).indexOf(index), viewPosition: 0.3, animated: false });
      shown.set(index);
    });
    const end = setTimeout(() => shown.set(null), SHOWN);
    return () => {
      clearTimeout(timer);
      clearTimeout(end);
    };
  });
  const chrome = menuPopup();
  useTools(() => (
      <Bar query={query} count={countOf(matching().length, props.contents.count)}>
        <Menu>
          <MenuTrigger>
            <Button variant="ghost" size="sm" icon={ChevronDown} accessibilityLabel={t("contents.language")} tooltip={hint(t("contents.language"))}>{languageName(languages()[language()])}</Button>
          </MenuTrigger>
          <MenuContent align="end" minWidth={180}>
            <Each of={languages()}>
              {(number, index) => <MenuRadioItem checked={index() === language()} onSelect={() => pickLanguage(number())}>{languageName(number())}</MenuRadioItem>}
            </Each>
          </MenuContent>
        </Menu>
      </Bar>
  ));
  return (
    <View class="flex-1">
      <If when={!matching().length}><Nothing /></If>
      <List ref={(ref) => { list = ref; search.list(ref); }} onScroll={onScroll} class="flex-1" each={rows()} estimatedItemSize={52} keyExtractor={(row) => String(row.index)}>
        {(row) => (
          <ContextMenu
            {...chrome}
            trigger={
          <View selectable class={`transition-colors ${row().index === shown() ? "bg-selected" : ""} ${props.wide ? "flex-row gap-6 px-4 py-1.5" : "gap-0.5 px-4 py-1.5"}`}>
            <Text class={`font-mono text-subtle ${props.wide ? "text-(length:--text-small)" : "text-(length:--text-note)"}`} style={props.wide ? { width: "36%" } : {}}>{row().name}</Text>
            <Text class={`text-(length:--text-body) ${props.wide ? "flex-1" : ""} ${row().text ? "text-foreground" : "text-subtle"}`}>{row().text || "—"}</Text>
          </View>
            }
          >
            <ShortcutItem label={t("links.find")} onSelect={() => askUses(row().guid, row().text || row().name)} />
            <MenuSeparator />
            <ShortcutItem label={t("links.copyText")} disabled={!row().text} onSelect={() => void Clipboard.writeText(row().text)} />
            <ShortcutItem label={t("links.copyGuid")} onSelect={() => void Clipboard.writeText(row().guid)} />
          </ContextMenu>
        )}
      </List>
    </View>
  );
}

type MaterialLine =
  | { key: string; kind: "material"; index: number; name: string; count: number }
  | { key: string; kind: "file"; label: string; file: FileReference }
  | { key: string; kind: "parameters"; index: number; count: number }
  | { key: string; kind: "parameter"; parameter: MaterialParameter };

type FoldLine = Extract<MaterialLine, { kind: "material" | "parameters" }>;

/** `line` when it is of this kind. */
const only = <Kind extends MaterialLine["kind"]>(line: MaterialLine, kind: Kind) =>
  line.kind === kind ? (line as Extract<MaterialLine, { kind: Kind }>) : null;

function Materials(props: Props) {
  const { query, list, onScroll } = createSearch(() => props.view);
  /** The materials folded, and those whose parameters are unfolded, by index. */
  const folded = signal(new Set<number>());
  const detailed = signal(new Set<number>());
  effect(() => {
    // Many are easier to look over by their names first.
    const count = props.contents.count;
    folded.set(new Set(count > 4 ? Array.from({ length: count }, (_, index) => index) : []));
    detailed.set(new Set<number>());
  });
  const flip = (set: Signal<Set<number>>, index: number) => {
    const next = new Set(set());
    if (!next.delete(index)) next.add(index);
    set.set(next);
    keepActive();
  };
  const materials = computed(() => props.contents.materials());
  /** A search looks through everything, folded or not, and shows what it finds under its material. */
  const lines = computed(() => {
    const words = query().trim();
    const out: MaterialLine[] = [];
    let shown = 0;
    materials().forEach((material, index) => {
      const all = !words || holds(material.name, words);
      const open = words ? !all : !folded().has(index);
      const files = [{ slot: t("contents.shader"), file: material.shader }, ...material.textures].filter(({ slot, file }) => all || holds(`${slot} ${file.path}`, words));
      const parameters = words && !all
        ? props.contents.parameters(index).filter(({ name }) => holds(name, words))
        : open && detailed().has(index) ? props.contents.parameters(index) : [];
      if (!all && !files.length && !parameters.length) return;
      shown++;
      out.push({ key: `${index}`, kind: "material", index, name: material.name, count: material.textures.length });
      if (!open) return;
      files.forEach(({ slot, file }, k) => out.push({ key: `${index}.f${k}.${slot}`, kind: "file", label: slot, file }));
      if (!words && material.parameterCount) out.push({ key: `${index}.p`, kind: "parameters", index, count: material.parameterCount });
      parameters.forEach((parameter, k) => out.push({ key: `${index}.p${k}.${parameter.name}`, kind: "parameter", parameter }));
    });
    return { rows: out, shown };
  });
  useTools(() => <Bar query={query} count={countOf(lines().shown, props.contents.count)} />);
  const unfolded = (line: MaterialLine) =>
    query().trim() ? true : line.kind === "material" ? !folded().has(line.index) : line.kind === "parameters" && detailed().has(line.index);
  return (
    <View class="flex-1">
      <If when={!lines().rows.length}><Nothing /></If>
      <List ref={list} onScroll={onScroll} class="flex-1" each={lines().rows} estimatedItemSize={ROW_HEIGHT} keyExtractor={(line) => line.key}>
        {(line) => (
          <If when={only(line(), "file")} else={
            <If when={only(line(), "parameter")} else={
              <FoldRow line={line() as FoldLine} open={unfolded(line())} onPress={() => {
                const { kind, index } = line() as FoldLine;
                flip(kind === "material" ? folded : detailed, index);
              }} />
            }>
              {(row) => <ParameterRow parameter={row().parameter} />}
            </If>
          }>
            {(row) => <FileRow archive={props.archive} label={row().label} file={row().file} wide={props.wide} />}
          </If>
        )}
      </List>
    </View>
  );
}

/** A material, or the parameters of one, to fold and unfold. */
function FoldRow(props: { line: FoldLine; open: boolean; onPress: () => void }) {
  const name = () => (props.line.kind === "material" ? props.line.name : t("contents.parameters"));
  const isMaterial = () => props.line.kind === "material";
  return (
    <BaseButton
      accessibilityLabel={name()}
      class={`mx-2 flex-row items-center gap-1 rounded-lg pe-2 hover:bg-hover active:bg-pressed ${isMaterial() ? "ps-1" : "ps-5"}`}
      style={{ height: ROW_HEIGHT }}
      onPress={props.onPress}
    >
      <Icon icon={props.open ? ChevronDown : ChevronRight} size={12} tint={token("muted-foreground") as string} />
      <Text class={`flex-1 text-(length:--text-body) text-foreground line-clamp-1 ${isMaterial() ? "font-medium" : ""}`}>{name()}</Text>
      <Text class="text-(length:--text-small) text-subtle">{formatCount(props.line.count)}</Text>
    </BaseButton>
  );
}

function ParameterRow(props: { parameter: MaterialParameter }) {
  const values = () => props.parameter.values;
  /** Numbers a material calls a color, as one: what is brighter than white shows as white. */
  const color = () => {
    if (!/colou?r/i.test(props.parameter.name) || values().length < 3) return null;
    return `#${values().slice(0, 3).map((value) => Math.round(Math.min(1, Math.max(0, value)) * 255).toString(16).padStart(2, "0")).join("")}`;
  };
  return (
    <View class="flex-row items-center gap-2 ps-9 pe-4" style={{ height: ROW_HEIGHT }}>
      <Text class="flex-1 text-(length:--text-small) text-muted-foreground line-clamp-1">{props.parameter.name}</Text>
      <If when={color()}>{(fill) => <View class="h-3 w-3 rounded-sm border border-border" style={{ backgroundColor: fill() }} />}</If>
      <View selectable><Text class="font-mono text-(length:--text-small) text-foreground">{values().map((value) => String(Number(value.toFixed(4)))).join(", ")}</Text></View>
    </View>
  );
}

function Motions(props: Props) {
  const { query, list, onScroll } = createSearch(() => props.view);
  const all = computed(() => props.contents.motions().map((motion, index) => ({ ...motion, index })));
  const rows = computed(() => all().filter(({ name }) => holds(name, query().trim())));
  useTools(() => <Bar query={query} count={countOf(rows().length, all().length)} />);
  return (
    <View class="flex-1">
      <If when={!rows().length}><Nothing /></If>
      <List ref={list} onScroll={onScroll} class="flex-1" each={rows()} estimatedItemSize={ROW_HEIGHT} keyExtractor={(motion) => String(motion.index)}>
        {(motion) => (
          <View class="flex-row items-center gap-2 px-4" style={{ height: ROW_HEIGHT }}>
            <View selectable class="flex-1"><Text class="text-(length:--text-body) text-foreground line-clamp-1">{motion().name}</Text></View>
            <Text class="text-(length:--text-small) text-subtle">{t("motion.seconds", { count: motion().seconds.toFixed(1) })}</Text>
          </View>
        )}
      </List>
    </View>
  );
}

function References(props: Props) {
  const { query, list, onScroll } = createSearch(() => props.view);
  const all = computed(() => props.contents.references());
  const rows = computed(() => all().filter(({ path }) => holds(path, query().trim())));
  useTools(() => <Bar query={query} count={countOf(rows().length, all().length)} />);
  return (
    <View class="flex-1">
      <If when={!rows().length}><Nothing /></If>
      <List ref={list} onScroll={onScroll} class="flex-1" each={rows()} estimatedItemSize={ROW_HEIGHT} keyExtractor={(file) => file.path}>
        {(file) => <FileRow archive={props.archive} file={file()} wide={props.wide} />}
      </List>
    </View>
  );
}
