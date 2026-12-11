// The class map of a table's parts: `dataTableClasses`, worn by `DataTable` and by the `Table`
// composition, which is `nsh/base` Table in the same card.
// Derived from NSH examples/nsh-gallery-ui (Apache-2.0, © Longbridge); modified. See NOTICE.

import type { DataTableClasses } from "nsh/base";

import {
  control,
  feedback,
  rounded,
  shape,
  stroke,
  surfaceBody,
  surfaceBorderWidth,
  terminal,
} from "./theme";
import { joinClass, lookClasses, strokeWidthClass } from "./look";
import { motionClass } from "./motion";

/** The chosen column's arrow: both directions print it at the same strength, so only the arrow's turn says which. */
const sortChosen = `text-muted-foreground opacity-[${feedback.passive.valueOpacity}] selected:text-foreground selected:opacity-100`;

/** The header's and the footer's fill and ink: one band, above and below the rows. */
const band = "bg-muted/70 text-muted-foreground";

/** A composition row's rule: the header's line and every body line sit on the row's bottom edge. */
export const tableRowClass = `${strokeWidthClass("bottom", stroke.hairline)} border-line`;

/**
 * The table's frame: the card surface's fill and edge (`surfaceBody("card")`), the container's
 * corners, and the card's ink. Read where it is drawn, so a theme switch repaints it. `DataTable`
 * hands the class to its root slot and the style to its own `style`; the `Table` composition puts
 * both on the base table. The app's `class` and `style` come after both.
 */
export const tableFrame = () => {
  const card = surfaceBody("card");
  const look = lookClasses(card.style);
  const corners = lookClasses(rounded(shape.container));
  return {
    class: joinClass(joinClass(look.class, corners.class), "text-card-foreground"),
    style: {
      borderWidth: surfaceBorderWidth(card.style.borderColor as string | undefined),
      ...look.rest,
      ...corners.rest,
    },
  };
};

/** The list's pointer wash, as a plain class: `rowHover` is the slot the base paints only then. */
const listHover = () => lookClasses({ backgroundColor: control("list").hover }).class;

/** The shared table look. nsh/base owns its structure and interaction. */
export const dataTableClasses: DataTableClasses = {
  // On the card, so the stripes and the header (muted) stand off it in light as in dark.
  get root() {
    return tableFrame().class;
  },
  header: `${band}`,
  headerCell: "ps-2 pe-1",
  headerContent: "gap-1",
  headerCellSelected: "bg-primary/10",
  headerCellDragging: `opacity-[${feedback.passive.restOpacity}]`,
  groupCell: `${strokeWidthClass("bottom", stroke.hairline)} ${strokeWidthClass("end", stroke.hairline)} border-line px-2`,
  get sortIndicator(): string {
    return `rounded-(--radius-md) text-muted-foreground ${motionClass("colors")} ${feedback.hoverClass} active:bg-foreground/15`;
  },
  sortAscending: sortChosen,
  sortDescending: sortChosen,
  // A terminal's columns stand apart by their spaces: the handle shows,
  // quiet, only while the pointer is on it.
  resizeHandle: terminal
    ? "group-hover:bg-muted-foreground/40 group-active:bg-primary"
    : "bg-line group-hover:bg-primary group-active:bg-primary",
  moveIndicator: "bg-primary",
  // A rule on the row's top edge: the first body row closes the header, the next closes the row
  // above it, and the frame's edge closes the last one, so no rule sits under the table.
  row: `${strokeWidthClass("top", stroke.hairline)} border-line`,
  rowOdd: "bg-muted/60",
  get rowHover() {
    return listHover();
  },
  get rowSelected() {
    return control("list").fillClass;
  },
  get rowActive() {
    return listHover();
  },
  cell: "px-2",
  get cellSelected() {
    return control("list").fillClass;
  },
  cellColumnSelected: "bg-primary/8",
  // The cell a context menu was asked for: the row's active look (the list's pointer wash), not a
  // line and not the focus ring, which belongs to the keys.
  get cellActive() {
    return listHover();
  },
  rowHeader: "text-muted-foreground",
  fixedEdge: "bg-line",
};

/** The footer band: the header's fill and ink; the last body row's rule closes it above. */
export const tableFooterClass = band;
