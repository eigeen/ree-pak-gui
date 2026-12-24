// What the file on screen is and where it comes from, and the paks it overrides, beside its contents.
import { Scroll, Text, View } from "nsh";
import { t } from "nsh/i18n";
import type { Archive, FileDetails } from "ree-native";

import { TYPES_SOURCE } from "../types";
import { formatSize } from "./format";

const compressionLabel = (compression: FileDetails["compression"]) =>
  compression === "none" ? t("inspector.compression.none") : compression === "unknown" ? t("inspector.compression.unknown") : compression === "zstd" ? "Zstandard" : "Deflate";

const WIDTH = 240;

export function FileInfo(props: { archive: Archive; path: string; details: FileDetails; detected: string | null; hasTypes: boolean }) {
  const pakName = (pak: number) => props.archive.pakSummaries()[pak]?.name ?? "";
  const d = () => props.details;
  const rows = (): [string, string | null][] => [
    [t("inspector.path"), props.path],
    [t("inspector.size"), formatSize(d().size)],
    [t("inspector.compressed"), d().compression === "none" ? null : formatSize(d().compressedSize)],
    [t("inspector.compression.label"), compressionLabel(d().compression)],
    [t("inspector.encrypted"), d().encryption === "encrypted" ? t("inspector.yes") : null],
    [t("inspector.detected"), d().named ? null : props.detected],
    [t("inspector.pak"), pakName(d().pak)],
    [t("inspector.offset"), d().offset ?? null],
    [t("inspector.chunk"), d().chunk == null ? null : String(d().chunk)],
    [t("inspector.hash"), d().hash],
    [t("inspector.checksum"), d().checksum],
    [t("inspector.types"), props.hasTypes ? TYPES_SOURCE : null],
  ];
  return (
    <Scroll class="border-s border-border" style={{ width: WIDTH, flexGrow: 0, flexShrink: 0 }} contentClass="gap-2.5 px-4 pt-1 pb-4">
      <Each of={rows().filter(([, value]) => value != null)}>
        {(row) => (
          <View class="gap-0.5">
            <Text class="text-(length:--text-small) text-subtle">{row()[0]}</Text>
            <View selectable><Text class="text-(length:--text-body) text-foreground">{row()[1]}</Text></View>
          </View>
        )}
      </Each>
      <If when={d().overrides.length > 0}>
        <View class="gap-0.5">
          <Text class="text-(length:--text-small) text-subtle">{t("inspector.overrides")}</Text>
          <Each of={d().overrides}>
            {(older) => (
              <View class="flex-row gap-3">
                <Text class="flex-1 text-(length:--text-body) text-foreground line-clamp-1">{pakName(older().pak)}</Text>
                <Text class="text-(length:--text-body) text-muted-foreground">{formatSize(older().size)}</Text>
              </View>
            )}
          </Each>
        </View>
      </If>
    </Scroll>
  );
}
