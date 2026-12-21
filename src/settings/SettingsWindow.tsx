// The settings window: its panes listed down the side, the open one beside them; a change takes effect at once.
import { Clipboard, cleanup, computed, effect, List, type ListRef, appInfo, openUrl, signal, Scroll, Text, token, View, type JSX } from "nsh";
import { Button as BaseButton, Dialog } from "nsh/base";
import { t } from "nsh/i18n";
import { AudioCache, Desktop, FileLists, Logs, StorageLocation } from "ree-native";

import { Progress } from "@/components/ui/progress";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { busy, decoder, decoderError, job, manageDecoder, percent, version } from "../decoder";
import { Button } from "@/components/ui/button";
import { formatSize } from "../browser/format";
import { clearListCache } from "../lists";
import { currentArchive } from "../store";
import { line, logs } from "../log";
import { Check, Copy, Icon, Info, X, type IconNode } from "@/lib/ui/icons";
import { Segmented } from "../ui/segmented";
import { List as ListIcon, Sliders } from "../ui/glyphs";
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
  { label: () => t("settings.logs"), icon: ListIcon, view: LogPane },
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
        <If when={pane().view === LogPane} else={
          <Scroll class="flex-1" contentClass="gap-5 px-6 pt-2 pb-6">
            {() => pane().view()}
          </Scroll>
        }>
          <LogPane />
        </If>
      </View>
    </Dialog>
  );
}

function LogPane() {
  const rows = computed(logs);
  const copied = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let list: ListRef | null = null;
  effect(() => {
    if (rows().length) queueMicrotask(() => list?.scrollToEnd({ animated: false }));
  });
  cleanup(() => { if (timer != null) clearTimeout(timer); });
  const copy = async () => {
    await Clipboard.writeText(rows().map(line).join("\n"));
    copied.set(true);
    if (timer != null) clearTimeout(timer);
    timer = setTimeout(() => copied.set(false), 1500);
  };
  return (
    <View class="flex-1 gap-3 px-6 pb-5">
      <View class="flex-row gap-2">
        <Button size="sm" variant="outline" icon={copied() ? Check : Copy} disabled={!rows().length} onPress={() => void copy()}>{t("settings.copyAll")}</Button>
        <Button size="sm" variant="outline" onPress={() => void Desktop.openFolder(Logs.folder())}>{t("settings.logFolder")}</Button>
      </View>
      <If when={rows().length > 0} else={
        <View class="flex-1 items-center justify-center"><Text class="text-xs text-muted-foreground">{t("settings.emptyLogs")}</Text></View>
      }>
        <List class="flex-1" each={rows()} estimatedItemSize={24} keyExtractor={(row) => String(row.id)}
          ref={(ref) => { list = ref; }} onLayout={() => list?.scrollToEnd({ animated: false })}>
          {(entry) => (
            <View class="flex-row gap-2 py-1">
              <Text class="font-mono text-xs text-muted-foreground">{entry().time}</Text>
              <If when={entry().level !== "info"}>
                <Text class={`font-mono text-xs ${entry().level === "warn" ? "text-warning" : entry().level === "error" ? "text-destructive" : "text-muted-foreground"}`}>{entry().level}</Text>
              </If>
              <Text class="flex-1 font-mono text-xs text-foreground">{entry().text}</Text>
            </View>
          )}
        </List>
      </If>
    </View>
  );
}

function GeneralPane() {
  return (
    <>
      <DisplayGroup />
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
      <If when={decoderError()}><Text class="py-1 text-xs text-destructive">{decoderError()}</Text></If>
    </Group>
  );
}

/** Where the app keeps its files, which the user can move elsewhere, and each cache: its size, a way to free it, its
 * folder. Clearing the lists keeps the one in use. */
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
      <If when={missing()}>{(lost) => <Text class="py-1 text-xs text-warning">{t("settings.locationMissing", { folder: lost() })}</Text>}</If>
      <If when={failed()}><Text class="py-1 text-xs text-destructive">{failed()}</Text></If>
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
