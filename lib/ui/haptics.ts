// Shared haptics for controls that change a selection: the platform's own feedback, guarded where
// the module is absent, so a drawn control feels like the system control next to it.

import { Haptics, isAvailable } from "nsh/mobile";

/** Plays the platform's selection-change feedback. Silent where haptics are unavailable. */
export function selectionHaptic(): void {
  if (!isAvailable) return;
  Haptics.selection();
}
