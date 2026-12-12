// A sound bank's media, one row each: a press plays it, decoded to WAV by vgmstream, which is downloaded the first time
// it is needed. The bank's media export as WAV or as the WEM they are stored as.
import { AudioPlayer, cleanup, effect, List, resource, signal, Text, token, View, type ReadonlyListSource } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { Vgmstream, type Archive, type AudioClip, type AudioEntry, type AudioFormat, type AudioPreview, type SoundBank, type VgmstreamInstall } from "ree-native";

import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Progress } from "@/components/ui/progress";
import { Icon } from "@/lib/ui/icons";
import { isExporting, writeOutput } from "../store";
import { CheckBox } from "../ui/CheckBox";
import { Pause, Play } from "../ui/glyphs";
import { formatCount, formatSize } from "./format";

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
          <Text class="text-[13px] text-muted-foreground">{failed() ? t("preview.soundFailed") : t("browser.loading")}</Text>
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
  const decoder = signal(Vgmstream.status());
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

  const selected = signal(new Set<number>());
  effect(() => {
    void props.bank;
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
  const all = () => Array.from({ length: props.bank.count }, (_, i) => i);
  const checked = () => selected().size > 0 && selected().size === props.bank.count;
  const exportMedia = (format: AudioFormat) => {
    const source = props.bank;
    const indices = selected().size ? [...selected()] : all();
    void writeOutput((dest) => source.export(indices, dest, format));
  };

  return (
    <View class="flex-1">
      <View class="h-8 flex-row items-center gap-1 px-2">
        <CheckBox label={t("sound.selectAll")} checked={checked()} partial={!checked() && selected().size > 0}
          onPress={() => selected.set(new Set(checked() ? [] : all()))} />
        <Text class="flex-1 text-xs text-muted-foreground">{selected().size
          ? t("sound.selected", { count: formatCount(selected().size) })
          : t("sound.count", { count: formatCount(props.bank.count) })}</Text>
        <Menu>
          <MenuTrigger>
            <Button size="sm" variant="ghost" accessibilityLabel={t("sound.menu")} disabled={isExporting() || props.bank.count === 0}>
              {t("sound.export")}
            </Button>
          </MenuTrigger>
          <MenuContent align="end" minWidth={176}>
            <MenuItem disabled={decoder() === "missing"} onSelect={() => exportMedia("wav")}>{selected().size ? t("sound.selectedWav") : t("sound.exportWav")}</MenuItem>
            <MenuItem onSelect={() => exportMedia("wem")}>{selected().size ? t("sound.selectedWem") : t("sound.exportWem")}</MenuItem>
          </MenuContent>
        </Menu>
      </View>
      <List
        class="flex-1"
        each={entries(props.bank)}
        estimatedItemSize={ROW_HEIGHT}
        keyExtractor={(_, index) => String(index)}
      >
        {(entry) => {
          const active = () => playing()?.index === entry().index;
          const sounding = () => active() && playing()?.state === "playing";
          return (
            <View class="mx-2 flex-row items-center gap-1" style={{ height: ROW_HEIGHT }}>
              <CheckBox label={t("sound.select", { index: entry().index })} checked={selected().has(entry().index)} onPress={() => toggleEntry(entry().index)} />
              <BaseButton
                accessibilityLabel={t("sound.play", { index: entry().index })}
                onPress={() => void play(entry().index)}
                class={`flex-1 flex-row items-center gap-2 rounded-md px-1 ${active() ? "bg-hover" : "hover:bg-hover"}`}
                style={{ height: ROW_HEIGHT }}
              >
                <Icon icon={sounding() ? Pause : Play} size={12} tint={token(active() ? "primary" : "muted-foreground") as string} />
                <Text class="w-10 text-xs text-muted-foreground">{entry().index}</Text>
                <Text class="flex-1 font-mono text-xs text-foreground">{entry().id}</Text>
                <If when={entry().languageId}>
                  {(language) => <Text class="text-xs text-muted-foreground">{t("sound.language", { id: language() })}</Text>}
                </If>
                <Text class="w-16 text-end text-xs text-muted-foreground">{formatSize(entry().size)}</Text>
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
        onInstalled={() => {
          decoder.set("installed");
          const next = waiting;
          waiting = null;
          if (next != null) void play(next);
        }}
      />
    </View>
  );
}

function entries(bank: SoundBank): ReadonlyListSource<AudioEntry> {
  const cache = new Map<number, AudioEntry>();
  return {
    length: bank.count,
    at(index) {
      let row = cache.get(index);
      if (!row) {
        const start = index - (index % BLOCK);
        bank.entries(start, start + BLOCK).forEach((r, k) => cache.set(start + k, r));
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
  onInstalled: () => void;
}) {
  return (
    <View class="min-h-10 flex-row items-center gap-3 border-t border-border px-4 py-1.5">
      <If when={props.decoder === "missing"} else={<Transport playing={props.playing} error={props.error} onToggle={props.onToggle} />}>
        <DecoderInstall onInstalled={props.onInstalled} />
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
    <If when={props.playing} else={<Text class={`text-[13px] ${props.error ? "text-destructive line-clamp-2" : "text-muted-foreground"}`}>{props.error ?? t("sound.hint")}</Text>}>
      {(p) => (
        <>
          <BaseButton
            accessibilityLabel={p().state === "playing" ? t("sound.pause") : t("sound.resume")}
            disabled={p().state === "decoding"}
            onPress={props.onToggle}
            class="h-7 w-7 items-center justify-center rounded-md hover:bg-hover active:bg-pressed"
          >
            <Icon icon={p().state === "playing" ? Pause : Play} size={14} tint={token("foreground") as string} />
          </BaseButton>
          <Text class="text-xs text-foreground">{`#${p().index}`}</Text>
          <Progress class="flex-1" value={percent()} indeterminate={p().state === "decoding"} accessibilityLabel={t("sound.progress")} />
          <Text class="w-[88px] text-end font-mono text-xs text-muted-foreground">{`${clock(p().time)} / ${clock(p().duration)}`}</Text>
        </>
      )}
    </If>
  );
}

/** Downloads vgmstream, which plays and exports WAV: once, asked for here where it is needed. */
function DecoderInstall(props: { onInstalled: () => void }) {
  const job = signal<VgmstreamInstall | null>(null);
  const percent = signal(0);
  const error = signal<string | null>(null);
  const install = async () => {
    const next = Vgmstream.install();
    job.set(next);
    error.set(null);
    percent.set(0);
    try {
      const done = await next.run((status) => percent.set(status.bytesTotal > 0 ? (status.bytesDone / status.bytesTotal) * 100 : 0));
      if (done) props.onInstalled();
    } catch (reason) {
      console.error("sound: decoder not installed", reason);
      error.set(reason instanceof Error ? reason.message : String(reason));
    } finally {
      job.set(null);
    }
  };
  cleanup(() => job()?.cancel());
  return (
    <If
      when={job()}
      else={
        <>
          <Text class={`flex-1 text-[13px] ${error() ? "text-destructive line-clamp-2" : "text-muted-foreground"}`}>{error() ?? t("sound.decoderNeeded")}</Text>
          <Button size="sm" variant="outline" onPress={() => void install()}>
            {error() ? t("sound.retry") : t("sound.getDecoder")}
          </Button>
        </>
      }
    >
      {(running) => (
        <>
          <Text class="text-[13px] text-muted-foreground">{t("sound.downloading")}</Text>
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
