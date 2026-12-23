// What the views of a file's contents are made of: the search over a list, and the row of a file that goes to it.
import { effect, keymap, signal, Text, token, untracked, View, type InputRef, type JSX, type ListRef, type Signal } from "nsh";
import { Button as BaseButton, Input, type EditorSearchResult } from "nsh/base";
import { t } from "nsh/i18n";
import { TextureImage, type Archive, type Contents, type FileReference, type Texture } from "ree-native";

import { ChevronDown, ChevronUp, File, Icon } from "@/lib/ui/icons";
import { reveal } from "../store";
import { formatCount } from "./format";
import { cachedThumbnail, requestThumbnail } from "./thumbnails";

export const ROW_HEIGHT = 28;
/** The editor counts no more matches than these. */
const MOST_COUNTED = 10_000;

/** What each file was last searched for: it is shown again when its list moves to the viewer or back. */
const searches = new WeakMap<Contents, string>();

/** What a list is searched for, empty for each new file. Every search shows its list from the top. */
export function createSearch(contents: () => Contents) {
  const query = signal("");
  let list: ListRef | null = null;
  effect(() => {
    query.set(searches.get(contents()) ?? "");
  });
  effect(() => {
    searches.set(untracked(contents), query());
    queueMicrotask(() => list?.scrollToOffset({ offset: 0, animated: false }));
  });
  return { query, list: (ref: ListRef | null) => { list = ref; } };
}

/** How many of `total` rows a search leaves. */
export const countOf = (shown: number, total: number) => (shown === total ? formatCount(total) : `${formatCount(shown)} / ${formatCount(total)}`);

/** The field over a list, and how many rows it leaves. */
export function Bar(props: { query: Signal<string>; count: string; children?: JSX.Element }) {
  return (
    <View class="h-9 flex-row items-center gap-2 px-4 pb-2">
      <Input class="h-7 flex-1 rounded-lg bg-field px-2 text-[13px] text-foreground" accessibilityLabel={t("contents.search")}
        placeholder={t("contents.search")} value={props.query()} onChange={({ value }) => props.query.set(value)} />
      <Text class="text-xs text-subtle">{props.count}</Text>
      {props.children}
    </View>
  );
}

/** The field that finds text among other text, with which match it is on. Enter goes to the next one, with Shift to the one before. */
export function FindField(props: { query: Signal<string>; result: EditorSearchResult | null; onStep: (back: boolean) => void }) {
  let input: InputRef | null = null;
  effect(() => keymap.bind({ "mod+f": () => input?.focus(), f3: () => props.onStep(false), "shift+f3": () => props.onStep(true) }));
  const count = () => {
    const { result } = props;
    if (!result) return "";
    const total = `${formatCount(result.count)}${result.count >= MOST_COUNTED ? "+" : ""}`;
    return result.count && result.current != null ? `${formatCount(result.current + 1)} / ${total}` : total;
  };
  const step = (icon: typeof ChevronUp, label: string, back: boolean) => (
    <BaseButton accessibilityLabel={label} tooltip={label} disabled={!props.result?.count} onPress={() => props.onStep(back)}
      class="h-7 w-7 items-center justify-center rounded-lg hover:bg-hover active:bg-pressed disabled:opacity-40">
      <Icon icon={icon} size={14} tint={token("muted-foreground") as string} />
    </BaseButton>
  );
  return (
    <View class="h-9 flex-row items-center gap-1 px-4 pb-2">
      <Input ref={(ref) => { input = ref; }} class="h-7 flex-1 rounded-lg bg-field px-2 text-[13px] text-foreground" accessibilityLabel={t("contents.search")}
        placeholder={t("contents.search")} value={props.query()} onChange={({ value }) => props.query.set(value)} onSubmit={() => props.onStep(false)} />
      <If when={props.result}>
        <Text class="px-1 text-xs text-subtle">{count()}</Text>
        {step(ChevronUp, t("contents.previous"), true)}
        {step(ChevronDown, t("contents.next"), false)}
      </If>
    </View>
  );
}

export function Nothing() {
  return <Text class="px-4 py-2 text-xs text-subtle">{t("contents.none")}</Text>;
}

/** Whether `text` holds every word of `query`. */
export const holds = (text: string, query: string) => {
  const lower = text.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => lower.includes(word));
};

/** A file named by another, its picture when it has one, `wide` by its whole path. A press goes to it; one that is not in the archive is dimmed. */
export function FileRow(props: { archive: Archive; label?: string; file: FileReference; wide?: boolean }) {
  const name = () => (props.wide ? props.file.path : (props.file.path.split("/").at(-1) ?? props.file.path));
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
