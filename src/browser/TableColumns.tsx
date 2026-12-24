// The panel of a table's columns: which show, and which other tables stand beside them.
import { computed, effect, List, resource, signal, Text, View, type InputRef } from "nsh";
import { Button as BaseButton, Input, Popover } from "nsh/base";
import { t } from "nsh/i18n";
import type { TableColumn, TableTarget } from "ree-native";

import { ArrowLeft, Icon, X } from "@/lib/ui/icons";
import { popInStyles, popupSurface } from "@/lib/ui/popup";
import { colors } from "@/lib/ui/theme";
import { allColumns, columnKey, joinTable, leaveTable, showColumn, type OpenTable } from "../tables";
import { typeName } from "../tabs";
import { CheckBox } from "../ui/CheckBox";
import { Columns, Link } from "../ui/glyphs";
import { hint } from "../ui/hint";
import { iconButton, ToolbarButton } from "../ui/toolbar";
import { holds, ROW_HEIGHT } from "./contentsParts";
import { formatCount } from "./format";

/** What the panel is open on: the columns, or the tables one of them can be joined to. */
export type ColumnsPage = "columns" | { join: TableColumn };

const NUDGE = 4;
const FIELD = "h-7 rounded-lg bg-field px-2 text-(length:--text-body) text-foreground";

export function ColumnsButton(props: { own: OpenTable; page: ColumnsPage | null; onPage: (page: ColumnsPage | null) => void; onJoined: (by: TableColumn) => void }) {
  const joining = () => (typeof props.page === "object" ? (props.page?.join ?? null) : null);
  return (
    <Popover
      open={props.page != null}
      onOpenChange={({ open }) => props.onPage(open ? "columns" : null)}
      placement="bottom"
      align="end"
      offset={6}
      popupClass="h-[420px] w-[340px] p-2"
      popupStyle={{ ...popupSurface({ filter: true }), ...popInStyles("bottom", NUDGE).style }}
      popupStartingStyle={popInStyles("bottom", NUDGE).starting}
      popupEndingStyle={popInStyles("bottom").ending}
      trigger={
        <BaseButton accessibilityLabel={t("table.columns")} tooltip={hint(t("table.columns"))} class={iconButton("sm")}>
          <Icon icon={Columns} size={14} tint={colors.mutedForeground} />
        </BaseButton>
      }
    >
      <If when={joining()} else={<ColumnList own={props.own} onJoin={(join) => props.onPage({ join })} />}>
        {(column) => (
          <Targets
            own={props.own}
            column={column()}
            onBack={() => props.onPage("columns")}
            onJoined={() => {
              const by = column();
              props.onPage(null);
              props.onJoined(by);
            }}
          />
        )}
      </If>
    </Popover>
  );
}

type Line = { source: number; title: string } | TableColumn;

function ColumnList(props: { own: OpenTable; onJoin: (column: TableColumn) => void }) {
  const query = signal("");
  const lines = computed((): Line[] => props.own.sources().flatMap(({ source, typeName: type, from, columns }) => {
    const found = columns.filter(({ path, of }) => !query().trim() || holds(`${path} ${of ?? ""}`, query().trim()));
    return found.length ? [...(from ? [{ source, title: typeName(type) }] : []), ...found] : [];
  }));
  const hidden = () => allColumns(props.own).filter(({ id }) => !props.own.shown().has(columnKey(id)));
  return (
    <View class="flex-1 gap-1">
      <View class="flex-row items-center gap-1">
        <Input autoCorrect={false} class={`${FIELD} flex-1`} accessibilityLabel={t("table.searchColumns")} placeholder={t("table.searchColumns")} value={query()} onChange={({ value }) => query.set(value)} />
        <BaseButton disabled={!hidden().length} class="h-7 justify-center rounded-lg px-2 hover:bg-hover active:bg-pressed disabled:opacity-35"
          onPress={() => props.own.shown.set(new Set(allColumns(props.own).map(({ id }) => columnKey(id))))}>
          <Text class="text-(length:--text-body) text-foreground">{t("table.showAll")}</Text>
        </BaseButton>
      </View>
      <List class="flex-1" each={lines()} estimatedItemSize={ROW_HEIGHT} keyExtractor={(line) => ("title" in line ? `s${line.source}` : columnKey(line.id))}>
        {(line) => (
          <If when={"title" in line() ? (line() as { source: number; title: string }) : null} else={<ColumnRow own={props.own} column={line() as TableColumn} onJoin={props.onJoin} />}>
            {(joined) => (
              <View class="flex-row items-center gap-2 pe-1 ps-2" style={{ height: ROW_HEIGHT }}>
                <Text class="flex-1 text-(length:--text-body) font-medium text-foreground line-clamp-1">{joined().title}</Text>
                <ToolbarButton size="sm" icon={X} label={t("table.leave")} onPress={() => leaveTable(props.own, joined().source)} />
              </View>
            )}
          </If>
        )}
      </List>
    </View>
  );
}

function ColumnRow(props: { own: OpenTable; column: TableColumn; onJoin: (column: TableColumn) => void }) {
  const checked = () => props.own.shown().has(columnKey(props.column.id));
  const toggle = () => showColumn(props.own, props.column.id, !checked());
  return (
    <View class="flex-row items-center rounded-lg pe-1 hover:bg-hover" style={{ height: ROW_HEIGHT }}>
      <CheckBox label={props.column.path} checked={checked()} onPress={toggle} />
      <View class="h-full min-w-0 flex-1 justify-center" onPress={toggle}>
        <Text class="font-mono text-(length:--text-small) text-foreground line-clamp-1">{props.column.path}</Text>
      </View>
      <If when={props.column.namesOthers}>
        <ToolbarButton size="sm" icon={Link} label={t("table.join")} onPress={() => props.onJoin(props.column)} />
      </If>
    </View>
  );
}

function Targets(props: { own: OpenTable; column: TableColumn; onBack: () => void; onJoined: () => void }) {
  const query = signal("");
  const joining = signal(false);
  let input: InputRef | null = null;
  const found = resource(() => props.column.id, async (id) => (await props.own.table()?.targets(id)) ?? []);
  const rows = () => (found() ?? []).filter((target) => !query().trim() || holds(target.typeName, query().trim()));
  const message = () => {
    if (joining()) return t("table.joining");
    if (found.error() !== undefined) return t("table.failed");
    return found.loading() ? t("table.finding") : rows().length ? null : t("table.noTables");
  };
  effect(() => queueMicrotask(() => input?.focus()));
  const join = async (target: TableTarget) => {
    joining.set(true);
    try {
      if (await joinTable(props.own, props.column.id, target)) props.onJoined();
      else joining.set(false);
    } catch (error) {
      console.error("table", error);
      joining.set(false);
    }
  };
  return (
    <View class="flex-1 gap-1">
      <View class="flex-row items-center gap-1">
        <ToolbarButton size="sm" icon={ArrowLeft} label={t("table.back")} onPress={props.onBack} />
        <Text class="flex-1 text-(length:--text-body) font-medium text-foreground line-clamp-1">{t("table.joinTitle", { column: props.column.path })}</Text>
      </View>
      <Input autoCorrect={false} ref={(ref) => { input = ref; }} class={FIELD} accessibilityLabel={t("table.searchTables")} placeholder={t("table.searchTables")} value={query()} onChange={({ value }) => query.set(value)} />
      <If when={message()} else={
        <List class="flex-1" each={rows()} estimatedItemSize={ROW_HEIGHT} keyExtractor={(target) => `${target.typeName} ${target.key}`}>
          {(target) => (
            <View role="button" accessibilityLabel={target().typeName} tooltip={hint(`${target().typeName}\n${target().key}`)}
              class="flex-row items-center gap-2 rounded-lg px-2 hover:bg-hover active:bg-pressed" style={{ height: ROW_HEIGHT }} onPress={() => void join(target())}>
              <Text class="shrink text-(length:--text-body) text-foreground line-clamp-1">{typeName(target().typeName)}</Text>
              <Text class="flex-1 font-mono text-(length:--text-small) text-subtle line-clamp-1">{target().key}</Text>
              <Text class="text-(length:--text-small) text-subtle">{formatCount(target().count)}</Text>
            </View>
          )}
        </List>
      }>
        {(text) => <Text class="px-2 py-1 text-(length:--text-small) text-muted-foreground">{text()}</Text>}
      </If>
    </View>
  );
}
