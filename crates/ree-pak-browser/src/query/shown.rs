use super::{MatchedFolders, QueryFilter};
use crate::tree::{NodeKind, file_kind};
use crate::{Archive, NodeId};

/// What a listing's filter leaves in its folders, opened in place or not; by default everything.
#[derive(Debug, Clone, Default)]
pub struct Shown {
    pub(super) filter: QueryFilter,
    pub(super) matches: MatchedFolders,
}

impl Shown {
    pub(crate) fn is_everything(&self) -> bool {
        self.filter == QueryFilter::default()
    }

    /// Whether the filter leaves `id`; a folder may still hold nothing of the kinds and paks picked.
    pub(crate) fn keeps(&self, archive: &Archive, id: NodeId) -> bool {
        let node = archive.tree().get(id);
        self.matches.visible(id) && node.slot().is_none_or(|slot| self.filter.allows(file_kind(&node.name), slot.pak))
    }

    /// How many files `folder` has left at any depth, and their size.
    pub fn totals(&self, archive: &Archive, folder: NodeId) -> (u64, u64) {
        let (mut files, mut bytes) = (0, 0);
        let mut pending = vec![folder];
        while let Some(id) = pending.pop() {
            match &archive.tree().get(id).kind {
                NodeKind::Dir { file_count, size, .. } if self.is_everything() => {
                    files += file_count;
                    bytes += size;
                }
                NodeKind::Dir { children, .. } => pending.extend(children.iter().filter(|&&child| self.keeps(archive, child))),
                NodeKind::File { size, .. } => {
                    files += 1;
                    bytes += size;
                }
            }
        }
        (files, bytes)
    }
}
