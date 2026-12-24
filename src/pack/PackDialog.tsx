// Packing folders and paks into paks: the inputs, dropped or added, are read as soon as they change; files more than
// one input provides are chosen between here, and the paks are written to a folder picked last, in the background
// like an export.
import { effect, List, resource, signal, Text, token, untracked, View, type ReadonlyListSource } from "nsh";
import { Button as BaseButton, Checkbox, Dialog } from "nsh/base";
import { t } from "nsh/i18n";
import { Desktop, Repack, type PackConflict, type RepackPlan } from "ree-native";
import { fileURLToPath } from "url";

import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuRadioItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Check, ChevronDown, File, Folder, Icon, X } from "@/lib/ui/icons";
import { formatCount, formatSize } from "../browser/format";
import { isExporting, writeOutput } from "../store";
import { Segmented } from "../ui/segmented";
import { DIALOG, dialogShadow, VEIL } from "../ui/chrome";
import { ToolbarButton } from "../ui/toolbar";
import { hint } from "../ui/hint";

const open = signal(false);
/** The inputs, kept between openings so a pack can be written again after a change in them. */
const sources = signal<string[]>([]);
const merged = signal(false);
const fileNameHash = signal(false);

export const openPack = () => open.set(true);

export function PackDialog() {
  return (
    <Dialog
      open={open()}
      animation="fade"
      accessibilityLabel={t("pack.title")}
      onOpenChange={({ open: next }) => open.set(next)}
      backdropClass={VEIL}
      class={`h-[560px] max-h-[90%] w-[720px] ${DIALOG}`}
      style={dialogShadow()}
    >
      <Pack />
    </Dialog>
  );
}

const add = (paths: string[]) =>
  sources.update((now) => [...now, ...paths.filter((path) => !now.includes(path))]);

function Pack() {
  const plan = resource(
    () => (sources().length > 0 ? { sources: sources(), merged: merged(), fileNameHash: fileNameHash() } : null),
    async (input, { signal: aborted }) => {
      const preparation = Repack.plan(input.sources, input.merged, input.fileNameHash);
      aborted.addEventListener("abort", () => preparation.cancel());
      return preparation.run();
    },
  );
  const ready = () => (sources().length > 0 && !plan.loading() && plan.error() === undefined ? plan() ?? null : null);
  const error = () => {
    const reason = plan.error();
    return reason === undefined ? null : reason instanceof Error ? reason.message : String(reason);
  };
  const write = (current: RepackPlan) => {
    open.set(false);
    void writeOutput((dest) => current.write(dest));
  };

  return (
    <View class="flex-1" onFileDrop={({ uris }) => add(uris.map((uri) => fileURLToPath(uri)))}>
      <View class="h-12 flex-row items-center gap-2 ps-5 pe-3">
        <Text class="flex-1 text-(length:--text-title) font-semibold text-foreground">{t("pack.title")}</Text>
        <Button size="sm" variant="outline" icon={Folder} onPress={() => void Desktop.pickFolder(null).then((path) => path && add([path]))}>
          {t("pack.addFolder")}
        </Button>
        <Button size="sm" variant="outline" icon={File} onPress={() => void Desktop.pickPaks().then((paths) => paths && add(paths))}>
          {t("pack.addPaks")}
        </Button>
        <ToolbarButton size="sm" icon={X} label={t("pack.close")} onPress={() => open.set(false)} />
      </View>
      <Sources plan={ready()} />
      <View class="h-10 flex-row items-center gap-4 border-t border-border px-5">
        <Segmented
          class="h-6 w-60"
          label={t("pack.output")}
          value={merged() ? "merged" : "each"}
          options={[
            { value: "each", label: t("pack.each") },
            { value: "merged", label: t("pack.merged") },
          ]}
          onChange={(next) => merged.set(next === "merged")}
        />
        <Box label={t("pack.fileNameHash")} checked={fileNameHash()} onChange={fileNameHash.set} />
      </View>
      <Conflicts plan={ready()} />
      <View class="min-h-14 flex-row items-center gap-2 border-t border-border px-5 py-3">
        <Text class={`flex-1 text-(length:--text-body) line-clamp-2 ${error() ? "text-destructive" : "text-muted-foreground"}`}>
          {error() ??
            (plan.loading()
              ? t("pack.reading")
              : ready()
                ? t("pack.summary", { count: formatCount(ready()!.fileCount) })
                : "")}
        </Text>
        <Button
          disabled={ready() == null || ready()!.fileCount === 0 || isExporting()}
          onPress={() => write(ready()!)}
        >
          {t("pack.write")}
        </Button>
      </View>
    </View>
  );
}

/** The inputs, each with what was found in it once read, and a way to take it out; an empty list says how to add. */
function Sources(props: { plan: RepackPlan | null }) {
  const found = (index: number) => props.plan?.sources[index];
  return (
    <If
      when={sources().length > 0}
      else={
        <View class="flex-1 items-center justify-center">
          <Text class="text-(length:--text-body) text-muted-foreground">{t("pack.empty")}</Text>
        </View>
      }
    >
      <List class="flex-1" each={sources()} estimatedItemSize={30} keyExtractor={(path) => path}>
        {(path, index) => (
          <View class="h-[30px] flex-row items-center gap-2 px-5">
            <Icon icon={/\.pak$/i.test(path()) ? File : Folder} size={14} tint={token("muted-foreground") as string} />
            <Text class="flex-1 text-(length:--text-small) text-foreground line-clamp-1">{path()}</Text>
            <If when={found(index())}>
              {(source) => (
                <Text class="text-(length:--text-small) text-muted-foreground">{t("pack.sourceFiles", { count: formatCount(source().fileCount) })}</Text>
              )}
            </If>
            <BaseButton
              accessibilityLabel={t("pack.remove")}
              tooltip={hint(t("pack.remove"))}
              onPress={() => sources.update((now) => now.filter((other) => other !== path()))}
              class="h-6 w-6 items-center justify-center rounded hover:bg-hover active:bg-pressed"
            >
              <Icon icon={X} size={12} tint={token("muted-foreground") as string} />
            </BaseButton>
          </View>
        )}
      </List>
    </If>
  );
}

/** Files more than one input provides: the later input is packed by default, another or none chosen here. */
function Conflicts(props: { plan: RepackPlan | null }) {
  // Bumped after a choice so the rows read it back.
  const version = signal(0);
  effect(() => {
    props.plan;
    untracked(() => version.set(0));
  });
  return (
    <If when={props.plan && props.plan.conflictCount > 0 ? props.plan : null}>
      {(plan) => (
        <View class="border-t border-border">
          <View class="h-8 flex-row items-center px-5">
            <Text class="text-(length:--text-small) font-semibold text-foreground">{t("pack.conflicts", { count: formatCount(plan().conflictCount) })}</Text>
          </View>
          <List
            style={{ height: Math.min(plan().conflictCount, 6) * 30 }}
            each={conflictSource(plan(), version())}
            estimatedItemSize={30}
            keyExtractor={(_, index) => String(index)}
          >
            {(conflict, index) => (
              <View class="h-[30px] flex-row items-center gap-3 px-5">
                <Text class="flex-1 text-(length:--text-small) text-foreground line-clamp-1">{conflict().key}</Text>
                <Candidates
                  plan={plan()}
                  conflict={conflict()}
                  onChoose={(candidate) => {
                    plan().choose(index(), candidate);
                    version.update((n) => n + 1);
                  }}
                />
              </View>
            )}
          </List>
        </View>
      )}
    </If>
  );
}

function Candidates(props: { plan: RepackPlan; conflict: PackConflict; onChoose: (candidate: number | null) => void }) {
  const name = (source: number) => props.plan.sources[source]?.name ?? String(source);
  const chosen = () => props.conflict.candidates.find((candidate) => candidate.id === props.conflict.chosen);
  return (
    <Menu>
      <MenuTrigger>
        <BaseButton
          accessibilityLabel={t("pack.choose")}
          class="h-6 max-w-64 flex-row items-center gap-1 rounded-md px-2 hover:bg-hover active:bg-pressed"
        >
          <Text class={`text-(length:--text-small) line-clamp-1 ${chosen() ? "text-foreground" : "text-muted-foreground"}`}>
            {chosen() ? name(chosen()!.source) : t("pack.skip")}
          </Text>
          <Icon icon={ChevronDown} size={12} tint={token("muted-foreground") as string} />
        </BaseButton>
      </MenuTrigger>
      <MenuContent align="end" minWidth={240}>
        <Each of={props.conflict.candidates}>
          {(candidate) => (
            <MenuRadioItem checked={candidate().id === props.conflict.chosen} onSelect={() => props.onChoose(candidate().id)}>
              {`${name(candidate().source)}  ${formatSize(candidate().size)}`}
            </MenuRadioItem>
          )}
        </Each>
        <MenuSeparator />
        <MenuRadioItem checked={props.conflict.chosen == null} onSelect={() => props.onChoose(null)}>
          {t("pack.skip")}
        </MenuRadioItem>
      </MenuContent>
    </Menu>
  );
}

/** The conflicts as the list reads them, a block at a time; `version` makes a fresh source after a choice. */
function conflictSource(plan: RepackPlan, version: number): ReadonlyListSource<PackConflict> {
  void version;
  const cache = new Map<number, PackConflict>();
  return {
    length: plan.conflictCount,
    at(index) {
      let row = cache.get(index);
      if (!row) {
        const start = index - (index % 64);
        plan.conflicts(start, start + 64).forEach((r, k) => cache.set(start + k, r));
        row = cache.get(index)!;
      }
      return row;
    },
  };
}

function Box(props: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Checkbox
      accessibilityLabel={props.label}
      checked={props.checked}
      hitSlop={4}
      onChange={({ checked }) => props.onChange(checked)}
      class="flex-row items-center gap-2"
      indicatorClass="h-4 w-4 items-center justify-center rounded-[4px] border border-input bg-background checked:border-primary checked:bg-primary"
      indicator={
        <If when={props.checked}>
          <Icon icon={Check} size={12} weight={2.5} tint={token("primary-foreground") as string} />
        </If>
      }
    >
      <Text class="text-(length:--text-body) text-foreground">{props.label}</Text>
    </Checkbox>
  );
}
