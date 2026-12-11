mod paths;
#[cfg(test)]
mod tests;

use std::borrow::Cow;

use regex::RegexBuilder;
use rustc_hash::FxHashMap;

use crate::tree::{NodeKind, file_kind};
use crate::{Archive, NodeId, Selection, SortKey};

pub(crate) use paths::PathIndex;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum QuerySource {
    Folder(NodeId),
    Search(SearchSpec),
    Pak(u32),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchSpec {
    pub text: String,
    pub regex: bool,
    pub case_sensitive: bool,
    pub within: Option<NodeId>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct QueryFilter {
    pub kinds: Vec<String>,
    pub paks: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Query {
    source: QuerySource,
    filter: QueryFilter,
}

impl Query {
    pub fn new(source: QuerySource, filter: Option<QueryFilter>) -> Self {
        let mut filter = filter.unwrap_or_default();
        filter.kinds.sort_unstable();
        filter.kinds.dedup();
        filter.paks.sort_unstable();
        filter.paks.dedup();
        Self { source, filter }
    }

    pub fn flat(&self) -> bool {
        !matches!(self.source, QuerySource::Folder(_))
    }

    /// Keeps the selected node IDs and anchor only for the same query.
    pub fn selection(&self, nodes: &[NodeId], previous: Option<(&Query, &[NodeId], &Selection)>) -> Selection {
        match previous {
            Some((query, before, selection)) if query == self => selection.reordered(before, nodes),
            _ => Selection::new(nodes.len()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KindCount {
    pub kind: String,
    pub count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PakCount {
    pub pak: u32,
    pub count: u64,
}

#[derive(Debug, Default)]
pub struct QueryResult {
    pub nodes: Vec<NodeId>,
    pub kind_counts: Vec<KindCount>,
    pub pak_counts: Vec<PakCount>,
}

impl Archive {
    pub fn query(&self, query: &Query, sort: SortKey, descending: bool) -> Result<QueryResult, regex::Error> {
        let tree = self.tree();
        let mut nodes = Vec::new();
        let mut kinds = FxHashMap::<&str, u64>::default();
        let mut paks = vec![0; self.paks().len()];
        let mut visit = |id| {
            let node = tree.get(id);
            if let NodeKind::File { slot, .. } = node.kind {
                let kind = file_kind(&node.name);
                *kinds.entry(kind).or_default() += 1;
                paks[slot.pak as usize] += 1;
                if (!query.filter.kinds.is_empty() && query.filter.kinds.binary_search_by(|k| k.as_str().cmp(kind)).is_err())
                    || (!query.filter.paks.is_empty() && query.filter.paks.binary_search(&slot.pak).is_err())
                {
                    return;
                }
            }
            nodes.push(id);
        };

        match &query.source {
            QuerySource::Folder(dir) => tree.children(*dir).iter().copied().for_each(&mut visit),
            QuerySource::Pak(pak) => {
                for (id, node) in tree.nodes.iter().enumerate() {
                    if node.slot().is_some_and(|slot| slot.pak == *pak) {
                        visit(id as NodeId);
                    }
                }
            }
            QuerySource::Search(spec) if !spec.text.is_empty() => {
                let pattern = if spec.regex {
                    Cow::Borrowed(spec.text.as_str())
                } else {
                    Cow::Owned(regex::escape(&spec.text))
                };
                let expression = RegexBuilder::new(&pattern).case_insensitive(!spec.case_sensitive).build()?;
                let prefix = match spec.within {
                    Some(dir) if !self.is_dir(dir) => return Ok(QueryResult::default()),
                    Some(dir) if dir != self.root() => Some(format!("{}/", tree.path(dir))),
                    _ => None,
                };
                let index = self.path_index.get_or_init(|| PathIndex::build(tree));
                for (id, path) in index.paths() {
                    if prefix.as_ref().is_none_or(|prefix| path.starts_with(prefix)) && expression.is_match(path) {
                        visit(id);
                    }
                }
            }
            QuerySource::Search(_) => {}
        }

        let mut kind_counts: Vec<_> = kinds
            .into_iter()
            .map(|(kind, count)| KindCount {
                kind: kind.to_owned(),
                count,
            })
            .collect();
        kind_counts.sort_unstable_by(|a, b| b.count.cmp(&a.count).then_with(|| a.kind.cmp(&b.kind)));
        let mut pak_counts: Vec<_> = paks
            .into_iter()
            .enumerate()
            .filter(|&(_, count)| count != 0)
            .map(|(pak, count)| PakCount { pak: pak as u32, count })
            .collect();
        pak_counts.sort_unstable_by(|a, b| b.count.cmp(&a.count).then(a.pak.cmp(&b.pak)));
        Ok(QueryResult {
            nodes: tree.sorted_nodes(&nodes, sort, descending),
            kind_counts,
            pak_counts,
        })
    }
}
