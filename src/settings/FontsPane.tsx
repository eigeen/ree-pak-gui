// The fonts of the app's places: for each the families in the order they are tried, and a list of those installed to add
// from. Each name is drawn in its own font, and a line shows what the list makes.
import { List, locale, resource, signal, Text, View, type InputRef } from "nsh";
import { Button as BaseButton, Input, Popover } from "nsh/base";
import { t } from "nsh/i18n";
import { Fonts, type FontFamily } from "ree-native";

import { Button } from "@/components/ui/button";
import { ChevronDown, ChevronUp, Minus, Plus, X } from "@/lib/ui/icons";
import { popInStyles, popupSurface } from "@/lib/ui/popup";
import { Segmented } from "../ui/segmented";
import { ToolbarButton } from "../ui/toolbar";
import { fontOf, inFamily, SIZE_RANGE, type FontPlace } from "./fonts";
import { Group, Row } from "./parts";
import { settings, updateSettings } from "./store";

const PLACES: FontPlace[] = ["ui", "table", "code"];
const ROW_HEIGHT = 32;
const NUDGE = 4;

type Installed = { all: FontFamily[]; of: Map<string, FontFamily> };

export function FontsPane() {
  const installed = resource(() => locale(), async (now): Promise<Installed> => {
    const all = await Fonts.installed(now.startsWith("zh") ? "zh-cn" : "en-us");
    return { all, of: new Map(all.map((one) => [one.family, one])) };
  });
  return (
    <>
      <Each of={PLACES}>{(place) => <Place place={place()} installed={installed() ?? null} />}</Each>
      <Text class="px-3 text-(length:--text-small) text-subtle">{t(installed.error() === undefined ? "fonts.order" : "fonts.failed")}</Text>
    </>
  );
}

function Place(props: { place: FontPlace; installed: Installed | null }) {
  const chosen = () => settings().fonts[props.place];
  const choose = (families: string[]) => updateSettings({ fonts: { ...settings().fonts, [props.place]: families } });
  const move = (at: number, by: 1 | -1) => {
    const next = [...chosen()];
    [next[at], next[at + by]] = [next[at + by], next[at]];
    choose(next);
  };
  return (
    <Group title={t(`fonts.${props.place}`)}>
      <Each of={chosen()}>
        {(family, at) => {
          const known = () => props.installed?.of.get(family());
          return (
            <View class="h-9 flex-row items-center gap-1 border-b border-border">
              <Text class="flex-1 text-(length:--text-body) text-foreground line-clamp-1" style={known()?.isSymbol ? {} : { fontFamily: inFamily(family()) }}>{known()?.name ?? family()}</Text>
              <If when={props.installed && !known()}><Text class="px-1 text-(length:--text-small) text-warning">{t("fonts.missing")}</Text></If>
              <ToolbarButton size="sm" icon={ChevronUp} label={t("fonts.up")} disabled={at() === 0} onPress={() => move(at(), -1)} />
              <ToolbarButton size="sm" icon={ChevronDown} label={t("fonts.down")} disabled={at() === chosen().length - 1} onPress={() => move(at(), 1)} />
              <ToolbarButton size="sm" icon={X} label={t("fonts.remove")} onPress={() => choose(chosen().filter((one) => one !== family()))} />
            </View>
          );
        }}
      </Each>
      <View class="h-9 justify-center border-b border-border">
        <Text class="text-(length:--text-body) text-subtle">{t(props.place === "table" ? "fonts.sameAsUi" : "fonts.default")}</Text>
      </View>
      <Row label={t("fonts.size")}><Size place={props.place} /></Row>
      <View class="min-h-11 flex-row items-center gap-3">
        <Text class="flex-1 text-foreground line-clamp-1" style={{ fontFamily: fontOf(props.place, settings().fonts), fontSize: settings().fontSizes[props.place] }}>{t("fonts.sample")}</Text>
        <AddFont
          code={props.place === "code"}
          families={(props.installed?.all ?? []).filter(({ family }) => !chosen().includes(family))}
          onAdd={(family) => choose([...chosen(), family])}
        />
      </View>
    </Group>
  );
}

function Size(props: { place: FontPlace }) {
  const size = () => settings().fontSizes[props.place];
  const step = (by: 1 | -1) => updateSettings({ fontSizes: { ...settings().fontSizes, [props.place]: size() + by } });
  return (
    <View class="flex-row items-center gap-1">
      <ToolbarButton size="sm" icon={Minus} label={t("fonts.smaller")} disabled={size() <= SIZE_RANGE[props.place][0]} onPress={() => step(-1)} />
      <Text class="w-6 text-center text-(length:--text-body) text-foreground">{String(size())}</Text>
      <ToolbarButton size="sm" icon={Plus} label={t("fonts.larger")} disabled={size() >= SIZE_RANGE[props.place][1]} onPress={() => step(1)} />
    </View>
  );
}

type Kind = "all" | "monospace" | "chinese";

function AddFont(props: { code: boolean; families: FontFamily[]; onAdd: (family: string) => void }) {
  const open = signal(false);
  let input: InputRef | null = null;
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: next }) => open.set(next)}
      onOpen={() => input?.focus()}
      placement="bottom"
      align="end"
      offset={6}
      popupClass="h-[340px] w-[320px] gap-1.5 p-2"
      popupStyle={{ ...popupSurface({ filter: true }), ...popInStyles("bottom", NUDGE).style }}
      popupStartingStyle={popInStyles("bottom", NUDGE).starting}
      popupEndingStyle={popInStyles("bottom").ending}
      trigger={<Button size="sm" variant="outline" disabled={!props.families.length}>{t("fonts.add")}</Button>}
    >
      <Families {...props} input={(ref) => { input = ref; }} onAdd={(family) => { open.set(false); props.onAdd(family); }} />
    </Popover>
  );
}

function Families(props: { code: boolean; families: FontFamily[]; input: (ref: InputRef | null) => void; onAdd: (family: string) => void }) {
  const query = signal("");
  const kind = signal<Kind>(props.code ? "monospace" : "all");
  const rows = () => {
    const words = query().trim().toLowerCase();
    return props.families.filter((one) =>
      (kind() === "all" || (kind() === "monospace" ? one.isMonospace : one.hasChinese)) && `${one.name}\n${one.family}`.toLowerCase().includes(words));
  };
  return (
    <>
      <Input
        autoCorrect={false}
        ref={props.input}
        class="h-7 rounded-lg bg-field px-2 text-(length:--text-body) text-foreground"
        accessibilityLabel={t("fonts.search")}
        placeholder={t("fonts.search")}
        value={query()}
        onChange={({ value }) => query.set(value)}
        onSubmit={() => { const first = rows()[0]; if (first) props.onAdd(first.family); }}
      />
      <Segmented<Kind>
        label={t("fonts.kind")}
        value={kind()}
        options={(["all", "monospace", "chinese"] as const).map((value) => ({ value, label: t(`fonts.${value}`) }))}
        onChange={(next) => kind.set(next)}
      />
      <If when={rows().length} else={<Text class="px-2 py-1 text-(length:--text-small) text-muted-foreground">{t("fonts.none")}</Text>}>
        <List class="flex-1" each={rows()} estimatedItemSize={ROW_HEIGHT} keyExtractor={(one) => one.family}>
          {(one) => (
            <BaseButton accessibilityLabel={one().name} class="flex-row items-center rounded-lg px-2 hover:bg-hover active:bg-pressed" style={{ height: ROW_HEIGHT }} onPress={() => props.onAdd(one().family)}>
              <Text class="flex-1 text-(length:--text-item) text-foreground line-clamp-1" style={one().isSymbol ? {} : { fontFamily: inFamily(one().family) }}>{one().name}</Text>
            </BaseButton>
          )}
        </List>
      </If>
    </>
  );
}
