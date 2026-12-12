// The ways to export the selection, as menu rows with their shortcuts: from the selected items (each lands at the
// folder's top), with their full archive paths, or its textures as PNG images. The toolbar's export menu and a row's
// context menu share them.
import { platform, Text, View } from "nsh";
import { t } from "nsh/i18n";

import { MenuItem, MenuShortcut } from "@/components/ui/menu";
import { exportSelection, isExporting, selectionHasTextures } from "../store";

/** A shortcut as the platform writes it: `Ctrl+Shift+E`, or `⇧⌘E` on a Mac. */
export function shortcutLabel(key: string, shift = false) {
  if (platform.os === "macos") return `${shift ? "⇧" : ""}⌘${key}`;
  return `Ctrl+${shift ? "Shift+" : ""}${key}`;
}

export function ExportItems() {
  return (
    <>
      <ShortcutItem label={t("browser.export")} keys={shortcutLabel("E")} disabled={isExporting()} onSelect={() => void exportSelection()} />
      <ShortcutItem
        label={t("export.fullPath")}
        keys={shortcutLabel("E", true)}
        disabled={isExporting()}
        onSelect={() => void exportSelection("fullPath")}
      />
      <If when={selectionHasTextures()}>
        <ShortcutItem label={t("export.png")} disabled={isExporting()} onSelect={() => void exportSelection("selection", "png")} />
      </If>
    </>
  );
}

export function ShortcutItem(props: { label: string; keys?: string; disabled?: boolean; onSelect: () => void }) {
  return (
    <MenuItem accessibilityLabel={props.label} disabled={props.disabled} onSelect={props.onSelect}>
      <View class="flex-1 flex-row items-center gap-6">
        <Text class="flex-1 text-[13px] text-foreground line-clamp-1">{props.label}</Text>
        <If when={props.keys}>
          <MenuShortcut>{props.keys}</MenuShortcut>
        </If>
      </View>
    </MenuItem>
  );
}
