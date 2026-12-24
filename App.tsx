import "./src/logs/log";
import { appInfo, keymap, mount, View } from "nsh";
import { Scrollbar } from "nsh/base";
import { Window } from "nsh/desktop";
import { AppFonts, StorageLocation } from "ree-native";

import { Browser } from "./src/browser/Browser";
import { ConflictDialog } from "./src/browser/ConflictDialog";
import { OtherPartsDialog } from "./src/browser/OtherPartsDialog";
import { ExportToast } from "./src/browser/ExportToast";
import { PackDialog } from "./src/pack/PackDialog";
import { loadLists } from "./src/lists";
import { openSettings, SettingsWindow } from "./src/settings/SettingsWindow";
import { DEFAULT_SIZES, fontOf } from "./src/settings/fonts";
import { loadSettings, settings, zoomBy } from "./src/settings/store";
import { currentArchive } from "./src/store";
import { checkForUpdatesQuietly } from "./src/update";
import { UpdateDialog } from "./src/UpdateDialog";
import { Welcome } from "./src/Welcome";
import { scrollbars } from "./src/ui/scrollbars";

/** The app draws its own top bar over the system's material. */
const WINDOW = {
  defaultSize: { width: 1280, height: 800 },
  minSize: { width: 900, height: 560 },
  titleBar: { style: "hidden", height: 48 },
  backdrop: "sidebar",
} as const;

/** The browser or the welcome screen. An export's capsule floats over either, so one still running after the archive
 * closes can be stopped. */
function App() {
  keymap.bind("mod+,", openSettings);
  keymap.bind({ "mod+plus": () => zoomBy(1), "mod+minus": () => zoomBy(-1), "mod+0": () => zoomBy(0) }, { overFocused: true });
  return (
    <View class="flex-1 bg-frame">
      <AppFonts sans={fontOf("ui", settings().fonts)} mono={fontOf("code", settings().fonts)} scale={settings().fontSizes.ui / DEFAULT_SIZES.ui} />
      <SettingsWindow />
      <PackDialog />
      <OtherPartsDialog />
      <ConflictDialog />
      <UpdateDialog />
      <If when={currentArchive()} else={<Welcome />}>
        <Browser />
      </If>
      <ExportToast />
    </View>
  );
}

console.info(appInfo().name, appInfo().version);
const lostStorage = StorageLocation.unavailable();
if (lostStorage) console.warn("storage: chosen folder not found, using the default", lostStorage);
// The list control reports a failure when a folder is opened; nothing to show before that.
loadLists().catch(() => {});
Scrollbar.setTheme(scrollbars);

// The saved appearance and language apply before the first frame.
loadSettings()
  .catch((error) => console.error("settings: not loaded", error))
  .finally(() => {
    mount(() => (
      <Window id="main" {...WINDOW}>
        {App}
      </Window>
    ));
    void checkForUpdatesQuietly();
  });
