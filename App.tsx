import { mount } from "nsh";
import { Window } from "nsh/desktop";

import { View } from "nsh";

import { Browser } from "./src/browser/Browser";
import { ExportBar } from "./src/browser/ExportBar";
import { loadLists } from "./src/lists";
import { currentArchive } from "./src/store";
import { Welcome } from "./src/Welcome";

/** The browser or the welcome screen; the browser's task bar shows a running export, and after closing the archive
 * its bar stays below the welcome screen, so it can still be stopped. */
function App() {
  return (
    <View class="flex-1 bg-background">
      <If
        when={currentArchive()}
        else={
          <>
            <Welcome />
            <ExportBar />
          </>
        }
      >
        <Browser />
      </If>
    </View>
  );
}

// The list control reports a failure when a folder is opened; nothing to show before that.
loadLists().catch(() => {});

mount(() => (
  <Window id="main" defaultSize={{ width: 1280, height: 800 }}>
    {App}
  </Window>
));
