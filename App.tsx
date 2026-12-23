import "./src/logs/log";
import { appInfo, keymap, mount, View } from "nsh";
import { Scrollbar } from "nsh/base";
import { Window } from "nsh/desktop";
import { StorageLocation } from "ree-native";

import { Browser } from "./src/browser/Browser";
import { ConflictDialog } from "./src/browser/ConflictDialog";
import { OtherPartsDialog } from "./src/browser/OtherPartsDialog";
import { ExportToast } from "./src/browser/ExportToast";
import { PackDialog } from "./src/pack/PackDialog";
import { loadLists } from "./src/lists";
import { openSettings, SettingsWindow } from "./src/settings/SettingsWindow";
import { loadSettings } from "./src/settings/store";
import { currentArchive } from "./src/store";
import { checkForUpdatesQuietly } from "./src/update";
import { Welcome } from "./src/Welcome";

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
  return (
    <View class="flex-1 bg-frame">
      <SettingsWindow />
      <PackDialog />
      <OtherPartsDialog />
      <ConflictDialog />
      <If when={currentArchive()} else={<Welcome />}>
        <Browser />
      </If>
      <ExportToast />
    </View>
  );
}

const SCROLL_THUMB = "rounded-full bg-subtle transition-all duration-[120ms]";

console.info(appInfo().name, appInfo().version);
const lostStorage = StorageLocation.unavailable();
if (lostStorage) console.warn("storage: chosen folder not found, using the default", lostStorage);
// The list control reports a failure when a folder is opened; nothing to show before that.
loadLists().catch(() => {});
// A thin line while the content scrolls, wide enough to take hold of under the pointer.
Scrollbar.setTheme({
  motion: { idle: 1000, enter: 120, exit: 120 },
  vertical: { class: "group w-2.5 items-end pe-0.5", thumbClass: SCROLL_THUMB + " w-0.5 hover:w-1.5" },
  horizontal: { class: "group h-2.5 justify-end pb-0.5", thumbClass: SCROLL_THUMB + " h-0.5 hover:h-1.5" },
});
checkForUpdatesQuietly();

// The saved appearance and language apply before the first frame.
loadSettings()
  .catch((error) => console.error("settings: not loaded", error))
  .finally(() =>
    mount(() => (
      <Window id="main" {...WINDOW}>
        {App}
      </Window>
    )),
  );
