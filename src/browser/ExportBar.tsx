// A background export's status along the bottom edge: progress with a way to stop it, then how it ended. The browser
// shows it under its panes; with no archive open, it stays under the welcome screen so it can still be stopped.
import { Text, View } from "nsh";
import { Collapsible } from "nsh/base";
import { t } from "nsh/i18n";
import { Desktop, type ExportStatus, type ExportSummary } from "ree-native";

import { Button, IconButton } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { X } from "@/lib/ui/icons";
import { motion } from "@/lib/ui/theme";
import { cancelExport, currentExport, dismissExport, type ExportState } from "../store";
import { formatCount, formatSize } from "./format";

/** Rises from the bottom edge as an export starts and folds back once dismissed, keeping its last status meanwhile. */
export function ExportBar(props: { class?: string }) {
  const open = () => {
    const state = currentExport();
    return state != null && state.phase !== "choosing";
  };
  let last: ExportState | null = null;
  const shown = () => {
    if (open()) last = currentExport();
    return last;
  };
  return (
    <Collapsible
      open={open()}
      reveal
      revealSpring={motion.springOf("smooth")}
      content={
        <If when={shown()}>
          {(state) => (
            <View class={`h-8 flex-row items-center gap-3 border-t border-border px-3 ${props.class ?? ""}`}>
              <ExportStatusView state={state()} />
            </View>
          )}
        </If>
      }
    />
  );
}

function ExportStatusView(props: { state: ExportState }) {
  const phase = <P extends ExportState["phase"]>(name: P) =>
    props.state.phase === name ? (props.state as Extract<ExportState, { phase: P }>) : null;
  return (
    <>
      <If when={phase("running")}>{(running) => <Running status={running().status} />}</If>
      <If when={phase("done")}>{(done) => <Done summary={done().summary} />}</If>
      <If when={phase("failed")}>
        {(failed) => (
          <>
            <Text class="flex-1 text-xs text-destructive line-clamp-1">{failed().error}</Text>
            <IconButton icon={X} accessibilityLabel={t("export.dismiss")} tooltip={t("export.dismiss")} onPress={dismissExport} />
          </>
        )}
      </If>
    </>
  );
}

function Running(props: { status: ExportStatus | null }) {
  const percent = () => {
    const status = props.status;
    if (!status) return 0;
    if (status.bytesTotal > 0) return (status.bytesDone / status.bytesTotal) * 100;
    return status.filesTotal > 0 ? (status.filesDone / status.filesTotal) * 100 : 0;
  };
  return (
    <>
      <Text class="text-xs text-foreground">
        {props.status
          ? t("export.running", {
              done: formatCount(props.status.filesDone),
              total: formatCount(props.status.filesTotal),
              size: `${formatSize(props.status.bytesDone)} / ${formatSize(props.status.bytesTotal)}`,
            })
          : t("export.preparing")}
      </Text>
      <Progress
        class="w-40"
        value={percent()}
        indeterminate={props.status == null}
        accessibilityLabel={t("export.progress")}
      />
      <Button variant="ghost" onPress={cancelExport}>{t("export.cancel")}</Button>
    </>
  );
}

function Done(props: { summary: ExportSummary }) {
  const values = () => ({ count: formatCount(props.summary.files), size: formatSize(props.summary.bytes) });
  return (
    <>
      <Text class="text-xs text-foreground">
        {props.summary.cancelled ? t("export.cancelled", values()) : t("export.done", values())}
      </Text>
      <If when={props.summary.failedCount > 0}>
        <Text class="flex-1 text-xs text-destructive line-clamp-1">
          {t("export.failures", {
            count: formatCount(props.summary.failedCount),
            first: props.summary.failures[0]?.path ?? "",
          })}
        </Text>
      </If>
      <Button variant="ghost" onPress={() => void Desktop.reveal(props.summary.dest)}>{t("export.reveal")}</Button>
      <IconButton icon={X} accessibilityLabel={t("export.dismiss")} tooltip={t("export.dismiss")} onPress={dismissExport} />
    </>
  );
}
