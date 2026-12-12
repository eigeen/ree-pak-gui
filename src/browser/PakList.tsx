// The sidebar's paks in load order: how many of each pak's files are the ones in use, and its size. A press shows
// the files it provides.
import { Scroll, Text, token, View } from "nsh";
import { Button } from "nsh/base";
import { t } from "nsh/i18n";

import { Icon } from "@/lib/ui/icons";
import { Package } from "../ui/glyphs";
import { fades } from "../ui/press";
import { currentArchive, currentPlace, showPak } from "../store";
import { formatCount, formatSize } from "./format";

export function PakList() {
  const summaries = () => currentArchive()?.pakSummaries() ?? [];
  const shown = () => {
    const place = currentPlace();
    return "pak" in place ? place.pak : null;
  };
  return (
    <Scroll class="flex-1" contentClass="gap-px px-2.5">
      <Each of={summaries()}>
        {(pak) => {
          const selected = () => shown() === pak().index;
          return (
            <Button
              accessibilityLabel={pak().name}
              onPress={() => showPak(pak().index)}
              class={`flex-row items-start gap-2 rounded-md px-2 py-1.5 hover:bg-hover active:bg-pressed ${fades()} ${selected() ? "bg-sidebar-selected" : ""}`}
            >
              <View class="h-[18px] justify-center">
                <Icon icon={Package} size={16} weight={1.5} tint={(selected() ? token("primary") : token("muted-foreground")) as string} />
              </View>
              <View class="flex-1 gap-0.5">
                <Text class="text-[13px] font-medium text-foreground line-clamp-1">{pak().name.replace(/\.pak$/i, "")}</Text>
                <View class="flex-row gap-2">
                  <Text class="flex-1 text-[13px] text-muted-foreground">
                    {t("paks.provides", { provides: formatCount(pak().provides), entries: formatCount(pak().entries) })}
                  </Text>
                  <Text class="text-[13px] text-muted-foreground">{formatSize(pak().bytes)}</Text>
                </View>
              </View>
            </Button>
          );
        }}
      </Each>
    </Scroll>
  );
}
