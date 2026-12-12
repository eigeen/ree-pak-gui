// Find as you type in the file list, as Directory Opus does: typing in the list opens a field at its foot, the rows
// whose names hold the text are marked, the scrollbar shows where they are, and the selection steps through them.
import { effect, keymap, signal, Text, token, untracked, View, type InputRef, type JSX } from "nsh";
import { Button as BaseButton, Input } from "nsh/base";
import { t } from "nsh/i18n";
import type { Listing } from "ree-native";

import { Icon, Search, X } from "@/lib/ui/icons";
import { fieldText, fieldTextClass } from "@/lib/ui/field-look";
import { popupSurface } from "@/lib/ui/popup";
import { formatCount } from "./format";

/** The rows found, at most this many: past it the count goes on, the marks and steps stop. */
const LIMIT = 5000;

export type Found = { text: string; rows: number[]; total: number; at: number };

/** Find in `listing()`: `open` starts with the key typed, `step` moves to the next or previous match (wrapping), and
 * each match found is selected through `select`. The rows are found again when the listing changes. */
export function createFind(listing: () => Listing | null, cursor: () => number | null, select: (row: number) => void) {
  const found = signal<Found | null>(null);
  const locate = (text: string, step: 0 | 1 | -1) => {
    const current = listing();
    if (!current || text === "") {
      found.set({ text, rows: [], total: 0, at: -1 });
      return;
    }
    const { rows, total } = current.find(text, LIMIT);
    const before = found();
    let at = -1;
    if (rows.length > 0) {
      if (step === 0) {
        // The first match from where the keyboard is; past the last one, the first.
        const from = cursor() ?? 0;
        at = rows.findIndex((row) => row >= from);
        if (at < 0) at = 0;
      } else {
        const now = before && before.at >= 0 ? before.at : step > 0 ? -1 : 0;
        at = (now + step + rows.length) % rows.length;
      }
      select(rows[at]);
    }
    found.set({ text, rows, total, at });
  };
  // A folder opened or closed, or a new filter: the same text, found again.
  effect(() => {
    listing();
    untracked(() => {
      const now = found();
      if (now?.text) locate(now.text, 0);
    });
  });
  return {
    found,
    open: (text: string) => locate(text, 0),
    change: (text: string) => locate(text, 0),
    step: (direction: 1 | -1) => {
      const now = found();
      if (now) locate(now.text, direction);
    },
    close: () => found.set(null),
  };
}

export function FindBar(props: {
  found: Found;
  onChange: (text: string) => void;
  onStep: (direction: 1 | -1) => void;
  onClose: () => void;
}) {
  let input: InputRef | undefined;
  effect(() => {
    input?.focus();
  });
  effect(() =>
    keymap.bind({
      down: () => props.onStep(1),
      up: () => props.onStep(-1),
      "shift+enter": () => props.onStep(-1),
      escape: props.onClose,
    }),
  );
  const count = () => {
    const f = props.found;
    if (f.text === "") return "";
    if (f.total === 0) return t("find.none");
    return `${formatCount(f.at + 1)} / ${formatCount(f.total)}`;
  };
  return (
    <View
      class="absolute bottom-3 start-3 h-8 w-72 flex-row items-center gap-1.5"
      style={[popupSurface({ filter: true }), { borderRadius: 16, padding: 0, paddingStart: 12, paddingEnd: 4 }]}
    >
      <Icon icon={Search} size={14} tint={token("muted-foreground") as string} />
      <Input
        ref={(ref) => {
          input = ref;
        }}
        class={`h-8 flex-1 ${fieldTextClass()}`}
        style={fieldText()}
        accessibilityLabel={t("find.label")}
        value={props.found.text}
        onChange={({ value }) => props.onChange(value)}
        onSubmit={() => props.onStep(1)}
        onBlur={props.onClose}
      />
      <Text class={`text-xs ${props.found.total === 0 && props.found.text ? "text-destructive" : "text-muted-foreground"}`}>{count()}</Text>
      <BaseButton
        accessibilityLabel={t("find.close")}
        onPress={props.onClose}
        class="h-6 w-6 items-center justify-center rounded-full hover:bg-hover active:bg-pressed"
      >
        <Icon icon={X} size={12} tint={token("muted-foreground") as string} />
      </BaseButton>
    </View>
  );
}

/** Where the matches are along the list, beside its scrollbar: one tick a pixel, however many rows share it. */
export function FindMarks(props: { rows: number[]; length: number; rowHeight: number; top: number; height: number }) {
  const ticks = () => {
    const room = props.height;
    if (room <= 0 || props.length === 0) return [];
    // A list shorter than the view has no scrollbar: each tick sits beside its row.
    const scale = room / Math.max(room, props.length * props.rowHeight);
    const seen = new Set<number>();
    for (const row of props.rows) seen.add(Math.min(room - 2, Math.floor((row + 0.5) * props.rowHeight * scale)));
    return [...seen];
  };
  return (
    <View class="absolute end-0 w-1.5" style={{ top: props.top, height: props.height, pointerEvents: "none" }}>
      <Each of={ticks()}>{(y) => <View class="absolute inset-x-0 h-0.5 rounded-full bg-warning" style={{ top: y() }} />}</Each>
    </View>
  );
}

/** `name` with the parts that hold `mark` (any case) on the marker colour. */
export function Marked(props: { name: string; mark: string | null; class: string }): JSX.Element {
  const parts = () => {
    const mark = props.mark?.toLowerCase();
    if (!mark) return [{ text: props.name, hit: false }];
    const lower = props.name.toLowerCase();
    const out: { text: string; hit: boolean }[] = [];
    let from = 0;
    for (let at = lower.indexOf(mark); at >= 0; at = lower.indexOf(mark, at + mark.length)) {
      if (at > from) out.push({ text: props.name.slice(from, at), hit: false });
      out.push({ text: props.name.slice(at, at + mark.length), hit: true });
      from = at + mark.length;
    }
    if (from < props.name.length) out.push({ text: props.name.slice(from), hit: false });
    return out;
  };
  return (
    <Text class={props.class}>
      <Each of={parts()}>{(part) => (part().hit ? <Text class="rounded-sm bg-warning/40">{part().text}</Text> : part().text)}</Each>
    </Text>
  );
}
