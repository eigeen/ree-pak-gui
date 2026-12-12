// How a background export goes, in a capsule that rises from the bottom of the window: its progress with a way to
// stop it, then how it ended with a way to open the folder. A clean finish goes by itself after a few seconds (not
// while the pointer rests on it); one with failures, or stopped, stays until dismissed.
import { createAnimatedValue, effect, reduceMotion, Scroll, signal, Text, token, untracked, View } from "nsh";
import { Button as BaseButton, Dialog } from "nsh/base";
import { t } from "nsh/i18n";
import { Desktop, type ExportStatus, type ExportSummary } from "ree-native";

import { Button, IconButton } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Icon, X } from "@/lib/ui/icons";
import { popupSurface } from "@/lib/ui/popup";
import { animate, EASINGS, motion } from "@/lib/ui/theme";
import { cancelExport, currentExport, dismissExport, type ExportState } from "../store";
import { formatCount, formatSize } from "./format";

/** How long a clean finish stays. */
const LINGER_MS = 5000;

/** Whether an ended export needs nothing more from the user: it may go by itself. */
const settled = (summary: ExportSummary) => summary.failedCount === 0 && !summary.cancelled;

export function ExportToast() {
  const visible = () => {
    const phase = currentExport()?.phase;
    // Behind the conflict dialog it steps aside: nothing is being written yet.
    return phase != null && phase !== "choosing" && phase !== "conflicts";
  };
  // The state on screen, kept while the capsule leaves.
  const shown = signal<ExportState | null>(null);
  const rise = createAnimatedValue(0);
  let leaving = false;
  effect(() => {
    const open = visible();
    const state = currentExport();
    untracked(() => {
      if (open) {
        const entering = shown() == null || leaving;
        leaving = false;
        shown.set(state);
        if (entering) void animate(rise, 1, { ...motion.default, spring: motion.springOf("smooth") });
      } else if (shown() != null && !leaving) {
        leaving = true;
        void animate(rise, 0, { duration: motion.fast.duration, timingFunction: EASINGS["ease-in"] }).then(() => {
          if (leaving) shown.set(null);
          leaving = false;
        });
      }
    });
  });

  const hovered = signal(false);
  effect(() => {
    const state = currentExport();
    if (state?.phase !== "done" || !settled(state.summary) || hovered()) return;
    const timer = setTimeout(() => currentExport() === state && dismissExport(), LINGER_MS);
    return () => clearTimeout(timer);
  });

  const failures = signal<ExportSummary | null>(null);
  return (
    <>
      <If when={shown()}>
        {(state) => (
          <View
            class="absolute inset-x-0 bottom-5 items-center"
            style={{
              pointerEvents: "box-none",
              opacity: rise,
              transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [reduceMotion() ? 0 : 16, 0] }) }],
            }}
          >
            <View
              accessibilityLiveRegion="polite"
              onMouseEnter={() => hovered.set(true)}
              onMouseLeave={() => hovered.set(false)}
              class="h-10 max-w-[90%] flex-row items-center gap-3"
              style={[popupSurface({ filter: true }), { borderRadius: 20, padding: 0, paddingStart: 16, paddingEnd: 4 }]}
            >
              <Status state={state()} onDetails={(summary) => failures.set(summary)} />
            </View>
          </View>
        )}
      </If>
      <FailuresDialog summary={failures()} onClose={() => failures.set(null)} />
    </>
  );
}

function Status(props: { state: ExportState; onDetails: (summary: ExportSummary) => void }) {
  const phase = <P extends ExportState["phase"]>(name: P) =>
    props.state.phase === name ? (props.state as Extract<ExportState, { phase: P }>) : null;
  return (
    <>
      <If when={phase("running")}>{(running) => <Running status={running().status} />}</If>
      <If when={phase("done")}>
        {(done) => <Done summary={done().summary} onDetails={() => props.onDetails(done().summary)} />}
      </If>
      <If when={phase("failed")}>
        {(failed) => (
          <>
            <Text class="text-[13px] text-destructive line-clamp-1">{failed().error}</Text>
            <Dismiss />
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
      <Text class="text-[13px] text-foreground line-clamp-1">
        {props.status
          ? t("export.running", {
              done: formatCount(props.status.filesDone),
              total: formatCount(props.status.filesTotal),
              size: `${formatSize(props.status.bytesDone)} / ${formatSize(props.status.bytesTotal)}`,
            })
          : t("export.preparing")}
      </Text>
      <Progress class="w-32" value={percent()} indeterminate={props.status == null} accessibilityLabel={t("export.progress")} />
      <Button variant="ghost" size="sm" onPress={cancelExport}>{t("export.cancel")}</Button>
    </>
  );
}

function Done(props: { summary: ExportSummary; onDetails: () => void }) {
  const summary = () => props.summary;
  const text = () => {
    const values = {
      count: formatCount(summary().files),
      size: formatSize(summary().bytes),
      skipped: formatCount(summary().skipped),
    };
    if (summary().cancelled) return t("export.cancelled", values);
    if (summary().skipped === 0) return t("export.done", values);
    // "Skipped N" alone only when nothing else happened: written or failed files keep the full line.
    return summary().files > 0 || summary().failedCount > 0 ? t("export.doneSkipped", values) : t("export.skippedAll", values);
  };
  return (
    <>
      <Text class="text-[13px] text-foreground line-clamp-1">{text()}</Text>
      <If when={summary().failedCount > 0}>
        <Text class="text-[13px] text-destructive line-clamp-1">{t("export.failures", { count: formatCount(summary().failedCount) })}</Text>
        <Button variant="ghost" size="sm" onPress={props.onDetails}>{t("export.details")}</Button>
      </If>
      <If when={summary().files > 0}>
        <Button variant="ghost" size="sm" onPress={() => void Desktop.reveal(summary().dest)}>{t("export.reveal")}</Button>
      </If>
      <Dismiss />
    </>
  );
}

function Dismiss() {
  return <IconButton icon={X} size="sm" accessibilityLabel={t("export.dismiss")} tooltip={t("export.dismiss")} onPress={dismissExport} />;
}

/** The sampled failures of an export, each path with its error. */
function FailuresDialog(props: { summary: ExportSummary | null; onClose: () => void }) {
  let last: ExportSummary | null = null;
  const summary = () => {
    if (props.summary) last = props.summary;
    return last;
  };
  return (
    <Dialog
      open={props.summary != null}
      animation="fade"
      accessibilityLabel={t("export.failuresTitle")}
      onOpenChange={({ open }) => !open && props.onClose()}
      backdropClass="bg-black/30"
      class="m-auto max-h-[70%] w-[560px] max-w-[90%] overflow-hidden rounded-[12px] border border-border bg-popover shadow-lg"
    >
      <View class="h-12 flex-row items-center ps-5 pe-3">
        <Text class="flex-1 text-[15px] font-bold text-foreground">{t("export.failuresTitle")}</Text>
        <BaseButton
          accessibilityLabel={t("export.dismiss")}
          onPress={props.onClose}
          class="h-6 w-6 items-center justify-center rounded-md hover:bg-hover active:bg-pressed"
        >
          <Icon icon={X} size={14} tint={token("muted-foreground") as string} />
        </BaseButton>
      </View>
      <Scroll class="shrink" contentClass="px-5 pb-5">
        <Each of={summary()?.failures ?? []}>
          {(failure) => (
            <View class="gap-0.5 border-b border-border/60 py-2 last:border-b-0">
              <Text class="text-xs text-foreground">{failure().path}</Text>
              <Text class="text-[13px] text-muted-foreground">{failure().error}</Text>
            </View>
          )}
        </Each>
        <If when={(summary()?.failedCount ?? 0) > (summary()?.failures.length ?? 0)}>
          <Text class="pt-2 text-[13px] text-muted-foreground">
            {t("export.failuresMore", { count: formatCount((summary()?.failedCount ?? 0) - (summary()?.failures.length ?? 0)) })}
          </Text>
        </If>
      </Scroll>
    </Dialog>
  );
}
