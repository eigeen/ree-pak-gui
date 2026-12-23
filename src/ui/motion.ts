// The app's own motion. Something moving says where it comes from or goes: the mark of the current item glides to the
// next, a row makes room. Hover, press, selection and a change of folder answer at once, with none.
import { motionClass } from "@/lib/ui/motion";

/** What moves within the window does so over the theme's `default` timing. */
export const glides = (property: "transform" | "all" = "transform") => motionClass(property, "default");

/** What turns or lights up in place does so over the theme's `fast` timing. */
export const turns = (property: "transform" | "opacity" = "transform") => motionClass(property, "fast");
