import "./src/log";
import { appInfo, keymap, mount, View } from "nsh";
import { Window } from "nsh/desktop";
import { StorageLocation } from "ree-native";

import { Browser } from "./src/browser/Browser";
import { ConflictDialog } from "./src/browser/ConflictDialog";
import { ExportToast } from "./src/browser/ExportToast";
import { PackDialog } from "./src/pack/PackDialog";
import { loadLists } from "./src/lists";
import { openSettings, SettingsWindow } from "./src/settings/SettingsWindow";
import { loadSettings } from "./src/settings/store";
import { currentArchive } from "./src/store";
import { checkForUpdatesQuietly } from "./src/update";
import { Welcome } from "./src/Welcome";

/** The browser or the welcome screen. An export's capsule floats over either, so one still running after the archive
 * closes can be stopped. */
function App() {
  keymap.bind("mod+,", openSettings);
  return (
    <View class="flex-1 bg-background">
      <SettingsWindow />
      <PackDialog />
      <ConflictDialog />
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
checkForUpdatesQuietly();

// The saved appearance and language apply before the first frame.
loadSettings()
  .catch((error) => console.error("settings: not loaded", error))
  .finally(() =>
    mount(() => (
      <Window id="main" defaultSize={{ width: 1280, height: 800 }}>
        {App}
      </Window>
    )),
  );
