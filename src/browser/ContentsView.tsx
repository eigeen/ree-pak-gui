// What a file holds, as lists: messages in one language, materials with their textures and parameters, motions, or the
// files it names. A row that names a file goes to it.
import { computed, effect, List, locale, signal, Text, token, untracked, View, type JSX, type ListRef, type ReadonlyListSource, type Signal } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import { t } from "nsh/i18n";
import { TextureImage, type Archive, type Contents, type FileReference, type MaterialParameter, type MessageRow, type Texture } from "ree-native";

import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuRadioItem, MenuTrigger } from "@/components/ui/menu";
import { ChevronDown, ChevronRight, File, Icon } from "@/lib/ui/icons";
import { reveal } from "../store";
import { formatCount } from "./format";
import { cachedThumbnail, requestThumbnail } from "./thumbnails";

const ROW_HEIGHT = 28;
/** Messages read from Rust in one call. */
const BLOCK = 64;

export function ContentsView(props: { archive: Archive; contents: Contents }) {
  return (
    <If when={props.contents.kind === "messages"} else={
      <If when={props.contents.kind === "materials"} else={
        <If when={props.contents.kind === "motions"} else={<References archive={props.archive} contents={props.contents} />}>
          <Motions contents={props.contents} />
        </If>
      }>
        <Materials archive={props.archive} contents={props.contents} />
      </If>
    }>
      <Messages contents={props.contents} />
    </If>
  );
}

/** What a list is searched for, empty for each new file. Every search shows its list from the top. */
function createSearch(contents: () => Contents) {
  const query = signal("");
  let list: ListRef | null = null;
  effect(() => {
    contents();
    query.set("");
  });
  effect(() => {
    query();
    queueMicrotask(() => list?.scrollToOffset({ offset: 0, animated: false }));
  });
  return { query, list: (ref: ListRef | null) => { list = ref; } };
}

/** The field over a list, and how many rows it leaves. */
function Bar(props: { query: Signal<string>; shown: number; total: number; children?: JSX.Element }) {
  return (
    <View class="h-9 flex-row items-center gap-2 px-4 pb-2">
      <Input class="h-7 flex-1 rounded-lg bg-field px-2 text-[13px] text-foreground" accessibilityLabel={t("contents.search")}
        placeholder={t("contents.search")} value={props.query()} onChange={({ value }) => props.query.set(value)} />
      <Text class="text-xs text-subtle">{props.shown === props.total ? formatCount(props.total) : `${formatCount(props.shown)} / ${formatCount(props.total)}`}</Text>
      {props.children}
    </View>
  );
}

function Nothing() {
  return <Text class="px-4 py-2 text-xs text-subtle">{t("contents.none")}</Text>;
}

/** Whether `text` holds every word of `query`. */
const holds = (text: string, query: string) => {
  const lower = text.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => lower.includes(word));
};

/** The languages by the engine's numbers, in their own words. */
const LANGUAGES = [
  "日本語", "English", "Français", "Italiano", "Deutsch", "Español", "Русский", "Polski", "Nederlands", "Português", "Português (Brasil)",
  "한국어", "繁體中文", "简体中文", "Suomi", "Svenska", "Dansk", "Norsk", "Čeština", "Magyar", "Slovenčina", "العربية", "Türkçe", "Български",
  "Ελληνικά", "Română", "ไทย", "Українська", "Tiếng Việt", "Bahasa Indonesia", "Fiction", "हिन्दी", "Español (Latinoamérica)",
];
const ENGLISH = 1;
const CHINESE = 13;
/** The language picked last, by the engine's number; until then the app's own. */
const picked = signal<number | null>(null);

function Messages(props: { contents: Contents }) {
  const { query, list } = createSearch(() => props.contents);
  const languages = computed(() => props.contents.languages());
  const language = computed(() => {
    const wanted = picked() ?? (locale().startsWith("zh") ? CHINESE : ENGLISH);
    const found = [wanted, ENGLISH].map((number) => languages().indexOf(number)).find((index) => index >= 0);
    return found ?? 0;
  });
  const name = (number: number) => LANGUAGES[number] ?? String(number);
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
  return (
    <View class="flex-1">
      <Bar query={query} shown={matching().length} total={props.contents.count}>
        <Menu>
          <MenuTrigger>
            <Button variant="ghost" size="sm" icon={ChevronDown} accessibilityLabel={t("contents.language")}>{name(languages()[language()])}</Button>
          </MenuTrigger>
          <MenuContent align="end" minWidth={180}>
            <Each of={languages()}>
              {(number, index) => <MenuRadioItem checked={index() === language()} onSelect={() => picked.set(number())}>{name(number())}</MenuRadioItem>}
            </Each>
          </MenuContent>
        </Menu>
      </Bar>
      <If when={!matching().length}><Nothing /></If>
      <List ref={list} class="flex-1" each={rows()} estimatedItemSize={52} keyExtractor={(row) => String(row.index)}>
        {(row) => (
          <View selectable class="gap-0.5 px-4 py-1.5">
            <Text class="font-mono text-[11px] text-subtle">{row().name}</Text>
            <Text class={`text-[13px] ${row().text ? "text-foreground" : "text-subtle"}`}>{row().text || "—"}</Text>
          </View>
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

function Materials(props: { archive: Archive; contents: Contents }) {
  const { query, list } = createSearch(() => props.contents);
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
  const unfolded = (line: MaterialLine) =>
    query().trim() ? true : line.kind === "material" ? !folded().has(line.index) : line.kind === "parameters" && detailed().has(line.index);
  return (
    <View class="flex-1">
      <Bar query={query} shown={lines().shown} total={props.contents.count} />
      <If when={!lines().rows.length}><Nothing /></If>
      <List ref={list} class="flex-1" each={lines().rows} estimatedItemSize={ROW_HEIGHT} keyExtractor={(line) => line.key}>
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
            {(row) => <FileRow archive={props.archive} label={row().label} file={row().file} />}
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
      <Text class={`flex-1 text-[13px] text-foreground line-clamp-1 ${isMaterial() ? "font-medium" : ""}`}>{name()}</Text>
      <Text class="text-xs text-subtle">{formatCount(props.line.count)}</Text>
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
      <Text class="flex-1 text-xs text-muted-foreground line-clamp-1">{props.parameter.name}</Text>
      <If when={color()}>{(fill) => <View class="h-3 w-3 rounded-sm border border-border" style={{ backgroundColor: fill() }} />}</If>
      <View selectable><Text class="font-mono text-xs text-foreground">{values().map((value) => String(Number(value.toFixed(4)))).join(", ")}</Text></View>
    </View>
  );
}

/** A file named by another, its picture when it has one. A press goes to it; one that is not in the archive is dimmed. */
function FileRow(props: { archive: Archive; label?: string; file: FileReference }) {
  const name = () => props.file.path.split("/").at(-1) ?? props.file.path;
  const picture = signal<Texture | null | undefined>(undefined);
  effect(() => {
    const { archive, file } = props;
    picture.set(undefined);
    const node = file.node;
    if (node == null || !/\.tex$/i.test(file.path)) return;
    picture.set(cachedThumbnail(archive, node));
    if (untracked(picture) !== undefined) return;
    return requestThumbnail(archive, node, (made) => {
      if (props.file.node === node) picture.set(made);
    });
  });
  return (
    <BaseButton
      accessibilityLabel={props.file.path}
      tooltip={props.file.node == null ? `${props.file.path}\n${t("contents.missing")}` : props.file.path}
      disabled={props.file.node == null}
      class={`mx-2 flex-row items-center gap-2 rounded-lg pe-2 hover:bg-hover active:bg-pressed disabled:opacity-50 ${props.label ? "ps-5" : "ps-2"}`}
      style={{ height: ROW_HEIGHT }}
      onPress={() => reveal(props.file.node!)}
    >
      <View class="h-5 w-5 items-center justify-center">
        <If when={picture()} else={<Icon icon={File} size={14} weight={1.5} tint={token("muted-foreground") as string} />}>
          {(image) => <TextureImage texture={image().key} style={{ width: 20, height: 20, objectFit: "cover" }} />}
        </If>
      </View>
      <Text class="flex-1 text-[13px] text-foreground line-clamp-1">{name()}</Text>
      <If when={props.label}><Text class="max-w-40 text-xs text-subtle line-clamp-1">{props.label}</Text></If>
    </BaseButton>
  );
}

function Motions(props: { contents: Contents }) {
  const { query, list } = createSearch(() => props.contents);
  const all = computed(() => props.contents.motions().map((motion, index) => ({ ...motion, index })));
  const rows = computed(() => all().filter(({ name }) => holds(name, query().trim())));
  return (
    <View class="flex-1">
      <Bar query={query} shown={rows().length} total={all().length} />
      <If when={!rows().length}><Nothing /></If>
      <List ref={list} class="flex-1" each={rows()} estimatedItemSize={ROW_HEIGHT} keyExtractor={(motion) => String(motion.index)}>
        {(motion) => (
          <View class="flex-row items-center gap-2 px-4" style={{ height: ROW_HEIGHT }}>
            <View selectable class="flex-1"><Text class="text-[13px] text-foreground line-clamp-1">{motion().name}</Text></View>
            <Text class="text-xs text-subtle">{t("motion.seconds", { count: motion().seconds.toFixed(1) })}</Text>
          </View>
        )}
      </List>
    </View>
  );
}

function References(props: { archive: Archive; contents: Contents }) {
  const { query, list } = createSearch(() => props.contents);
  const all = computed(() => props.contents.references());
  const rows = computed(() => all().filter(({ path }) => holds(path, query().trim())));
  return (
    <View class="flex-1">
      <Bar query={query} shown={rows().length} total={all().length} />
      <If when={!rows().length}><Nothing /></If>
      <List ref={list} class="flex-1" each={rows()} estimatedItemSize={ROW_HEIGHT} keyExtractor={(file) => file.path}>
        {(file) => <FileRow archive={props.archive} file={file()} />}
      </List>
    </View>
  );
}
