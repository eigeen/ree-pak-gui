// The settings window: its panes listed down the side, the open one beside them; a change takes effect at once.
import { appInfo, openUrl, signal, Scroll, Text, token, View, type JSX } from "nsh";
import { Button as BaseButton, Dialog } from "nsh/base";
import { t } from "nsh/i18n";
import { AudioCache, Desktop, FileLists } from "ree-native";

import { Button } from "@/components/ui/button";
import { formatSize } from "../browser/format";
import { clearListCache } from "../lists";
import { currentArchive } from "../store";
import { Icon, Info, X, type IconNode } from "@/lib/ui/icons";
import { Segmented } from "../ui/segmented";
import { Sliders } from "../ui/glyphs";
import { Group, Choice, Row } from "./parts";
import { settings, updateSettings, type Appearance, type Language } from "./store";
import { checkForUpdates } from "../update";

const HOMEPAGE = "https://github.com/eigeen/ree-pak-gui";

interface Pane {
  label: () => string;
  icon: IconNode;
  view: () => JSX.Element;
}

const PANES: Pane[] = [
  { label: () => t("settings.general"), icon: Sliders, view: GeneralPane },
  { label: () => t("settings.about"), icon: Info, view: AboutPane },
];

const shown = signal(false);
export const openSettings = () => shown.set(true);

export function SettingsWindow() {
  const pane = signal(PANES[0]);
  return (
    <Dialog
      open={shown()}
      animation="fade"
      accessibilityLabel={t("settings.title")}
      onOpenChange={({ open }) => shown.set(open)}
      backdropClass="bg-black/30"
      class="m-auto h-[540px] max-h-[90%] w-[780px] max-w-[90%] flex-row overflow-hidden rounded-[12px] border border-border bg-popover shadow-lg"
    >
      <View class="w-[200px] gap-0.5 border-r border-border bg-sidebar px-2.5 pt-10">
        <Each of={PANES}>
          {(item) => (
            <BaseButton
              accessibilityLabel={item().label()}
              onPress={() => pane.set(item())}
              class={`h-8 flex-row items-center gap-2 rounded-md px-2 ${pane() === item() ? "bg-hover" : "hover:bg-hover"}`}
            >
              <Icon icon={item().icon} size={16} tint={token(pane() === item() ? "primary" : "muted-foreground") as string} />
              <Text class={`text-[13px] text-foreground ${pane() === item() ? "font-medium" : ""}`}>{item().label()}</Text>
            </BaseButton>
          )}
        </Each>
      </View>
      <View class="flex-1">
        <View class="h-12 flex-row items-center px-6 pt-1">
          <Text class="flex-1 text-[15px] font-bold text-foreground">{pane().label()}</Text>
          <BaseButton
            accessibilityLabel={t("settings.close")}
            onPress={() => shown.set(false)}
            class="h-6 w-6 items-center justify-center rounded-md hover:bg-hover active:bg-pressed"
          >
            <Icon icon={X} size={14} tint={token("muted-foreground") as string} />
          </BaseButton>
        </View>
        <Scroll class="flex-1" contentClass="gap-5 px-6 pt-2 pb-6">
          {() => pane().view()}
        </Scroll>
      </View>
    </Dialog>
  );
}

function GeneralPane() {
  return (
    <>
      <DisplayGroup />
      <StorageGroup />
    </>
  );
}

/** The downloaded lists' size, and once cleared what clearing freed; the list in use stays. */
function StorageGroup() {
  const size = signal<number | null>(null);
  const freed = signal<number | null>(null);
  const clearing = signal(false);
  void FileLists.cacheSize().then(size.set, (error) => console.error("settings: list cache size", error));
  const clear = async () => {
    clearing.set(true);
    try {
      const bytes = await clearListCache(currentArchive()?.naming.choiceId ?? null);
      // Only the list in use was there: the size says it all.
      freed.set(bytes > 0 ? bytes : null);
      size.set(await FileLists.cacheSize());
    } catch (error) {
      console.error("settings: list cache not cleared", error);
    } finally {
      clearing.set(false);
    }
  };
  const detail = () => {
    const done = freed();
    if (done != null) return t("settings.listCacheFreed", { size: formatSize(done) });
    const now = size();
    return now == null ? undefined : formatSize(now);
  };
  const folder = FileLists.cacheFolder();
  return (
    <Group title={t("settings.storage")}>
      <Row label={t("settings.listCache")} detail={detail()}>
        <Button size="sm" variant="outline" pending={clearing()} disabled={!size()} onPress={() => void clear()}>
          {t("settings.clearListCache")}
        </Button>
      </Row>
      <AudioCacheRow />
      <Row label={t("settings.dataFolder")} detail={folder}>
        <Button size="sm" variant="outline" onPress={() => void Desktop.reveal(folder)}>
          {t("settings.showDataFolder")}
        </Button>
      </Row>
    </Group>
  );
}

/** The decoded sound previews kept on disk, and a way to free them. */
function AudioCacheRow() {
  const size = signal<number | null>(null);
  const clearing = signal(false);
  const measure = () => AudioCache.size().then(size.set, (error) => console.error("settings: audio cache size", error));
  void measure();
  const clear = async () => {
    clearing.set(true);
    try {
      await AudioCache.clear();
    } catch (error) {
      console.error("settings: audio cache not cleared", error);
    } finally {
      await measure();
      clearing.set(false);
    }
  };
  return (
    <Row label={t("settings.audioCache")} detail={size() == null ? undefined : formatSize(size()!)}>
      <Button size="sm" variant="outline" pending={clearing()} disabled={!size()} onPress={() => void clear()}>
        {t("settings.clearAudioCache")}
      </Button>
    </Row>
  );
}

function DisplayGroup() {
  return (
    <Group>
      <Row label={t("settings.appearance")}>
        <Segmented<Appearance>
          class="w-60"
          label={t("settings.appearance")}
          value={settings().appearance}
          onChange={(appearance) => updateSettings({ appearance })}
          options={[
            { value: "system", label: t("settings.appearanceSystem") },
            { value: "light", label: t("settings.appearanceLight") },
            { value: "dark", label: t("settings.appearanceDark") },
          ]}
        />
      </Row>
      <Row label={t("settings.language")}>
        <Choice<Language>
          label={t("settings.language")}
          value={settings().language}
          onChange={(language) => updateSettings({ language })}
          options={[
            { value: "system", label: t("settings.languageSystem") },
            // Each language by its own name, so it can be found whatever the app shows now.
            { value: "zh", label: "简体中文" },
            { value: "en", label: "English" },
          ]}
        />
      </Row>
    </Group>
  );
}

function AboutPane() {
  const app = appInfo();
  return (
    <>
      <View class="items-center gap-1 py-2">
        <Text class="text-[15px] font-bold text-foreground">{app.name}</Text>
        <If when={app.version}>
          {(version) => <Text class="text-[13px] text-muted-foreground">{t("settings.version", { version: version() })}</Text>}
        </If>
      </View>
      <Group>
        <Row label={t("settings.updates")}>
          <Button size="sm" variant="outline" onPress={checkForUpdates}>
            {t("settings.checkForUpdates")}
          </Button>
        </Row>
        <Row label={t("settings.homepage")}>
          <Button size="sm" variant="outline" onPress={() => void openUrl(HOMEPAGE)}>
            {t("settings.openHomepage")}
          </Button>
        </Row>
      </Group>
    </>
  );
}
