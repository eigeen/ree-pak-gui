// The inspector beside the listing: the selected file's content as an image, a model, sound, text or bytes, then what
// the file is and where it comes from, and the paks it overrides. With nothing selected in a folder, the folder itself.
import { resource, Scroll, signal, Text, token, untracked, View, effect, type JSX } from "nsh";
import { windowState } from "nsh/desktop";
import { t } from "nsh/i18n";
import { TextureImage, type Archive, type Contents, type FileDetails, type FolderDetails, type Preview } from "ree-native";

import { File, Folder, Icon } from "@/lib/ui/icons";
import { Segmented } from "../ui/segmented";
import { currentGame } from "../lists";
import { currentArchive, currentFolder, inspectedNode, selectionSize, viewerState, viewSelected } from "../store";
import { checkTypes, TYPES_SOURCE, typesArrived, typesUrl } from "../types";
import { Maximize } from "../ui/glyphs";
import { ToolbarButton } from "../ui/toolbar";
import { archiveTitle, formatCount, formatSize, unreadableReason } from "./format";
import { contentsLabel, ContentsPane, namesFiles } from "./ContentsView";
import { ModelView } from "./ModelView";
import { SoundBankView } from "./SoundBankView";

/** Decompressed bytes read for a preview: enough to recognize and read the start of a file, quick for any size. */
const PREVIEW_BYTES = 64 * 1024;
/** Bytes the hexadecimal view lays out, 8 a line to fit the inspector; four hexadecimal digits number them. */
const HEX_BYTES = 4096;
/** The most the properties take under the preview, in points; more scroll. */
const PROPERTIES = 260;

/** The file the inspector has read, whose contents the viewer shows in its place. */
export type ShownFile = {
  archive: Archive;
  node: number;
  media: () => MediaSource | null;
  contents: () => Contents | null;
  loading: () => boolean;
  error: () => string | null;
};
const inspected = signal<ShownFile | null>(null);
export const shownFile = () => inspected();

export function Inspector() {
  const node = () => inspectedNode() ?? (selectionSize() === 0 ? currentFolder() : null);
  const details = () => {
    const archive = currentArchive();
    const n = node();
    return archive && n != null ? archive.details(n) : null;
  };
  const file = () => {
    const d = details();
    return d && "hash" in d ? d : null;
  };
  const folder = () => {
    const d = details();
    return d && !("hash" in d) ? d : null;
  };

  return (
    <View class="flex-1">
      <If when={details()} else={<Placeholder />}>
        {(d) => (
          <>
            <Header archive={currentArchive()!} path={d().path} isFile={file() != null} />
            <If when={file()}>{(f) => <FileView archive={currentArchive()!} node={node()!} details={f()} />}</If>
            <If when={folder()}>{(f) => <FolderView details={f()} />}</If>
          </>
        )}
      </If>
    </View>
  );
}

function Placeholder() {
  return (
    <View class="flex-1 items-center justify-center px-4">
      <Text class="text-[13px] text-muted-foreground">
        {selectionSize() > 1 ? t("browser.selected", { count: formatCount(selectionSize()) }) : t("inspector.none")}
      </Text>
    </View>
  );
}

function Header(props: { archive: Archive; path: string; isFile: boolean }) {
  const name = () => props.path.split("/").at(-1) || archiveTitle(props.archive);
  return (
    <View class="gap-1 px-4 pt-4 pb-3">
      <View class="flex-row items-center gap-2">
        <Icon icon={props.isFile ? File : Folder} size={16} weight={1.5} tint={token("muted-foreground") as string} />
        <Text class="flex-1 text-[15px] font-semibold text-foreground line-clamp-1">{name()}</Text>
      </View>
      <If when={props.path}>
        <View selectable>
          <Text class="text-xs text-subtle">{props.path}</Text>
        </View>
      </If>
    </View>
  );
}

/** Label and value lines; values can be selected and copied. */
function Properties(props: { rows: [string, string | null][] }) {
  return (
    <View class="gap-1 px-4 pb-3">
      <Each of={props.rows.filter(([, value]) => value != null)}>
        {(row) => (
          <View class="flex-row gap-3">
            <Text class="w-16 text-[13px] text-subtle">{row()[0]}</Text>
            <View selectable class="flex-1">
              <Text class="text-[13px] text-foreground">{row()[1]}</Text>
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}

function FolderView(props: { details: FolderDetails }) {
  return (
    <Properties
      rows={[
        [t("inspector.files"), formatCount(props.details.fileCount)],
        [t("inspector.size"), formatSize(props.details.size)],
      ]}
    />
  );
}

const compressionLabel = (compression: FileDetails["compression"]) =>
  compression === "none" ? t("inspector.compression.none") : compression === "unknown" ? t("inspector.compression.unknown") : compression === "zstd" ? "Zstandard" : "Deflate";

function FileView(props: { archive: Archive; node: number; details: FileDetails }) {
  const pakName = (pak: number) => props.archive.pakSummaries()[pak]?.name ?? "";
  // What cannot be read has no preview; the details still say why.
  const unreadable = () => unreadableReason(props.details);
  const preview = resource(
    () => (unreadable() == null ? { archive: props.archive, node: props.node } : null),
    ({ archive, node }) => archive.preview(node, PREVIEW_BYTES),
  );
  const d = () => props.details;
  // What the file shows as besides text: a texture, a sound bank or a mesh.
  const media = (): MediaSource | null => {
    if (unreadable() != null || preview.loading()) return null;
    const { archive, node } = props;
    const kind = preview()?.detectedKind === "tex" ? "image" : archive.isSoundBank(node) ? "sound" : archive.isModel(node) ? "model" : null;
    return kind ? { archive, node, kind } : null;
  };
  // What any other file lists. One that lists nothing has its bytes to show.
  const listed = resource(
    () => (unreadable() == null && preview() && !preview.loading() && !media() && preview()!.text == null ? { archive: props.archive, node: props.node, game: currentGame(), types: typesArrived() } : null),
    async ({ archive, node, game }) => {
      const contents = await archive.contents(node, game);
      if (game && contents.kind === "objects") void checkTypes(game);
      const offered = contents.needsTypes && typesUrl(game) != null;
      return { node, contents: contents.count > 0 || offered ? contents : null };
    },
  );
  const contents = () => {
    const now = listed();
    return now && now.node === props.node && !listed.loading() ? now.contents : null;
  };
  const loading = () => preview.loading() || listed.loading();
  const error = () => unreadable() ?? (preview.error() !== undefined ? t("preview.failed") : null);
  effect(() => {
    const mine = { archive: props.archive, node: props.node, media, contents, loading, error };
    inspected.set(mine);
    return () => {
      if (untracked(inspected) === mine) inspected.set(null);
    };
  });
  return (
    <>
      <PreviewPane
        preview={loading() ? undefined : preview()}
        node={props.node}
        media={media()}
        contents={contents()}
        archive={props.archive}
        error={error()}
      />
      <Scroll class="shrink" contentClass="pt-3" style={{ flexGrow: 0, maxHeight: PROPERTIES }}>
        <Properties
          rows={[
            [t("inspector.size"), formatSize(d().size)],
            [t("inspector.compressed"), d().compression === "none" ? null : formatSize(d().compressedSize)],
            [t("inspector.compression.label"), compressionLabel(d().compression)],
            [t("inspector.encrypted"), d().encryption === "encrypted" ? t("inspector.yes") : null],
            [t("inspector.detected"), d().named ? null : (preview()?.detectedKind ?? null)],
            [t("inspector.pak"), pakName(d().pak)],
            [t("inspector.offset"), d().offset],
            [t("inspector.chunk"), d().chunk == null ? null : String(d().chunk)],
            [t("inspector.hash"), d().hash],
            [t("inspector.checksum"), d().checksum],
            [t("inspector.types"), contents()?.kind === "objects" ? TYPES_SOURCE : null],
          ]}
        />
        <If when={d().overrides.length > 0}>
          <Section title={t("inspector.overrides")}>
            <View class="gap-1 px-4 pb-3">
              <Each of={d().overrides}>
                {(o) => (
                  <View class="flex-row gap-3">
                    <Text class="flex-1 text-xs text-foreground line-clamp-1">{pakName(o().pak)}</Text>
                    <Text class="text-xs text-muted-foreground">{formatSize(o().size)}</Text>
                  </View>
                )}
              </Each>
            </View>
          </Section>
        </If>
      </Scroll>
    </>
  );
}

function Section(props: { title: string; children: JSX.Element }) {
  return (
    <>
      <View class="h-10 flex-row items-center gap-2 border-t border-border px-4">
        <Text class="flex-1 text-xs text-subtle">{props.title}</Text>
      </View>
      {props.children}
    </>
  );
}

/** The bar over the preview, in points. */
const BAR = 40;

type TextureSource = { archive: Archive; node: number };
type MediaSource = TextureSource & { kind: "image" | "sound" | "model" };
const MEDIA_LABEL = { image: "preview.image", sound: "preview.sound", model: "preview.model" } as const;

/** A texture as an image, a sound bank as its media, a mesh in 3D, other files as text or as lists of what they hold, any as bytes: the content
 * first, hexadecimal on request. */
function PreviewPane(props: { archive: Archive; node: number; preview: Preview | undefined; media: MediaSource | null; contents: Contents | null; error: string | null }) {
  const mode = signal<"content" | "references" | "hex">("content");
  const hasContent = () => props.error == null && (props.media != null || props.contents != null || props.preview?.text != null);
  // A new file shows its content when it has some; so does one opened in the viewer.
  effect(() => {
    if (props.preview || viewerState()) mode.set("content");
  });
  const showing = () => (!hasContent() || mode() === "hex" ? "hex" : props.media ? "media" : props.contents ? "contents" : "text");
  const named = () => props.contents != null && namesFiles(props.contents);
  const body = () => {
    const p = props.preview;
    if (props.error) return props.error;
    if (!p) return t("browser.loading");
    if (p.bytes.length === 0) return t("preview.empty");
    return showing() === "text" ? p.text! : hexDump(p.bytes.subarray(0, HEX_BYTES));
  };
  const status = () => props.error != null || props.preview == null || props.preview.bytes.length === 0;
  /** An image and a model fit in a square: the pane is no taller than wide for them, the properties close under it. */
  const width = signal(0);
  const square = () => showing() === "media" && props.media?.kind !== "sound";
  return (
    <View
      class="flex-1"
      style={{ maxHeight: square() && width() > 0 ? width() + BAR : undefined }}
      onLayout={({ bounds }) => width.set(bounds.size.width)}
    >
      <If when={hasContent()}>
        <View class="flex-row items-center justify-between px-4 pb-2" style={{ height: BAR }}>
          <Segmented
            label={t("preview.mode")}
            value={mode()}
            options={[
              { value: "content", label: props.media ? t(MEDIA_LABEL[props.media.kind]) : props.contents ? contentsLabel(props.contents) : t("preview.text") },
              ...(named() ? [{ value: "references" as const, label: t("contents.references") }] : []),
              { value: "hex", label: t("preview.hex") },
            ]}
            onChange={(next) => mode.set(next)}
            class={named() ? "w-60" : "w-44"}
          />
          <If when={props.archive.isViewable(props.node)}>
            <ToolbarButton icon={Maximize} label={t("viewer.open")} onPress={viewSelected} />
          </If>
        </View>
      </If>
      <If
        when={showing() === "media" ? props.media : null}
        else={
          <If when={showing() === "contents" ? props.contents : null} else={<Scroll class="flex-1" contentClass="px-4 pb-4">
            <View selectable>
              <Text class={status() ? "text-[13px] text-muted-foreground" : `font-mono text-foreground ${showing() === "hex" ? "text-[11px]" : "text-xs"}`}>{body()}</Text>
            </View>
          </Scroll>}>
            {(contents) => (
              // The viewer shows them in its place.
              <If when={!viewerState()}>
                <ContentsPane archive={props.archive} contents={contents()} references={mode() === "references"} />
              </If>
            )}
          </If>
        }
      >
        {(source) => (
          <If when={source().kind === "sound"} else={
            <If when={source().kind === "model"} else={<TextureView source={source()} />}>
              <View class="flex-1 px-4">
                <ModelView archive={source().archive} node={source().node} />
              </View>
            </If>
          }>
            <If when={!viewerState()}>
              <SoundBankView archive={source().archive} node={source().node} />
            </If>
          </If>
        )}
      </If>
    </View>
  );
}

/** The side, in pixels, a texture decodes within for a box whose longer side is `pixels`: a power of two, so resizing
 * the inspector decodes again only past a step. */
function decodeSize(pixels: number): number {
  return Math.min(4096, Math.max(256, 2 ** Math.ceil(Math.log2(Math.max(1, pixels)))));
}

/** The texture fitted to the space left, its size and format beneath. */
function TextureView(props: { source: TextureSource }) {
  const scale = windowState()?.scaleFactor ?? 1;
  const size = signal<number | null>(null);
  const decoded = resource(
    () => {
      const s = size();
      return s == null ? null : { ...props.source, size: s };
    },
    async ({ archive, node, size }) => ({ node, texture: await archive.texture(node, size) }),
  );
  // The texture of the file shown before is not drawn for this one while it decodes.
  const texture = () => {
    const d = decoded();
    return d && d.node === props.source.node ? d.texture : null;
  };
  const failed = () => decoded.error() !== undefined && !decoded.loading();
  effect(() => {
    if (failed()) console.error("texture: not decoded", decoded.error());
  });
  return (
    <View class="flex-1 gap-2 px-4">
      <View
        class="flex-1 items-center justify-center overflow-hidden rounded-lg bg-field"
        onPress={(event) => event.clickCount === 2 && viewSelected()}
        onLayout={({ bounds }) => {
          const next = decodeSize(Math.max(bounds.size.width, bounds.size.height) * scale);
          if (next !== size()) size.set(next);
        }}
      >
        <If when={failed() ? null : texture()} else={<Text class="text-[13px] text-muted-foreground">{failed() ? t("preview.decodeFailed") : t("browser.loading")}</Text>}>
          {(tex) => <TextureImage texture={tex().key} class="size-full" style={{ objectFit: "contain" }} />}
        </If>
      </View>
      <If when={failed() ? null : texture()}>
        {(tex) => (
          <View selectable class="flex-row gap-3">
            <Text class="text-xs text-foreground">{`${tex().width} × ${tex().height}`}</Text>
            <Text class="text-xs text-muted-foreground">{tex().format}</Text>
          </View>
        )}
      </If>
    </View>
  );
}

/** `0000  4D 45 53 48 00 00 00 00  MESH....`, 8 bytes a line. */
function hexDump(bytes: Uint8Array): string {
  const lines: string[] = [];
  for (let start = 0; start < bytes.length; start += 8) {
    const chunk = bytes.subarray(start, start + 8);
    let hex = "";
    let ascii = "";
    for (let i = 0; i < 8; i++) {
      if (i < chunk.length) {
        hex += chunk[i].toString(16).toUpperCase().padStart(2, "0") + " ";
        ascii += chunk[i] >= 0x20 && chunk[i] < 0x7f ? String.fromCharCode(chunk[i]) : ".";
      } else {
        hex += "   ";
      }
    }
    lines.push(`${start.toString(16).toUpperCase().padStart(4, "0")}  ${hex} ${ascii}`);
  }
  return lines.join("\n");
}
