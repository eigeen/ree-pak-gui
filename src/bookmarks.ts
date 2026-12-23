// Folders the user keeps at hand in the sidebar: archive paths, per game folder. One the open archive does not have (its
// file list is not applied yet, the game changed) is not shown, and is kept.
import { currentArchive } from "./store";
import { archiveTitle } from "./browser/format";
import { settings, updateSettings } from "./settings/store";

const saved = () => {
  const archive = currentArchive();
  return (archive && settings().bookmarks[archiveTitle(archive)]) || [];
};

/** The bookmarked folders the open archive has, in the order they were added. */
export const bookmarks = (): number[] => {
  const archive = currentArchive();
  if (!archive) return [];
  return saved().flatMap((path) => archive.resolve(path) ?? []);
};

export const isBookmarked = (node: number) => {
  const path = currentArchive()?.path(node);
  return path !== undefined && saved().includes(path);
};

export function toggleBookmark(node: number) {
  const archive = currentArchive();
  if (!archive || node === archive.root) return;
  const path = archive.path(node);
  const paths = saved();
  const next = paths.includes(path) ? paths.filter((other) => other !== path) : [...paths, path];
  updateSettings({ bookmarks: { ...settings().bookmarks, [archiveTitle(archive)]: next } });
}
