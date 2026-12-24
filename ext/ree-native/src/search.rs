//! Text looked for in all of an archive: a list that grows while the files are read.
use super::*;
use super::links::LinkTarget;
use browser::search::{Ended, FoundFile, HitKind, Scope, TextSearch as Search, Words};
use std::sync::{Mutex, MutexGuard, PoisonError};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum TextScope {
    All,
    Messages,
    /// Texts, paths, GUIDs, and numbers by their names.
    Values,
    /// Of fields and types.
    Names,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum FoundKind {
    /// The line of a file, over those of its places.
    File,
    Message,
    Value,
    Field,
    Type,
}

/// A line of what was found: a file, or a place in the file above it.
#[derive(Debug, Clone, JsObject)]
pub struct FoundLine {
    pub kind: FoundKind,
    /// Of a file its path, of a message or a field what it is called.
    pub name: String,
    /// The part of a message or a value with the text in it.
    pub text: String,
    /// The type a value is in, without its namespace, or the whole name of the one found.
    pub type_name: String,
    /// The engine's number of a message's language.
    pub language: Option<u32>,
    pub guid: Option<String>,
    /// How many places are in the file.
    pub count: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum SearchEnd {
    Whole,
    /// There is more than is listed.
    Full,
    Cancelled,
}

#[derive(Default)]
struct Found {
    files: Vec<FoundFile>,
    /// By line its file, and which of its places it is unless it is the file's own.
    lines: Vec<(u32, Option<u32>)>,
    count: usize,
}

impl Found {
    fn add(&mut self, file: FoundFile) {
        let at = self.files.len() as u32;
        self.lines.push((at, None));
        self.lines.extend((0..file.hits.len() as u32).map(|hit| (at, Some(hit))));
        self.count += file.count;
        self.files.push(file);
    }
}

/// A search for one text, done once.
#[class]
pub struct TextSearch {
    archive: Arc<browser::Archive>,
    game: Option<String>,
    text: String,
    scope: Scope,
    languages: Vec<u32>,
    progress: Arc<browser::ExportProgress>,
    found: Arc<Mutex<Found>>,
    needs_types: bool,
}

impl TextSearch {
    pub(super) fn new(archive: Arc<browser::Archive>, text: String, scope: TextScope, languages: Vec<u32>, game: Option<String>) -> Self {
        let scope = match scope {
            TextScope::All => Scope::All,
            TextScope::Messages => Scope::Messages,
            TextScope::Values => Scope::Values,
            TextScope::Names => Scope::Names,
        };
        Self { archive, game, text, scope, languages, progress: Arc::default(), found: Arc::default(), needs_types: false }
    }

    fn found(&self) -> MutexGuard<'_, Found> {
        self.found.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[class]
impl TextSearch {
    /// Looks through the files; what it finds can be read meanwhile.
    pub async fn run(this: Instance<Self>) -> Result<SearchEnd, String> {
        let (archive, game, text, scope) = this.with(|own| (Arc::clone(&own.archive), own.game.clone(), own.text.clone(), own.scope));
        let (languages, progress, found) = this.with(|own| (own.languages.clone(), Arc::clone(&own.progress), Arc::clone(&own.found)));
        let (ended, has_types) = blocking(move || {
            let types = game.filter(|_| scope != Scope::Messages).and_then(|game| file_lists::types(&game));
            let Some(words) = Words::new(&text) else { return (Ended::Whole, true) };
            let search = Search { words: &words, scope, languages: &languages, types: types.as_ref() };
            let ended = archive.search_text(&search, &progress, |file| found.lock().unwrap_or_else(PoisonError::into_inner).add(file));
            (ended, scope == Scope::Messages || types.is_some())
        })
        .await
        .map_err(|error| error.to_string())?;
        this.with_mut(|own| own.needs_types = !has_types);
        Ok(match ended {
            Ended::Whole => SearchEnd::Whole,
            Ended::Full => SearchEnd::Full,
            Ended::Cancelled => SearchEnd::Cancelled,
        })
    }

    /// Stops looking.
    pub fn cancel(&self) {
        self.progress.cancel();
    }

    /// From 0 to 1.
    #[getter]
    pub fn done(&self) -> f64 {
        let [done, total] = [&self.progress.files_done, &self.progress.files_total].map(|count| count.load(Ordering::Relaxed) as f64);
        if total > 0.0 { done / total } else { 0.0 }
    }

    /// Whether objects were left out, as there are no types to read them by. Known once it has ended.
    #[getter]
    pub fn needs_types(&self) -> bool {
        self.needs_types
    }

    /// How many lines there are by now.
    #[getter]
    pub fn length(&self) -> u32 {
        self.found().lines.len() as u32
    }

    /// How many places there are by now, also those of a file that has too many to list.
    #[getter]
    pub fn count(&self) -> u32 {
        self.found().count as u32
    }

    /// How many files have it by now.
    #[getter]
    pub fn file_count(&self) -> u32 {
        self.found().files.len() as u32
    }

    /// The lines from `start` up to `end`.
    pub fn rows(&self, start: u32, end: u32) -> Vec<FoundLine> {
        let found = self.found();
        let end = (end as usize).min(found.lines.len());
        let rows = found.lines[(start as usize).min(end)..end].iter().map(|&(file, hit)| {
            let file = &found.files[file as usize];
            let Some(hit) = hit else {
                let name = self.archive.path(file.file);
                return FoundLine { kind: FoundKind::File, name, text: String::new(), type_name: String::new(), language: None, guid: None, count: file.count as u32 };
            };
            let hit = &file.hits[hit as usize];
            let kind = match hit.kind {
                HitKind::Message => FoundKind::Message,
                HitKind::Value => FoundKind::Value,
                HitKind::Field => FoundKind::Field,
                HitKind::Type => FoundKind::Type,
            };
            FoundLine {
                kind,
                name: hit.name.clone(),
                text: hit.text.clone(),
                type_name: if hit.kind == HitKind::Type { hit.type_name.clone() } else { browser::objects::short(&hit.type_name).to_owned() },
                language: hit.language,
                guid: hit.guid.map(|guid| guid.to_string()),
                count: 1,
            }
        });
        rows.collect()
    }

    /// The nearest line with a place, going `forward` or back from `line` on; `null` when there is none.
    pub fn place_from(&self, line: i32, forward: bool) -> Option<u32> {
        let found = self.found();
        let is_place = |&at: &i32| usize::try_from(at).ok().and_then(|at| found.lines.get(at)).is_some_and(|line| line.1.is_some());
        [line, if forward { line + 1 } else { line - 1 }].into_iter().find(is_place).map(|at| at as u32)
    }

    /// Where a line leads; a file's to its first place.
    pub fn target(&self, line: u32) -> Option<LinkTarget> {
        let found = self.found();
        let &(file, hit) = found.lines.get(line as usize)?;
        let file = &found.files[file as usize];
        Some(LinkTarget::at(&self.archive, file.file, file.hits.get(hit.unwrap_or(0) as usize)?.place))
    }
}
