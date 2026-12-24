// A new version: what changed in it, then its download and when to put it in place.
import { appInfo, openUrl, Scroll, Text, View } from "nsh";
import { Dialog, TextView } from "nsh/base";
import { t } from "nsh/i18n";
import type { AppUpdate } from "nsh/updater";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatSize } from "./browser/format";
import { isExporting } from "./store";
import { DIALOG, dialogShadow, VEIL } from "./ui/chrome";
import { dismissUpdate, finishUpdate, offered, skipUpdate, stage, startUpdate, type UpdateStage } from "./update";

export function UpdateDialog() {
  // Kept while the dialog fades out.
  let last: AppUpdate | null = null;
  const shown = () => {
    const now = offered();
    if (now) last = now;
    return last;
  };
  return (
    <Dialog
      open={offered() != null}
      animation="fade"
      autoFocus={false}
      accessibilityLabel={t("update.label")}
      onOpenChange={({ open }) => !open && dismissUpdate()}
      backdropClass={VEIL}
      class={`max-h-[80%] w-[560px] ${DIALOG}`}
      style={dialogShadow()}
    >
      <If when={shown()}>
        {(update) => (
          <>
            <View class="gap-1 px-5 pt-4 pb-3">
              <Text class="text-(length:--text-title) font-semibold text-foreground">{t("update.title", { version: update().version })}</Text>
              <Text class="text-(length:--text-small) text-subtle">{t("update.current", { version: appInfo().version ?? "" })}</Text>
            </View>
            <If when={update().notes}>
              {(notes) => (
                <Scroll class="shrink border-t border-border" contentClass="px-5 py-3">
                  <TextView markdown={notes()} classes={NOTES} selectable onLinkPress={({ url }) => void openUrl(url)} />
                </Scroll>
              )}
            </If>
            <View class="min-h-14 flex-row items-center gap-2 border-t border-border px-5 py-3">
              <Actions />
            </View>
          </>
        )}
      </If>
    </Dialog>
  );
}

function Actions() {
  const phase = <P extends UpdateStage["phase"]>(name: P) => {
    const now = stage();
    return now.phase === name ? (now as Extract<UpdateStage, { phase: P }>) : null;
  };
  return (
    <>
      <If when={phase("offered")}>
        <Button variant="ghost" onPress={skipUpdate}>{t("update.skip")}</Button>
        <View class="flex-1" />
        <Button variant="outline" onPress={dismissUpdate}>{t("update.later")}</Button>
        <Button onPress={() => void startUpdate()}>{offered()?.canInstall === false ? t("update.openPage") : t("update.download")}</Button>
      </If>
      <If when={phase("downloading")}>
        {(state) => {
          const progress = () => state().progress;
          const percent = () => ((progress()?.received ?? 0) / (progress()?.total || Infinity)) * 100;
          return (
            <>
              <Progress class="flex-1" value={percent()} indeterminate={!progress()?.total} accessibilityLabel={t("update.progress")} />
              <Text class="text-(length:--text-small) text-subtle">
                {progress()?.total ? `${formatSize(progress()!.received)} / ${formatSize(progress()!.total!)}` : ""}
              </Text>
              <Button variant="outline" onPress={dismissUpdate}>{t("update.cancel")}</Button>
            </>
          );
        }}
      </If>
      <If when={phase("ready") ?? phase("installing")}>
        <Text class="flex-1 text-(length:--text-body) text-foreground">{phase("ready") ? t("update.ready") : t("update.installing")}</Text>
        <Button variant="outline" disabled={!phase("ready")} onPress={() => void finishUpdate("quit")}>{t("update.onQuit")}</Button>
        <Button disabled={!phase("ready") || isExporting()} onPress={() => void finishUpdate("now")}>{t("update.restart")}</Button>
      </If>
      <If when={phase("failed")}>
        {(failed) => (
          <>
            <Text class="flex-1 text-(length:--text-body) text-destructive line-clamp-2">{t("update.failed", { reason: failed().error })}</Text>
            <Button variant="outline" onPress={dismissUpdate}>{t("update.close")}</Button>
            <Button onPress={() => void startUpdate()}>{t("update.retry")}</Button>
          </>
        )}
      </If>
    </>
  );
}

const NOTES = {
  root: "gap-2 text-(length:--text-body) text-foreground",
  paragraph: "text-(length:--text-body)",
  heading: "mt-2 first:mt-0 text-(length:--text-body) font-semibold",
};
