// The objects of a scene, a prefab or user data as text: JSON with comments, to read, search, select and copy as code
// is. What names a file or another object of the file leads there.
import { Clipboard, effect, resource, signal, Text, token, untracked, View, type ViewRef } from "nsh";
import { Editor, Menu as BaseMenu, type EditorContextMenuEvent, type EditorDecoration, type EditorFoldRange, type EditorHoverEvent, type EditorPosition, type EditorRef, type EditorSearchResult } from "nsh/base";
import { t } from "nsh/i18n";
import type { Contents, ObjectDetails, ObjectMark, ObjectText } from "ree-native";

import { MenuSeparator, menuPopup } from "@/components/ui/menu";
import { Icon, TriangleAlert } from "@/lib/ui/icons";
import { reveal } from "../store";
import { createSearch, FindField } from "./contentsParts";
import { ShortcutItem, shortcutLabel } from "./ExportItems";
import { formatCount } from "./format";
import { ObjectHover } from "./ObjectHover";

/** The marks the editor gets at once, as it takes a limited number: of longer texts those around what is in view. */
const MARKS = 40_000;
/** The lines with marks before the first in view, and how often to see where a long text is scrolled to. */
const MARKED_BEFORE = 4000;
const FOLLOW = 120;
/** The most folds the editor takes; more fold by their indentation. */
const FOLDS = 250_000;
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
};
/** What leads somewhere, as a tag on the line; the text under it, to copy and search, stays whole. */
const LINK_CLASS = "rounded bg-selected px-1.5 text-accent-text";
/** A file that is not in the archive: a reference all the same, but one that leads nowhere. */
const MISSING_CLASS = "rounded bg-field px-1.5 text-muted-foreground";
const FOUND_CLASS = "rounded bg-warning/40 px-1.5 text-foreground";

const range = (mark: ObjectMark) => ({ start: { line: mark.line, column: mark.start }, end: { line: mark.line, column: mark.end } });

/** A file goes by its name, unless what is searched for is in its folders: then it shows where. */
function decorate(mark: ObjectMark, searched: RegExp | null): EditorDecoration {
  const out = { range: range(mark), class: MARK_CLASS[mark.kind] };
  if (mark.target == null) return out;
  const name = mark.kind === "object" ? mark.target : mark.target.split("/").at(-1)!;
  if (searched && name !== mark.target && searched.test(mark.target) && !searched.test(name)) return out;
  const label = { file: `${name} ↗`, object: `${name} →` }[mark.kind as string] ?? name;
  return { ...out, label, labelClass: searched?.test(name) ? FOUND_CLASS : mark.kind === "missing" ? MISSING_CLASS : LINK_CLASS };
}

/** What a file's objects are written as, with what is folded and how far it is scrolled: it stays so when they move to
 * the viewer or back. */
type Written = { text: string; source: ObjectText; ranges: EditorFoldRange[]; doubts: EditorDecoration[]; folds: EditorFoldRange[]; top: EditorPosition | null };
const written = new WeakMap<Contents, Promise<Written | null>>();

async function write(contents: Contents): Promise<Written | null> {
  const source = await contents.objectText();
  if (!source) return null;
  const doubts = source.doubts().slice(0, MARKS).map(({ line }) => ({ range: { start: { line, column: 0 }, end: { line, column: 1 } }, lineClass: "bg-warning/10" }));
  return { text: source.text, source, ranges: source.folds(), doubts, folds: source.components(), top: null };
}

function read(contents: Contents) {
  if (!written.has(contents)) written.set(contents, write(contents));
  return written.get(contents)!;
}

export function ObjectsView(props: { contents: Contents; wide?: boolean }) {
  const { query } = createSearch(() => props.contents);
  const text = resource(() => props.contents, read);
  const result = signal<EditorSearchResult | null>(null);
  let editor: EditorRef | null = null;
  const doubts = () => props.contents.doubts;
  return (
    <View class="flex-1">
      <FindField query={query} result={query().trim() ? result() : null} onStep={(back) => editor?.run(back ? "findPrevious" : "findNext")} />
      <If when={doubts().changed > 0}><Doubt text={t("contents.changedCount", { count: formatCount(doubts().changed) })} /></If>
      <If when={doubts().unread > 0}><Doubt text={t("contents.unreadCount", { count: formatCount(doubts().unread) })} /></If>
      <Each of={text() ? [text()!] : []}>
        {(now) => <ObjectsText written={now()} wide={props.wide} query={query()} onResult={(next) => result.set(next)} onEditor={(ref) => { editor = ref; }} />}
      </Each>
    </View>
  );
}

/** Words in the order they come on a line, whatever is between them. */
const pattern = (query: string) => query.trim().split(/\s+/).map((word) => word.replace(/[\\^$.*+?()[\]{}|#&~-]/g, "\\$&")).join(".*?");

/** What floats goes to the left of its place where there is no room for the widest to the right. */
const MENU_WIDTH = 240;
const HOVER_WIDTH = 520;
type Align = "start" | "end";
type Hover = { details: ObjectDetails; doubt: string | null; at: EditorHoverEvent["pageBounds"]; align: Align };
type MenuAt = { x: number; y: number; align: Align; line: number; details: ObjectDetails | null; block: EditorFoldRange | null; selected: string };

function ObjectsText(props: { written: Written; wide?: boolean; query: string; onResult: (result: EditorSearchResult) => void; onEditor: (ref: EditorRef) => void }) {
  const { source, text, ranges } = untracked(() => props.written);
  let editor: EditorRef;
  let host: ViewRef;
  const doubts = new Map(source.doubts().map(({ line, unread }) => [line, t(unread ? "contents.unread" : "contents.changed")]));
  /** Where the text ends on the right, in the window. */
  let right = 0;
  const sideOf = (x: number, width: number): Align => (x + width > right ? "end" : "start");
  const hover = signal<Hover | null>(null);
  const menu = signal<MenuAt | null>(null);
  const start = (ref: EditorRef) => {
    editor = ref;
    props.onEditor(ref);
    ref.setFolds(props.written.folds);
    if (props.written.top) ref.scrollToLine(props.written.top.line);
  };
  /** The marks from line `from` on; there are more after line `to` when that is not `null`. */
  const markFrom = (from: number, query: string) => {
    const searched = query.trim() ? new RegExp(pattern(query), "i") : null;
    const marks = source.marks(from, MARKS - props.written.doubts.length);
    const to = marks.length < MARKS - props.written.doubts.length ? null : marks.at(-1)!.line;
    return { from, to, decorations: [...props.written.doubts, ...marks.map((mark) => decorate(mark, searched))] };
  };
  const marked = signal(untracked(() => markFrom(Math.max(0, (props.written.top?.line ?? 0) - MARKED_BEFORE), props.query)));
  effect(() => {
    const { query } = props;
    untracked(() => marked.set(markFrom(marked().from, query)));
  });
  effect(() => {
    const timer = setInterval(async () => {
      const { start: { line } } = await editor.visibleRange();
      props.written.top = { line, column: 0 };
      const { from, to } = untracked(marked);
      if (line < from || (to != null && line + MARKED_BEFORE / 4 > to && from !== Math.max(0, line - MARKED_BEFORE))) marked.set(markFrom(Math.max(0, line - MARKED_BEFORE), untracked(() => props.query)));
    }, FOLLOW);
    return () => clearInterval(timer);
  });
  effect(() => {
    if (props.query.trim()) queueMicrotask(() => editor.run("findNext"));
  });

  /** The file or the object a character of a link leads to. */
  const linkAt = ({ line, column }: EditorPosition) => {
    const details = source.details(line);
    const link = details?.link;
    return link && link.kind !== "missing" && column >= link.start && column <= link.end ? details : null;
  };
  const follow = (details: ObjectDetails) => {
    hover.set(null);
    if (details.writtenAt != null) editor.goToLine(details.writtenAt);
    else if (details.file?.node != null) reveal(details.file.node);
  };
  // A link is followed once it is let go of, so that its text can be dragged over.
  let pressed: { x: number; y: number; details: ObjectDetails } | null = null;

  const openMenu = async ({ position, x, y }: EditorContextMenuEvent) => {
    hover.set(null);
    const [selected, place] = await Promise.all([editor.selectedText(), host.measure()]);
    if (!place) return;
    const line = position.line;
    menu.set({ x: x - place.pagePosition.x, align: sideOf(x, MENU_WIDTH), y: y - place.pagePosition.y, line, details: source.details(line), block: blockAt(line), selected });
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
      onLayout={() => void host.measure().then((place) => { if (place) right = place.pagePosition.x + place.bounds.size.width; })}
      onTouchEnd={({ pageX, pageY }) => {
        const now = pressed;
        pressed = null;
        if (now && Math.hypot(pageX - now.x, pageY - now.y) < STILL) follow(now.details);
      }}
    >
      <Editor
        ref={start}
        class="flex-1"
        readOnly
        defaultValue={text}
        language="json5"
        accessibilityLabel={t("contents.objects")}
        fontSize={props.wide ? 13 : 12}
        lineHeight={props.wide ? 21 : 19}
        lineNumbers={!!props.wide}
        softWrap
        tabSize={2}
        activeLine={false}
        scrollBeyondLastLine={false}
        foldRanges={ranges.length > FOLDS ? null : ranges}
        decorations={marked().decorations}
        search={props.query.trim() ? { query: pattern(props.query), regex: true } : null}
        onSearchChange={({ result }) => props.onResult(result)}
        onFoldChange={({ folds }) => { props.written.folds = folds; }}
        onHover={({ position, pageBounds }) => {
          const details = source.details(position.line);
          hover.set(details && { details, doubt: doubts.get(position.line) ?? null, at: pageBounds, align: sideOf(pageBounds.origin.x, HOVER_WIDTH) });
        }}
        onHoverEnd={() => hover.set(null)}
        onTextPress={({ position, pagePosition, modifiers, clicks }) => {
          const details = clicks === 1 && !modifiers.shift ? linkAt(position) : null;
          pressed = details && { x: pagePosition.x, y: pagePosition.y, details };
        }}
        onContextMenu={(event) => void openMenu(event)}
      />
      <If when={menu() ? null : hover()}>{(now) => <ObjectHover details={now().details} doubt={now().doubt} at={now().at} align={now().align} />}</If>
      <If when={menu()}>{(now) => <TextMenu at={now()} onClose={() => menu.set(null)} onFollow={follow} onCopy={copy} onCopyBlock={copyBlock} onRun={(command) => editor.run(command)} />}</If>
    </View>
  );
}

function TextMenu(props: {
  at: MenuAt;
  onClose: () => void;
  onFollow: (details: ObjectDetails) => void;
  onCopy: (text: string) => void;
  onCopyBlock: (fold: EditorFoldRange) => void;
  onRun: (command: "foldAll" | "unfoldAll") => void;
}) {
  const chrome = menuPopup();
  const details = () => props.at.details;
  const follows = () => (details()?.writtenAt != null ? t("contents.openObject") : details()?.file?.node != null ? t("contents.openFile") : null);
  return (
    <BaseMenu
      defaultOpen
      align={props.at.align}
      trigger={<View class="absolute" style={{ left: props.at.x, top: props.at.y, width: 1, height: 1 }} />}
      onClose={props.onClose}
      popupStyle={chrome.popupStyle}
      popupStartingStyle={chrome.popupStartingStyle}
      popupEndingStyle={chrome.popupEndingStyle}
      backdropStyle={chrome.backdropStyle}
    >
      <If when={follows()}>
        {(label) => (
          <>
            <ShortcutItem label={label()} onSelect={() => props.onFollow(details()!)} />
            <MenuSeparator />
          </>
        )}
      </If>
      <ShortcutItem label={t("contents.copy")} keys={shortcutLabel("C")} disabled={!props.at.selected} onSelect={() => props.onCopy(props.at.selected)} />
      <If when={details()?.value != null}><ShortcutItem label={t("contents.copyValue")} onSelect={() => props.onCopy(details()!.value!)} /></If>
      <If when={props.at.block}>{(block) => <ShortcutItem label={t("contents.copyBlock")} onSelect={() => props.onCopyBlock(block())} />}</If>
      <MenuSeparator />
      <ShortcutItem label={t("contents.foldAll")} onSelect={() => props.onRun("foldAll")} />
      <ShortcutItem label={t("contents.unfoldAll")} onSelect={() => props.onRun("unfoldAll")} />
    </BaseMenu>
  );
}

function Doubt(props: { text: string }) {
  return (
    <View class="flex-row gap-2 px-4 pb-2">
      <View class="pt-0.5"><Icon icon={TriangleAlert} size={12} tint={token("warning") as string} /></View>
      <Text class="flex-1 text-xs text-muted-foreground">{props.text}</Text>
    </View>
  );
}
