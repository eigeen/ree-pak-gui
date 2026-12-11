// Shared field state: the state a `Field` gives its label, title, description and controls.
// A control joins this with its own state, so the same check reads both. A control also registers
// here as a label target: the actions it offers a `Label` while mounted, and the name the label
// gives it for screen readers.

import type { AccessibilityState, JSX, ViewRef } from "nsh";
import { cleanup, context, effect, signal, untracked } from "nsh";

import type { Live } from "./utils";
import { read } from "./utils";

/** The state a wrapping `Field` contributes to its parts and controls. */
export interface FieldState {
  /** The field lays its label out beside the control. */
  horizontal: Live<boolean>;
  /** The field's value does not pass the app's checks. */
  invalid: Live<boolean>;
  /** The field cannot be used. */
  disabled: Live<boolean>;
  /** The controls mounted in this field, by their `id`, for a `FieldLabel` without `htmlFor`. */
  target?: FieldTargetSlot;
  /** The views that describe its controls: its description and its error. */
  describes?: FieldDescribeSlot;
}

/** The views that describe a field's controls: filled by `FieldDescription` and `FieldError` as they mount. */
export interface FieldDescribeSlot {
  /** The help line's view, when one is mounted. */
  description(): ViewRef | undefined;
  /** The error's view, when one is mounted and shows a message. */
  error(): ViewRef | undefined;
  /** Publishes the help line's view while it is mounted; the returned function takes it away. */
  addDescription(view: ViewRef): () => void;
  /** Publishes the error's view while it is mounted and shows a message; the returned function takes it away. */
  addError(view: ViewRef): () => void;
}

/** A field's control ids: filled by the controls as they mount, read by its label. */
export interface FieldTargetSlot {
  /** The ids of the controls mounted in the field. */
  ids(): string[];
  /** Adds a control's id while it is mounted; the returned function removes it. */
  add(id: string): () => void;
}

/** The state a control reads from a wrapping `Field`, with its own state joined in. */
export interface JoinedFieldState {
  horizontal(): boolean;
  invalid(): boolean;
  disabled(): boolean;
  /** The ids of the field's mounted controls, when there is a wrapping field. */
  target?: FieldTargetSlot;
  /** The views that describe its controls, when there is a wrapping field. */
  describes?: FieldDescribeSlot;
}

/** `FieldStateProvider`'s props: the state and the field's parts. */
export interface FieldStateProviderProps extends FieldState {
  /** The field's parts and controls. */
  children?: JSX.Element;
}

const FieldContext = context<FieldState | null>(null);

/** Provides a field's state to its parts and controls. Each value stays live. */
export function FieldStateProvider(props: FieldStateProviderProps): JSX.Element {
  const mounted = signal<{ id: string; token: object }[]>([]);
  const target: FieldTargetSlot = props.target ?? {
    ids: () => mounted().map((entry) => entry.id),
    add: (id) => {
      const token = {};
      mounted.update((list) => [...list, { id, token }]);
      return () => mounted.update((list) => list.filter((entry) => entry.token !== token));
    },
  };
  const description = signal<ViewRef | undefined>(undefined);
  const error = signal<ViewRef | undefined>(undefined);
  const describes: FieldDescribeSlot = props.describes ?? {
    description: () => description(),
    error: () => error(),
    addDescription: (view) => {
      description.set(view);
      return () => {
        if (description() === view) description.set(undefined);
      };
    },
    addError: (view) => {
      error.set(view);
      return () => {
        if (error() === view) error.set(undefined);
      };
    },
  };
  const state: FieldState = {
    horizontal: () => !!read(props.horizontal),
    invalid: () => !!read(props.invalid),
    disabled: () => !!read(props.disabled),
    target,
    describes,
  };
  return <FieldContext.Provider value={state}>{props.children}</FieldContext.Provider>;
}

/**
 * Reads the wrapping field's state, or the state of a field that is not there: a control used on
 * its own keeps its own state alone.
 */
export function useFieldState(): JoinedFieldState {
  const field = FieldContext();
  return {
    horizontal: () => !!read(field?.horizontal ?? false),
    invalid: () => !!read(field?.invalid ?? false),
    disabled: () => !!read(field?.disabled ?? false),
    target: field?.target,
    describes: field?.describes,
  };
}

/** Joins a control's own state with the field's: either one marks it. */
/** The control's own flags are accessors: a value read here would keep the one it had at mount. */
export function joinFieldState(own: { invalid?: () => boolean; disabled?: () => boolean }) {
  const field = useFieldState();
  return {
    horizontal: () => field.horizontal(),
    invalid: () => !!own.invalid?.() || field.invalid(),
    disabled: () => !!own.disabled?.() || field.disabled(),
    target: field.target,
    describes: field.describes,
  };
}

/**
 * What a control reports of itself to assistive technologies: its field's state (a rejected field's
 * control says it is invalid, ARIA's `aria-invalid`), with the app's own `accessibilityState` over
 * it — the app's answer wins where both say something.
 *
 * The control puts it on the node it is, where a screen reader lands, not on a frame around it.
 * `AccessibilityState` has no `required`, so a required field is not among the states (see
 * `docs/component-authoring.md`).
 */
export function controlAccessibilityState(
  field: { invalid: () => boolean },
  props: { accessibilityState?: AccessibilityState },
): AccessibilityState {
  return { invalid: field.invalid(), ...props.accessibilityState };
}

/**
 * The view that describes a control in this field, live: its error while the field is invalid and
 * shows one, otherwise its help line. Undefined when the field has neither.
 */
export function useFieldDescribedBy(): () => ViewRef | undefined {
  const field = FieldContext();
  return () => {
    const describes = field?.describes;
    if (!field || !describes) return undefined;
    return (read(field.invalid) ? describes.error() : undefined) ?? describes.description();
  };
}

/**
 * Publishes a part's view as one that describes the field's controls: `description` for the help
 * line, `error` for the error. Returns the ref to put on the part's view; a part outside a `Field`
 * still gets a ref, which describes nothing.
 */
export function useFieldDescribe(part: "description" | "error"): (view: ViewRef | null) => void {
  const field = FieldContext();
  const view = signal<ViewRef | undefined>(undefined);
  effect(() => {
    const node = view();
    const describes = field?.describes;
    if (!node || !describes) return;
    cleanup(part === "description" ? describes.addDescription(node) : describes.addError(node));
  });
  return (node) => view.set(node ?? undefined);
}

// Label targets

/** What a label's press asks its control to do. */
export interface LabelTarget {
  /** Takes the keyboard focus: a text field, a select's trigger, a slider. */
  focus?: () => void;
  /** Asks for the control's next value through its own change event: a checkbox, a switch, a radio. */
  press?: () => void;
  /** Register only while this holds (default: always). A part that is the field's control only
   * when another part is absent passes that part's absence here. */
  when?: () => boolean;
}

/** The key a control registers under: its `id`, or the one its `Field` gives it. */
type LabelKey = () => string | undefined;

/** One mounted registration. A token keeps a cleanup from removing another's entry. */
interface Entry extends LabelTarget {
  id: string;
  token: object;
}

const registered = new Map<string, Entry>();

/** The text each label gives the control under a key. Absent while no label names it. */
const names = signal<Record<string, string | undefined>>({});

/** Names a control without an `id` inside a `Field`, so its `FieldLabel` can still reach it. */
let unnamed = 0;

/** Adds a control under `id`, returning the function that removes just this registration. */
function add(id: string, actions: LabelTarget): () => void {
  const entry: Entry = { id, token: {}, ...actions };
  registered.set(id, entry);
  return () => {
    if (registered.get(id) === entry) registered.delete(id);
  };
}

/** Gives the control under `key` the name `name`, returning the function that takes it away. */
function publish(key: string, name: string): () => void {
  names.update((all) => ({ ...all, [key]: name }));
  return () => {
    if (names()[key] !== name) return;
    names.update((all) => {
      const next = { ...all };
      delete next[key];
      return next;
    });
  };
}

/**
 * Registers a control's actions for as long as it is mounted, and returns the key it registered
 * under — what `useLabelName` reads its name by. A control inside a `Field` also adds its `id` to
 * the field's slot, so a `FieldLabel` without `htmlFor` can find its one control. A control without
 * an `id` inside a `Field` is registered under a name of its own. A changed `id` replaces the old
 * registration; both go away when the control does.
 */
export function useLabelTarget(id: () => string | undefined, actions: LabelTarget): LabelKey {
  const field = read(FieldContext())?.target;
  const own = field ? `field-control-${++unnamed}` : undefined;
  effect(() => {
    const name = id() ?? own;
    if (!name || (actions.when && !actions.when())) return;
    const remove = add(name, actions);
    // The field's id list is only a place to look on a press; registering here must not make
    // this effect depend on that list, or each registration would undo the one before it.
    const removeFromField = untracked(() => field?.add(name));
    cleanup(() => {
      remove();
      untracked(() => removeFromField?.());
    });
  });
  return () => id() ?? own;
}

/**
 * The name a label gives the control under `key`, live: undefined while no label names it, so the
 * control keeps what the app passed.
 */
function useLabelName(key: LabelKey): () => string | undefined {
  return () => {
    const id = key();
    return id == null ? undefined : names()[id];
  };
}

/**
 * What a field's control takes from its field: it registers as the target of its label
 * (`actions`), and reads the name that label gives it and the view that describes it — each one
 * only while the app passes none of its own. `id` is the key it registers under (default
 * `props.id`; a part that names a control of its root passes the root's).
 */
export function useFieldControl(
  props: {
    id?: string;
    accessibilityLabel?: string | null;
    accessibilityDescribedBy?: ViewRef | null;
  },
  actions: LabelTarget,
  id: () => string | undefined = () => props.id,
): { label: () => string | undefined; describedBy: () => ViewRef | undefined } {
  const name = useLabelName(useLabelTarget(id, actions));
  const describedBy = useFieldDescribedBy();
  return {
    label: () => props.accessibilityLabel ?? name(),
    describedBy: () => props.accessibilityDescribedBy ?? describedBy(),
  };
}

/**
 * Publishes a label's text as the name of the control it names — the control under `target`'s key.
 * Only a string is a name: other content (an icon, a note) has nothing to publish. A press still
 * goes through `pressLabelTarget`.
 */
export function useLabelPublish(
  target: () => string | undefined,
  text: () => string | undefined,
): void {
  effect(() => {
    const id = target();
    const name = text();
    if (id == null || name == null) return;
    cleanup(publish(id, name));
  });
}

/** Calls the action of the control a label names: its toggle, or its focus. Nothing when no control is mounted under that `id`. */
export function pressLabelTarget(id: string): void {
  const target = registered.get(id);
  if (target?.press) target.press();
  else target?.focus?.();
}
