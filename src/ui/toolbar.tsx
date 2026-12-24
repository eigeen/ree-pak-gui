// A bare icon button of the app's bars and panels: no fill until the pointer is on it. Icons come from the component
// library's set or `glyphs.ts`.
import { Button } from "nsh/base";

import { Icon, type IconSource } from "@/lib/ui/icons";
import { colors } from "@/lib/ui/theme";
import { hint } from "./hint";

const SIZES = {
  md: { box: "h-8 w-8 rounded-lg", icon: 16 },
  sm: { box: "h-6 w-6 rounded", icon: 14 },
};

/** The button's look, for one that is a menu's trigger. */
export const iconButton = (size: keyof typeof SIZES = "md") =>
  `items-center justify-center hover:bg-hover active:bg-pressed disabled:opacity-35 ${SIZES[size].box}`;

export function ToolbarButton(props: {
  icon: IconSource;
  label: string;
  size?: keyof typeof SIZES;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      accessibilityLabel={props.label}
      tooltip={hint(props.label)}
      disabled={props.disabled}
      onPress={props.onPress}
      class={iconButton(props.size)}
    >
      <Icon icon={props.icon} size={SIZES[props.size ?? "md"].icon} tint={colors.mutedForeground} />
    </Button>
  );
}
