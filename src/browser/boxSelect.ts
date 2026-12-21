// A drag over the rows draws a box that selects the rows it spans, as Finder and Explorer do. Held near the list's top
// or bottom edge (or past it) the list scrolls on, faster the further out, and the box grows with it. Rows have one
// height, so a row is its offset over that height: rows far out of view join the box without being laid out.
import { signal, type GestureResponderEvent, type ResponderGestureState, type ViewRef } from "nsh";

import { beginBox, boxSelect, currentListing } from "../store";

export type BoxGeometry = {
  rowHeight: number;
  /** Where the list is scrolled to, and how tall its viewport is. */
  offset: () => number;
  viewport: () => number;
  /** Scrolls the list to `offset`, which the geometry then reports. */
  scrollTo: (offset: number) => void;
};

/** The box as drawn over the list's viewport. */
export type BoxRect = { x: number; y: number; width: number; height: number };

/** How far a press moves before it is a drag's box and no longer a press on a row. */
const SLOP = 4;
/** How near the viewport's edge the list starts to scroll, and its fastest step a frame. */
const EDGE = 32;
const MAX_STEP = 24;
const FRAME_MS = 16;

export function createBoxSelect(geometry: BoxGeometry, onEnd: (row: number) => void) {
  const rect = signal<BoxRect | null>(null);
  let host: ViewRef | undefined;
  /** Where the drag began: in the page, and down the list's content. */
  let start: { pageX: number; pageY: number } | null = null;
  let origin: { left: number; top: number; contentY: number } | null = null;
  let pointer = { pageX: 0, pageY: 0 };
  let last: [number, number] | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  const rowsSpanned = (from: number, to: number): [number, number] => {
    const length = currentListing()?.length ?? 0;
    const row = (y: number) => Math.max(0, Math.min(length, Math.floor(y / geometry.rowHeight)));
    const first = row(from);
    // Past the last row the box spans none of them.
    return first >= length ? [length, length] : [first, Math.min(length, row(to) + 1)];
  };

  const update = () => {
    if (!origin) return;
    const x = pointer.pageX - origin.left;
    const contentY = pointer.pageY - origin.top + geometry.offset();
    const [lo, hi] = [Math.min(origin.contentY, contentY), Math.max(origin.contentY, contentY)];
    const startX = start!.pageX - origin.left;
    rect.set({ x: Math.min(startX, x), y: lo - geometry.offset(), width: Math.abs(x - startX), height: hi - lo });
    const span = rowsSpanned(lo, hi);
    if (last && last[0] === span[0] && last[1] === span[1]) return;
    last = span;
    boxSelect(span[0], span[1]);
  };

  /** How far to scroll this frame: toward the edge the pointer is near or past, faster the further out. */
  const step = () => {
    if (!origin) return 0;
    const y = pointer.pageY - origin.top;
    const viewport = geometry.viewport();
    const out = y < EDGE ? y - EDGE : y > viewport - EDGE ? y - (viewport - EDGE) : 0;
    return Math.max(-MAX_STEP, Math.min(MAX_STEP, out / 2));
  };

  const scroll = () => {
    const by = step();
    if (by === 0) return;
    const length = currentListing()?.length ?? 0;
    const max = Math.max(0, length * geometry.rowHeight - geometry.viewport());
    const next = Math.max(0, Math.min(max, geometry.offset() + by));
    if (next === geometry.offset()) return;
    geometry.scrollTo(next);
    update();
  };

  const finish = () => {
    clearInterval(timer);
    timer = undefined;
    const ended = origin;
    start = origin = last = null;
    rect.set(null);
    if (!ended) return;
    const length = currentListing()?.length ?? 0;
    const row = Math.floor((pointer.pageY - ended.top + geometry.offset()) / geometry.rowHeight);
    if (length > 0) onEnd(Math.max(0, Math.min(length - 1, row)));
  };

  const handlers = {
    // Asked from the outside in: a drag past the slop takes the press from the row it began on.
    onMoveShouldSetResponderCapture: (event: GestureResponderEvent, gesture: ResponderGestureState) => {
      if (event.pointerType !== "mouse" || currentListing() == null) return false;
      if (Math.abs(gesture.dx) <= SLOP && Math.abs(gesture.dy) <= SLOP) return false;
      start = { pageX: gesture.x0, pageY: gesture.y0 };
      return true;
    },
    onResponderGrant: (event: GestureResponderEvent) => {
      const { control, platform, shift } = event.modifiers;
      beginBox(control || platform || shift);
      pointer = { pageX: event.pageX, pageY: event.pageY };
      const offset = geometry.offset();
      void host?.measure().then((at) => {
        if (!at || !start) return;
        origin = { left: at.pagePosition.x, top: at.pagePosition.y, contentY: start.pageY - at.pagePosition.y + offset };
        update();
      });
      timer = setInterval(scroll, FRAME_MS);
      return true;
    },
    onResponderMove: (event: GestureResponderEvent) => {
      pointer = { pageX: event.pageX, pageY: event.pageY };
      update();
    },
    onResponderTerminationRequest: () => false,
    onResponderRelease: finish,
    onResponderTerminate: finish,
  };

  return {
    rect,
    handlers,
    setHost: (ref: ViewRef) => {
      host = ref;
    },
  };
}
