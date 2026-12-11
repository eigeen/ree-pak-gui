// Data table: the `DataTable` that wears the shared table look.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import { split } from "nsh";
import {
  DataTable as BaseDataTable,
  type DataTableClasses,
  type DataTableProps as BaseDataTableProps,
  type DataTableSelection,
} from "nsh/base";

/** A column of a table (`columns`), from `nsh/base`. */
export type { DataTableColumn } from "nsh/base";

/** The column a table is sorted by and its direction (`sort`, `onSortChange`), from `nsh/base`. */
export type { DataTableSort } from "nsh/base";

/** The rows a table has selected (`selection`, `onSelectionChange`), from `nsh/base`. */
export type { DataTableSelection } from "nsh/base";

/** A press on a cell (`onCellPress`), from `nsh/base`. */
export type { DataTablePress } from "nsh/base";

/** A press on a column header (`onColumnPress`), from `nsh/base`. */
export type { DataTableColumnPress } from "nsh/base";

/** A table's ref, from `nsh/base`. */
export type { DataTableRef } from "nsh/base";

import { mergeClasses } from "../../lib/ui/look";
import { baseChange, type ChangeDetails } from "../../lib/ui/state";
import { dataTableClasses, tableFrame } from "../../lib/ui/table-look";

/**
 * `nsh/base` DataTable wearing the shared table look. Sorting, selection,
 * resize, and column moves stay in base.
 */
export type DataTableProps<T = unknown> = Omit<BaseDataTableProps<T>, "onSelectionChange"> & {
  /** What is selected changed: the selection (`null`: nothing), and `details` (`reason: "none"`:
   * `nsh/base` carries no reason). */
  onSelectionChange?: (selection: DataTableSelection | null, details: ChangeDetails) => void;
};

/** The classes of a table's parts, from `nsh/base`. */
export type { DataTableClasses };

/**
 * A table that scrolls both ways over any number of rows and columns. Its rows stay 32 points in
 * both idioms (the table has no size axis): nine of a phone's fit, where six finger-sized rows
 * would.
 */
export function DataTable<T>(props: DataTableProps<T>) {
  const [, rest] = split(props, ["classes", "class", "classList", "style", "onSelectionChange"]);
  return (
    <BaseDataTable
      {...rest}
      onSelectionChange={(event) => props.onSelectionChange?.(event.selection, baseChange())}
      classes={mergeClasses(dataTableClasses, props.classes)}
      class={props.class}
      classList={props.classList}
      style={[tableFrame().style, props.style ?? null]}
    />
  );
}
