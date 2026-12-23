// The sidebar's places: all of the archive's files, then its paks in load order, with how many of each pak's files are
// the ones in use. The mark of the place on screen glides from one to the next. A drag up or down moves a pak in the
// load order, the paks it passes making room.
import { Scroll, signal, Text, token, View, type JSX } from "nsh";
import { menuPopup, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { Button, ContextMenu } from "nsh/base";
import { t } from "nsh/i18n";

import { Folder, Icon, type IconSource } from "@/lib/ui/icons";
import { Package } from "../ui/glyphs";
import { glides } from "../ui/motion";
import {
  changePak,
  currentArchive,
  currentFolder,
  currentPlace,
  defaultOrder,
  navigate,
  rebuilding,
  showPak,
} from "../store";
import { formatCount, formatSize } from "./format";

/** A row, and from one row to the next. */
const ROW = 32;
const PITCH = ROW + 2;
/** The title over the paks. */
const TITLE = 36;
/** How far the pointer moves up or down before a press becomes a drag. */
const SLOP = 4;

interface Drag {
  from: number;
  /** How far the row has moved, within the list. */
  dy: number;
  /** Let go: the row sits in its new place until the paks are in that order. */
  dropped: boolean;
}

export function Places() {
  const chrome = menuPopup();
  const archive = () => currentArchive()!;
  const summaries = () => currentArchive()?.pakSummaries() ?? [];
  const shown = () => {
    const place = currentPlace();
    return "pak" in place ? place.pak : null;
  };
  const drag = signal<Drag | null>(null);
  let startY = 0;
  const target = (d: Drag) => Math.max(0, Math.min(summaries().length - 1, d.from + Math.round(d.dy / PITCH)));
  const offset = (index: number) => {
    const d = drag();
    if (!d) return 0;
    if (index === d.from) return d.dy;
    const to = target(d);
    if (d.from < to && index > d.from && index <= to) return -PITCH;
    if (d.from > to && index >= to && index < d.from) return PITCH;
    return 0;
  };
  const isHeld = (index: number) => drag()?.from === index && !drag()!.dropped;
  const drop = () => {
    const d = drag();
    if (!d || d.dropped) return;
    const to = target(d);
    if (to === d.from) return drag.set(null);
    drag.set({ from: d.from, dy: (to - d.from) * PITCH, dropped: true });
    changePak(d.from, { to });
    const done = rebuilding();
    // The rows go back to rest with the paks in their new order, not before.
    if (done) void done.finally(() => drag.set(null));
    else drag.set(null);
  };

  /** Where the mark of the place on screen is; a search is none of the places. */
  let last = 0;
  const mark = () => {
    const pak = shown();
    if (pak != null) last = PITCH + TITLE + pak * PITCH + offset(pak);
    else if (currentFolder() != null) last = 0;
    return last;
  };
  const marked = () => shown() != null || currentFolder() != null;

  return (
    <Scroll class="flex-1" contentClass="px-2 pb-2">
      <View>
        <View
          class={`absolute inset-x-0 rounded-lg bg-place ${shown() != null && isHeld(shown()!) ? "" : glides()}`}
          style={{ height: ROW, transform: [{ translateY: mark() }], opacity: marked() ? 1 : 0 }}
        />
        <PlaceRow
          icon={Folder}
          label={t("sidebar.all")}
          count={archive().row(archive().root)?.fileCount ?? 0}
          selected={currentFolder() != null}
          onPress={() => navigate(archive().root)}
        />
        <View class="flex-row items-end justify-between px-2.5 pb-1.5" style={{ height: TITLE, marginTop: PITCH - ROW }}>
          <Text class="text-xs text-subtle">{t("sidebar.paks")}</Text>
          <If when={rebuilding() != null}><Text class="text-xs text-subtle">{t("paks.updating")}</Text></If>
        </View>
        <Each of={summaries()}>
          {(pak) => (
            <View
              // Moving only while a drag is on: when it ends, the rows hold the paks in their new order already.
              class={drag() && !isHeld(pak().index) ? glides() : ""}
              style={{
                height: PITCH,
                transform: [{ translateY: offset(pak().index) }],
                zIndex: drag()?.from === pak().index ? 1 : 0,
                cursor: isHeld(pak().index) ? "grabbing" : undefined,
              }}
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
                const dy = Math.max(-d.from * PITCH, Math.min((summaries().length - 1 - d.from) * PITCH, event.pageY - startY));
                drag.set({ ...d, dy });
              }}
              onResponderRelease={drop}
              onResponderTerminate={() => { if (!drag()?.dropped) drag.set(null); }}
            >
              <ContextMenu
                trigger={
                  <PlaceRow
                    icon={Package}
                    label={pak().name.replace(/\.pak$/i, "")}
                    count={pak().provides}
                    hint={`${t("paks.provides", { provides: formatCount(pak().provides), entries: formatCount(pak().entries) })} · ${formatSize(pak().bytes)}`}
                    selected={shown() === pak().index}
                    held={isHeld(pak().index)}
                    onPress={() => showPak(pak().index)}
                  />
                }
                popupStyle={chrome.popupStyle}
                popupStartingStyle={chrome.popupStartingStyle}
                popupEndingStyle={chrome.popupEndingStyle}
                backdropStyle={chrome.backdropStyle}
              >
                <MenuItem disabled={!!rebuilding() || pak().index === 0} onSelect={() => changePak(pak().index, "up")}>{t("paks.up")}</MenuItem>
                <MenuItem disabled={!!rebuilding() || pak().index === summaries().length - 1} onSelect={() => changePak(pak().index, "down")}>{t("paks.down")}</MenuItem>
                <If when={defaultOrder().some((v, i) => v !== i)}>
                  <MenuItem disabled={!!rebuilding()} onSelect={() => changePak(pak().index, "reset")}>{t("paks.reset")}</MenuItem>
                </If>
                <MenuSeparator />
                <MenuItem disabled={!!rebuilding()} onSelect={() => changePak(pak().index, "remove")}>{t("paks.remove")}</MenuItem>
              </ContextMenu>
            </View>
          )}
        </Each>
      </View>
    </Scroll>
  );
}

function PlaceRow(props: {
  icon: IconSource;
  label: string;
  count: number;
  /** What the pointer resting on it says. */
  hint?: string;
  selected: boolean;
  /** Dragged: lifted off the rows it passes. */
  held?: boolean;
  onPress: () => void;
}): JSX.Element {
  return (
    <Button
      accessibilityLabel={props.label}
      tooltip={props.hint}
      onPress={props.onPress}
      style={{ height: ROW }}
      class={`flex-row items-center gap-2.5 rounded-lg px-2.5 ${props.held ? "bg-popover shadow-md" : props.selected ? "" : "hover:bg-hover active:bg-pressed"}`}
    >
      <Icon icon={props.icon} size={16} weight={1.5} tint={token(props.selected ? "accent-text" : "muted-foreground") as string} />
      <Text class="flex-1 text-[13px] text-foreground line-clamp-1">{props.label}</Text>
      <Text class="text-xs text-subtle">{formatCount(props.count)}</Text>
    </Button>
  );
}
