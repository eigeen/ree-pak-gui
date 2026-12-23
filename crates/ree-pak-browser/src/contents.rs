//! What a file lists, with the files it names found in the archive.
use crate::{Archive, NodeId, tree::Tree};
use ree_formats::{mdf::Parameter, motion::MotionEntry, msg::MsgFile};
use std::io::{self, Read};

pub enum Contents {
    Messages(MsgFile),
    Materials(Vec<Material>),
    Motions(Vec<MotionEntry>),
    References(Vec<Reference>),
}

pub struct Material {
    pub name: String,
    pub shader: Reference,
    pub textures: Vec<(String, Reference)>,
    pub parameters: Vec<Parameter>,
}

/// A file named in another, by its path without the platform's folder and the version.
#[derive(Debug, Clone, PartialEq)]
pub struct Reference {
    pub path: String,
    /// Where it is in the archive, if it is.
    pub node: Option<NodeId>,
}

impl Archive {
    pub fn contents(&self, id: NodeId) -> io::Result<Contents> {
        let mut data = Vec::new();
        self.reader(id).map_err(io::Error::other)?.read_to_end(&mut data)?;
        let own = self.path(id);
        let named = |path: String| Reference { node: self.resource(&own, &path), path: path.trim_start_matches('@').to_owned() };
        Ok(match ree_formats::Contents::read(data, version(&own)) {
            ree_formats::Contents::Messages(file) => Contents::Messages(file),
            ree_formats::Contents::Motions(motions) => Contents::Motions(motions),
            ree_formats::Contents::References(paths) => Contents::References(paths.into_iter().map(named).collect()),
            ree_formats::Contents::Materials(materials) => {
                let materials = materials.into_iter().map(|material| Material {
                    name: material.name,
                    shader: named(material.shader),
                    textures: material.textures.into_iter().map(|(slot, path)| (slot, named(path))).collect(),
                    parameters: material.parameters,
                });
                Contents::Materials(materials.collect())
            }
        })
    }

    /// The file a path in file `from` means: under the same platform, with whatever version it has.
    fn resource(&self, from: &str, path: &str) -> Option<NodeId> {
        let platform = from.split('/').nth(1)?;
        let path = path.trim_start_matches('@').replace('\\', "/");
        let (folder, name) = path.rsplit_once('/').unwrap_or(("", &path));
        let folder = self.resolve(&format!("natives/{platform}/{folder}"))?;
        let tree: &Tree = self.tree();
        tree.children(folder).iter().copied().find(|&child| {
            let child = &tree.get(child).name;
            child.get(..name.len()).is_some_and(|start| start.eq_ignore_ascii_case(name))
                && child[name.len()..].strip_prefix('.').is_some_and(|rest| rest.starts_with(|c: char| c.is_ascii_digit()))
        })
    }
}

/// The number after a file's kind.
fn version(path: &str) -> Option<u32> {
    path.rsplit('/').next()?.split('.').nth(2)?.parse().ok()
}
