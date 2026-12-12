// App updates: NSH's own prompt over the releases `nsh.json`'s `"updater"` names. A check at startup shows only an
// update; one the user asks for also says it is up to date or could not check.
import { locale } from "nsh";
import { promptForUpdate } from "nsh/updater";

export function checkForUpdatesQuietly() {
  void promptForUpdate({ quiet: true, locale: locale() });
}

export function checkForUpdates() {
  void promptForUpdate({ locale: locale() });
}
