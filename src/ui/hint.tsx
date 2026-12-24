// What an element's `tooltip` shows. The prop takes an element: a string given to it floats as bare text, unseen.
import type { JSX } from "nsh";

import { TooltipContent } from "@/components/ui/tooltip";

/** `text` in the app's bubble; none for no text. */
export function hint(text: string | undefined): JSX.Element | undefined {
  return text ? <TooltipContent class="max-w-[520px]">{text}</TooltipContent> : undefined;
}
