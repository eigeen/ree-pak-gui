// The log, called up when it is wanted: a quiet button at the foot of the window, which counts the warnings and errors
// that came since the log was last open, and the panel that floats over the content from it.
import { Clipboard, cleanup, computed, effect, keymap, List, signal, Text, token, View, type ListRef } from "nsh";
import { Button as BaseButton, Popover } from "nsh/base";
import { t } from "nsh/i18n";
import { Desktop, Logs } from "ree-native";

import { Button } from "@/components/ui/button";
import { Check, Copy, Folder, Icon } from "@/lib/ui/icons";
import { popInStyles, popupSurface } from "@/lib/ui/popup";
import { List as ListIcon } from "../ui/glyphs";
import { Segmented } from "../ui/segmented";
import { line, logs, markRead, unread, type Level } from "./log";
import { hint } from "../ui/hint";

/** How far the panel travels as it comes up. */
const NUDGE = 4;
const TONE: Record<Level, string> = { error: "text-destructive", warn: "text-warning", info: "text-foreground", log: "text-subtle" };

export function LogButton() {
  const open = signal(false);
  const toggle = (next: boolean) => {
    markRead();
    open.set(next);
  };
  effect(() => keymap.bind("mod+j", () => toggle(!open())));
  const tone = () => (unread().errors > 0 ? "destructive" : unread().warnings > 0 ? "warning" : "subtle");
  const count = () => unread().errors + unread().warnings;
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: next }) => toggle(next)}
      placement="top"
      align="end"
      offset={6}
      popupClass="h-[360px] w-[680px]"
      popupStyle={{ ...popupSurface({ filter: true }), ...popInStyles("top", NUDGE).style }}
      popupStartingStyle={popInStyles("top", NUDGE).starting}
      popupEndingStyle={popInStyles("top").ending}
      trigger={
        <BaseButton
          accessibilityLabel={t("logs.title")}
          tooltip={hint(t("logs.title"))}
          class="h-5 flex-row items-center gap-1 rounded px-1.5 hover:bg-hover active:bg-pressed"
        >
          <Icon icon={ListIcon} size={12} tint={token(tone()) as string} />
          <If when={count() > 0}>
            <Text class={`text-(length:--text-small) ${unread().errors > 0 ? "text-destructive" : "text-warning"}`}>{String(count())}</Text>
          </If>
        </BaseButton>
      }
    >
      <LogPanel />
    </Popover>
  );
}

function LogPanel() {
  const problems = signal(false);
  const rows = computed(() => (problems() ? logs().filter(({ level }) => level === "error" || level === "warn") : logs()));
  const copied = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let list: ListRef | null = null;
  // What comes in while the panel is open has been seen.
  effect(() => {
    if (rows().length) queueMicrotask(() => list?.scrollToEnd({ animated: false }));
    markRead();
  });
  cleanup(() => clearTimeout(timer));
  const copy = async () => {
    await Clipboard.writeText(rows().map(line).join("\n"));
    copied.set(true);
    clearTimeout(timer);
    timer = setTimeout(() => copied.set(false), 1600);
  };
  return (
    <View class="flex-1">
      <View class="h-10 flex-row items-center gap-1 ps-2 pe-1">
        <Segmented
          class="w-52"
          label={t("logs.show")}
          value={problems() ? "problems" : "all"}
          options={[
            { value: "all", label: t("logs.all") },
            { value: "problems", label: t("logs.problems") },
          ]}
          onChange={(next) => problems.set(next === "problems")}
        />
        <View class="flex-1" />
        <Button size="sm" variant="ghost" icon={copied() ? Check : Copy} disabled={!rows().length} onPress={() => void copy()}>
          {t("logs.copy")}
        </Button>
        <Button size="sm" variant="ghost" icon={Folder} onPress={() => void Desktop.openFolder(Logs.folder())}>
          {t("logs.folder")}
        </Button>
      </View>
      <If
        when={rows().length > 0}
        else={
          <View class="flex-1 items-center justify-center">
            <Text class="text-(length:--text-small) text-subtle">{t("logs.empty")}</Text>
          </View>
        }
      >
        <List
          class="flex-1"
          each={rows()}
          estimatedItemSize={22}
          keyExtractor={(row) => String(row.id)}
          ref={(ref) => {
            list = ref;
          }}
          onLayout={() => list?.scrollToEnd({ animated: false })}
        >
          {(entry) => (
            <View class="flex-row gap-3 px-3 py-0.5">
              <Text class="font-mono text-(length:--text-small) text-subtle">{entry().time}</Text>
              <View selectable class="flex-1">
                <Text class={`font-mono text-(length:--text-small) ${TONE[entry().level]}`}>{entry().text}</Text>
              </View>
            </View>
          )}
        </List>
      </If>
    </View>
  );
}
