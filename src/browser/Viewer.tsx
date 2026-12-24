// The viewer beside the listing: the open files in tabs, and of the one on screen its content as an image, a model, sound,
// text, lists or bytes. It can take the whole window, the arrows then going through the listing's files.
import { computed, effect, keymap, resource, Scroll, signal, Text, untracked, View } from "nsh";
import { t } from "nsh/i18n";
import type { Archive, Contents, FileDetails, Preview } from "ree-native";

import { ChevronLeft, ChevronRight, Icon, Info } from "@/lib/ui/icons";
import { Button as BaseButton } from "nsh/base";
import { colors } from "@/lib/ui/theme";
import { currentGame } from "../lists";
import { askedUses } from "../links";
import { ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { resizePane, settings, updateSettings } from "../settings/store";
import { currentArchive, endFull, landed, stepFile } from "../store";
import { activeTab, isFull, memoryOf, setFull, tableType, type FileMode, type Tab } from "../tabs";
import { checkTypes, typesArrived, typesUrl } from "../types";
import { Maximize, Minimize } from "../ui/glyphs";
import { Segmented } from "../ui/segmented";
import { iconButton, ToolbarButton } from "../ui/toolbar";
import { contentsLabel, ContentsPane, namesFiles } from "./ContentsView";
import { FileInfo } from "./FileInfo";
import { unreadableReason } from "./format";
import { ModelView } from "./ModelView";
import { SoundBankView } from "./SoundBankView";
import { TableView } from "./TableView";
import { TabStrip } from "./TabStrip";
import { TextureStage } from "./TextureStage";
import { UsesPanel } from "./UsesPanel";
import { focusViewer, viewerHasKeys, viewerHost, viewerTools } from "./viewerParts";
import { hint } from "../ui/hint";

/** Decompressed bytes read for a preview: enough to recognize and read the start of a file, quick for any size. */
const PREVIEW_BYTES = 64 * 1024;
/** Bytes the hexadecimal view lays out; four hexadecimal digits number them. */
const HEX_BYTES = 4096;
/** From this width names and values, and 16 bytes, fit beside one another. */
const WIDE = 560;

export function Viewer() {
  effect(() => {
    if (isFull()) focusViewer();
  });
  effect(() => {
    if (!viewerHasKeys()) return;
    return keymap.bind({ space: () => (isFull() ? endFull() : setFull(true)) }, { when: "notEditing" });
  });
  effect(() => {
    if (!isFull()) return;
    // Escape gives the room back from a field or a text, too.
    const close = keymap.bind({ escape: endFull });
    const steps = keymap.bind({ left: () => stepFile(-1), right: () => stepFile(1) }, { when: "notEditing" });
    return () => {
      close();
      steps();
    };
  });
  return (
    <View {...viewerHost} focusable accessibilityLabel={t("viewer.label")} class="flex-1">
      <If when={activeTab()} else={
        <View class="flex-1 items-center justify-center">
          <Text class="text-(length:--text-body) text-muted-foreground">{t("inspector.none")}</Text>
        </View>
      }>
        {(tab) => (
          <>
            <TabStrip />
            <ResizablePanelGroup
              axis="vertical"
              class="flex-1"
              handleAccessibilityLabel={t("links.resize")}
              onResize={({ sizes }) => { if (sizes.length === 2) resizePane({ usesHeight: sizes[1] }); }}
            >
              <ResizablePanel minSize={160}>
                <If when={tableType(tab().path) != null} else={<FileView archive={currentArchive()!} tab={tab()} />}>
                  <Each of={[tab().path]}>{(path) => <TableView archive={currentArchive()!} type={tableType(path())!} />}</Each>
                </If>
              </ResizablePanel>
              <ResizablePanel size={settings().usesHeight} minSize={100} fixed visible={askedUses() != null}>
                <If when={askedUses()}><UsesPanel archive={currentArchive()!} /></If>
              </ResizablePanel>
            </ResizablePanelGroup>
          </>
        )}
      </If>
    </View>
  );
}

type Media = "image" | "sound" | "model";
/** What was read of a file: its start, and what it shows as when that is neither text nor bytes. */
type Read = { archive: Archive; node: number; game: string | null; types: number; preview: Preview; media: Media | null; contents: Contents | null };

/** The files read last, so that going between tabs reads none again. */
const KEPT = 6;
let reads: Read[] = [];

async function readFile({ archive, node, game, types }: Pick<Read, "archive" | "node" | "game" | "types">, aborted: AbortSignal): Promise<Read> {
  const known = reads.find((read) => read.archive === archive && read.node === node && read.game === game && read.types === types);
  if (known) {
    reads = [known, ...reads.filter((read) => read !== known)];
    return known;
  }
  const preview = await archive.preview(node, PREVIEW_BYTES);
  const media = preview.detectedKind === "tex" ? "image" : archive.isSoundBank(node) ? "sound" : archive.isModel(node) ? "model" : null;
  const read: Read = { archive, node, game, types, preview, media, contents: null };
  // A file passed over on the way to another is not read to its end.
  if (aborted.aborted) return read;
  if (!media && preview.text == null) {
    const contents = await archive.contents(node, game);
    if (game && contents.kind === "objects") void checkTypes(game);
    const offered = contents.needsTypes && typesUrl(game) != null;
    // One that lists nothing has its bytes to show.
    if (contents.count > 0 || offered) read.contents = contents;
  }
  reads = [read, ...reads.filter((other) => other.archive === archive)].slice(0, KEPT);
  return read;
}

const MEDIA_LABEL = { image: "preview.image", sound: "preview.sound", model: "preview.model" } as const;

function FileView(props: { archive: Archive; tab: Tab }) {
  const path = computed(() => props.tab.path);
  const node = computed(() => props.tab.node);
  const memory = computed(() => memoryOf(path()));
  const mode = signal<FileMode>("content");
  effect(() => {
    landed();
    mode.set(memory().mode);
  });
  const setMode = (next: FileMode) => {
    untracked(memory).mode = next;
    mode.set(next);
  };
  const details = () => {
    const found = props.archive.details(node());
    return found && "hash" in found ? found : null;
  };
  // What cannot be read has no content; the information still says why.
  const unreadable = () => {
    const found = details();
    return found ? unreadableReason(found) : null;
  };
  const reading = resource(
    () => (unreadable() == null ? { archive: props.archive, node: node(), game: currentGame(), types: typesArrived() } : null),
    (wanted, { signal: aborted }) => readFile(wanted, aborted),
  );
  const read = () => {
    const now = reading();
    return now && !reading.loading() && now.archive === props.archive && now.node === node() ? now : null;
  };
  const error = () => unreadable() ?? (reading.error() !== undefined && !reading.loading() ? t("preview.failed") : null);
  const media = () => (error() ? null : (read()?.media ?? null));
  const contents = () => (error() ? null : (read()?.contents ?? null));
  const hasContent = () => media() != null || contents() != null || (error() == null && read()?.preview.text != null);
  const named = () => contents() != null && namesFiles(contents()!);
  const shown = (): FileMode => (!hasContent() || mode() === "hex" ? "hex" : mode() === "references" && !named() ? "content" : mode());
  const width = signal(0);
  const contentLabel = () => (media() ? t(MEDIA_LABEL[media()!]) : contents() ? contentsLabel(contents()!) : t("preview.text"));

  return (
    <>
      <View class="h-9 flex-row items-center gap-1 pe-2 pb-2 ps-3">
        <If when={hasContent()}>
          <Segmented<FileMode>
            class={named() ? "me-1 w-52" : "me-1 w-40"}
            label={t("preview.mode")}
            value={shown()}
            options={[
              { value: "content", label: contentLabel() },
              ...(named() ? [{ value: "references" as const, label: t("contents.references") }] : []),
              { value: "hex", label: t("preview.hex") },
            ]}
            onChange={setMode}
          />
        </If>
        <View class="min-w-0 flex-1 flex-row items-center justify-end gap-1">
          <Each of={viewerTools() ? [viewerTools()!] : []}>{(tools) => tools().make()}</Each>
        </View>
        <If when={isFull()}>
          <ToolbarButton size="sm" icon={ChevronLeft} label={t("viewer.previous")} onPress={() => stepFile(-1)} />
          <ToolbarButton size="sm" icon={ChevronRight} label={t("viewer.next")} onPress={() => stepFile(1)} />
        </If>
        <BaseButton
          selected={settings().infoOpen}
          accessibilityLabel={t("viewer.info")}
          tooltip={hint(t("viewer.info"))}
          onPress={() => updateSettings({ infoOpen: !settings().infoOpen })}
          class={`${iconButton("sm")} selected:bg-field`}
        >
          <Icon icon={Info} size={14} tint={settings().infoOpen ? colors.foreground : colors.mutedForeground} />
        </BaseButton>
        <ToolbarButton
          size="sm"
          icon={isFull() ? Minimize : Maximize}
          label={isFull() ? t("viewer.restore") : t("viewer.fill")}
          onPress={() => (isFull() ? endFull() : setFull(true))}
        />
      </View>
      <View class="flex-1 flex-row">
        <View class="flex-1 overflow-hidden" onLayout={({ bounds }) => width.set(bounds.size.width)}>
          <If when={shown() === "content" ? media() : null} else={
            <If when={shown() === "hex" ? null : contents()} else={
              <Plain path={path()} mode={shown()} wide={width() >= WIDE} preview={read()?.preview ?? null} message={error()} />
            }>
              {(now) => (
                <ContentsPane archive={props.archive} contents={now()} view={{ path: path(), mode: shown(), memory: memory() }} wide={width() >= WIDE} />
              )}
            </If>
          }>
            {(kind) => (
              <If when={kind() === "sound"} else={
                <If when={kind() === "model"} else={<TextureStage archive={props.archive} node={node()} />}>
                  <View class="flex-1 px-3"><ModelView archive={props.archive} node={node()} /></View>
                </If>
              }>
                <SoundBankView archive={props.archive} node={node()} />
              </If>
            )}
          </If>
        </View>
        <If when={settings().infoOpen ? details() : null}>
          {(found) => (
            <FileInfo archive={props.archive} path={path()} details={found() as FileDetails} detected={read()?.preview.detectedKind ?? null} hasTypes={contents()?.kind === "objects"} />
          )}
        </If>
      </View>
    </>
  );
}

/** A file as text or as bytes, or why it shows as neither. */
function Plain(props: { path: string; mode: FileMode; wide: boolean; preview: Preview | null; message: string | null }) {
  const message = () => props.message ?? (props.preview == null ? t("browser.loading") : props.preview.bytes.length === 0 ? t("preview.empty") : null);
  const body = () => {
    const preview = props.preview!;
    return props.mode === "hex" ? hexDump(preview.bytes.subarray(0, HEX_BYTES), props.wide ? 16 : 8) : preview.text!;
  };
  return (
    <If when={message()} else={
      <Scroll class="flex-1" contentClass="px-4 pb-4">
        <View selectable><Text class="font-mono text-(length:--text-small) text-foreground">{body()}</Text></View>
      </Scroll>
    }>
      {(text) => (
        <View class="flex-1 items-center justify-center">
          <Text class="text-(length:--text-body) text-muted-foreground">{text()}</Text>
        </View>
      )}
    </If>
  );
}

/** `0000  4D 45 53 48 00 00 00 00  MESH....`, `width` bytes a line. */
function hexDump(bytes: Uint8Array, width: number): string {
  const lines: string[] = [];
  for (let start = 0; start < bytes.length; start += width) {
    const chunk = [...bytes.subarray(start, start + width)];
    const hex = chunk.map((byte) => byte.toString(16).toUpperCase().padStart(2, "0")).join(" ").padEnd(width * 3 - 1);
    const ascii = chunk.map((byte) => (byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : ".")).join("");
    lines.push(`${start.toString(16).toUpperCase().padStart(4, "0")}  ${hex}  ${ascii}`);
  }
  return lines.join("\n");
}
