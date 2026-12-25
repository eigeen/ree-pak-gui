//! Files kept in two parts: `natives/<platform>/x` holds a texture's small mips or a model's outline, and the same
//! path under `natives/<platform>/streaming/` the rest. A mod usually needs both.
use rustc_hash::{FxHashMap, FxHashSet};

use crate::archive::Archive;
use crate::query::Shown;
use crate::tree::{NodeId, NodeKind};

/// How deep `natives/<platform>/streaming` is.
const STREAMING_DEPTH: usize = 3;

/// The files paired with some picked ones, by the item each came from.
pub(crate) struct OtherParts {
    /// The counterpart of a picked item: the folder or file at the other path; the item itself when it holds both.
    pub root: NodeId,
    pub files: Vec<NodeId>,
}

impl Archive {
    /// The `streaming` folder `id` is in, or `None` for anything outside one.
    pub(crate) fn streaming_folder(&self, id: NodeId) -> Option<NodeId> {
        let mut ancestors: Vec<NodeId> = std::iter::successors(self.parent(id), |&dir| self.parent(dir)).collect();
        // From the root, which is no part of a path, down.
        ancestors.reverse();
        ancestors.get(STREAMING_DEPTH).copied().filter(|&dir| self.tree().get(dir).name.eq_ignore_ascii_case("streaming"))
    }

    /// The file or folder at the other path: the streamed one's plain counterpart, or the other way round.
    pub(crate) fn other_part(&self, id: NodeId) -> Option<NodeId> {
        let path = self.path(id);
        let mut parts = path.splitn(3, '/');
        let (natives, platform, rest) = (parts.next()?, parts.next()?, parts.next()?);
        match self.streaming_folder(id) {
            Some(_) => self.resolve(&format!("{natives}/{platform}/{}", rest.split_once('/')?.1)),
            None => self.resolve(&format!("{natives}/{platform}/streaming/{rest}")),
        }
    }

    /// The other parts of the files that go out with `picked`, less those going out themselves: of a picked folder only
    /// what is `shown` does. No item of `picked` is inside another.
    pub(crate) fn other_parts(&self, picked: &[NodeId], shown: &Shown) -> Vec<OtherParts> {
        let pairs = Pairs { archive: self, picked: picked.iter().copied().collect(), shown };
        picked
            .iter()
            .filter_map(|&id| {
                let mut files = Vec::new();
                let root = match self.other_part(id) {
                    Some(other) => {
                        pairs.collect(id, other, &mut files);
                        other
                    }
                    None => {
                        for (plain, streaming) in self.streaming_folders_in(id) {
                            pairs.collect(plain, streaming, &mut files);
                            pairs.collect(streaming, plain, &mut files);
                        }
                        id
                    }
                };
                (!files.is_empty()).then_some(OtherParts { root, files })
            })
            .collect()
    }

    /// The platform folders at or right under `id`, each with the `streaming` folder it holds.
    fn streaming_folders_in(&self, id: NodeId) -> Vec<(NodeId, NodeId)> {
        let platforms = match self.path(id).split('/').count() {
            1 => self.tree().children(id).to_vec(),
            2 => vec![id],
            _ => Vec::new(),
        };
        platforms
            .into_iter()
            .filter_map(|platform| {
                let mut children = self.tree().children(platform).iter().copied();
                let streaming = children.find(|&child| self.is_dir(child) && self.tree().get(child).name.eq_ignore_ascii_case("streaming"))?;
                Some((platform, streaming))
            })
            .collect()
    }

    /// The files an export of `nodes` would leave the other part of behind.
    pub fn missing_parts(&self, nodes: impl IntoIterator<Item = NodeId>, shown: &Shown) -> Vec<NodeId> {
        self.other_parts(&self.outermost(nodes), shown).into_iter().flat_map(|parts| parts.files).collect()
    }
}

struct Pairs<'a> {
    archive: &'a Archive,
    picked: FxHashSet<NodeId>,
    shown: &'a Shown,
}

impl Pairs<'_> {
    fn is_picked(&self, id: NodeId) -> bool {
        std::iter::successors(Some(id), |&node| self.archive.parent(node)).any(|node| self.picked.contains(&node))
    }

    /// Collects the files under `other` that `id` has at the same place, where `id` goes out and they do not.
    fn collect(&self, id: NodeId, other: NodeId, files: &mut Vec<NodeId>) {
        let tree = self.archive.tree();
        if !self.shown.keeps(self.archive, id) {
            return;
        }
        // All of it goes out.
        if self.shown.is_everything() && self.is_picked(other) {
            return;
        }
        match (&tree.get(id).kind, &tree.get(other).kind) {
            (NodeKind::File { .. }, NodeKind::File { .. }) => {
                if !(self.shown.keeps(self.archive, other) && self.is_picked(other)) {
                    files.push(other);
                }
            }
            (NodeKind::Dir { children, .. }, NodeKind::Dir { children: others, .. }) => {
                let own: FxHashMap<String, NodeId> =
                    children.iter().map(|&child| (tree.get(child).name.to_ascii_lowercase(), child)).collect();
                for &child in others {
                    if let Some(&twin) = own.get(&tree.get(child).name.to_ascii_lowercase()) {
                        self.collect(twin, child, files);
                    }
                }
            }
            _ => {}
        }
    }
}
