// The listing's filters: menus of the kinds and paks in the place on screen, with how many files each has. Checked
// entries narrow the listing; none checked shows everything.
import { Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";

import { Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuSeparator, MenuShortcut, MenuTrigger } from "@/components/ui/menu";
import { ChevronDown, Icon } from "@/lib/ui/icons";
import { colors } from "@/lib/ui/theme";
import { currentArchive, currentFilter, currentListing, currentPlace, setFilter } from "../store";
import { formatCount } from "./format";

type Entry<T> = { value: T; label: string; count: number };

function FilterMenu<T>(props: {
  title: string;
  entries: Entry<T>[];
  chosen: T[];
  onChange: (chosen: T[]) => void;
}) {
  const summary = () => {
    const labels = props.entries.filter((e) => props.chosen.includes(e.value)).map((e) => e.label);
    if (labels.length === 0) return props.title;
    return labels.length <= 2 ? labels.join(", ") : t("filter.many", { first: labels[0], count: labels.length });
  };
  const toggle = (value: T) =>
    props.onChange(props.chosen.includes(value) ? props.chosen.filter((v) => v !== value) : [...props.chosen, value]);
  return (
    <Menu>
      <MenuTrigger>
        <BaseButton
          accessibilityLabel={props.title}
          disabled={props.entries.length === 0}
          class={`h-7 max-w-48 flex-row items-center gap-1 rounded-lg px-2.5 disabled:opacity-35 ${
            props.chosen.length > 0 ? "bg-selected" : "hover:bg-hover active:bg-pressed"
          }`}
        >
          <Text class={`text-(length:--text-body) line-clamp-1 ${props.chosen.length > 0 ? "text-accent-text" : "text-foreground"}`}>{summary()}</Text>
          <Icon icon={ChevronDown} size={12} tint={colors.mutedForeground} />
        </BaseButton>
      </MenuTrigger>
      <MenuContent minWidth={200}>
        <If when={props.chosen.length > 0}>
          <MenuItem onSelect={() => props.onChange([])}>{t("filter.clear")}</MenuItem>
          <MenuSeparator />
        </If>
        <Each of={props.entries}>
          {(entry) => (
            <MenuCheckboxItem
              checked={props.chosen.includes(entry().value)}
              closeOnSelect={false}
              accessibilityLabel={entry().label}
              onSelect={() => toggle(entry().value)}
            >
              <View class="flex-1 flex-row items-center gap-4">
                <Text class="flex-1 text-(length:--text-body) text-foreground line-clamp-1">{entry().label}</Text>
                <MenuShortcut>{formatCount(entry().count)}</MenuShortcut>
              </View>
            </MenuCheckboxItem>
          )}
        </Each>
      </MenuContent>
    </Menu>
  );
}

/** The filters; without room the one by pak shows only while it is on. */
export function FilterMenus(props: { pak: boolean }) {
  const kinds = () => {
    return (currentListing()?.kindCounts() ?? []).map(({ kind, count }) => ({
      value: kind,
      label: kind === "" ? t("filter.unknownKind") : kind,
      count,
    }));
  };
  const paks = () => {
    const names = currentArchive()?.pakSummaries() ?? [];
    return (currentListing()?.pakCounts() ?? []).map(({ pak, count }) => ({ value: pak, label: names[pak]?.name ?? "", count }));
  };
  const filter = () => currentFilter() ?? { kinds: [], paks: [] };
  return (
    <>
      <FilterMenu title={t("filter.kind")} entries={kinds()} chosen={filter().kinds} onChange={(next) => setFilter({ ...filter(), kinds: next })} />
      <If when={!("pak" in currentPlace()) && (props.pak || filter().paks.length > 0)}>
        <FilterMenu title={t("filter.pak")} entries={paks()} chosen={filter().paks} onChange={(next) => setFilter({ ...filter(), paks: next })} />
      </If>
    </>
  );
}
