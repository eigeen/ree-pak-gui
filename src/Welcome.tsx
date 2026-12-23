// What shows while nothing is open: open a game folder or paks, by button or by dropping them on the window.
import { appInfo, Text, token, View } from "nsh";
import { t } from "nsh/i18n";
import { fileURLToPath } from "url";

import { Button } from "@/components/ui/button";
import { FolderOpen, Icon } from "@/lib/ui/icons";
import { LogButton } from "./logs/LogPanel";
import { openPack } from "./pack/PackDialog";
import { openSettings } from "./settings/SettingsWindow";
import { Controls, Paper, TopBar } from "./ui/chrome";
import { Package, Sliders } from "./ui/glyphs";
import { ToolbarButton } from "./ui/toolbar";
import { isOpening, lastOpenError, openFolder, openPakFiles, openPaths } from "./store";

export function Welcome() {
  return (
    <View class="flex-1" onFileDrop={({ uris }) => openPaths(uris.map((uri) => fileURLToPath(uri)))}>
      <TopBar>
        <View class="flex-1 flex-row items-center gap-2.5 px-5">
          <Icon icon={Package} size={16} tint={token("accent-text") as string} />
          <Text class="text-[14px] font-semibold text-foreground">{appInfo().name}</Text>
        </View>
        <Controls>
          <ToolbarButton icon={Sliders} label={t("settings.title")} onPress={openSettings} />
        </Controls>
      </TopBar>
      <Paper class="mx-1.5 mb-1.5 items-center justify-center">
      <Icon icon={Package} size={32} weight={1.5} tint={token("subtle") as string} />
      <Text class="mt-4 text-[15px] text-muted-foreground">{t("welcome.title")}</Text>
      <Text class="mt-1 text-xs text-subtle">{t("welcome.hint")}</Text>
      <View class="mt-5 mb-4 flex-row gap-2">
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
        <View class="absolute bottom-1 end-2">
          <LogButton />
        </View>
      </Paper>
    </View>
  );
}
