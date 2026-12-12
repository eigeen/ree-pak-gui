// What shows while nothing is open: open a game folder or paks, by button or by dropping them on the window.
import { Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { fileURLToPath } from "url";

import { Button } from "@/components/ui/button";
import { FolderOpen, Icon } from "@/lib/ui/icons";
import { colors } from "@/lib/ui/theme";
import { openPack } from "./pack/PackDialog";
import { openSettings } from "./settings/SettingsWindow";
import { Package, Sliders } from "./ui/glyphs";
import { isOpening, lastOpenError, openFolder, openPakFiles, openPaths } from "./store";

export function Welcome() {
  return (
    <View
      class="flex-1 items-center justify-center gap-4 bg-background"
      onFileDrop={({ uris }) => openPaths(uris.map((uri) => fileURLToPath(uri)))}
    >
      <BaseButton
        accessibilityLabel={t("settings.title")}
        tooltip={t("settings.title")}
        onPress={openSettings}
        class="absolute top-2.5 right-2.5 h-8 w-8 items-center justify-center rounded-md hover:bg-hover active:bg-pressed"
      >
        <Icon icon={Sliders} size={16} tint={colors.mutedForeground} />
      </BaseButton>
      <Icon icon={Package} size={32} tint={colors.mutedForeground} />
      <Text class="text-[15px] font-semibold text-foreground">{t("welcome.title")}</Text>
      <Text class="text-[13px] text-muted-foreground">{t("welcome.hint")}</Text>
      <View class="flex-row gap-2">
        <Button icon={FolderOpen} pending={isOpening()} onPress={() => void openFolder()}>
          {t("welcome.openFolder")}
        </Button>
        <Button variant="outline" disabled={isOpening()} onPress={() => void openPakFiles()}>
          {t("welcome.openPaks")}
        </Button>
        <Button variant="ghost" onPress={openPack}>
          {t("pack.open")}
        </Button>
      </View>
      <If when={isOpening()}>
        <Text class="text-[13px] text-muted-foreground">{t("welcome.opening")}</Text>
      </If>
      <If when={lastOpenError()}>{(error) => <Text class="text-[13px] text-destructive">{error()}</Text>}</If>
    </View>
  );
}
