// Loads the listing of the place on screen for whichever view shows it, rows or thumbnails.
import { effect, resource, signal, untracked } from "nsh";

import { currentArchive, currentExpanded, currentListing, currentPlace, currentQueryFilter, currentSort, dropListing, showListing } from "../store";

const failure = signal<unknown>(undefined);

/** Why the place's listing did not load (a pattern that is not a regular expression); `undefined` when it did. */
export const listingError = () => failure();

/** Loads the place's listing while the calling component lives. It reaches the screen only through `showListing`, so
 * nothing acts on a listing that a newer place, filter, sort or opened folder has replaced. The listing on screen goes
 * along: Rust keeps its selection when the source and filter are the same (a re-sort, a folder opened or closed). */
export function loadListings() {
  const loaded = resource(
    () => {
      const archive = currentArchive();
      if (!archive) return null;
      return { archive, place: currentPlace(), filter: currentQueryFilter(), sort: currentSort(), expanded: currentExpanded() };
    },
    ({ archive, place, filter, sort, expanded }) =>
      archive.query(place, filter, sort.key, sort.descending, [...expanded], untracked(currentListing)),
  );
  effect(() => {
    const next = loaded();
    if (loaded.loading()) return;
    const error = loaded.error();
    failure.set(error);
    // A failed query leaves no stale rows behind its message.
    if (error !== undefined) untracked(dropListing);
    else if (next) untracked(() => showListing(next));
  });
}
