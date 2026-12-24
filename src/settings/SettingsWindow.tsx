// The settings window: its panes listed down the side, the open one beside them; a change takes effect at once.
import { appInfo, openUrl, signal, Scroll, Text, token, View, type JSX } from "nsh";
import { Button as BaseButton, Dialog } from "nsh/base";
import { t } from "nsh/i18n";
import { AudioCache, Desktop, FileLists, StorageLocation } from "ree-native";

import { Progress } from "@/components/ui/progress";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { busy, decoder, decoderError, job, manageDecoder, percent, version } from "../decoder";
import { Button } from "@/components/ui/button";
import { formatSize } from "../browser/format";
import { clearListCache } from "../lists";
import { currentArchive } from "../store";
import { Icon, Info, X, type IconNode } from "@/lib/ui/icons";
import { Segmented } from "../ui/segmented";
import { Letters, Sliders } from "../ui/glyphs";
import { FontsPane } from "./FontsPane";
import { Group, Choice, Row } from "./parts";
import { settings, updateSettings, ZOOMS, type Appearance, type Language, type OtherPartsChoice } from "./store";
import { checked, checkForUpdates } from "../update";
import { DIALOG, dialogShadow, VEIL } from "../ui/chrome";
import { glides } from "../ui/motion";
import { ToolbarButton } from "../ui/toolbar";

const HOMEPAGE = "https://github.com/eigeen/ree-pak-gui";

interface Pane {
  label: () => string;
  icon: IconNode;
  view: () => JSX.Element;
}

const PANES: Pane[] = [
  { label: () => t("settings.general"), icon: Sliders, view: GeneralPane },
  { label: () => t("settings.fonts"), icon: Letters, view: FontsPane },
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
      backdropClass={VEIL}
      class={`h-[540px] max-h-[90%] w-[780px] flex-row ${DIALOG}`}
      style={dialogShadow()}
    >
      <View class="w-[200px] ps-3 pt-12">
        <View
          class={`absolute start-3 end-0 top-12 h-8 rounded-lg bg-hover ${glides()}`}
          style={{ transform: [{ translateY: PANES.indexOf(pane()) * 34 }] }}
        />
        <Each of={PANES}>
          {(item) => (
            <BaseButton
              accessibilityLabel={item().label()}
              onPress={() => pane.set(item())}
              class={`mb-0.5 h-8 flex-row items-center gap-2.5 rounded-lg px-2.5 ${pane() === item() ? "" : "hover:bg-hover active:bg-pressed"}`}
            >
              <Icon icon={item().icon} size={16} tint={token(pane() === item() ? "accent-text" : "muted-foreground") as string} />
              <Text class="text-(length:--text-body) text-foreground">{item().label()}</Text>
            </BaseButton>
          )}
        </Each>
      </View>
      <View class="flex-1">
        <View class="h-12 flex-row items-center px-6 pt-1">
          <Text class="flex-1 text-(length:--text-title) font-semibold text-foreground">{pane().label()}</Text>
          <ToolbarButton size="sm" icon={X} label={t("settings.close")} onPress={() => shown.set(false)} />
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
      <ExportGroup />
      <DecoderGroup />
      <StorageGroup />
    </>
  );
}

function DecoderGroup() {
  const installed = () => decoder() === "installed";
  const detail = () => {
    if (job()) return t("sound.downloading");
    if (!installed()) return t("sound.missing");
    if (version() === "local") return t("sound.local");
    return version() ? t("sound.version", { version: version()! }) : t("sound.installed");
  };
  return (
    <Group title={t("sound.decoder")}>
      <Row label="vgmstream" detail={detail()}>
        <If when={job()} else={
          <>
            <Button size="sm" variant="outline" disabled={busy()} onPress={() => void manageDecoder("download")}>
              {installed() ? t("sound.again") : t("sound.download")}
            </Button>
            <Button size="sm" variant="outline" disabled={busy()} onPress={() => void manageDecoder("file")}>{t("sound.fromFile")}</Button>
            <If when={installed()}>
              <Menu>
                <MenuTrigger><Button size="sm" variant="outline" disabled={busy()}>{t("sound.more")}</Button></MenuTrigger>
                <MenuContent align="end">
                  <MenuItem onSelect={() => void manageDecoder("show")}>{t("settings.openFolder")}</MenuItem>
                  <MenuItem onSelect={() => void manageDecoder("remove")}>{t("sound.remove")}</MenuItem>
                </MenuContent>
              </Menu>
            </If>
          </>
        }>
          {(running) => (
            <>
              <Progress class="w-40" value={percent()} indeterminate={!percent()} accessibilityLabel={t("sound.downloading")} />
              <Button size="sm" variant="ghost" onPress={() => running().cancel()}>{t("export.cancel")}</Button>
            </>
          )}
        </If>
      </Row>
      <If when={decoderError()}><Text class="py-1 text-(length:--text-small) text-destructive">{decoderError()}</Text></If>
    </Group>
  );
}

/** Where the app keeps its files, which the user can move elsewhere, and each cache: its size, a way to free it, its
 * folder. Clearing the lists and types keeps those in use. */
function StorageGroup() {
  const size = signal<number | null>(null);
  const freed = signal<number | null>(null);
  const clearing = signal(false);
  void FileLists.cacheSize().then(size.set, (error) => console.error("settings: list cache size", error));
  const clear = async () => {
    clearing.set(true);
    try {
      const bytes = await clearListCache(currentArchive()?.naming.choiceId ?? null);
      // Only those in use were there: the size says it all.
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
  return (
    <Group title={t("settings.storage")}>
      <LocationRow />
      <Row label={t("settings.listCache")} detail={detail()}>
        <Button size="sm" variant="outline" pending={clearing()} disabled={!size()} onPress={() => void clear()}>
          {t("settings.clearListCache")}
        </Button>
        <OpenFolder path={FileLists.cacheFolder} />
      </Row>
      <AudioCacheRow />
    </Group>
  );
}

/** The folder the logs, tools and caches are in; a move takes them along. */
function LocationRow() {
  const folder = signal(StorageLocation.folder());
  const missing = signal(StorageLocation.unavailable());
  const isDefault = signal(StorageLocation.isDefault());
  // Restoring the default also forgets a chosen folder that is not there.
  const custom = () => !isDefault() || missing() != null;
  const moving = signal(false);
  const failed = signal<string | null>(null);
  const move = async (to: "pick" | "default") => {
    const target = to === "pick" ? await Desktop.pickFolder(folder()) : null;
    if (to === "pick" && !target) return;
    moving.set(true);
    failed.set(null);
    try {
      await StorageLocation.moveTo(target);
    } catch (error) {
      console.error("settings: storage not moved", error);
      const reason = String(error);
      failed.set(reason.includes("inside-storage") ? t("settings.moveInside") : t("settings.moveFailed", { reason }));
    } finally {
      folder.set(StorageLocation.folder());
      isDefault.set(StorageLocation.isDefault());
      missing.set(StorageLocation.unavailable());
      moving.set(false);
    }
  };
  return (
    <>
      <Row label={t("settings.location")} detail={folder()}>
        <Button size="sm" variant="outline" pending={moving()} onPress={() => void move("pick")}>{t("settings.changeLocation")}</Button>
        <If when={custom()}>
          <Button size="sm" variant="outline" disabled={moving()} onPress={() => void move("default")}>{t("settings.defaultLocation")}</Button>
        </If>
        <OpenFolder path={folder} />
      </Row>
      <If when={missing()}>{(lost) => <Text class="py-1 text-(length:--text-small) text-warning">{t("settings.locationMissing", { folder: lost() })}</Text>}</If>
      <If when={failed()}><Text class="py-1 text-(length:--text-small) text-destructive">{failed()}</Text></If>
    </>
  );
}

/** Opens the folder `path` gives at the press: it follows a move. */
function OpenFolder(props: { path: () => string }) {
  const open = () => Desktop.openFolder(props.path()).catch((error) => console.error("settings: folder not opened", error));
  return (
    <Button size="sm" variant="outline" onPress={() => void open()}>
      {t("settings.openStorage")}
    </Button>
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
      <OpenFolder path={AudioCache.folder} />
    </Row>
  );
}

function ExportGroup() {
  return (
    <Group title={t("settings.export")}>
      <Row label={t("settings.otherParts")}>
        <Choice<OtherPartsChoice>
          label={t("settings.otherParts")}
          value={settings().otherParts}
          onChange={(otherParts) => updateSettings({ otherParts })}
          options={[
            { value: "ask", label: t("settings.otherPartsAsk") },
            { value: "with", label: t("otherParts.with") },
            { value: "without", label: t("otherParts.without") },
          ]}
        />
      </Row>
    </Group>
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
      <Row label={t("settings.zoom")}>
        <Choice
          label={t("settings.zoom")}
          value={String(settings().zoom)}
          onChange={(zoom) => updateSettings({ zoom: Number(zoom) })}
          options={ZOOMS.map((zoom) => ({ value: String(zoom), label: `${zoom}%` }))}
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
        <Text class="text-(length:--text-title) font-semibold text-foreground">{app.name}</Text>
        <If when={app.version}>
          {(version) => <Text class="text-(length:--text-body) text-muted-foreground">{t("settings.version", { version: version() })}</Text>}
        </If>
      </View>
      <Group>
        <Row label={t("settings.updates")} detail={checked() ? t(`update.${checked()!}`) : undefined}>
          <Button size="sm" variant="outline" disabled={checked() === "checking"} onPress={() => void checkForUpdates()}>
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
