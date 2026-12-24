// The ways to export the selection, as menu rows with their shortcuts: from the selected items (each lands at the
// folder's top), with their full archive paths, its textures as PNG or DDS images,
// its models as glTF or FBX, or its scenes, prefabs and user data as JSON. The toolbar's export menu and a row's context menu share them.
import { platform, Text, View } from "nsh";
import { t } from "nsh/i18n";

import { MenuItem, MenuShortcut } from "@/components/ui/menu";
import { Vgmstream } from "ree-native";
import { exportBanks, selectionIsBanks, exportSelection, isExporting, selectionHasModels, selectionHasObjects, selectionHasTextures } from "../store";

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
        <ShortcutItem label={t("export.dds")} disabled={isExporting()} onSelect={() => void exportSelection("selection", "dds")} />
      </If>
      <If when={selectionHasModels()}>
        <ShortcutItem label={t("export.glb")} disabled={isExporting()} onSelect={() => void exportSelection("selection", "glb")} />
        <ShortcutItem label={t("export.fbx")} disabled={isExporting()} onSelect={() => void exportSelection("selection", "fbx")} />
      </If>
      <If when={selectionHasObjects()}>
        <ShortcutItem label={t("export.json")} disabled={isExporting()} onSelect={() => void exportSelection("selection", "json")} />
      </If>
      <If when={selectionIsBanks()}>
        <ShortcutItem label={t("sound.banksWav")} disabled={isExporting() || Vgmstream.status() === "missing"} onSelect={() => void exportBanks("wav")} />
        <ShortcutItem label={t("sound.banksWem")} disabled={isExporting()} onSelect={() => void exportBanks("wem")} />
      </If>
    </>
  );
}

export function ShortcutItem(props: { label: string; keys?: string; disabled?: boolean; onSelect: () => void }) {
  return (
    <MenuItem accessibilityLabel={props.label} disabled={props.disabled} onSelect={props.onSelect}>
      <View class="flex-1 flex-row items-center gap-6">
        <Text class="flex-1 text-(length:--text-body) text-foreground line-clamp-1">{props.label}</Text>
        <If when={props.keys}>
          <MenuShortcut>{props.keys}</MenuShortcut>
        </If>
      </View>
    </MenuItem>
  );
}
