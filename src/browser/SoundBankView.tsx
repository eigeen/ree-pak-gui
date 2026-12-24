// A sound bank's media, one row each: a press plays it, decoded to WAV by vgmstream, which is downloaded the first time
// it is needed. The bank's media export as WAV or as the WEM they are stored as.
import { AudioPlayer, computed, cleanup, effect, List, resource, signal, Text, token, View, type ReadonlyListSource } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import { t } from "nsh/i18n";
import { type Archive, type AudioClip, type AudioEntry, type AudioFormat, type AudioPreview, type SoundBank } from "ree-native";

import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Progress } from "@/components/ui/progress";
import { Icon } from "@/lib/ui/icons";
import { decoder, decoderError, job, manageDecoder, percent } from "../decoder";
import { isExporting, writeOutput } from "../store";
import { CheckBox } from "../ui/CheckBox";
import { Pause, Play } from "../ui/glyphs";
import { formatCount, formatSize } from "./format";
import { hint } from "../ui/hint";

const ROW_HEIGHT = 28;
/** Entries read from Rust in one call. */
const BLOCK = 128;

export function SoundBankView(props: { archive: Archive; node: number }) {
  const opened = resource(
    () => ({ archive: props.archive, node: props.node }),
    async ({ archive, node }, { signal: aborted }) => {
      const open = archive.soundBank(node);
      aborted.addEventListener("abort", () => open.cancel());
      return { node, bank: await open.run() };
    },
  );
  const bank = (): SoundBank | null => {
    const now = opened();
    return now && now.node === props.node ? now.bank : null;
  };
  const failed = () => opened.error() !== undefined && !opened.loading();
  return (
    <If
      when={failed() ? null : bank()}
      else={
        <View class="flex-1 items-center justify-center pb-4">
          <Text class="text-(length:--text-body) text-muted-foreground">{failed() ? t("preview.soundFailed") : t("browser.loading")}</Text>
        </View>
      }
    >
      {(b) => <Bank bank={b()} />}
    </If>
  );
}

type Playing = { index: number; state: "decoding" | "playing" | "paused" | "ended"; time: number; duration: number };

function Bank(props: { bank: SoundBank }) {
  const playing = signal<Playing | null>(null);
  const error = signal<string | null>(null);
  /** The entry to play once the decoder is installed. */
  let waiting: number | null = null;
  let current: { preview: AudioPreview; clip: AudioClip | null; player: AudioPlayer | null } | null = null;

  const stop = () => {
    const now = current;
    current = null;
    if (!now) return;
    now.preview.cancel();
    now.player?.dispose();
    now.clip?.dispose();
  };
  cleanup(stop);

  const toggle = () => {
    const player = current?.player;
    const now = playing();
    if (!player || !now) return;
    if (now.state === "playing") {
      player.pause();
      playing.set({ ...now, state: "paused" });
    } else {
      if (now.state === "ended") player.seek(0);
      void player.play();
      playing.set({ ...now, state: "playing" });
    }
  };

  const play = async (index: number) => {
    const now = playing();
    if (now?.index === index && current?.player) return toggle();
    stop();
    error.set(null);
    if (decoder() === "missing") {
      waiting = index;
      playing.set(null);
      return;
    }
    const preview = props.bank.preview(index);
    const mine = { preview, clip: null as AudioClip | null, player: null as AudioPlayer | null };
    current = mine;
    playing.set({ index, state: "decoding", time: 0, duration: NaN });
    try {
      const clip = await preview.run();
      if (current !== mine || clip == null) {
        clip?.dispose();
        return;
      }
      mine.clip = clip;
      const player = new AudioPlayer(clip.url);
      mine.player = player;
      const update = (patch: Partial<Playing>) => current === mine && playing.set({ ...playing()!, ...patch });
      player.on("load", ({ duration }) => update({ duration }));
      player.on("progress", ({ currentTime, duration }) => update({ time: currentTime, duration }));
      player.on("end", () => update({ state: "ended" }));
      player.on("error", ({ message }) => {
        if (current !== mine) return;
        error.set(message);
        playing.set(null);
      });
      await player.play();
      update({ state: "playing" });
    } catch (reason) {
      if (current !== mine) return;
      console.error("sound: not played", reason);
      error.set(reason instanceof Error ? reason.message : String(reason));
      playing.set(null);
    }
  };

  effect(() => {
    if (decoder() !== "installed" || waiting == null) return;
    const next = waiting;
    waiting = null;
    void play(next);
  });
  const width = signal(300);
  const query = signal("");
  const selected = signal(new Set<number>());
  effect(() => {
    void props.bank;
    query.set("");
    error.set(null);
    selected.set(new Set<number>());
    stop();
    playing.set(null);
    waiting = null;
  });
  const toggleEntry = (index: number) => {
    const next = new Set(selected());
    if (!next.delete(index)) next.add(index);
    selected.set(next);
  };
  const visible = computed(() => props.bank.matching(query().trim()));
  const filtering = () => query().trim() !== "";
  const checked = () => visible().length > 0 && visible().every((i) => selected().has(i));
  const toggleAll = () => {
    const next = new Set(selected());
    const remove = checked();
    for (const i of visible()) {
      if (remove) next.delete(i);
      else next.add(i);
    }
    selected.set(next);
  };
  const exportMedia = (format: AudioFormat) => {
    const source = props.bank;
    const indices = selected().size ? [...selected()] : visible();
    void writeOutput((dest) => source.export(indices, dest, format));
  };

  return (
    <View class="flex-1" onLayout={({ bounds }) => width.set(bounds.size.width)}>
      <View class="h-8 flex-row items-center gap-1 px-2">
        <CheckBox label={t("sound.selectAll")} checked={checked()} partial={!checked() && visible().some((i) => selected().has(i))}
          onPress={toggleAll} />
        <Text class="text-(length:--text-small) text-subtle line-clamp-1">{filtering()
          ? `${formatCount(visible().length)} / ${formatCount(props.bank.count)}`
          : selected().size
          ? t("sound.selected", { count: formatCount(selected().size) })
          : t("sound.count", { count: formatCount(props.bank.count) })}</Text>
        <View class="flex-1 items-end">
          <Input autoCorrect={false} class="h-6 w-full max-w-40 rounded bg-field px-2 text-(length:--text-small) text-foreground" accessibilityLabel={t("sound.search")}
          placeholder={t("sound.search")} value={query()} onChange={({ value }) => query.set(value)} />
        </View>
        <Menu>
          <MenuTrigger>
            <Button size="sm" variant="ghost" accessibilityLabel={t("sound.menu")} disabled={isExporting() || (!selected().size && !visible().length)}>
              {t("sound.export")}
            </Button>
          </MenuTrigger>
          <MenuContent align="end" minWidth={176}>
            <MenuItem disabled={decoder() === "missing"} onSelect={() => exportMedia("wav")}>{selected().size ? t("sound.selectedWav") : filtering() ? t("sound.visibleWav") : t("sound.exportWav")}</MenuItem>
            <MenuItem onSelect={() => exportMedia("wem")}>{selected().size ? t("sound.selectedWem") : filtering() ? t("sound.visibleWem") : t("sound.exportWem")}</MenuItem>
          </MenuContent>
        </Menu>
      </View>
      <If when={!visible().length}><Text class="px-3 py-2 text-(length:--text-small) text-subtle">{t("sound.empty")}</Text></If>
      <List
        class="flex-1"
        each={entries(props.bank, visible())}
        estimatedItemSize={ROW_HEIGHT}
        keyExtractor={(entry) => String(entry.index)}
      >
        {(entry) => {
          const active = () => playing()?.index === entry().index;
          const sounding = () => active() && playing()?.state === "playing";
          return (
            <View class="mx-1 flex-row items-center" style={{ height: ROW_HEIGHT }}>
              <CheckBox label={t("sound.select", { index: entry().index })} checked={selected().has(entry().index)} onPress={() => toggleEntry(entry().index)} />
              <BaseButton
                accessibilityLabel={t("sound.play", { index: entry().index })}
                onPress={() => void play(entry().index)}
                class={`flex-1 flex-row items-center gap-0.5 rounded px-0.5 ${active() ? "bg-selected" : "hover:bg-hover"}`}
                style={{ height: ROW_HEIGHT }}
              >
                <If when={width() >= 280}><Icon icon={sounding() ? Pause : Play} size={12} tint={token(active() ? "primary" : "muted-foreground") as string} /></If>
                <Text class="w-8 text-(length:--text-small) text-subtle">{entry().index}</Text>
                <Text class="flex-1 font-mono text-(length:--text-small) text-foreground line-clamp-1">{entry().id}</Text>
                <If when={entry().languageId}>
                  {(language) => <Text class="text-(length:--text-small) text-subtle">{width() < 290 ? language() : t("sound.language", { id: language() })}</Text>}
                </If>
                <Text class="w-12 text-end text-(length:--text-small) text-subtle">{entry().duration == null ? "" : clock(entry().duration!)}</Text>
                <Text class="w-12 text-end text-(length:--text-small) text-subtle line-clamp-1">{formatSize(entry().size)}</Text>
              </BaseButton>
            </View>
          );
        }}
      </List>
      <PlayerBar
        playing={playing()}
        error={error()}
        decoder={decoder()}
        onToggle={toggle}
      />
    </View>
  );
}

function entries(bank: SoundBank, indices: number[]): ReadonlyListSource<AudioEntry> {
  const cache = new Map<number, AudioEntry>();
  return {
    length: indices.length,
    at(index) {
      let row = cache.get(index);
      if (!row) {
        const start = index - (index % BLOCK);
        bank.page(indices.slice(start, start + BLOCK)).forEach((r, k) => cache.set(start + k, r));
        row = cache.get(index)!;
      }
      return row;
    },
  };
}

/** What plays and where it is; in its place, getting the decoder when there is none, or why it could not play. */
function PlayerBar(props: {
  playing: Playing | null;
  error: string | null;
  decoder: "missing" | "installed";
  onToggle: () => void;
}) {
  return (
    <View class="min-h-10 flex-row items-center gap-3 border-t border-border px-4 py-1.5">
      <If when={props.decoder === "missing"} else={<Transport playing={props.playing} error={props.error} onToggle={props.onToggle} />}>
        <DecoderInstall />
      </If>
    </View>
  );
}

function Transport(props: { playing: Playing | null; error: string | null; onToggle: () => void }) {
  const percent = () => {
    const p = props.playing;
    return p && Number.isFinite(p.duration) && p.duration > 0 ? (p.time / p.duration) * 100 : 0;
  };
  return (
    <If when={props.playing} else={<Text class={`text-(length:--text-body) ${props.error ? "text-destructive line-clamp-2" : "text-muted-foreground"}`}>{props.error ?? t("sound.hint")}</Text>}>
      {(p) => (
        <>
          <BaseButton
            accessibilityLabel={p().state === "playing" ? t("sound.pause") : t("sound.resume")}
            tooltip={hint(p().state === "playing" ? t("sound.pause") : t("sound.resume"))}
            disabled={p().state === "decoding"}
            onPress={props.onToggle}
            class="h-7 w-7 items-center justify-center rounded hover:bg-hover active:bg-pressed"
          >
            <Icon icon={p().state === "playing" ? Pause : Play} size={14} tint={token("foreground") as string} />
          </BaseButton>
          <Text class="text-(length:--text-small) text-foreground">{`#${p().index}`}</Text>
          <Progress class="flex-1" value={percent()} indeterminate={p().state === "decoding"} accessibilityLabel={t("sound.progress")} />
          <Text class="w-[88px] text-end font-mono text-(length:--text-small) text-subtle">{`${clock(p().time)} / ${clock(p().duration)}`}</Text>
        </>
      )}
    </If>
  );
}

/** Downloads vgmstream, which plays and exports WAV: once, asked for here where it is needed. */
function DecoderInstall() {
  const error = decoderError;
  return (
    <If
      when={job()}
      else={
        <>
          <Text class={`flex-1 text-(length:--text-body) ${error() ? "text-destructive line-clamp-2" : "text-muted-foreground"}`}>{error() ?? t("sound.decoderNeeded")}</Text>
          <Button size="sm" variant="outline" onPress={() => void manageDecoder("download")}>
            {error() ? t("sound.retry") : t("sound.getDecoder")}
          </Button>
          <If when={error()}>
            <Button size="sm" variant="outline" onPress={() => void manageDecoder("file")}>{t("sound.fromFile")}</Button>
          </If>
        </>
      }
    >
      {(running) => (
        <>
          <Text class="text-(length:--text-body) text-muted-foreground">{t("sound.downloading")}</Text>
          <Progress class="flex-1" value={percent()} indeterminate={percent() === 0} accessibilityLabel={t("sound.downloading")} />
          <Button size="sm" variant="ghost" onPress={() => running().cancel()}>{t("export.cancel")}</Button>
        </>
      )}
    </If>
  );
}

/** `1:05`, from seconds; `--:--` while unknown. */
function clock(seconds: number): string {
  if (!Number.isFinite(seconds)) return "--:--";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
