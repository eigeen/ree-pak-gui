//! What the inspector lists of a file: its messages, materials, motions, or the files it names.
use super::*;
use browser::contents::{Contents as Source, Reference};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum ContentKind {
    Messages,
    Materials,
    Motions,
    References,
}

/// A file named in another.
#[derive(Debug, Clone, JsObject)]
pub struct FileReference {
    pub path: String,
    /// The file in the archive, `null` when it is not there.
    pub node: Option<u32>,
}

impl From<&Reference> for FileReference {
    fn from(reference: &Reference) -> Self {
        Self { path: reference.path.clone(), node: reference.node }
    }
}

#[derive(Debug, Clone, JsObject)]
pub struct MessageRow {
    pub index: u32,
    pub name: String,
    pub text: String,
}

#[derive(Debug, Clone, JsObject)]
pub struct MaterialTexture {
    /// What the shader uses it for.
    pub slot: String,
    pub file: FileReference,
}

#[derive(Debug, Clone, JsObject)]
pub struct MaterialRow {
    pub name: String,
    pub shader: FileReference,
    pub textures: Vec<MaterialTexture>,
    pub parameter_count: u32,
}

#[derive(Debug, Clone, JsObject)]
pub struct MaterialParameter {
    pub name: String,
    pub values: Vec<f64>,
}

#[derive(Debug, Clone, JsObject)]
pub struct MotionRow {
    pub name: String,
    pub seconds: f64,
}

/// A file's contents, read once; lists of the other kinds are empty.
#[class]
pub struct Contents {
    source: Source,
}

impl Contents {
    pub(super) fn read(archive: &browser::Archive, node: u32) -> Result<Self, String> {
        Ok(Self { source: archive.contents(node).map_err(|error| error.to_string())? })
    }
}

#[class]
impl Contents {
    /// What it lists.
    #[getter]
    pub fn kind(&self) -> ContentKind {
        match self.source {
            Source::Messages(_) => ContentKind::Messages,
            Source::Materials(_) => ContentKind::Materials,
            Source::Motions(_) => ContentKind::Motions,
            Source::References(_) => ContentKind::References,
        }
    }

    /// How many messages, materials, motions or references.
    #[getter]
    pub fn count(&self) -> u32 {
        let count = match &self.source {
            Source::Messages(file) => file.messages.len(),
            Source::Materials(materials) => materials.len(),
            Source::Motions(motions) => motions.len(),
            Source::References(references) => references.len(),
        };
        count as u32
    }

    /// The engine's numbers of the languages messages are in.
    pub fn languages(&self) -> Vec<u32> {
        if let Source::Messages(file) = &self.source { file.languages.clone() } else { Vec::new() }
    }

    /// The indices of the messages whose name, or text in the language at `language` in the list, holds `text`.
    pub fn matching_messages(&self, text: String, language: u32) -> Vec<u32> {
        let Source::Messages(file) = &self.source else { return Vec::new() };
        let text = text.to_lowercase();
        let holds = |value: &str| value.to_lowercase().contains(&text);
        let matching = file.messages.iter().enumerate().filter(|(_, message)| {
            text.is_empty() || holds(&message.name) || message.texts.get(language as usize).is_some_and(|value| holds(value))
        });
        matching.map(|(index, _)| index as u32).collect()
    }

    /// The messages at `indices` in one language.
    pub fn messages(&self, indices: Vec<u32>, language: u32) -> Vec<MessageRow> {
        let Source::Messages(file) = &self.source else { return Vec::new() };
        let row = |index: u32| {
            let message = file.messages.get(index as usize)?;
            Some(MessageRow { index, name: message.name.clone(), text: message.texts.get(language as usize)?.clone() })
        };
        indices.into_iter().filter_map(row).collect()
    }

    /// The materials with their textures.
    pub fn materials(&self) -> Vec<MaterialRow> {
        let Source::Materials(materials) = &self.source else { return Vec::new() };
        let row = |material: &browser::contents::Material| MaterialRow {
            name: material.name.clone(),
            shader: (&material.shader).into(),
            textures: material.textures.iter().map(|(slot, file)| MaterialTexture { slot: slot.clone(), file: file.into() }).collect(),
            parameter_count: material.parameters.len() as u32,
        };
        materials.iter().map(row).collect()
    }

    /// What the material at `index` sets for its shader.
    pub fn parameters(&self, index: u32) -> Vec<MaterialParameter> {
        let Source::Materials(materials) = &self.source else { return Vec::new() };
        let Some(material) = materials.get(index as usize) else { return Vec::new() };
        let row = |parameter: &ree_formats::mdf::Parameter| MaterialParameter {
            name: parameter.name.clone(),
            values: parameter.values.iter().map(|&value| value.into()).collect(),
        };
        material.parameters.iter().map(row).collect()
    }

    /// The motions with their lengths.
    pub fn motions(&self) -> Vec<MotionRow> {
        let Source::Motions(motions) = &self.source else { return Vec::new() };
        motions.iter().map(|motion| MotionRow { name: motion.name.clone(), seconds: motion.seconds().into() }).collect()
    }

    /// The files named in this one, in the order they come.
    pub fn references(&self) -> Vec<FileReference> {
        if let Source::References(references) = &self.source { references.iter().map(Into::into).collect() } else { Vec::new() }
    }
}
