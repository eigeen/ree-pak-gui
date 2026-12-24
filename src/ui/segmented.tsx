// A segmented control: the choices on a quiet track, the chosen one on a raised thumb that glides. A choice is a word,
// or an icon named by its label.
import { Text } from "nsh";
import { Tab, Tabs } from "nsh/base";

import { Icon, type IconSource } from "@/lib/ui/icons";
import { colors } from "@/lib/ui/theme";
import { hint } from "./hint";

export function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: IconSource }[];
  onChange: (value: T) => void;
  class?: string;
}) {
  return (
    <Tabs
      orientation="horizontal"
      accessibilityLabel={props.label}
      class={`h-7 flex-row rounded-lg bg-field p-0.5 ${props.class ?? ""}`}
      indicatorClass="inset-y-0.5 rounded-[6px] bg-raised shadow-sm"
    >
      <Each of={props.options}>
        {(option) => (
          <Tab
            selected={option().value === props.value}
            accessibilityLabel={option().label}
            tooltip={hint(option().icon ? option().label : undefined)}
            onPress={() => props.onChange(option().value)}
            class="group flex-auto items-center justify-center px-2"
          >
            <If
              when={option().icon}
              else={<Text class="text-(length:--text-body) text-muted-foreground group-selected:text-foreground">{option().label}</Text>}
            >
              {(icon) => <Icon icon={icon()} size={15} tint={option().value === props.value ? colors.foreground : colors.mutedForeground} />}
            </If>
          </Tab>
        )}
      </Each>
    </Tabs>
  );
}
