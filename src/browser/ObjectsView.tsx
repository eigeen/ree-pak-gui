// The objects of a scene, a prefab or user data as text: JSON with comments, to read, search, select and copy as code
// is. What names a file or another object of the file leads there.
import { cleanup, Clipboard, computed, effect, keymap, resource, signal, token, untracked, View, type ViewRef } from "nsh";
import { Button as BaseButton, Editor, Menu as BaseMenu, type EditorContextMenuEvent, type EditorDecoration, type EditorFoldRange, type EditorHoverEvent, type EditorPosition, type EditorRef, type EditorSearchResult } from "nsh/base";
import { t } from "nsh/i18n";
import type { Archive, Contents, ObjectDetails, ObjectMark, ObjectText } from "ree-native";

import { MenuSeparator, menuPopup } from "@/components/ui/menu";
import { Icon, TriangleAlert } from "@/lib/ui/icons";
import { askUses, linksOf, readLinks } from "../links";
import { settings } from "../settings/store";
import { currentArchive, goToFile, goToList, goToTarget, landed, openBehind, openTable, rememberLine, seeking } from "../store";
import { keepActive, typeName } from "../tabs";
import { iconButton } from "../ui/toolbar";
import { createSearch, FindField } from "./contentsParts";
import { ShortcutItem, shortcutLabel } from "./ExportItems";
import { formatCount } from "./format";
import { wantedLanguages } from "./languages";
import { ObjectHover } from "./ObjectHover";
import { ListTable } from "./TableView";
import { menuPlace, useTools, type FileViewState, type MenuPlace } from "./viewerParts";
import { hint } from "../ui/hint";

/** The marks the editor gets at once, as it takes a limited number: of longer texts those around what is in view. */
const MARKS = 40_000;
/** The lines with marks before the first in view, and how often to see where a long text is scrolled to. */
const MARKED_BEFORE = 4000;
const FOLLOW = 120;
/** GUIDs looked for at once by what their messages say. */
const SAYING = 1000;
/** The most folds the editor takes; more fold by their indentation. */
const FOLDS = 250_000;
/** The height of a line, in sizes of its text. */
const LINE_HEIGHT = 1.6;
/** How long a line gone to stands out. */
const SHOWN = 1500;
/** How far the pointer may move in a press on a link that is not a drag over its text. */
const STILL = 4;

const MARK_CLASS: Record<ObjectMark["kind"], string> = {
  name: "text-code-name",
  type: "text-code-type",
  enum: "text-code-enum",
  guid: "text-code-guid",
  file: "text-foreground",
  missing: "text-muted-foreground",
  object: "text-foreground",
  message: "text-code-guid",
  linked: "text-code-guid",
  shared: "text-code-guid",
  list: "text-muted-foreground",
};
/** What a link shows after its name: it leads to another file, to a line of this one, or to a list of places. */
const LEADS: Partial<Record<ObjectMark["kind"], string>> = { file: " ↗", object: " →", message: " ↗", linked: " ↗" };
/** What leads somewhere, as a tag on the line; the text under it, to copy and search, stays whole. */
const LINK_CLASS = "rounded bg-selected px-1.5 text-accent-text";
/** A file that is not in the archive: a reference all the same, but one that leads nowhere. */
const MISSING_CLASS = "rounded bg-field px-1.5 text-muted-foreground";
const FOUND_CLASS = "rounded bg-warning/40 px-1.5 text-foreground";

const GUID_PART = /^[\da-f\\-]{4,}$/i;

const range = (mark: ObjectMark) => ({ start: { line: mark.line, column: mark.start }, end: { line: mark.line, column: mark.end } });

/** A file goes by its name, unless what is searched for is in its folders: then it shows where. */
function decorate(mark: ObjectMark, searched: RegExp | null, saying: ReadonlySet<number>): EditorDecoration {
  const out = { range: range(mark), class: MARK_CLASS[mark.kind] };
  if (mark.target == null) return out;
  const isPath = mark.kind === "file" || mark.kind === "missing";
  const name = isPath ? mark.target.split("/").at(-1)! : mark.target;
  // A message stands for its GUID, which is what the search finds.
  if (mark.kind === "message" && searched && !searched.test(name) && GUID_PART.test(searched.source)) return out;
  if (searched && name !== mark.target && searched.test(mark.target) && !searched.test(name)) return out;
  const label = `${name}${mark.kind === "shared" ? `  ×${formatCount(mark.others)}` : mark.kind === "list" ? ` · ${t("table.table")}` : (LEADS[mark.kind] ?? "")}`;
  return { ...out, label, labelClass: searched?.test(name) || (mark.kind === "message" && saying.has(mark.line)) ? FOUND_CLASS : mark.kind === "missing" ? MISSING_CLASS : LINK_CLASS };
}

/** What a file's objects are written as. */
type Written = { text: string; source: ObjectText; ranges: EditorFoldRange[]; doubts: EditorDecoration[] };
const written = new WeakMap<Contents, Promise<Written | null>>();

async function write(contents: Contents): Promise<Written | null> {
  const source = await contents.objectText();
  if (!source) return null;
  const doubts = source.doubts().slice(0, MARKS).map(({ line }) => ({ range: { start: { line, column: 0 }, end: { line, column: 1 } }, lineClass: "bg-warning/10" }));
  return { text: source.text, source, ranges: source.folds(), doubts };
}

function read(contents: Contents) {
  if (!written.has(contents)) written.set(contents, write(contents));
  return written.get(contents)!;
}

/** The text, or the table of a list in it. */
export function ObjectsView(props: { archive: Archive; contents: Contents; view: FileViewState }) {
  const text = resource(() => props.contents, read);
  const list = computed(() => {
    landed();
    return props.view.memory.list;
  });
  return (
    <View class="flex-1">
      <Each of={text() ? [text()!] : []}>
        {(now) => (
          <If when={list()} else={<TextPane contents={props.contents} written={now()} view={props.view} />}>
            {(list) => <Each of={[list()]}>{(list) => <ListTable archive={props.archive} source={now().source} list={list()} />}</Each>}
          </If>
        )}
      </Each>
    </View>
  );
}

function TextPane(props: { contents: Contents; written: Written; view: FileViewState }) {
  const { query } = createSearch(() => props.view);
  const result = signal<EditorSearchResult | null>(null);
  let editor: EditorRef | null = null;
  let doubt = -1;
  const doubts = () => {
    const { changed, unread } = props.contents.doubts;
    return [
      changed > 0 ? t("contents.changedCount", { count: formatCount(changed) }) : null,
      unread > 0 ? t("contents.unreadCount", { count: formatCount(unread) }) : null,
    ].filter((line) => line != null).join("\n");
  };
  /** Goes to the next object in doubt after the last one gone to, round at the end. */
  const nextDoubt = () => {
    const lines = props.written.source.doubts();
    const next = lines.find(({ line }) => line > doubt) ?? lines[0];
    if (!next) return;
    doubt = next.line;
    editor?.goToLine(doubt);
  };
  useTools(() => (
    <>
      <FindField query={query} result={query().trim() ? result() : null} onStep={(back) => editor?.run(back ? "findPrevious" : "findNext")} />
      <If when={doubts()}>
        <BaseButton accessibilityLabel={doubts()} tooltip={hint(doubts())} onPress={nextDoubt} class={iconButton("sm")}>
          <Icon icon={TriangleAlert} size={14} tint={token("warning") as string} />
        </BaseButton>
      </If>
    </>
  ));
  return (
    <ObjectsText written={props.written} view={props.view} query={query()} onResult={(next) => result.set(next)} onEditor={(ref) => { editor = ref; }} />
  );
}

/** Words in the order they come on a line, whatever is between them. */
const pattern = (query: string) => query.trim().split(/\s+/).map((word) => word.replace(/[\\^$.*+?()[\]{}|#&~-]/g, "\\$&")).join(".*?");

/** What is said of a line goes to the left of its place where there is no room for the widest to the right. */
const HOVER_WIDTH = 520;
type Hover = { details: ObjectDetails; doubt: string | null; at: EditorHoverEvent["pageBounds"]; align: "start" | "end" };
type MenuAt = MenuPlace & { line: number; details: ObjectDetails | null; block: EditorFoldRange | null; selected: string };

function ObjectsText(props: { written: Written; view: FileViewState; query: string; onResult: (result: EditorSearchResult) => void; onEditor: (ref: EditorRef) => void }) {
  const { source, text, ranges } = untracked(() => props.written);
  const { path, memory } = untracked(() => props.view);
  // Other types write other lines: what was remembered of those is of no use.
  const before = memory.text?.length === text.length ? memory.text : null;
  const left = (memory.text = { length: text.length, line: before?.line ?? 0, folds: before?.folds ?? null });
  const folded = left.folds ?? source.components();
  let editor: EditorRef;
  let host: ViewRef;
  const doubts = new Map(source.doubts().map(({ line, unread }) => [line, t(unread ? "contents.unread" : "contents.changed")]));
  /** Where the text ends on the right, in the window. */
  let right = 0;
  const hover = signal<Hover | null>(null);
  const menu = signal<MenuAt | null>(null);
  const start = (ref: EditorRef) => {
    editor = ref;
    props.onEditor(ref);
    ref.setFolds(folded);
    if (left.line) ref.scrollToLine(left.line);
  };
  /** The marks from line `from` on; there are more after line `to` when that is not `null`. */
  const markFrom = (from: number) => {
    const marks = source.marks(from, MARKS - props.written.doubts.length);
    const to = marks.length < MARKS - props.written.doubts.length ? null : marks.at(-1)!.line;
    return { from, to, marks };
  };
  const marked = signal(untracked(() => markFrom(Math.max(0, left.line - MARKED_BEFORE))));
  /** The GUIDs that show as a message with the words searched for: the text has only the GUID. */
  const saying = computed(() => {
    void marked();
    return source.saying(props.query, SAYING);
  });
  const decorations = computed(() => {
    const searched = props.query.trim() ? new RegExp(pattern(props.query), "i") : null;
    const lines = new Set(saying().lines);
    return [...props.written.doubts, ...marked().marks.map((mark) => decorate(mark, searched, lines))];
  });
  // GUIDs become links once it is known where they lead.
  effect(() => {
    const archive = currentArchive();
    if (!archive || !source.hasGuids) return;
    const [links, languages] = [linksOf(archive), wantedLanguages()];
    if (!links) return void readLinks(archive).catch((error) => console.error("links", error));
    let gone = false;
    void source.connect(links, languages).then(
      (changed) => { if (changed && !gone) untracked(() => marked.set(markFrom(marked().from))); },
      (error) => console.error("links", error),
    );
    return () => { gone = true; };
  });
  effect(() => {
    const timer = setInterval(async () => {
      const { start: { line } } = await editor.visibleRange();
      left.line = line;
      const { from, to } = untracked(marked);
      if (line < from || (to != null && line + MARKED_BEFORE / 4 > to && from !== Math.max(0, line - MARKED_BEFORE))) marked.set(markFrom(Math.max(0, line - MARKED_BEFORE)));
    }, FOLLOW);
    return () => clearInterval(timer);
  });
  effect(() => {
    const to = seeking();
    if (to?.path !== path) return;
    seeking.set(null);
    editor.scrollToLine(to.line);
  });
  /** The line gone to, for a moment. */
  const shown = signal(false);
  let hiding: ReturnType<typeof setTimeout> | undefined;
  const goToLine = (line: number) => {
    shown.set(true);
    editor.goToLine(line);
    clearTimeout(hiding);
    hiding = setTimeout(() => shown.set(false), SHOWN);
  };
  cleanup(() => clearTimeout(hiding));
  effect(() => {
    landed();
    const to = memory.landing;
    memory.landing = null;
    const line = to && source.lineOf(to);
    if (line != null) untracked(() => goToLine(line));
  });
  effect(() => {
    if (props.query.trim()) queueMicrotask(() => editor.run("findNext"));
  });

  /** The file or the object a character of a link leads to. */
  const linkAt = ({ line, column }: EditorPosition) => {
    const details = source.details(line);
    const link = details?.link;
    return link && link.kind !== "missing" && link.kind !== "guid" && column >= link.start && column <= link.end ? details : null;
  };
  const follow = (details: ObjectDetails, line: number, behind = false) => {
    hover.set(null);
    if (details.writtenAt != null) {
      rememberLine();
      goToLine(details.writtenAt);
    } else if (details.file?.node != null) {
      keepActive();
      (behind ? openBehind : goToFile)(details.file.node);
    } else if (details.leadsTo) {
      keepActive();
      goToTarget(details.leadsTo, behind);
    } else if (details.link?.kind === "list") goToList(details.list!);
    else findUses(details, line);
  };
  /** The line whose places are listed, to keep in view as the list takes its room. */
  let listed: number | null = null;
  const findUses = ({ guid, others, message }: ObjectDetails, line: number) => {
    if (!guid || !others) return;
    listed = line;
    askUses(guid, message?.text || message?.name);
  };
  /** Does something with the line the caret is on. */
  const atCaret = async (act: (details: ObjectDetails, line: number) => void) => {
    const line = (await editor.selections()).at(-1)?.head.line;
    const details = line == null ? null : source.details(line);
    if (details) act(details, line!);
  };
  effect(() => keymap.bind({ f12: () => void atCaret(follow), "shift+f12": () => void atCaret(findUses) }, { overFocused: true }));
  // A link is followed once it is let go of, so that its text can be dragged over.
  let pressed: { x: number; y: number; details: ObjectDetails; line: number; behind: boolean } | null = null;

  const openMenu = async ({ position, x, y }: EditorContextMenuEvent) => {
    hover.set(null);
    const [selected, place] = await Promise.all([editor.selectedText(), host.measure()]);
    if (!place) return;
    const line = position.line;
    menu.set({ ...menuPlace(place, x, y), line, details: source.details(line), block: blockAt(line), selected });
  };
  /** The innermost block a line is of. */
  const blockAt = (line: number) => {
    const around = ranges.filter(({ startLine, endLine }) => startLine <= line && line <= endLine);
    return around.length ? around.reduce((inner, fold) => (fold.startLine > inner.startLine ? fold : inner)) : null;
  };
  const copy = (value: string) => void Clipboard.writeText(value);
  const copyBlock = ({ startLine, endLine }: EditorFoldRange) => {
    const lines = text.split("\n").slice(startLine, endLine + 1);
    const indent = lines[0].length - lines[0].trimStart().length;
    copy(lines.map((line) => line.slice(indent)).join("\n"));
  };
  return (
    <View
      ref={(ref) => { host = ref!; }}
      class="flex-1"
      onLayout={() => {
        void host.measure().then((place) => { if (place) right = place.pagePosition.x + place.bounds.size.width; });
        if (listed != null) editor.scrollToLine(listed);
        listed = null;
      }}
      onTouchEnd={({ pageX, pageY }) => {
        const now = pressed;
        pressed = null;
        if (now && Math.hypot(pageX - now.x, pageY - now.y) < STILL) follow(now.details, now.line, now.behind);
      }}
    >
      <Editor
        ref={start}
        class="flex-1"
        readOnly
        defaultValue={text}
        language="json5"
        accessibilityLabel={t("contents.objects")}
        fontSize={settings().fontSizes.code}
        lineHeight={Math.round(settings().fontSizes.code * LINE_HEIGHT)}
        softWrap
        tabSize={2}
        activeLine={shown()}
        classes={{ activeLine: "bg-selected" }}
        scrollBeyondLastLine={false}
        foldRanges={ranges.length > FOLDS ? null : ranges}
        decorations={decorations()}
        search={props.query.trim() ? { query: [pattern(props.query), ...saying().guids].join("|"), regex: true } : null}
        onSearchChange={({ result }) => props.onResult(result)}
        onFoldChange={({ folds }) => {
          // The first is what the text starts with, and a line gone to unfolds what it is in.
          if (!untracked(shown) && (left.folds ? folds.length !== left.folds.length : folds.length !== folded.length)) keepActive();
          left.folds = folds;
        }}
        onHover={({ position, pageBounds }) => {
          const details = source.details(position.line);
          hover.set(details && { details, doubt: doubts.get(position.line) ?? null, at: pageBounds, align: pageBounds.origin.x + HOVER_WIDTH > right ? "end" : "start" });
        }}
        onHoverEnd={() => hover.set(null)}
        onTextPress={({ position, pagePosition, modifiers, clicks }) => {
          const details = clicks === 1 && !modifiers.shift ? linkAt(position) : null;
          pressed = details && { x: pagePosition.x, y: pagePosition.y, details, line: position.line, behind: modifiers.control || modifiers.platform };
        }}
        onContextMenu={(event) => void openMenu(event)}
      />
      <If when={menu() ? null : hover()}>{(now) => <ObjectHover details={now().details} doubt={now().doubt} at={now().at} align={now().align} />}</If>
      <If when={menu()}>{(now) => <TextMenu at={now()} onClose={() => menu.set(null)} onFollow={follow} onFindUses={findUses} onCopy={copy} onCopyBlock={copyBlock} onRun={(command) => editor.run(command)} />}</If>
    </View>
  );
}

function TextMenu(props: {
  at: MenuAt;
  onClose: () => void;
  onFollow: (details: ObjectDetails, line: number) => void;
  onFindUses: (details: ObjectDetails, line: number) => void;
  onCopy: (text: string) => void;
  onCopyBlock: (fold: EditorFoldRange) => void;
  onRun: (command: "foldAll" | "unfoldAll") => void;
}) {
  const chrome = menuPopup();
  const details = () => props.at.details;
  const follows = () => {
    const now = details();
    if (now?.writtenAt != null) return t("contents.openObject");
    if (now?.file?.node != null) return t("contents.openFile");
    return now?.leadsTo ? t(now.message ? "links.openMessage" : "links.open") : null;
  };
  return (
    <BaseMenu
      defaultOpen
      align={props.at.align}
      placement={props.at.side}
      trigger={<View class="absolute" style={{ left: props.at.x, top: props.at.y, width: 1, height: 1 }} />}
      onClose={props.onClose}
      popupStyle={chrome.popupStyle}
      popupStartingStyle={chrome.popupStartingStyle}
      popupEndingStyle={chrome.popupEndingStyle}
      backdropStyle={chrome.backdropStyle}
    >
      <If when={follows()}>{(label) => <ShortcutItem label={label()} keys="F12" onSelect={() => props.onFollow(details()!, props.at.line)} />}</If>
      <If when={details()?.others}><ShortcutItem label={t("links.find")} keys="Shift+F12" onSelect={() => props.onFindUses(details()!, props.at.line)} /></If>
      <If when={details()?.list}>{(list) => <ShortcutItem label={t("table.openList")} onSelect={() => goToList(list())} />}</If>
      <If when={details()?.objectType}>{(type) => <ShortcutItem label={t("table.open", { type: typeName(type()) })} onSelect={() => openTable(type())} />}</If>
      <If when={follows() || details()?.others || details()?.objectType}><MenuSeparator /></If>
      <ShortcutItem label={t("contents.copy")} keys={shortcutLabel("C")} disabled={!props.at.selected} onSelect={() => props.onCopy(props.at.selected)} />
      <If when={details()?.value != null}><ShortcutItem label={t("contents.copyValue")} onSelect={() => props.onCopy(details()!.value!)} /></If>
      <If when={props.at.block}>{(block) => <ShortcutItem label={t("contents.copyBlock")} onSelect={() => props.onCopyBlock(block())} />}</If>
      <MenuSeparator />
      <ShortcutItem label={t("contents.foldAll")} onSelect={() => props.onRun("foldAll")} />
      <ShortcutItem label={t("contents.unfoldAll")} onSelect={() => props.onRun("unfoldAll")} />
    </BaseMenu>
  );
}
