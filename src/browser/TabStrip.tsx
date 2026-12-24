// The open files, a tab each: the temporary one in italics. A press goes to a file, twice keeps it; the middle button
// closes it.
import { Clipboard, effect, Scroll, Text, token, View, type ViewRef } from "nsh";
import { Button as BaseButton, ContextMenu } from "nsh/base";
import { t } from "nsh/i18n";

import { MenuSeparator, menuPopup } from "@/components/ui/menu";
import { Icon, X } from "@/lib/ui/icons";
import { goToTab, reveal } from "../store";
import { activeTab, allTabs, closeOtherTabs, closeTab, keepTab, tabName, tableType } from "../tabs";
import { ShortcutItem, shortcutLabel } from "./ExportItems";
import { hint } from "../ui/hint";

export function TabStrip() {
  return (
    <Scroll horizontal class="h-12 shrink-0" style={{ flexGrow: 0 }} contentClass="h-12 flex-row items-center gap-0.5 px-2">
      <Each of={allTabs().map((tab) => tab.path)}>{(path) => <FileTab path={path()} />}</Each>
    </Scroll>
  );
}

function FileTab(props: { path: string }) {
  let host: ViewRef | null = null;
  const name = () => tabName(props.path);
  const kept = () => allTabs().find((tab) => tab.path === props.path)?.kept ?? true;
  const active = () => activeTab()?.path === props.path;
  effect(() => {
    if (active()) host?.reveal({ horizontal: "nearest", vertical: "nearest" });
  });
  const body = (
    <View
      ref={(ref) => { host = ref ?? null; }}
      role="tab"
      accessibilityLabel={name()}
      accessibilityState={{ selected: active() }}
      class={`group h-8 max-w-60 shrink-0 flex-row items-center gap-1 rounded-lg pe-1 ${active() ? "bg-field" : "hover:bg-hover"}`}
      onPress={({ clickCount }) => (clickCount === 2 ? keepTab(props.path) : goToTab(props.path))}
      onMouseUp={({ button }) => { if (button === "middle") closeTab(props.path); }}
    >
      {/* On the name alone: around the close button it would show beside that button's own. */}
      <View tooltip={hint(tableType(props.path) ?? props.path)} class="h-full min-w-0 shrink justify-center ps-2.5">
        <Text class={`text-(length:--text-body) line-clamp-1 ${active() ? "text-foreground" : "text-muted-foreground"} ${kept() ? "" : "italic"}`}>{name()}</Text>
      </View>
      <BaseButton
        accessibilityLabel={t("tabs.close")}
        tooltip={hint(t("tabs.close"))}
        class={`h-5 w-5 items-center justify-center rounded hover:bg-hover active:bg-pressed ${active() ? "" : "opacity-0 group-hover:opacity-100"}`}
        onPress={() => closeTab(props.path)}
      >
        <Icon icon={X} size={12} tint={token("muted-foreground") as string} />
      </BaseButton>
    </View>
  );
  const chrome = menuPopup();
  return (
    <ContextMenu
      trigger={body}
      popupStyle={chrome.popupStyle}
      popupStartingStyle={chrome.popupStartingStyle}
      popupEndingStyle={chrome.popupEndingStyle}
      backdropStyle={chrome.backdropStyle}
    >
      <ShortcutItem label={t("tabs.close")} keys={shortcutLabel("W")} onSelect={() => closeTab(props.path)} />
      <ShortcutItem label={t("tabs.closeOthers")} disabled={allTabs().length < 2} onSelect={() => closeOtherTabs(props.path)} />
      <If when={tableType(props.path) == null}>
        <MenuSeparator />
        <ShortcutItem label={t("browser.showInFolder")} onSelect={() => {
          const node = allTabs().find((tab) => tab.path === props.path)?.node;
          if (node != null) reveal(node);
        }} />
        <ShortcutItem label={t("browser.copyPath")} onSelect={() => void Clipboard.writeText(props.path)} />
      </If>
    </ContextMenu>
  );
}
