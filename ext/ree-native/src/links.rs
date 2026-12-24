//! Where the GUIDs in a game's files lead: found by reading them all once, then asked by the objects on screen.
use super::*;
use browser::links::{self, Place};
use ree_rsz::Guid;
use std::collections::HashMap;

/// The longest a message's text is on a line of objects.
const LABEL: usize = 36;

/// Reads the files, once.
#[class]
pub struct LinkScan {
    archive: Arc<browser::Archive>,
    game: String,
    progress: Arc<browser::ExportProgress>,
}

impl LinkScan {
    pub(super) fn new(archive: Arc<browser::Archive>, game: String) -> Self {
        Self { archive, game, progress: Arc::default() }
    }
}

#[class]
impl LinkScan {
    /// `null` when cancelled, or without the types to read by.
    pub async fn run(this: Instance<Self>) -> Result<Option<Instance<Links>>, String> {
        let (archive, game, progress) = this.with(|scan| (Arc::clone(&scan.archive), scan.game.clone(), Arc::clone(&scan.progress)));
        let links = blocking(move || archive.links(&file_lists::types(&game)?, &progress).map(|links| Links { inner: Arc::new(links), archive }));
        Ok(links.await.map_err(|error| error.to_string())?.map(Instance::new))
    }

    /// From 0 to 1.
    #[getter]
    pub fn done(&self) -> f64 {
        let [done, total] = [&self.progress.files_done, &self.progress.files_total].map(|count| count.load(Ordering::Relaxed) as f64);
        if total > 0.0 { done / total } else { 0.0 }
    }

    /// Stops the reading.
    pub fn cancel(&self) {
        self.progress.cancel();
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum LinkPlace {
    Value,
    /// A game object.
    Node,
    Message,
    /// An object as a whole.
    Object,
}

fn kind_of(place: Place) -> (LinkPlace, u32) {
    match place {
        Place::Value(index) => (LinkPlace::Value, index),
        Place::Node(index) => (LinkPlace::Node, index),
        Place::Message(index) => (LinkPlace::Message, index),
        Place::Object(index) => (LinkPlace::Object, index),
    }
}

/// A place in a file.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct LinkTarget {
    pub node: u32,
    pub path: String,
    pub kind: LinkPlace,
    /// Which one in the file.
    pub index: u32,
}

impl LinkTarget {
    fn new(archive: &browser::Archive, one: &links::Use) -> Self {
        Self::at(archive, one.file, one.place)
    }

    pub(super) fn at(archive: &browser::Archive, node: u32, place: Place) -> Self {
        let (kind, index) = kind_of(place);
        Self { node, path: archive.path(node), kind, index }
    }

    pub(super) fn place(&self) -> Place {
        match self.kind {
            LinkPlace::Value => Place::Value(self.index),
            LinkPlace::Node => Place::Node(self.index),
            LinkPlace::Message => Place::Message(self.index),
            LinkPlace::Object => Place::Object(self.index),
        }
    }
}

/// A line of the list of a GUID's places: a file, or a place in the file above it.
#[derive(Debug, Clone, JsObject)]
pub struct LinkLine {
    /// Of a file, its path and how many places are in it.
    pub path: Option<String>,
    pub count: u32,
    pub kind: LinkPlace,
    /// The type and the field a value is in.
    pub type_name: Option<String>,
    pub field: Option<String>,
    /// Whether the GUID is its own there, not of something it names.
    pub defines: bool,
}

/// What the files have in common.
#[class]
pub struct Links {
    pub(super) inner: Arc<links::Links>,
    archive: Arc<browser::Archive>,
}

#[class]
impl Links {
    /// Everywhere `guid` is, file by file, the place it is of and its file first.
    pub fn uses(&self, guid: String) -> LinkUses {
        let guid = Guid::parse(&guid).unwrap_or(Guid([0; 16]));
        let (uses, definition) = (self.inner.uses(guid), self.inner.definition(guid));
        let own = definition.map(|own| (own.file, own.place));
        let mut order: Vec<u32> = (0..uses.len() as u32).collect();
        order.sort_by_key(|&at| {
            let one = &uses[at as usize];
            (own.is_none_or(|own| own.0 != one.file), own != Some((one.file, one.place)))
        });
        let mut lines = Vec::new();
        for same in order.chunk_by(|&a, &b| uses[a as usize].file == uses[b as usize].file) {
            lines.push(Line::File(uses[same[0] as usize].file, same.len() as u32));
            lines.extend(same.iter().map(|&at| Line::Use(at)));
        }
        LinkUses { links: Arc::clone(&self.inner), archive: Arc::clone(&self.archive), guid, own, lines, count: uses.len() as u32 }
    }
}

enum Line {
    /// How many places are in it.
    File(u32, u32),
    /// Which of the GUID's.
    Use(u32),
}

/// The places of a GUID as lines, read a page at a time.
#[class]
pub struct LinkUses {
    links: Arc<links::Links>,
    archive: Arc<browser::Archive>,
    guid: Guid,
    own: Option<(u32, Place)>,
    lines: Vec<Line>,
    count: u32,
}

#[class]
impl LinkUses {
    /// How many places there are.
    #[getter]
    pub fn count(&self) -> u32 {
        self.count
    }

    /// How many lines there are, those of files too.
    #[getter]
    pub fn length(&self) -> u32 {
        self.lines.len() as u32
    }

    /// The lines from `start` up to `end`.
    pub fn rows(&self, start: u32, end: u32) -> Vec<LinkLine> {
        let uses = self.links.uses(self.guid);
        let end = (end as usize).min(self.lines.len());
        let rows = self.lines[(start as usize).min(end)..end].iter().map(|line| match *line {
            Line::File(file, count) => {
                let path = Some(self.archive.path(file));
                LinkLine { path, count, kind: LinkPlace::Value, type_name: None, field: None, defines: false }
            }
            Line::Use(at) => {
                let one = &uses[at as usize];
                let field = self.links.field(one);
                LinkLine {
                    path: None,
                    count: 1,
                    kind: kind_of(one.place).0,
                    type_name: field.map(|field| browser::objects::short(&field.type_name).to_owned()),
                    field: field.map(|field| field.name.clone()),
                    defines: self.own == Some((one.file, one.place)),
                }
            }
        });
        rows.collect()
    }

    /// The lines of their files' text that the places from `start` up to `end` are on, each file read again for it;
    /// `null` for a file's own line and for what is not written.
    pub async fn text_lines(this: Instance<Self>, start: u32, end: u32) -> Result<Vec<Option<u32>>, String> {
        let (links, archive, places) = this.with(|own| {
            let uses = own.links.uses(own.guid);
            let end = (end as usize).min(own.lines.len());
            let place = |line: &Line| if let Line::Use(at) = *line { Some((uses[at as usize].file, uses[at as usize].place)) } else { None };
            let places: Vec<_> = own.lines[(start as usize).min(end)..end].iter().map(place).collect();
            (Arc::clone(&own.links), Arc::clone(&own.archive), places)
        });
        let read = move || {
            let mut out = Vec::with_capacity(places.len());
            // The line of a file parts it from the one before.
            for same in places.chunk_by(|a, b| a.map(|one| one.0) == b.map(|one| one.0)) {
                match same[0] {
                    Some((file, _)) => out.extend(links.lines(&archive, file, &same.iter().flatten().map(|one| one.1).collect::<Vec<_>>())),
                    None => out.extend(same.iter().map(|_| None)),
                }
            }
            out
        };
        blocking(read).await.map_err(|error| error.to_string())
    }

    /// The nearest line with a place, going `forward` or back from `line` on; `null` when there is none.
    pub fn place_from(&self, line: i32, forward: bool) -> Option<u32> {
        let is_place = |&at: &i32| usize::try_from(at).ok().and_then(|at| self.lines.get(at)).is_some_and(|line| matches!(line, Line::Use(_)));
        [line, if forward { line + 1 } else { line - 1 }].into_iter().find(is_place).map(|at| at as u32)
    }

    /// Where a line leads; `null` for a file's.
    pub fn target(&self, line: u32) -> Option<LinkTarget> {
        let Line::Use(at) = self.lines.get(line as usize)? else { return None };
        Some(LinkTarget::new(&self.archive, &self.links.uses(self.guid)[*at as usize]))
    }
}

/// A message in one language.
#[derive(Debug, Clone, JsObject)]
pub struct MessageText {
    pub name: String,
    pub text: String,
}

impl MessageText {
    /// Its text on one line, no longer than there is room for; its name when it has none.
    pub(super) fn label(&self) -> String {
        let source = if self.text.trim().is_empty() { &self.name } else { &self.text };
        let mut label = String::new();
        for word in source.split_whitespace() {
            if !label.is_empty() {
                label.push(' ');
            }
            label.push_str(word);
            if let Some((end, _)) = label.char_indices().nth(LABEL) {
                label.truncate(end);
                label.push('…');
                break;
            }
        }
        label
    }
}

/// Where a GUID in some place leads.
#[derive(Default)]
pub(super) struct Link {
    pub message: Option<MessageText>,
    pub leads_to: Option<LinkTarget>,
    pub others: u32,
}

/// What is known of a GUID, wherever it is.
struct Known {
    message: Option<MessageText>,
    definition: Option<links::Use>,
    count: u32,
}

/// The links as one file's objects use them: each of its GUIDs looked up once, however many lines have it.
pub(super) struct Connected {
    links: Arc<links::Links>,
    known: HashMap<Guid, Known>,
    languages: Vec<u32>,
}

impl Connected {
    pub fn new(links: Arc<links::Links>, archive: &browser::Archive, guids: Vec<Guid>, languages: Vec<u32>) -> Self {
        let mut known = HashMap::new();
        // By their file, so that each is read once.
        let mut named: HashMap<u32, Vec<(Guid, u32)>> = HashMap::new();
        for guid in guids {
            known.entry(guid).or_insert_with(|| {
                if let Some((file, index)) = links.message(guid) {
                    named.entry(file).or_default().push((guid, index));
                }
                Known { message: None, definition: links.definition(guid).copied(), count: links.uses(guid).len() as u32 }
            });
        }
        for (file, guids) in named {
            let Ok(mut file) = archive.message_file(file) else { continue };
            let language = languages.iter().find_map(|wanted| file.languages.iter().position(|has| has == wanted)).unwrap_or(0);
            for (guid, index) in guids {
                let (Some(message), Some(known)) = (file.messages.get_mut(index as usize), known.get_mut(&guid)) else { continue };
                let text = message.texts.get_mut(language).map(std::mem::take).unwrap_or_default();
                known.message = Some(MessageText { name: std::mem::take(&mut message.name), text });
            }
        }
        Self { links, known, languages }
    }

    /// The message `guid` is of.
    pub fn message(&self, guid: Guid) -> Option<&MessageText> {
        self.known.get(&guid)?.message.as_ref()
    }

    pub fn is_of(&self, links: &Arc<links::Links>, languages: &[u32]) -> bool {
        Arc::ptr_eq(&self.links, links) && self.languages == languages
    }

    /// `node` and `place` are where the GUID is.
    pub fn link(&self, archive: &browser::Archive, guid: Guid, node: u32, place: Option<Place>) -> Link {
        let (definition, count, message) = match self.known.get(&guid) {
            Some(known) => (known.definition.as_ref(), known.count, known.message.clone()),
            // One without a mark, a game object's own.
            None => (self.links.definition(guid), self.links.uses(guid).len() as u32, None),
        };
        let is_here = |one: &links::Use| one.file == node && Some(one.place) == place;
        let others = count - place.is_some_and(|place| self.links.is_at(guid, node, place)) as u32;
        let leads_to = match definition {
            // Its own is here: of the others the one there is, if there is one.
            Some(own) if !is_here(own) => Some(own),
            _ if others == 1 => self.links.uses(guid).iter().find(|one| !is_here(one)),
            _ => None,
        };
        Link { message, leads_to: leads_to.map(|one| LinkTarget::new(archive, one)), others }
    }
}
