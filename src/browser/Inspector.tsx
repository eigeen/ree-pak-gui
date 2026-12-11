// The inspector beside the listing: what the selected file is and where it comes from, the paks it overrides, and
// the start of its content as text or bytes. With nothing selected in a folder, the folder itself.
import { resource, Scroll, signal, Text, token, View, effect, type JSX } from "nsh";
import { t } from "nsh/i18n";
import type { Archive, FileDetails, FolderDetails, Preview } from "ree-native";

import { File, Folder, Icon } from "@/lib/ui/icons";
import { Segmented } from "../ui/segmented";
import { currentArchive, currentFolder, inspectedNode, selectionSize } from "../store";
import { archiveTitle } from "./FolderTree";
import { formatCount, formatSize } from "./format";

/** Decompressed bytes read for a preview: enough to recognize and read the start of a file, quick for any size. */
const PREVIEW_BYTES = 64 * 1024;
/** Bytes the hexadecimal view lays out, 8 a line to fit the inspector; four hexadecimal digits number them. */
const HEX_BYTES = 4096;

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
    <View class="gap-1 px-4 pt-3.5 pb-3">
      <View class="flex-row items-center gap-2">
        <Icon icon={props.isFile ? File : Folder} size={16} weight={1.5} tint={token(props.isFile ? "muted-foreground" : "primary") as string} />
        <Text class="flex-1 text-[15px] font-bold text-foreground line-clamp-1">{name()}</Text>
      </View>
      <If when={props.path}>
        <View selectable>
          <Text class="text-xs text-muted-foreground">{props.path}</Text>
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
            <Text class="w-16 text-xs text-muted-foreground">{row()[0]}</Text>
            <View selectable class="flex-1">
              <Text class="text-xs text-foreground">{row()[1]}</Text>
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
  // Encrypted entries and unknown compression have nothing to read; the details still say why.
  const readable = () => props.details.encryption === "none" && props.details.compression !== "unknown";
  const preview = resource(
    () => (readable() ? { archive: props.archive, node: props.node } : null),
    ({ archive, node }) => archive.preview(node, PREVIEW_BYTES),
  );
  const d = () => props.details;
  return (
    <>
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
      <PreviewPane
        preview={preview.loading() ? undefined : preview()}
        error={!readable() ? (d().encryption === "encrypted" ? t("preview.encrypted") : t("preview.unsupported")) : preview.error() !== undefined ? t("preview.failed") : null}
      />
    </>
  );
}

function Section(props: { title: string; children?: JSX.Element; trailing?: JSX.Element }) {
  return (
    <>
      <View class="h-8 flex-row items-center gap-2 border-t border-border px-4">
        <Text class="flex-1 text-xs font-medium text-muted-foreground">{props.title}</Text>
        {props.trailing}
      </View>
      {props.children}
    </>
  );
}

function PreviewPane(props: { preview: Preview | undefined; error: string | null }) {
  const mode = signal<"text" | "hex">("text");
  const hasText = () => props.preview?.text != null;
  // A new file shows as text when it reads as text.
  effect(() => {
    if (props.preview) mode.set("text");
  });
  const showing = () => (hasText() && mode() === "text" ? "text" : "hex");
  const body = () => {
    const p = props.preview;
    if (props.error) return props.error;
    if (!p) return t("browser.loading");
    if (p.bytes.length === 0) return t("preview.empty");
    return showing() === "text" ? p.text! : hexDump(p.bytes.subarray(0, HEX_BYTES));
  };
  const status = () => props.error != null || props.preview == null || props.preview.bytes.length === 0;
  return (
    <View class="flex-1">
      <Section
        title={t("preview.title")}
        trailing={
          <If when={hasText()}>
            <Segmented
              label={t("preview.mode")}
              value={showing()}
              options={[
                { value: "text", label: t("preview.text") },
                { value: "hex", label: t("preview.hex") },
              ]}
              onChange={(next) => mode.set(next)}
              class="h-6"
            />
          </If>
        }
      />
      <Scroll class="flex-1" contentClass="px-4 pb-4">
        <View selectable>
          <Text class={status() ? "text-xs text-muted-foreground" : `font-mono text-foreground ${showing() === "hex" ? "text-[11px]" : "text-xs"}`}>{body()}</Text>
        </View>
      </Scroll>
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
