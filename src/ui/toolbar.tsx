// Toolbar controls in Pinax's look: a capsule that groups related buttons on one quiet base, and a bare toolbar
// button. Icons come from the component library's set or `glyphs.ts`.
import { Text, View, type JSX } from "nsh";
import { Button } from "nsh/base";

import { Icon, type IconSource } from "@/lib/ui/icons";
import { colors } from "@/lib/ui/theme";
import { sinks } from "./press";

/** A group of related toolbar buttons on one rounded base, no edge or shadow. */
export function Capsule(props: { label: string; children: JSX.Element }) {
  return (
    <View role="group" accessibilityLabel={props.label} class="h-8 flex-row items-center rounded-full bg-field p-1">
      {props.children}
    </View>
  );
}

/** The hairline between two buttons of a capsule (back and forward). */
export function CapsuleDivider() {
  return <View class="mx-0.5 h-4 w-px bg-border" />;
}

/** An icon button inside a capsule. */
export function CapsuleButton(props: { icon: IconSource; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Button
      accessibilityLabel={props.label}
      tooltip={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      class={`h-6 w-7.5 items-center justify-center rounded-full hover:bg-hover active:bg-pressed disabled:opacity-35 ${sinks()}`}
    >
      <Icon icon={props.icon} size={16} tint={colors.foreground} />
    </Button>
  );
}

/** A bare toolbar button: an icon, or an icon and a label. */
export function ToolbarButton(props: { icon: IconSource; label: string; showLabel?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Button
      accessibilityLabel={props.label}
      tooltip={props.showLabel ? undefined : props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      class={`h-8 flex-row items-center justify-center gap-1.5 rounded-md hover:bg-hover active:bg-pressed disabled:opacity-35 ${sinks()} ${
        props.showLabel ? "px-2.5" : "w-8"
      }`}
    >
      <Icon icon={props.icon} size={16} tint={colors.foreground} />
      <If when={props.showLabel}>
        <Text class="text-[13px] text-foreground">{props.label}</Text>
      </If>
    </Button>
  );
}
