//! A table as it shows: joined with others, its rows in some order, and what its values are called.
use std::{
    cmp::Ordering,
    collections::{HashMap, HashSet},
    sync::Arc,
};

use ree_formats::is_path;
use ree_rsz::Guid;

use super::{Cell, Column, Ids, Key, Table, shown};
use crate::{Archive, links::{Links, Message}};

/// A column of a table in a [`View`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ColumnId {
    /// Which of the tables: the first is what the rows are of.
    pub source: u32,
    pub column: u32,
}

#[derive(Debug, Clone, Copy)]
pub struct Sort {
    pub by: ColumnId,
    pub descending: bool,
}

#[derive(Clone)]
struct Source {
    table: Arc<Table>,
    /// The column that names its objects, and by what number each goes; `None` for the first.
    joined: Option<(ColumnId, Arc<HashMap<Key, u32>>)>,
}

/// What values are called, in one language.
#[derive(Default)]
struct Said {
    guids: HashMap<Guid, Message>,
    /// By what the numbers are of, then by the message's own name.
    numbers: HashMap<String, HashMap<String, Message>>,
}

/// A cell as it shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shown {
    Plain,
    /// The name of a number.
    Name,
    /// The text of a message.
    Message,
    Guid,
    /// The path of a file.
    File,
    /// How many objects it has.
    Objects,
}

/// Cheap to copy: what it shows is shared.
#[derive(Clone)]
pub struct View {
    /// `None` for one taken out again: the others keep their numbers.
    sources: Vec<Option<Source>>,
    said: Arc<Said>,
    ids: Arc<Ids>,
}

impl View {
    pub fn new(table: Table, ids: Arc<Ids>) -> Self {
        Self { sources: vec![Some(Source { table: Arc::new(table), joined: None })], said: Arc::default(), ids }
    }

    /// The table the rows are of.
    pub fn first(&self) -> &Arc<Table> {
        &self.sources[0].as_ref().expect("the first stays").table
    }

    fn source(&self, source: u32) -> Option<&Source> {
        self.sources.get(source as usize)?.as_ref()
    }

    pub fn table(&self, source: u32) -> Option<&Table> {
        self.source(source).map(|source| &*source.table)
    }

    pub fn column(&self, id: ColumnId) -> Option<&Column> {
        self.source(id.source)?.table.columns.get(id.column as usize)
    }

    /// The tables, each with its number and the column it is joined by.
    pub fn sources(&self) -> impl Iterator<Item = (u32, &Arc<Table>, Option<ColumnId>)> {
        self.sources.iter().zip(0..).filter_map(|(source, at)| source.as_ref().map(|source| (at, &source.table, source.joined.as_ref().map(|joined| joined.0))))
    }

    /// Puts the objects of `table` beside the values of `from` that are in its column `key`. Of several with a number the
    /// first counts. Gives the number it has among the tables.
    pub fn join(&mut self, from: ColumnId, table: Table, key: u32) -> u32 {
        let mut by_key = HashMap::with_capacity(table.rows.len());
        for row in 0..table.rows.len() as u32 {
            if let Some(key) = table.cell(row, key).key() {
                by_key.entry(key).or_insert(row);
            }
        }
        self.sources.push(Some(Source { table: Arc::new(table), joined: Some((from, Arc::new(by_key))) }));
        self.sources.len() as u32 - 1
    }

    /// Takes a joined table out, and those joined to it.
    pub fn leave(&mut self, source: u32) {
        if source == 0 {
            return;
        }
        self.sources[source as usize] = None;
        for at in source + 1..self.sources.len() as u32 {
            if self.source(at).and_then(|one| one.joined.as_ref()).is_some_and(|joined| joined.0.source == source) {
                self.leave(at);
            }
        }
    }

    /// Whether the values of a column can name objects of a table; GUIDs of messages do not.
    pub fn names_others(&self, id: ColumnId) -> bool {
        let Some(table) = self.table(id.source) else { return false };
        let column = &table.columns[id.column as usize];
        let first = || (0..table.rows.len() as u32).find_map(|row| if let Cell::Guid(guid) = table.cell(row, id.column) { Some(guid) } else { None });
        column.of.is_some() || column.has_guids && first().is_some_and(|guid| !self.said.guids.contains_key(guid))
    }

    /// The table of a column with its row that is beside `row`.
    pub fn row(&self, row: u32, source: u32) -> Option<(&Table, u32)> {
        let source = self.source(source)?;
        let Some((from, by_key)) = &source.joined else { return Some((&source.table, row)) };
        let (table, row) = self.row(row, from.source)?;
        Some((&source.table, *by_key.get(&table.cell(row, from.column).key()?)?))
    }

    pub fn cell(&self, row: u32, id: ColumnId) -> &Cell {
        self.row(row, id.source).map_or(&Cell::None, |(table, row)| table.cell(row, id.column))
    }

    /// The message that says what the cell stands for.
    pub fn message(&self, row: u32, id: ColumnId) -> Option<&Message> {
        let key = match self.cell(row, id) {
            Cell::Guid(guid) => return self.said.guids.get(guid),
            cell => cell.key()?,
        };
        let Key::Number(number) = key else { return None };
        let column = self.column(id)?;
        let of = column.of.as_deref()?;
        self.said.numbers.get(of)?.get(&self.ids.names(of)?.message(number, column.name(number))?)
    }

    pub fn shown(&self, row: u32, id: ColumnId) -> (String, Shown) {
        let cell = self.cell(row, id);
        if let Some(message) = self.message(row, id) {
            let text = if message.text.trim().is_empty() { &message.name } else { &message.text };
            let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
            // A number is as much of use as what it stands for.
            return if matches!(cell, Cell::Guid(_)) { (text, Shown::Message) } else { (format!("{text} ({})", shown(cell)), Shown::Message) };
        }
        match cell {
            Cell::Signed(_) | Cell::Unsigned(_) => {
                let name = cell.key().and_then(|key| if let Key::Number(number) = key { self.column(id)?.name(number) } else { None });
                name.map_or_else(|| (shown(cell), Shown::Plain), |name| (name.to_owned(), Shown::Name))
            }
            Cell::Guid(_) => (shown(cell), Shown::Guid),
            Cell::File(_) => (shown(cell), Shown::File),
            Cell::Text(text) if is_path(text) => (shown(cell), Shown::File),
            Cell::Objects(_) => (shown(cell), Shown::Objects),
            _ => (shown(cell), Shown::Plain),
        }
    }

    /// The rows with every word of `text` in one of `columns`, in the order of `sort`, else as they were found.
    pub fn arranged(&self, text: &str, columns: &[ColumnId], sort: Option<Sort>) -> Vec<u32> {
        let mut rows: Vec<u32> = (0..self.first().rows.len() as u32).collect();
        let words: Vec<String> = text.split_whitespace().map(str::to_lowercase).collect();
        if !words.is_empty() {
            rows.retain(|&row| {
                let mut left: Vec<&String> = words.iter().collect();
                columns.iter().any(|&id| {
                    let shown = self.shown(row, id).0.to_lowercase();
                    left.retain(|word| !shown.contains(word.as_str()));
                    left.is_empty()
                })
            });
        }
        if let Some(Sort { by, descending }) = sort {
            let mut keyed: Vec<_> = rows.into_iter().map(|row| (self.rank(row, by), row)).collect();
            // What is empty stays last either way.
            keyed.sort_by(|(a, _), (b, _)| match (a, b) {
                (Rank::Empty, Rank::Empty) => Ordering::Equal,
                (Rank::Empty, _) => Ordering::Greater,
                (_, Rank::Empty) => Ordering::Less,
                _ if descending => b.compare(a),
                _ => a.compare(b),
            });
            rows = keyed.into_iter().map(|(_, row)| row).collect();
        }
        rows
    }

    fn rank(&self, row: u32, id: ColumnId) -> Rank {
        match self.cell(row, id) {
            Cell::None => Rank::Empty,
            Cell::Bool(value) => Rank::Number(f64::from(*value)),
            Cell::Float(value) => Rank::Number(*value),
            Cell::Objects(count) => Rank::Number(f64::from(*count)),
            Cell::Signed(value) => match self.shown(row, id) {
                (name, Shown::Name) => Rank::Text(name.to_lowercase()),
                _ => Rank::Number(*value as f64),
            },
            Cell::Unsigned(value) => match self.shown(row, id) {
                (name, Shown::Name) => Rank::Text(name.to_lowercase()),
                _ => Rank::Number(*value as f64),
            },
            _ => Rank::Text(self.shown(row, id).0.to_lowercase()),
        }
    }

    /// Looks up what its values are called, in the first of `languages` there is; GUIDs by `links`.
    pub fn say(&mut self, archive: &Archive, links: Option<&Links>, languages: &[u32]) {
        let mut said = Said::default();
        if let Some(links) = links {
            said.guids = links.messages(archive, self.sources().flat_map(|(_, table, _)| table.guids()), languages);
        }
        let Some(from) = self.first().rows.first().map(|row| archive.path(row.file)) else { return };
        let numbers = self.sources().flat_map(|(_, table, _)| table.columns.iter().filter_map(|column| column.of.clone()));
        for of in numbers.collect::<HashSet<_>>() {
            let Some(names) = self.ids.names(&of) else { continue };
            let messages = names.files.iter().filter_map(|path| archive.named(&from, path).node).flat_map(|file| archive.messages(file, languages));
            said.numbers.insert(of, messages.map(|message| (message.name.clone(), message)).collect());
        }
        self.said = Arc::new(said);
    }

    /// Takes over what values are called in `other`.
    pub fn said_as(&mut self, other: &Self) {
        self.said = Arc::clone(&other.said);
    }
}

enum Rank {
    Empty,
    Number(f64),
    Text(String),
}

impl Rank {
    fn compare(&self, other: &Self) -> Ordering {
        match (self, other) {
            (Self::Number(a), Self::Number(b)) => a.total_cmp(b),
            (Self::Text(a), Self::Text(b)) => a.cmp(b),
            (a, b) => matches!(a, Self::Text(_)).cmp(&matches!(b, Self::Text(_))),
        }
    }
}
