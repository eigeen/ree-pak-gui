// A segmented control in Pinax's look: the choices on a quiet capsule, the chosen one on a raised pill that slides.
import { Text } from "nsh";
import { Tab, Tabs } from "nsh/base";

export function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  class?: string;
}) {
  return (
    <Tabs
      orientation="horizontal"
      accessibilityLabel={props.label}
      class={`h-7 flex-row rounded-full bg-field p-0.5 ${props.class ?? ""}`}
      indicatorClass="inset-y-0.5 rounded-full bg-background shadow-sm"
    >
      <Each of={props.options}>
        {(option) => (
          <Tab
            selected={option().value === props.value}
            onPress={() => props.onChange(option().value)}
            class="group flex-1 items-center justify-center px-3"
          >
            <Text class="text-xs font-medium text-muted-foreground group-selected:text-foreground">{option().label}</Text>
          </Tab>
        )}
      </Each>
    </Tabs>
  );
}
