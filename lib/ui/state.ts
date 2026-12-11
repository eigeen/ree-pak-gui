// Reactive composition state shared across controls: controlled/uncontrolled open state, part
// slots, registered list items, and timed clipboard copy confirmation.

import { cleanup, signal, type Signal } from "nsh";

/**
 * How the user caused a change (`vercel-labs/ui`'s `ChangeSource`), for analytics and focus
 * choices. Behavior stays in `nsh/base`, so a change this layer only forwards is
 * `"programmatic"` unless the part knows better.
 */
export type ChangeSource =
  | "mouse"
  | "touch"
  | "pen"
  | "keyboard"
  | "virtual"
  | "programmatic"
  | "agent";

/**
 * What every `on<Key>Change` gets besides the new value (`vercel-labs/ui`'s `ChangeDetails`, as
 * much of it as this layer knows): why it changed, and how.
 *
 * `nsh/base` reports a change with its new value but not why, so a change this layer only forwards
 * has `reason: "none"` and no `source` — it will carry the reason once `nsh/base` reports one.
 */
export type ChangeDetails<Reason extends string = string> = {
  /** Why it changed, like `"triggerPress"`; `"none"` when `nsh/base` reported it without saying why. */
  reason: Reason | "none";
  /** How the user caused it. Left out when only `nsh/base` reported the change. */
  source?: ChangeSource;
  /** The event behind it, when one caused it. */
  event?: Event;
};

/**
 * The details of a change `nsh/base` reported: its event carries the new value, not why it changed,
 * so the reason is `"none"` and the source is left out.
 */
export function baseChange(event?: Event): ChangeDetails<never> {
  return { reason: "none", ...(event ? { event } : {}) };
}

/** A value that is the app's when it gives one, and the part's own otherwise. */
export type ControllableState<T, Reason extends string = string> = {
  value: () => T;
  setValue: (next: T, details?: Partial<ChangeDetails<Reason>>) => void;
};

/**
 * A controlled/uncontrolled value and its change callback, sharing one shape across every control:
 * `onValueChange(next, details)`. A change writes the part's own value only while the app gives
 * none, and reports every change either way.
 */
export function createControllable<T, Reason extends string = string>(options: {
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T, details: ChangeDetails<Reason>) => void;
}): ControllableState<T, Reason> {
  const own = signal<T>(options.defaultValue as T);
  return {
    value: () => (options.value !== undefined ? options.value : own()),
    setValue: (next, details = {}) => {
      if (options.value === undefined) own.set(next);
      const reason = (details.reason ?? "programmatic") as Reason;
      // A reason only `nsh/base` knows leaves the source out: inventing one would lie about how.
      const source = details.source ?? (reason === "none" ? undefined : "programmatic");
      options.onValueChange?.(next, {
        reason,
        ...(source ? { source } : {}),
        ...(details.event ? { event: details.event } : {}),
      });
    },
  };
}

/** Controlled/uncontrolled open flag shared by composition roots. */
export type OpenState<Reason extends string = string> = {
  open: () => boolean;
  setOpen: (next: boolean, details?: Partial<ChangeDetails<Reason>>) => void;
};

/** The open flag of a composition root: the app's `open` when it gives one, else its own. */
export function createOpenState<Reason extends string = string>(options: {
  open?: boolean | null;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: ChangeDetails<Reason>) => void;
}): OpenState<Reason> {
  const state = createControllable<boolean, Reason>({
    // Read the app's `open` where the flag is read: a root follows it on every render.
    get value() {
      return options.open ?? undefined;
    },
    defaultValue: options.defaultOpen ?? false,
    onValueChange: options.onOpenChange,
  });
  return { open: state.value, setOpen: state.setValue };
}

/**
 * A part another part reads when it lays out: filled by the first, read by the second. `T` is what
 * the reading part calls it with — the element a Trigger part built once for the base component to
 * place, or a function a part hands back that rebuilds what it draws (a multiple combobox's chips,
 * which follow the chosen values).
 */
export type Slot<T = unknown> = {
  get: () => T | undefined;
  set: (value: T) => void;
};

/** A mutable slot: one part fills it, another reads it when it lays out. */
export function createSlot<T = unknown>(): Slot<T> {
  let value: T | undefined;
  return {
    get: () => value,
    set: (next) => {
      value = next;
    },
  };
}

/** What a registered item is: the row a select or a combobox lists. */
export type RegisteredItem = {
  value: string;
  title: string;
  disabled?: boolean;
  group?: string | null;
};

/** The items a composition root's `…Item` parts register (a select's choices). */
export type ItemRegistry<T extends RegisteredItem> = {
  items: Signal<T[]>;
  register: (item: T) => void;
  unregister: (value: string) => void;
};

/**
 * Items registered by the parts under a root (the rows of a listbox). An item is kept in
 * registration order; registering the same item again notifies nothing, so a part that runs again
 * on a re-render does not loop the root.
 */
export function createItemRegistry<T extends RegisteredItem>(initial: T[] = []): ItemRegistry<T> {
  const items = signal<T[]>(initial);
  const same = (a: T, b: T) =>
    a.value === b.value && a.title === b.title && a.disabled === b.disabled && a.group === b.group;
  return {
    items,
    register: (item) => {
      items.update((list) => {
        const at = list.findIndex((found) => found.value === item.value);
        if (at >= 0 && same(list[at]!, item)) return list;
        const next = list.slice();
        if (at >= 0) next[at] = item;
        else next.push(item);
        return next;
      });
    },
    unregister: (value) => {
      items.update((list) => {
        const at = list.findIndex((found) => found.value === value);
        if (at < 0) return list;
        const next = list.slice();
        next.splice(at, 1);
        return next;
      });
    },
  };
}

/** How long a copy's confirmation stays up, in milliseconds. */
const COPIED_FOR = 2000;

/** What `useCopied` hands a copy button. */
export interface Copied {
  /** Whether the copy just happened: the label and the glyph read it. */
  readonly copied: () => boolean;
  /** The text is on the clipboard: show the confirmation for `COPIED_FOR`, then take it back. */
  readonly mark: () => void;
}

/**
 * A copy's confirmation. `mark()` flips it on and schedules it off; a second mark restarts the
 * wait. The timer is cleared with the component, so a mark never lands after it is gone.
 */
export function useCopied(): Copied {
  const copied = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(timer));
  return {
    copied,
    mark: () => {
      copied.set(true);
      clearTimeout(timer);
      timer = setTimeout(() => copied.set(false), COPIED_FOR);
    },
  };
}
