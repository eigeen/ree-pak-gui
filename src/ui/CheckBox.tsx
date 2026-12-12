import { View, token } from "nsh";
import { Checkbox } from "nsh/base";
import { Check, Icon } from "@/lib/ui/icons";
import { sinks } from "./press";

export function CheckBox(props: { label: string; checked: boolean; partial?: boolean; onPress: () => void }) {
  return (
    <Checkbox
      accessibilityLabel={props.label}
      checked={props.checked}
      indeterminate={props.partial}
      onChange={props.onPress}
      class={`h-7 w-7 items-center justify-center rounded-md hover:bg-hover active:bg-pressed ${sinks()}`}
      indicatorClass="h-3.5 w-3.5 items-center justify-center rounded-[4px] border border-muted-foreground checked:border-primary checked:bg-primary indeterminate:border-primary indeterminate:bg-primary"
      indicator={
        <If when={props.checked} else={<If when={props.partial}><View class="h-0.5 w-2 bg-primary-foreground" /></If>}>
          <Icon icon={Check} size={12} tint={token("primary-foreground") as string} />
        </If>
      }
    />
  );
}
