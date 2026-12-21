// The sidebar's paks in load order: how many of each pak's files are the ones in use, and its size. A press shows
// the files it provides; a drag up or down moves the pak in the load order, the paks it passes making room.
import { Scroll, signal, Text, token, View } from "nsh";
import { menuPopup, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { Button, ContextMenu } from "nsh/base";
import { t } from "nsh/i18n";

import { Icon } from "@/lib/ui/icons";
import { motionClass } from "@/lib/ui/motion";
import { Package } from "../ui/glyphs";
import { fades } from "../ui/press";
import { currentArchive, currentPlace, showPak, changePak, defaultOrder, rebuilding } from "../store";
import { formatCount, formatSize } from "./format";

/** The rows' gap: `gap-px`. */
const GAP = 1;
/** How far the pointer moves up or down before a press becomes a drag. */
const SLOP = 4;

interface Drag {
  from: number;
  /** How far the row has moved, within the list. */
  dy: number;
  /** Let go: the row sits in its new place until the paks are in that order. */
  dropped: boolean;
}

export function PakList() {
  const chrome = menuPopup();
  const summaries = () => currentArchive()?.pakSummaries() ?? [];
  const shown = () => {
    const place = currentPlace();
    return "pak" in place ? place.pak : null;
  };
  const drag = signal<Drag | null>(null);
  /** A row's height and the gap after it; the rows are alike. */
  let pitch = 0;
  let startY = 0;
  const target = (d: Drag) =>
    Math.max(0, Math.min(summaries().length - 1, d.from + Math.round(d.dy / pitch)));
  const offset = (index: number) => {
    const d = drag();
    if (!d) return 0;
    if (index === d.from) return d.dy;
    const to = target(d);
    if (d.from < to && index > d.from && index <= to) return -pitch;
    if (d.from > to && index >= to && index < d.from) return pitch;
    return 0;
  };
  const drop = () => {
    const d = drag();
    if (!d || d.dropped) return;
    const to = target(d);
    if (to === d.from) return drag.set(null);
    drag.set({ from: d.from, dy: (to - d.from) * pitch, dropped: true });
    changePak(d.from, { to });
    const done = rebuilding();
    // The rows go back to rest with the paks in their new order, not before.
    if (done) void done.finally(() => drag.set(null));
    else drag.set(null);
  };
  return (
    <Scroll class="flex-1" contentClass="gap-px px-2.5">
      <If when={rebuilding() != null}><Text class="px-2 text-xs text-muted-foreground">{t("paks.updating")}</Text></If>
      <Each of={summaries()}>
        {(pak) => {
          const selected = () => shown() === pak().index;
          const held = () => drag()?.from === pak().index && !drag()!.dropped;
          const trigger = (
            <Button
              accessibilityLabel={pak().name}
              onPress={() => showPak(pak().index)}
              class={`flex-row items-start gap-2 rounded-md px-2 py-1.5 hover:bg-hover active:bg-pressed ${fades()} ${selected() ? "bg-sidebar-selected" : held() ? "bg-hover" : ""}`}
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
          return (
            <View
              // Moving only while a drag is on: when it ends, the rows hold the paks in their new order already.
              class={drag() && !held() ? motionClass("transform", "fast") : ""}
              style={{ transform: [{ translateY: offset(pak().index) }], zIndex: drag()?.from === pak().index ? 1 : 0, cursor: held() ? "grabbing" : undefined }}
              onLayout={({ bounds }) => { pitch = bounds.size.height + GAP; }}
              onMoveShouldSetResponderCapture={(_, gesture) => {
                if (rebuilding() || drag() || summaries().length < 2) return false;
                if (Math.abs(gesture.dy) <= SLOP || Math.abs(gesture.dy) <= Math.abs(gesture.dx)) return false;
                startY = gesture.y0;
                return true;
              }}
              onResponderGrant={(event) => {
                drag.set({ from: pak().index, dy: event.pageY - startY, dropped: false });
                return true;
              }}
              onResponderMove={(event) => {
                const d = drag();
                if (!d || d.dropped) return;
                const dy = Math.max(-d.from * pitch, Math.min((summaries().length - 1 - d.from) * pitch, event.pageY - startY));
                drag.set({ ...d, dy });
              }}
              onResponderRelease={drop}
              onResponderTerminate={() => { if (!drag()?.dropped) drag.set(null); }}
            >
              <ContextMenu trigger={trigger} popupStyle={chrome.popupStyle} popupStartingStyle={chrome.popupStartingStyle}
                popupEndingStyle={chrome.popupEndingStyle} backdropStyle={chrome.backdropStyle}>
                <MenuItem disabled={!!rebuilding() || pak().index === 0} onSelect={() => changePak(pak().index, "up")}>{t("paks.up")}</MenuItem>
                <MenuItem disabled={!!rebuilding() || pak().index === summaries().length - 1} onSelect={() => changePak(pak().index, "down")}>{t("paks.down")}</MenuItem>
                <If when={defaultOrder().some((v, i) => v !== i)}>
                  <MenuItem disabled={!!rebuilding()} onSelect={() => changePak(pak().index, "reset")}>{t("paks.reset")}</MenuItem>
                </If>
                <MenuSeparator />
                <MenuItem disabled={!!rebuilding()} onSelect={() => changePak(pak().index, "remove")}>{t("paks.remove")}</MenuItem>
              </ContextMenu>
            </View>
          );
        }}
      </Each>
    </Scroll>
  );
}
