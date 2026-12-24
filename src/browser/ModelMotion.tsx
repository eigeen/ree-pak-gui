// Playing motions on a model's preview: a file picked from a panel, one of its motions playing in a loop, and exporting
// the model with it. The state belongs to the model's session, so going full screen keeps it.
import { computed, effect, List, resource, signal, Text, token, untracked, View, type Signal } from "nsh";
import { Button as BaseButton, Input, Popover, Slider } from "nsh/base";
import { t } from "nsh/i18n";
import type { Archive, ExportFormat, MotionFile, MotionInfo, Motions } from "ree-native";

import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { ChevronLeft, Icon, X } from "@/lib/ui/icons";
import { popInStyles, popupSurface } from "@/lib/ui/popup";
import { isExporting, writeOutput } from "../store";
import { Download, Pause, Play } from "../ui/glyphs";
import { formatCount } from "./format";
import { hint } from "../ui/hint";

const ROW_HEIGHT = 28;
const NUDGE = 4;

/** The motion file chosen for a model, and what plays of it. */
export interface MotionSession {
  /** The files to choose from, the likeliest first; `null` until they are found. */
  files: () => MotionFile[] | null;
  /** Finds the files, once. */
  find: () => void;
  file: Signal<MotionFile | null>;
  motions: () => Motions | null;
  failed: () => boolean;
  current: Signal<MotionInfo | null>;
  playing: Signal<boolean>;
  time: Signal<number>;
  inPlace: Signal<boolean>;
}

/** The file used last, offered first for the next model: parts of one character are looked at with the same motions. */
const recent = signal<string | null>(null);

export function createMotionSession(model: () => { archive: Archive; node: number }): MotionSession {
  const looking = signal(false);
  const file = signal<MotionFile | null>(null);
  const current = signal<MotionInfo | null>(null);
  const playing = signal(false);
  const time = signal(0);
  effect(() => {
    model();
    looking.set(false);
    file.set(null);
  });
  const found = resource(
    () => (looking() ? model() : null),
    async ({ archive, node }) => ({ node, files: await archive.motionFiles(node) }),
  );
  const opened = resource(
    () => {
      const now = file();
      return now && { ...model(), file: now };
    },
    async ({ archive, node, file }, { signal: aborted }) => {
      const open = archive.motions(node, file.node);
      aborted.addEventListener("abort", () => open.cancel());
      return { node, file, motions: await open.run() };
    },
  );
  const motions = computed(() => {
    const now = opened();
    return now && now.file === file() && now.node === model().node ? now.motions : null;
  });
  // A file plays from its first motion as soon as it is read.
  effect(() => {
    const now = motions();
    const first = now?.fits ? now.list[0] : undefined;
    current.set(first ?? null);
    time.set(0);
    playing.set(first !== undefined);
  });
  effect(() => {
    const motion = current();
    if (!motion || !playing()) return;
    let last = Date.now();
    let frame = requestAnimationFrame(function step() {
      const now = Date.now();
      time.set(motion.seconds > 0 ? (untracked(time) + (now - last) / 1000) % motion.seconds : 0);
      last = now;
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  });
  return {
    files: () => {
      const now = found();
      return now && now.node === model().node ? now.files : null;
    },
    find: () => looking.set(true),
    file,
    motions,
    failed: () => opened.error() !== undefined && !opened.loading(),
    current,
    playing,
    time,
    inPlace: signal(true),
  };
}

/** Opens the panel that picks a file, then one of its motions. */
export function MotionButton(props: { session: MotionSession }) {
  const open = signal(false);
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: next }) => {
        if (next) props.session.find();
        open.set(next);
      }}
      placement="left"
      align="end"
      offset={8}
      popupClass="h-[420px] w-[340px]"
      popupStyle={{ ...popupSurface({ filter: true }), ...popInStyles("left", NUDGE).style }}
      popupStartingStyle={popInStyles("left", NUDGE).starting}
      popupEndingStyle={popInStyles("left").ending}
      trigger={<Button variant="ghost" size="sm">{t("motion.title")}</Button>}
    >
      <If when={props.session.file()} else={<Files session={props.session} />}>
        <FileMotions session={props.session} />
      </If>
    </Popover>
  );
}

function matching<T extends { name: string }>(rows: T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? rows.filter(({ name }) => words.every((word) => name.toLowerCase().includes(word))) : rows;
}

function SearchField(props: { label: string; query: Signal<string> }) {
  return (
    <Input autoCorrect={false} class="h-7 flex-1 rounded-lg bg-field px-2 text-(length:--text-body) text-foreground" accessibilityLabel={props.label} placeholder={props.label}
      value={props.query()} onChange={({ value }) => props.query.set(value)} />
  );
}

function Note(props: { children: string }) {
  return (
    <View class="flex-1 items-center justify-center">
      <Text class="text-(length:--text-body) text-muted-foreground">{props.children}</Text>
    </View>
  );
}

function Files(props: { session: MotionSession }) {
  const query = signal("");
  const rows = computed(() => {
    const files = matching(props.session.files() ?? [], query());
    const last = files.find((file) => file.name === recent());
    return last ? [last, ...files.filter((file) => file !== last)] : files;
  });
  return (
    <View class="flex-1">
      <View class="flex-row p-2"><SearchField label={t("motion.searchFiles")} query={query} /></View>
      <If when={rows().length > 0} else={<Note>{props.session.files() ? t("motion.noFiles") : t("browser.loading")}</Note>}>
        <List class="flex-1" each={rows()} estimatedItemSize={ROW_HEIGHT} keyExtractor={(file) => String(file.node)}>
          {(file) => (
            <BaseButton
              accessibilityLabel={file().name}
              tooltip={hint(file().folder)}
              class="mx-1 flex-row items-center rounded-lg px-2 hover:bg-hover active:bg-pressed"
              style={{ height: ROW_HEIGHT }}
              onPress={() => {
                recent.set(file().name);
                props.session.file.set(file());
              }}
            >
              <Text class="flex-1 text-(length:--text-body) text-foreground line-clamp-1">{file().name}</Text>
            </BaseButton>
          )}
        </List>
      </If>
    </View>
  );
}

function FileMotions(props: { session: MotionSession }) {
  const s = () => props.session;
  const query = signal("");
  const list = computed(() => s().motions()?.list ?? []);
  const rows = computed(() => matching(list(), query()));
  const note = () => {
    if (s().failed()) return t("motion.failed");
    const motions = s().motions();
    if (!motions) return t("browser.loading");
    if (!list().length) return t("motion.empty");
    return motions.fits ? null : t("motion.otherBones");
  };
  return (
    <View class="flex-1">
      <View class="h-10 flex-row items-center gap-1 px-1">
        <Button size="sm" variant="ghost" icon={ChevronLeft} accessibilityLabel={t("motion.back")} tooltip={hint(t("motion.back"))} onPress={() => s().file.set(null)} />
        <Text class="flex-1 text-(length:--text-body) font-medium text-foreground line-clamp-1">{s().file()?.name ?? ""}</Text>
        <If when={list().length > 0}><Text class="px-2 text-(length:--text-small) text-subtle">{formatCount(list().length)}</Text></If>
      </View>
      <If when={note()} else={
        <>
          <View class="flex-row px-2 pb-2"><SearchField label={t("motion.search")} query={query} /></View>
          <If when={rows().length > 0} else={<Note>{t("motion.none")}</Note>}>
            <List class="flex-1" each={rows()} estimatedItemSize={ROW_HEIGHT} keyExtractor={(motion) => String(motion.index)}>
              {(motion) => (
                <BaseButton
                  accessibilityLabel={motion().name}
                  class={`mx-1 flex-row items-center gap-2 rounded-lg px-2 ${s().current()?.index === motion().index ? "bg-selected" : "hover:bg-hover active:bg-pressed"}`}
                  style={{ height: ROW_HEIGHT }}
                  onPress={() => {
                    s().time.set(0);
                    s().current.set(motion());
                    s().playing.set(true);
                  }}
                >
                  <Text class="flex-1 text-(length:--text-body) text-foreground line-clamp-1">{motion().name}</Text>
                  <Text class="text-(length:--text-small) text-subtle">{t("motion.seconds", { count: motion().seconds.toFixed(1) })}</Text>
                </BaseButton>
              )}
            </List>
          </If>
        </>
      }>
        {(text) => <Note>{text()}</Note>}
      </If>
    </View>
  );
}

/** What plays and where it is, over the model's own bar; nothing until a motion is picked. */
export function MotionBar(props: { session: MotionSession }) {
  const s = () => props.session;
  const exportAs = (format: ExportFormat, index: number | null) => {
    const motions = s().motions();
    if (motions) void writeOutput(async (dest) => motions.export(index, dest, format));
  };
  return (
    <If when={s().current()}>
      {(motion) => (
        <View class="flex-row items-center gap-1 pt-2">
          <Button variant="ghost" size="sm" icon={s().playing() ? Pause : Play} accessibilityLabel={s().playing() ? t("motion.pause") : t("motion.play")}
            tooltip={hint(s().playing() ? t("motion.pause") : t("motion.play"))}
            onPress={() => s().playing.set(!s().playing())} />
          <View class="flex-1 gap-0.5 px-1">
            <View class="flex-row items-center gap-2">
              <Text class="flex-1 text-(length:--text-small) text-foreground line-clamp-1">{motion().name}</Text>
              <Text class="font-mono text-(length:--text-small) text-subtle">{`${s().time().toFixed(1)} / ${motion().seconds.toFixed(1)}`}</Text>
            </View>
            <Slider
              accessibilityLabel={t("motion.position")}
              min={0}
              max={Math.max(motion().seconds, 0.01)}
              step={0.01}
              value={s().time()}
              onChange={({ value }) => {
                s().playing.set(false);
                s().time.set(value as number);
              }}
              trackClass="h-3 justify-center cursor-pointer"
              indicatorClass="h-1 rounded-full bg-field"
              rangeClass="rounded-full bg-primary"
              thumbClass="h-2.5 w-2.5 rounded-full bg-primary focus-visible:outline-3 focus-visible:outline-ring/50"
            />
          </View>
          <Menu>
            <MenuTrigger>
              <Button variant="ghost" size="sm" icon={Download} disabled={isExporting()} accessibilityLabel={t("motion.export")} tooltip={hint(t("motion.export"))} />
            </MenuTrigger>
            <MenuContent align="end" minWidth={220}>
              <MenuItem onSelect={() => exportAs("glb", motion().index)}>{t("motion.oneGlb")}</MenuItem>
              <MenuItem onSelect={() => exportAs("fbx", motion().index)}>{t("motion.oneFbx")}</MenuItem>
              <MenuSeparator />
              <MenuItem onSelect={() => exportAs("glb", null)}>{t("motion.allGlb")}</MenuItem>
              <MenuItem onSelect={() => exportAs("fbx", null)}>{t("motion.allFbx")}</MenuItem>
            </MenuContent>
          </Menu>
          <Button variant="ghost" size="sm" icon={X} accessibilityLabel={t("motion.close")} tooltip={hint(t("motion.close"))} onPress={() => s().file.set(null)} />
        </View>
      )}
    </If>
  );
}
