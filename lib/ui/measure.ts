// One geometry reader for parts measured by hand: a box's size and page position as signals, with
// a write only when the value changes and one read of a view for presses.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { Signal, ViewRef } from "nsh";
import { signal } from "nsh";

/**
 * A box as a layout pass or a view reports it: the size, and where its top-left sits on the page
 * (a layout event may omit the position; a measured view states it).
 */
export type MeasureBounds = {
  width: number;
  height: number;
  pagePosition?: { x: number; y: number };
};

/**
 * A measured box. The signals stay `undefined` until something measured it: a consumer tells
 * "not laid out yet" from a real zero, and a value that did not change wakes nothing.
 */
export interface Measure {
  /** The measured width, `undefined` before the first measurement. */
  readonly width: Signal<number | undefined>;
  /** The measured height, `undefined` before the first measurement. */
  readonly height: Signal<number | undefined>;
  /** The page x of the box's top-left, `undefined` until a position was reported. */
  readonly pageX: Signal<number | undefined>;
  /** The page y of the box's top-left, `undefined` until a position was reported. */
  readonly pageY: Signal<number | undefined>;
  /** Record what a layout pass reported; each value is written only when it changed. */
  set(bounds: MeasureBounds | null | undefined): void;
  /**
   * Measure `view` now, for a press that needs the box before it moves, and record it. Resolves
   * to what the view reported, or `undefined` when it has no box (unmounted, or measured away).
   */
  measure(view: ViewRef | null | undefined): Promise<MeasureBounds | undefined>;
}

/**
 * A box's geometry as signals, for a part that measures itself: put `set` on its `onLayout`,
 * or `measure` its ref when the box is needed before the next layout. Both write through the same
 * guard, so an unchanged layout (a resize of the parent, a scroll) wakes no reader.
 */
export function createMeasure(): Measure {
  const width = signal<number | undefined>(undefined);
  const height = signal<number | undefined>(undefined);
  const pageX = signal<number | undefined>(undefined);
  const pageY = signal<number | undefined>(undefined);

  const set = (bounds: MeasureBounds | null | undefined) => {
    if (!bounds) return;
    if (width() !== bounds.width) width.set(bounds.width);
    if (height() !== bounds.height) height.set(bounds.height);
    const position = bounds.pagePosition;
    if (!position) return;
    if (pageX() !== position.x) pageX.set(position.x);
    if (pageY() !== position.y) pageY.set(position.y);
  };

  const measure = async (view: ViewRef | null | undefined): Promise<MeasureBounds | undefined> => {
    if (!view) return undefined;
    const box = await view.measure();
    if (!box) return undefined;
    const bounds: MeasureBounds = {
      width: box.bounds.size.width,
      height: box.bounds.size.height,
      pagePosition: { x: box.pagePosition.x, y: box.pagePosition.y },
    };
    set(bounds);
    return bounds;
  };

  return { width, height, pageX, pageY, set, measure };
}
