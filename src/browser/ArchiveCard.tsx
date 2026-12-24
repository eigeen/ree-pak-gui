// The sidebar's archive card: the game, the file name list naming it and how much of it is named, always in view.
// A press opens the list panel beside it: the game's lists, a download's progress or failure, a newer version, a
// local list, and the game.
import { signal, Text, View, type JSX } from "nsh";
import { Button as BaseButton, Popover } from "nsh/base";
import { t } from "nsh/i18n";
import type { ListChoice } from "ree-native";

import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuRadioItem, MenuTrigger } from "@/components/ui/menu";
import { Progress } from "@/components/ui/progress";
import { Check, ChevronDown, ChevronRight, Icon } from "@/lib/ui/icons";
import { popInStyles, popupSurface } from "@/lib/ui/popup";
import { colors } from "@/lib/ui/theme";
import { applyListUpdate, currentArchive, useList } from "../store";
import {
  cancelListDownload,
  choicesFor,
  currentCatalog,
  currentGame,
  gameCandidates,
  lastChoice,
  listDownload,
  listError,
  listUpdate,
  pickGame,
  pickLocalList,
  rememberChoice,
} from "../lists";
import { archiveTitle, formatSize } from "./format";
import { hint } from "../ui/hint";

const sourceLabel = (choice: ListChoice) =>
  choice.source === "ours" ? t("lists.source.ours") : choice.source === "contentEditor" ? t("lists.source.contentEditor") : t("lists.source.local");

/** Named files as a share of all, one decimal, never rounding a partial list up to 100. */
function coverage(naming: { namedFiles: number; totalFiles: number }): string {
  return (Math.floor((naming.namedFiles / naming.totalFiles) * 1000) / 10).toFixed(1);
}

const inUse = () => currentArchive()?.naming.choiceId ?? null;
const choices = () => choicesFor(currentGame());
/** The list in use, among every game's lists: after the game changes, the old game's list stays in use until
 * another loads. */
const usedChoice = () => {
  const id = inUse();
  return id == null ? null : (currentCatalog()?.games.flatMap((g) => g.choices).find((c) => c.id === id) ?? null);
};

/** The list's state in a line: downloading, failed, or the list in use. */
function listStatus(): { text: string; tone: "normal" | "muted" | "error" } {
  const download = listDownload();
  if (download) {
    const p = download.progress;
    return {
      text: p?.bytesTotal
        ? t("lists.downloadingPercent", { percent: Math.floor((p.bytesDone / p.bytesTotal) * 100) })
        : t("lists.downloading", { size: formatSize(p?.bytesDone ?? 0) }),
      tone: "muted",
    };
  }
  if (listError()) return { text: t("lists.failed"), tone: "error" };
  const used = usedChoice();
  if (used) return { text: used.label, tone: "normal" };
  return inUse() ? { text: t("lists.local"), tone: "normal" } : { text: t("lists.none"), tone: "muted" };
}

/** How far the panel travels as it comes out. */
const NUDGE = 4;

const toneClass = { normal: "text-foreground", muted: "text-muted-foreground", error: "text-destructive" };

export function ArchiveCard() {
  const open = signal(false);
  const naming = () => currentArchive()?.naming;
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: next }) => open.set(next)}
      placement="right"
      align="start"
      offset={8}
      popupClass="w-80"
      // The panel nudges out from the card's side and fades away in place.
      popupStyle={{ ...popupSurface({ filter: true }), ...popInStyles("right", NUDGE).style }}
      popupStartingStyle={popInStyles("right", NUDGE).starting}
      popupEndingStyle={{ ...popInStyles("right").ending }}
      trigger={
        <BaseButton
          accessibilityLabel={t("lists.menu")}
          tooltip={hint(t("lists.menu"))}
          class="gap-0.5 rounded-lg px-2.5 py-2 hover:bg-hover active:bg-pressed"
        >
          <View class="flex-row items-center gap-1">
            <Text class="flex-1 text-(length:--text-title) font-semibold text-foreground line-clamp-1">{archiveTitle(currentArchive()!)}</Text>
            <Icon icon={ChevronRight} size={14} tint={colors.mutedForeground} />
          </View>
          <Text class={`text-(length:--text-small) line-clamp-1 ${toneClass[listStatus().tone]}`}>{listStatus().text}</Text>
          <View class="flex-row gap-3">
            <If when={naming()?.choiceId != null && naming()!.totalFiles > 0}>
              <Text class="text-(length:--text-small) text-subtle">{t("lists.coverage", { percent: coverage(naming()!) })}</Text>
            </If>
            <Text class="text-(length:--text-small) text-subtle">{t("browser.paks", { count: currentArchive()?.paks.length ?? 0 })}</Text>
            <If when={listUpdate()}>
              <Text class="text-(length:--text-small) text-accent-text">{t("lists.updateFound")}</Text>
            </If>
          </View>
        </BaseButton>
      }
    >
      <ListPanel close={() => open.set(false)} />
    </Popover>
  );
}

function ListPanel(props: { close: () => void }) {
  const choose = async (choice: ListChoice | null) => {
    if (choice == null) return;
    props.close();
    await rememberChoice(choice);
    await useList(choice);
  };
  const pickGameList = async (key: string) => {
    const choice = await pickGame(key);
    if (choice) await useList(choice);
  };
  /** The games to pick from: the ones the opened files suggest first. */
  const games = () => {
    const suggested = gameCandidates();
    const all = currentCatalog()?.games.map((g) => g.key) ?? [];
    return [...suggested, ...all.filter((key) => !suggested.includes(key))];
  };
  const otherGamesList = () => {
    const used = usedChoice();
    return used && !choices().some((c) => c.id === used.id) ? used : null;
  };
  const localInUse = () => inUse() != null && usedChoice() == null;

  // What comes and goes (a download, a failure, a newer version) is at the end: changing the game below does not
  // push the lists down.
  return (
    <View class="gap-1">
      <If when={currentGame()}>
        {(game) => <Text class="px-2 pt-1.5 pb-0.5 text-(length:--text-small) text-subtle">{t("lists.forGame", { game: game().toUpperCase() })}</Text>}
      </If>
      <Each of={choices()}>
        {(choice) => (
          <ChoiceRow
            checked={choice().id === inUse()}
            label={choice().label}
            note={sourceLabel(choice())}
            onPress={() => void choose(choice())}
          />
        )}
      </Each>
      <If when={otherGamesList()}>
        {(used) => <ChoiceRow checked label={used().label} note={sourceLabel(used())} onPress={props.close} />}
      </If>
      <If when={localInUse()}>
        <ChoiceRow checked label={t("lists.local")} note={inUse() ?? ""} onPress={props.close} />
      </If>
      <ChoiceRow label={t("lists.pickLocal")} onPress={async () => void choose(await pickLocalList())} />

      <View class="my-1 h-px bg-border" />
      <Row label={t("lists.game")}>
        <Menu>
          <MenuTrigger>
            <BaseButton accessibilityLabel={t("lists.game")} class="h-7 flex-row items-center gap-1 rounded-lg border border-input px-2.5 hover:bg-hover active:bg-pressed">
              <Text class="text-(length:--text-body) text-foreground">{currentGame()?.toUpperCase() ?? t("lists.noGame")}</Text>
              <Icon icon={ChevronDown} size={12} tint={colors.mutedForeground} />
            </BaseButton>
          </MenuTrigger>
          <MenuContent>
            <Each of={games()}>
              {(key) => (
                <MenuRadioItem checked={key() === currentGame()} onSelect={() => void pickGameList(key())}>
                  {key().toUpperCase()}
                </MenuRadioItem>
              )}
            </Each>
          </MenuContent>
        </Menu>
      </Row>

      <If when={listDownload()}>
        {(download) => (
          <View class="mt-1 gap-2 border-t border-border px-2 pt-2.5 pb-2">
            <Text class="text-(length:--text-body) text-foreground">{listStatus().text}</Text>
            <View class="flex-row items-center gap-2">
              <Progress
                class="flex-1"
                value={download().progress?.bytesTotal ? (download().progress!.bytesDone / download().progress!.bytesTotal!) * 100 : 0}
                indeterminate={!download().progress?.bytesTotal}
                accessibilityLabel={t("lists.progress")}
              />
              <Button size="sm" variant="ghost" onPress={cancelListDownload}>{t("lists.cancel")}</Button>
            </View>
          </View>
        )}
      </If>
      <If when={!listDownload() && listError()}>
        {(error) => (
          <View class="mt-1 gap-2 border-t border-border px-2 pt-2.5 pb-2">
            <Text class="text-(length:--text-body) text-destructive">{t("lists.failed")}</Text>
            <Text class="text-(length:--text-body) text-muted-foreground">{error()}</Text>
            <If when={lastChoice()}>
              <Button size="sm" variant="outline" onPress={() => void choose(lastChoice())}>{t("lists.retry")}</Button>
            </If>
          </View>
        )}
      </If>
      <If when={listUpdate()}>
        <View class="mt-1 border-t border-border px-2 pt-2.5 pb-1.5">
          <Button
            size="sm"
            onPress={() => {
              props.close();
              void applyListUpdate();
            }}
          >
            {t("lists.updateReady")}
          </Button>
        </View>
      </If>
    </View>
  );
}

/** A list to use (with a check when it is in use), or an action in the same column. */
function ChoiceRow(props: { label: string; note?: string; checked?: boolean; onPress: () => void }) {
  return (
    <BaseButton
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class="flex-row items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-hover active:bg-pressed"
    >
      <View class="h-[18px] w-4 justify-center">
        <If when={props.checked}>
          <Icon icon={Check} size={14} tint={colors.primary} />
        </If>
      </View>
      <View class="flex-1 gap-0.5">
        <Text class="text-(length:--text-body) text-foreground line-clamp-1">{props.label}</Text>
        <If when={props.note}>
          <Text class="text-(length:--text-small) text-subtle line-clamp-1">{props.note}</Text>
        </If>
      </View>
    </BaseButton>
  );
}

function Row(props: { label: string; children: JSX.Element }) {
  return (
    <View class="min-h-9 flex-row items-center gap-3 px-2">
      <Text class="flex-1 text-(length:--text-body) text-foreground">{props.label}</Text>
      {props.children}
    </View>
  );
}
