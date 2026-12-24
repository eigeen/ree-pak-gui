// Files the export would replace, asked about once before anything is written: each is checked to be replaced, and
// the ones unchecked stay as they are. Replacing them all, or keeping them all, is a press away.
import { effect, List, signal, Text, token, untracked, View, type ReadonlyListSource } from "nsh";
import { Checkbox, Dialog } from "nsh/base";
import { t } from "nsh/i18n";
import type { ExportConflict } from "ree-native";

import { Button } from "@/components/ui/button";
import { Check, Icon, Minus } from "@/lib/ui/icons";
import { currentExport, resolveConflicts, type OutputTask } from "../store";
import { formatCount, formatSize, formatTime } from "./format";
import { DIALOG, dialogShadow, VEIL } from "../ui/chrome";

export function ConflictDialog() {
  const asking = () => {
    const state = currentExport();
    return state?.phase === "conflicts" ? state : null;
  };
  // Kept while the dialog fades out.
  let last: { job: OutputTask; count: number } | null = null;
  const shown = () => {
    const now = asking();
    if (now) last = now;
    return last;
  };
  return (
    <Dialog
      open={asking() != null}
      animation="fade"
      accessibilityLabel={t("conflicts.label")}
      onOpenChange={({ open }) => !open && resolveConflicts(null)}
      backdropClass={VEIL}
      class={`max-h-[90%] w-[720px] ${DIALOG}`}
      style={dialogShadow()}
    >
      <If when={shown()}>{(now) => <Conflicts job={now().job} count={now().count} />}</If>
    </Dialog>
  );
}

function Conflicts(props: { job: OutputTask; count: number }) {
  /** The conflicts unchecked: left as they are. Each export starts with all of them checked. */
  const kept = signal(new Set<number>());
  effect(() => {
    props.job;
    untracked(() => kept.set(new Set()));
  });
  const all = () => Array.from({ length: props.count }, (_, index) => index);
  const toggle = (index: number, replace: boolean) =>
    kept.update((now) => {
      const next = new Set(now);
      if (replace) next.delete(index);
      else next.add(index);
      return next;
    });
  const replacing = () => props.count - kept().size;

  return (
    <>
      <View class="px-5 pt-4 pb-3">
        <Text class="text-(length:--text-title) font-semibold text-foreground">{t("conflicts.title", { count: formatCount(props.count) })}</Text>
      </View>
      <View class="h-8 flex-row items-center px-5">
        <Box
          label={t("conflicts.all")}
          checked={kept().size === 0}
          indeterminate={kept().size > 0 && kept().size < props.count}
          onChange={(replace) => kept.set(replace ? new Set() : new Set(all()))}
        />
        <Text class="flex-1 ps-2.5 text-(length:--text-small) text-subtle">{t("conflicts.file")}</Text>
        <Text class={`${SIZE} text-(length:--text-small) text-subtle`}>{t("conflicts.existing")}</Text>
        <Text class={`${TIME} text-(length:--text-small) text-subtle`}>{t("conflicts.modified")}</Text>
        <Text class={`${SIZE} text-(length:--text-small) text-subtle`}>{t("conflicts.incoming")}</Text>
      </View>
      {/* As tall as its rows, up to a dozen; more scroll. */}
      <List
        class="shrink"
        style={{ height: Math.min(props.count, 12) * ROW_HEIGHT }}
        each={source(props.job, props.count)}
        estimatedItemSize={ROW_HEIGHT}
        keyExtractor={(_, index) => String(index)}
      >
        {(row, index) => (
          <View class="flex-row items-center px-5" style={{ height: ROW_HEIGHT }}>
            <Box label={row().path} checked={!kept().has(index())} onChange={(replace) => toggle(index(), replace)} />
            <Text class="flex-1 ps-2.5 text-(length:--text-small) text-foreground line-clamp-1">{row().path}</Text>
            <Text class={`${SIZE} text-(length:--text-small) text-subtle`}>{formatSize(row().existingSize)}</Text>
            <Text class={`${TIME} text-(length:--text-small) text-subtle`}>
              {row().existingModified != null ? formatTime(row().existingModified!) : ""}
            </Text>
            <Text class={`${SIZE} text-(length:--text-small) text-foreground`}>{formatSize(row().size)}</Text>
          </View>
        )}
      </List>
      <View class="flex-row items-center justify-end gap-2 border-t border-border px-5 py-3">
        <Button variant="ghost" onPress={() => resolveConflicts(null)}>{t("conflicts.cancel")}</Button>
        <View class="flex-1" />
        <Button variant="outline" onPress={() => resolveConflicts(all())}>{t("conflicts.skipAll")}</Button>
        <Button disabled={replacing() === 0} onPress={() => resolveConflicts([...kept()])}>
          {replacing() === props.count ? t("conflicts.replaceAll") : t("conflicts.replace", { count: formatCount(replacing()) })}
        </Button>
      </View>
    </>
  );
}

function Box(props: { label: string; checked: boolean; indeterminate?: boolean; onChange: (checked: boolean) => void }) {
  const marked = () => props.checked || props.indeterminate;
  return (
    <Checkbox
      accessibilityLabel={props.label}
      checked={props.checked}
      indeterminate={props.indeterminate}
      hitSlop={4}
      onChange={({ checked }) => props.onChange(checked)}
      indicatorClass="h-4 w-4 items-center justify-center rounded border border-input checked:border-primary checked:bg-primary indeterminate:border-primary indeterminate:bg-primary"
      indicator={
        <If when={marked()}>
          <Icon icon={props.indeterminate ? Minus : Check} size={12} weight={2.5} tint={token("primary-foreground") as string} />
        </If>
      }
    />
  );
}

/** The conflicts as the list reads them: a block at a time, as they come into view. */
function source(job: OutputTask, count: number): ReadonlyListSource<ExportConflict> {
  const cache = new Map<number, ExportConflict>();
  return {
    length: count,
    at(index) {
      let row = cache.get(index);
      if (!row) {
        const start = index - (index % BLOCK);
        job.conflicts(start, start + BLOCK).forEach((r, k) => cache.set(start + k, r));
        row = cache.get(index)!;
      }
      return row;
    },
  };
}

/** Conflicts read from Rust in one call. */
const BLOCK = 64;
const ROW_HEIGHT = 26;
const SIZE = "w-20 shrink-0 text-end";
const TIME = "w-36 shrink-0 ps-4";
