// What there is to know about a line of objects, beside the pointer resting on it.
import { Overlay, Text, View, type Bounds } from "nsh";
import { t } from "nsh/i18n";
import type { ObjectDetails } from "ree-native";

import { surfaceShadow } from "@/lib/ui/theme";

export function ObjectHover(props: { details: ObjectDetails; doubt: string | null; at: Bounds; align: "start" | "end" }) {
  const lines = () => {
    const { typeName, number, value, file, guid } = props.details;
    return [
      typeName,
      number != null ? `${value} = ${number}` : null,
      file?.path,
      guid,
      file && file.node == null ? t("contents.missing") : null,
      props.doubt,
    ].filter((line) => line != null);
  };
  return (
    <If when={lines().length || props.details.color}>
      <Overlay anchor={props.at} placement="top" align={props.align} offset={4} margin={8} style={{ pointerEvents: "none" }}>
        <View class="max-w-lg flex-row items-center gap-2 rounded-lg bg-popover px-2.5 py-1.5" style={{ boxShadow: surfaceShadow("overlay") }}>
          <If when={props.details.color}>{(fill) => <View class="h-4 w-4 rounded-sm border border-border" style={{ backgroundColor: fill() }} />}</If>
          <View class="shrink gap-0.5">
            <Each of={lines()}>{(line) => <Text class="text-xs text-foreground">{line()}</Text>}</Each>
            <If when={props.details.color}>{(fill) => <Text class="text-xs text-foreground">{fill()}</Text>}</If>
          </View>
        </View>
      </Overlay>
    </If>
  );
}
