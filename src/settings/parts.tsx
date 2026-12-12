// The pieces a settings pane is made of: groups of rows, each a setting's name and its control at the end.
import { Text, token, View, type JSX } from "nsh";
import { Button as BaseButton } from "nsh/base";

import { Menu, MenuContent, MenuRadioItem, MenuTrigger } from "@/components/ui/menu";
import { ChevronDown, Icon } from "@/lib/ui/icons";

/** Rows on one rounded ground, hairlines between them; a title above, and a line below only where it helps. */
export function Group(props: { title?: string; footer?: string; children: JSX.Element }) {
  return (
    <View class="gap-1.5">
      <If when={props.title}>
        <Text class="px-3 text-[13px] font-semibold text-muted-foreground">{props.title}</Text>
      </If>
      <View class="rounded-[10px] bg-field px-3">{props.children}</View>
      <If when={props.footer}>
        <Text class="px-3 text-[13px] text-muted-foreground">{props.footer}</Text>
      </If>
    </View>
  );
}

/** A setting: its name (and what it is now, when the control does not show it) and its control. */
export function Row(props: { label: string; detail?: string; children: JSX.Element }) {
  return (
    <View class="min-h-10 flex-row items-center gap-3 border-b border-border/60 py-1.5 last:border-b-0">
      <View class="flex-1">
        <Text class="text-[13px] text-foreground line-clamp-1">{props.label}</Text>
        <If when={props.detail}>
          <Text class="text-[13px] text-muted-foreground line-clamp-1">{props.detail}</Text>
        </If>
      </View>
      {props.children}
    </View>
  );
}

/** One of several values, from a menu under the button showing the current one. */
export function Choice<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const shown = () => props.options.find((option) => option.value === props.value)?.label ?? props.value;
  return (
    <Menu>
      <MenuTrigger>
        <BaseButton
          accessibilityLabel={props.label}
          class="h-7 flex-row items-center gap-1 rounded-full bg-raised px-3 shadow-sm active:opacity-70"
        >
          <Text class="text-[13px] text-foreground">{shown()}</Text>
          <Icon icon={ChevronDown} size={12} tint={token("muted-foreground") as string} />
        </BaseButton>
      </MenuTrigger>
      <MenuContent>
        <Each of={props.options}>
          {(option) => (
            <MenuRadioItem checked={option().value === props.value} onSelect={() => props.onChange(option().value)}>
              {option().label}
            </MenuRadioItem>
          )}
        </Each>
      </MenuContent>
    </Menu>
  );
}
