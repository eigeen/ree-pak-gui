//! What the inspector lists of a file: its messages, materials, motions, objects, or the files it names.
use super::*;
use super::links::{Connected, LinkTarget, Links, MessageText};
use super::table::ObjectTable;
use browser::{
    table::{Ids, Table},
    contents::{Contents as Source, Reference},
    objects,
};
use ree_rsz::{Objects, Types};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum ContentKind {
    Messages,
    Materials,
    Motions,
    Objects,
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
    /// The GUID others name it by.
    pub guid: String,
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

/// Lines of a text that fold into the first of them.
#[derive(Debug, Clone, JsObject)]
pub struct ObjectFold {
    pub start_line: u32,
    pub end_line: u32,
}

/// A line of an object to be careful about.
#[derive(Debug, Clone, JsObject)]
pub struct ObjectDoubt {
    pub line: u32,
    /// Whether it could not be read; otherwise the game has another version of its type, by which its fields can be wrong.
    pub unread: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum ObjectMarkKind {
    /// A field's name, or a game object's.
    Name,
    Type,
    Enum,
    Guid,
    /// Leads to a file of the archive.
    File,
    /// Names a file the archive does not have.
    Missing,
    /// Leads to an object written on another line.
    Object,
    /// The GUID of a message.
    Message,
    /// A GUID that leads to one other place.
    Linked,
    /// A GUID that is in more places, none of them the one to go to.
    Shared,
    /// How many objects are in a list that makes a table.
    List,
}

/// Text on a line of objects that means more than its syntax tells.
#[derive(Debug, Clone, JsObject)]
pub struct ObjectMark {
    pub line: u32,
    pub start: u32,
    pub end: u32,
    pub kind: ObjectMarkKind,
    /// What it stands for: the path or the name of a file or an object, the text of a message, the GUID, or how many
    /// objects.
    pub target: Option<String>,
    /// The other places a shared GUID is in.
    pub others: u32,
}

/// More about a line of objects than it says.
#[derive(Debug, Clone, JsObject)]
pub struct ObjectDetails {
    /// The value as such, without quotes; `null` for what has parts.
    pub value: Option<String>,
    /// The full name of the object's type, or of the enum the number is of.
    pub type_name: Option<String>,
    /// The type of the object the line is of, or of those in the list there: all of them make a table.
    pub object_type: Option<String>,
    /// The number, when the line has its name.
    pub number: Option<String>,
    pub file: Option<FileReference>,
    pub guid: Option<String>,
    /// `#rrggbbaa`.
    pub color: Option<String>,
    /// The line with the object, which this one only names.
    pub written_at: Option<u32>,
    /// The list that makes a table: the one on the line, or else the innermost it is in.
    pub list: Option<LinkTarget>,
    /// What in the line leads there, to the file or to the table of the list.
    pub link: Option<ObjectMark>,
    /// The message the GUID is of.
    pub message: Option<MessageText>,
    /// The place the GUID leads to.
    pub leads_to: Option<LinkTarget>,
    /// The other places the GUID is in.
    pub others: u32,
}

/// The GUIDs in a text whose messages say something.
#[derive(Debug, Clone, Default, JsObject)]
pub struct ObjectSaying {
    pub guids: Vec<String>,
    /// The lines they are on.
    pub lines: Vec<u32>,
}

/// One of what a list is in, from the outermost on, or the list itself.
#[derive(Debug, Clone, JsObject)]
pub struct ListStep {
    /// The field it is in, or `[n]` in a list.
    pub name: String,
    pub at: LinkTarget,
    /// Whether it is a list that makes a table.
    pub is_list: bool,
}

/// The objects of a file as text, with what each line stands for.
#[class]
pub struct ObjectText {
    inner: objects::Text,
    objects: Arc<Objects>,
    archive: Arc<browser::Archive>,
    node: u32,
    path: String,
    connected: Option<Connected>,
}

impl ObjectText {
    fn mark(&self, mark: &objects::Mark, is_there: bool) -> ObjectMark {
        let mark_as = |kind, target, others| ObjectMark { line: mark.line, start: mark.start, end: mark.end, kind, target, others };
        if let Some(connected) = &self.connected
            && let Some(guid) = self.inner.guid(&self.objects, mark)
        {
            let link = connected.link(&self.archive, guid, self.node, self.inner.place(mark.line));
            if let Some(message) = link.message {
                return mark_as(ObjectMarkKind::Message, Some(message.label()), link.others);
            }
            if link.others > 0 {
                let kind = if link.leads_to.is_some() { ObjectMarkKind::Linked } else { ObjectMarkKind::Shared };
                return mark_as(kind, Some(guid.to_string()), link.others);
            }
        }
        let kind = match mark.kind {
            objects::MarkKind::Name => ObjectMarkKind::Name,
            objects::MarkKind::Type => ObjectMarkKind::Type,
            objects::MarkKind::Enum => ObjectMarkKind::Enum,
            objects::MarkKind::Guid => ObjectMarkKind::Guid,
            objects::MarkKind::File if is_there => ObjectMarkKind::File,
            objects::MarkKind::File => ObjectMarkKind::Missing,
            objects::MarkKind::Object => ObjectMarkKind::Object,
            objects::MarkKind::List => ObjectMarkKind::List,
        };
        let leads = matches!(mark.kind, objects::MarkKind::File | objects::MarkKind::Object | objects::MarkKind::List);
        mark_as(kind, leads.then(|| self.inner.marked(mark)), 0)
    }
}

#[class]
impl ObjectText {
    /// Each value on its line, a comment after it where there is more to say.
    #[getter]
    pub fn text(&self) -> String {
        self.inner.text.clone()
    }

    /// The first `limit` marks from line `from` on.
    pub fn marks(&self, from: u32, limit: u32) -> Vec<ObjectMark> {
        // Many lines can name the same file.
        let mut there = std::collections::HashMap::new();
        let mark = |mark: &objects::Mark| {
            let is_there = mark.kind != objects::MarkKind::File || {
                let path = self.inner.marked(mark);
                *there.entry(path).or_insert_with_key(|path| self.archive.named(&self.path, path).node.is_some())
            };
            self.mark(mark, is_there)
        };
        let first = self.inner.marks.partition_point(|mark| mark.line < from);
        self.inner.marks[first..].iter().take(limit as usize).map(mark).collect()
    }

    /// The lines that fold into the first of them.
    pub fn folds(&self) -> Vec<ObjectFold> {
        self.inner.folds.iter().map(|fold| ObjectFold { start_line: fold.start, end_line: fold.end }).collect()
    }

    /// The folds of components.
    pub fn components(&self) -> Vec<ObjectFold> {
        let components = self.inner.folds.iter().filter(|fold| fold.is_component);
        components.map(|fold| ObjectFold { start_line: fold.start, end_line: fold.end }).collect()
    }

    /// The lines to be careful about.
    pub fn doubts(&self) -> Vec<ObjectDoubt> {
        self.inner.doubts.iter().map(|doubt| ObjectDoubt { line: doubt.line, unread: doubt.is_unread }).collect()
    }

    /// Whether a GUID is in it that can lead somewhere.
    #[getter]
    pub fn has_guids(&self) -> bool {
        self.inner.has_guids()
    }

    /// Has the marks and details say where GUIDs lead, messages in the first of `languages` their file has; tells whether
    /// they did not yet.
    pub async fn connect(this: Instance<Self>, links: Instance<Links>, languages: Vec<u32>) -> Result<bool, String> {
        let (links, archive) = (links.with(|links| Arc::clone(&links.inner)), this.with(|text| Arc::clone(&text.archive)));
        if this.with(|text| text.connected.as_ref().is_some_and(|connected| connected.is_of(&links, &languages))) {
            return Ok(false);
        }
        let guids: Vec<_> = this.with(|text| text.inner.marks.iter().filter_map(|mark| text.inner.guid(&text.objects, mark)).collect());
        let connected = blocking(move || Connected::new(links, &archive, guids, languages)).await.map_err(|error| error.to_string())?;
        this.with_mut(|text| text.connected = Some(connected));
        Ok(true)
    }

    /// The GUIDs whose message has the words of `text` on one line, in their order: at most `limit` of them, none until
    /// it is known where they lead.
    pub fn saying(&self, text: String, limit: u32) -> ObjectSaying {
        let words: Vec<_> = text.split_whitespace().map(regex::escape).collect();
        let mut saying = ObjectSaying::default();
        let (Some(connected), false, Ok(words)) = (&self.connected, words.is_empty(), regex::Regex::new(&format!("(?is){}", words.join(".*?")))) else { return saying };
        let mut known = std::collections::HashMap::new();
        for mark in self.inner.marks.iter().filter(|mark| mark.kind == objects::MarkKind::Guid) {
            let Some(guid) = self.inner.guid(&self.objects, mark) else { continue };
            let says = *known.entry(guid).or_insert_with(|| {
                let says = saying.guids.len() < limit as usize
                    && connected.message(guid).is_some_and(|message| words.is_match(&message.text) || words.is_match(&message.name));
                if says {
                    saying.guids.push(guid.to_string());
                }
                says
            });
            if says {
                saying.lines.push(mark.line);
            }
        }
        saying
    }

    /// The line a target in this file is on, `null` when it is not written.
    pub fn line_of(&self, target: LinkTarget) -> Option<u32> {
        self.inner.line_of(target.place())
    }

    /// What leads to a list, and itself at the end; nothing when it is not written.
    pub fn trail(&self, list: LinkTarget) -> Vec<ListStep> {
        let steps = self.inner.trail(&self.objects, list.index).into_iter();
        steps.map(|step| ListStep { name: step.name, at: LinkTarget::at(&self.archive, self.node, step.place), is_list: step.is_list }).collect()
    }

    /// The objects of a list as a table; `null` when they are not of one type.
    pub async fn list_table(this: Instance<Self>, list: LinkTarget, game: String) -> Result<Option<Instance<ObjectTable>>, String> {
        let (objects, archive, node) = this.with(|text| (Arc::clone(&text.objects), Arc::clone(&text.archive), text.node));
        let read = move || {
            let (types, ids) = (file_lists::types(&game)?, Ids::of_game(&game));
            let table = Table::of_list(node, &objects, list.index, &ids)?;
            Some(ObjectTable::new(table, archive, types, ids.into()))
        };
        Ok(blocking(read).await.map_err(|error| error.to_string())?.map(Instance::new))
    }

    /// `null` for a line that only closes others.
    pub fn details(&self, line: u32) -> Option<ObjectDetails> {
        let details = self.inner.details(&self.objects, line)?;
        let link = match (&self.connected, details.guid) {
            (Some(connected), Some(guid)) => connected.link(&self.archive, guid, self.node, self.inner.place(line)),
            _ => Default::default(),
        };
        Some(ObjectDetails {
            value: details.value,
            type_name: details.type_name,
            object_type: details.object_type,
            number: details.number,
            link: details.link.map(|mark| self.mark(&mark, details.path.as_deref().is_none_or(|path| self.archive.named(&self.path, path).node.is_some()))),
            file: details.path.map(|path| (&self.archive.named(&self.path, &path)).into()),
            guid: details.guid.map(|guid| guid.to_string()),
            color: details.color.map(|[r, g, b, a]| format!("#{r:02x}{g:02x}{b:02x}{a:02x}")),
            written_at: details.written_at,
            list: details.list.map(|index| LinkTarget::at(&self.archive, self.node, browser::links::Place::Value(index))),
            message: link.message,
            leads_to: link.leads_to,
            others: link.others,
        })
    }
}

/// How many objects to be careful about.
#[derive(Debug, Clone, JsObject)]
pub struct ObjectDoubts {
    pub changed: u32,
    pub unread: u32,
}

/// A file's contents, read once; lists of the other kinds are empty.
#[class]
pub struct Contents {
    source: Source,
    archive: Arc<browser::Archive>,
    node: u32,
    path: String,
    needs_types: bool,
}

impl Contents {
    pub(super) fn read(archive: Arc<browser::Archive>, node: u32, types: impl FnOnce() -> Option<Arc<Types>>) -> Result<Self, String> {
        let mut needs_types = false;
        let asked = || {
            let types = types();
            needs_types = types.is_none();
            types
        };
        let source = archive.contents(node, asked).map_err(|error| error.to_string())?;
        Ok(Self { source, node, path: archive.path(node), archive, needs_types })
    }

    fn objects(&self) -> Option<&Arc<Objects>> {
        if let Source::Objects(objects, _) = &self.source { objects.as_ref() } else { None }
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
            Source::Objects(Some(_), _) => ContentKind::Objects,
            Source::Objects(None, _) | Source::References(_) => ContentKind::References,
        }
    }

    /// How many messages, materials, motions, objects or references.
    #[getter]
    pub fn count(&self) -> u32 {
        let count = match &self.source {
            Source::Messages(file) => file.messages.len(),
            Source::Materials(materials) => materials.len(),
            Source::Motions(motions) => motions.len(),
            Source::Objects(Some(objects), _) => objects.len(),
            Source::Objects(None, references) | Source::References(references) => references.len(),
        };
        count as u32
    }

    /// Whether it holds objects there are no types to read by.
    #[getter]
    pub fn needs_types(&self) -> bool {
        self.needs_types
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
            Some(MessageRow { index, guid: ree_rsz::Guid(message.id).to_string(), name: message.name.clone(), text: message.texts.get(language as usize)?.clone() })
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
        match &self.source {
            Source::References(references) | Source::Objects(_, references) => references.iter().map(Into::into).collect(),
            _ => Vec::new(),
        }
    }

    /// The objects as text; `null` for other contents.
    pub async fn object_text(this: Instance<Self>) -> Result<Option<Instance<ObjectText>>, String> {
        let (objects, archive, node, path) = this.with(|contents| (contents.objects().cloned(), Arc::clone(&contents.archive), contents.node, contents.path.clone()));
        let Some(objects) = objects else { return Ok(None) };
        let text = blocking(move || ObjectText { inner: objects::Text::new(&objects), objects, archive, node, path, connected: None }).await.map_err(|error| error.to_string())?;
        Ok(Some(Instance::new(text)))
    }

    /// Those whose fields can be wrong, or could not be read.
    #[getter]
    pub fn doubts(&self) -> ObjectDoubts {
        let (changed, unread) = self.objects().map_or((0, 0), |objects| objects::doubts(objects));
        ObjectDoubts { changed: changed as u32, unread: unread as u32 }
    }
}
