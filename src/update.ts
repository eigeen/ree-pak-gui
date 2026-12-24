// App updates: the release `nsh.json`'s `"updater"` finds, offered in `UpdateDialog`, downloaded, then put in place now
// or as the app quits. A check at startup shows only an update the user did not skip.
import { locale, openUrl, signal } from "nsh";
import { checkForUpdate, downloadUpdate, installAndRestart, installOnQuit, type AppUpdate, type UpdateProgress } from "nsh/updater";

import { settings, updateSettings } from "./settings/store";

export type UpdateStage =
  | { phase: "offered" }
  | { phase: "downloading"; progress: UpdateProgress | null }
  | { phase: "ready" }
  | { phase: "installing" }
  | { phase: "failed"; error: string };

export const offered = signal<AppUpdate | null>(null);
export const stage = signal<UpdateStage>({ phase: "offered" });
/** How the last check the user asked for went, when it found no update. */
export const checked = signal<"checking" | "upToDate" | "checkFailed" | null>(null);

let download: AbortController | null = null;

const check = () => checkForUpdate({ locale: settings().language === "system" ? locale() : settings().language });

function offer(update: AppUpdate) {
  stage.set({ phase: "offered" });
  offered.set(update);
}

export async function checkForUpdatesQuietly() {
  try {
    const update = await check();
    if (update && update.version !== settings().skippedUpdate) offer(update);
  } catch (error) {
    console.warn("update: not checked", error);
  }
}

export async function checkForUpdates() {
  checked.set("checking");
  try {
    const update = await check();
    checked.set(update ? null : "upToDate");
    if (update) offer(update);
  } catch (error) {
    console.warn("update: not checked", error);
    checked.set("checkFailed");
  }
}

/** Closes the dialog; a download under way stops. */
export function dismissUpdate() {
  if (stage().phase === "installing") return;
  download?.abort();
  offered.set(null);
}

export function skipUpdate() {
  updateSettings({ skippedUpdate: offered()?.version ?? null });
  dismissUpdate();
}

/** Downloads the update, or opens its page where the app cannot replace itself. */
export async function startUpdate() {
  const update = offered();
  if (!update) return;
  if (!update.canInstall) {
    void openUrl(update.url);
    return dismissUpdate();
  }
  const mine = (download = new AbortController());
  stage.set({ phase: "downloading", progress: null });
  try {
    await downloadUpdate((progress) => !mine.signal.aborted && stage.set({ phase: "downloading", progress }), { signal: mine.signal });
    stage.set({ phase: "ready" });
  } catch (error) {
    if (!mine.signal.aborted) fail(error);
  }
}

export async function finishUpdate(when: "now" | "quit") {
  stage.set({ phase: "installing" });
  try {
    if (when === "now") return await installAndRestart();
    await installOnQuit();
    offered.set(null);
  } catch (error) {
    fail(error);
  }
}

function fail(error: unknown) {
  console.error("update:", error);
  stage.set({ phase: "failed", error: error instanceof Error ? error.message : String(error) });
}
