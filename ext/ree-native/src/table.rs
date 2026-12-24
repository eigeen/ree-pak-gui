//! Objects of one type as a table, others joined to it by what their numbers are of.
use super::*;
use super::contents::{FileReference, ObjectDetails};
use super::links::{Connected, LinkTarget, Links};
use browser::table::{Cell, ColumnId, Ids, Shown, Sort, Table, View};
use ree_rsz::Types;

/// The reading of the objects of a type, once.
#[class]
pub struct TableScan {
    archive: Arc<browser::Archive>,
    game: String,
    type_name: String,
    progress: Arc<browser::ExportProgress>,
}

impl TableScan {
    pub(super) fn new(archive: Arc<browser::Archive>, type_name: String, game: String) -> Self {
        Self { archive, game, type_name, progress: Arc::default() }
    }
}

#[class]
impl TableScan {
    /// `null` when cancelled, or without the types to read by.
    pub async fn run(this: Instance<Self>) -> Result<Option<Instance<ObjectTable>>, String> {
        let (archive, game, type_name, progress) = this.with(|own| (Arc::clone(&own.archive), own.game.clone(), own.type_name.clone(), Arc::clone(&own.progress)));
        let read = move || {
            let types = file_lists::types(&game)?;
            let ids = Arc::new(Ids::of_game(&game));
            let table = archive.table(&type_name, &types, &ids, &progress)?;
            Some(ObjectTable::new(table, archive, types, ids))
        };
        Ok(blocking(read).await.map_err(|error| error.to_string())?.map(Instance::new))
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

/// Which column of which of the joined tables, the first being the one the rows are of.
#[derive(Debug, Clone, Copy, PartialEq, JsObject)]
pub struct TableColumnId {
    pub source: u32,
    pub column: u32,
}

impl From<TableColumnId> for ColumnId {
    fn from(id: TableColumnId) -> Self {
        Self { source: id.source, column: id.column }
    }
}

impl From<ColumnId> for TableColumnId {
    fn from(id: ColumnId) -> Self {
        Self { source: id.source, column: id.column }
    }
}

#[derive(Debug, Clone, JsObject)]
pub struct TableColumn {
    pub id: TableColumnId,
    /// The names of the fields that lead to it, with dots between.
    pub path: String,
    /// What its numbers are of, `null` when that is not known.
    pub of: Option<String>,
    /// Whether not all objects have the same.
    pub varies: bool,
    pub is_numeric: bool,
    /// Whether its values can name objects of other tables.
    pub names_others: bool,
}

/// One of the joined tables.
#[derive(Debug, Clone, JsObject)]
pub struct TableSource {
    pub source: u32,
    /// Its full name.
    pub type_name: String,
    /// The column it is joined by, `null` for the first.
    pub from: Option<TableColumnId>,
    pub columns: Vec<TableColumn>,
}

/// A table that can be joined.
#[derive(Debug, Clone, JsObject)]
pub struct TableTarget {
    pub type_name: String,
    /// The path of the column with the numbers of its objects.
    pub key: String,
    pub count: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum CellKind {
    Plain,
    /// The name of a number.
    Enum,
    /// The text of a message.
    Message,
    Guid,
    /// Leads to a file of the archive.
    File,
    /// So many objects.
    Objects,
}

/// Cells row by row.
#[derive(Debug, Clone, JsObject)]
pub struct TableCells {
    pub rows: Vec<Vec<String>>,
    pub kinds: Vec<Vec<CellKind>>,
}

/// A cell, or the object it is of when it has nothing.
#[derive(Debug, Clone, JsObject)]
pub struct TablePlace {
    pub details: ObjectDetails,
    /// Where it is in its file.
    pub at: LinkTarget,
    /// Whether that is a list of objects.
    pub is_list: bool,
}

/// The objects of a type or of a list as rows, with those of other types beside them.
#[class]
pub struct ObjectTable {
    view: View,
    /// The rows that show, in their order.
    order: Vec<u32>,
    archive: Arc<browser::Archive>,
    types: Arc<Types>,
    ids: Arc<Ids>,
    links: Option<Arc<browser::links::Links>>,
    languages: Vec<u32>,
}

impl ObjectTable {
    pub(super) fn new(table: Table, archive: Arc<browser::Archive>, types: Arc<Types>, ids: Arc<Ids>) -> Self {
        let order = (0..table.rows.len() as u32).collect();
        Self { view: View::new(table, Arc::clone(&ids)), order, archive, types, ids, links: None, languages: Vec::new() }
    }
}

#[class]
impl ObjectTable {
    /// How many objects there are.
    #[getter]
    pub fn count(&self) -> u32 {
        self.view.first().rows.len() as u32
    }

    /// Whether these are all: there are more than can be held.
    #[getter]
    pub fn whole(&self) -> bool {
        self.view.first().is_whole
    }

    /// How many rows show.
    #[getter]
    pub fn length(&self) -> u32 {
        self.order.len() as u32
    }

    /// The joined tables, the one the rows are of first.
    pub fn sources(&self) -> Vec<TableSource> {
        let source = |(source, table, from): (u32, &Arc<Table>, Option<ColumnId>)| TableSource {
            source,
            type_name: table.type_name.clone(),
            from: from.map(Into::into),
            columns: table.columns.iter().zip(0..).map(|(column, at)| TableColumn {
                id: TableColumnId { source, column: at },
                path: column.path.clone(),
                of: column.of.clone(),
                varies: column.varies,
                is_numeric: column.is_numeric,
                names_others: self.view.names_others(ColumnId { source, column: at }),
            }).collect(),
        };
        self.view.sources().map(source).collect()
    }

    /// The rows from `start` up to `end`.
    pub fn cells(&self, start: u32, end: u32, columns: Vec<TableColumnId>) -> TableCells {
        let end = (end as usize).min(self.order.len());
        let mut cells = TableCells { rows: Vec::new(), kinds: Vec::new() };
        for &row in &self.order[(start as usize).min(end)..end] {
            let shown = columns.iter().map(|&id| {
                let (text, shown) = self.view.shown(row, id.into());
                let kind = match shown {
                    Shown::Plain => CellKind::Plain,
                    Shown::Name => CellKind::Enum,
                    Shown::Message => CellKind::Message,
                    Shown::Guid => CellKind::Guid,
                    Shown::File => CellKind::File,
                    Shown::Objects => CellKind::Objects,
                };
                (text, kind)
            });
            let (texts, kinds) = shown.unzip();
            cells.rows.push(texts);
            cells.kinds.push(kinds);
        }
        cells
    }

    /// The rows from `start` up to `end` as text to paste into a spreadsheet.
    pub fn copied(&self, start: u32, end: u32, columns: Vec<TableColumnId>) -> String {
        let end = (end as usize).min(self.order.len());
        // What parts cells and rows cannot be in them.
        let cell = |row, id: TableColumnId| self.view.shown(row, id.into()).0.replace(['\t', '\r', '\n'], " ");
        let rows = self.order[(start as usize).min(end)..end].iter().map(|&row| columns.iter().map(|&id| cell(row, id)).collect::<Vec<_>>().join("\t"));
        rows.collect::<Vec<_>>().join("\n")
    }

    /// Has the rows show that have all words of `text` in one of `columns`, in the order of the column `by`.
    pub async fn arrange(this: Instance<Self>, text: String, columns: Vec<TableColumnId>, by: Option<TableColumnId>, descending: bool) -> Result<(), String> {
        let view = this.with(|own| own.view.clone());
        let columns: Vec<_> = columns.into_iter().map(Into::into).collect();
        let sort = by.map(|by| Sort { by: by.into(), descending });
        let order = blocking(move || view.arranged(&text, &columns, sort)).await.map_err(|error| error.to_string())?;
        this.with_mut(|own| own.order = order);
        Ok(())
    }

    /// Looks up what values are called in the first of `languages` there is; what GUIDs are of only by `links`.
    pub async fn name(this: Instance<Self>, links: Option<Instance<Links>>, languages: Vec<u32>) -> Result<(), String> {
        let links = links.map(|links| links.with(|links| Arc::clone(&links.inner)));
        let (mut view, archive) = this.with_mut(|own| {
            (own.links, own.languages) = (links.clone(), languages.clone());
            (own.view.clone(), Arc::clone(&own.archive))
        });
        let named = blocking(move || {
            view.say(&archive, links.as_deref(), &languages);
            view
        });
        let named = named.await.map_err(|error| error.to_string())?;
        this.with_mut(|own| own.view.said_as(&named));
        Ok(())
    }

    /// The tables whose objects the values of a column name.
    pub async fn targets(this: Instance<Self>, column: TableColumnId) -> Result<Vec<TableTarget>, String> {
        let (view, archive, types, ids, links) = this.with(|own| (own.view.clone(), Arc::clone(&own.archive), Arc::clone(&own.types), Arc::clone(&own.ids), own.links.clone()));
        let found = blocking(move || {
            let table = view.table(column.source)?;
            let naming = table.naming(column.column)?;
            let targets = archive.targets(&naming, &types, &ids, links.as_deref(), &Default::default())?;
            // Itself it is beside already.
            let is_own = |one: &browser::table::Target| one.type_name == table.type_name && one.key == table.columns[column.column as usize].path;
            Some(targets.into_iter().filter(|one| !is_own(one)).collect::<Vec<_>>())
        });
        let found = found.await.map_err(|error| error.to_string())?.unwrap_or_default();
        Ok(found.into_iter().map(|one| TableTarget { type_name: one.type_name, key: one.key, count: one.count as u32 }).collect())
    }

    /// Puts the objects of `target` beside what the values of `from` name; gives the number of the joined table.
    pub async fn join(this: Instance<Self>, from: TableColumnId, target: TableTarget) -> Result<Option<u32>, String> {
        let (mut view, archive, types, ids) = this.with(|own| (own.view.clone(), Arc::clone(&own.archive), Arc::clone(&own.types), Arc::clone(&own.ids)));
        let (links, languages) = this.with(|own| (own.links.clone(), own.languages.clone()));
        let joined = blocking(move || {
            let table = archive.table(&target.type_name, &types, &ids, &Default::default())?;
            let key = table.column(&target.key)?;
            let source = view.join(from.into(), table, key);
            view.say(&archive, links.as_deref(), &languages);
            Some((view, source))
        });
        let Some((view, source)) = joined.await.map_err(|error| error.to_string())? else { return Ok(None) };
        this.with_mut(|own| own.view = view);
        Ok(Some(source))
    }

    /// Takes a joined table out, and those joined to it.
    pub fn leave(&mut self, source: u32) {
        self.view.leave(source);
    }

    /// What there is to know about a cell; `null` where no object is.
    pub fn place(&self, row: u32, column: TableColumnId) -> Option<TablePlace> {
        let row = *self.order.get(row as usize)?;
        let id = ColumnId::from(column);
        let (table, own_row) = self.view.row(row, id.source)?;
        let file = table.rows[own_row as usize].file;
        let place = table.place(own_row, id.column);
        let at = LinkTarget::at(&self.archive, file, place);
        let cell = table.cell(own_row, id.column);
        let number = match cell {
            Cell::Signed(value) => Some(value.to_string()),
            Cell::Unsigned(value) => Some(value.to_string()),
            _ => None,
        };
        let (text, shown) = self.view.shown(row, id);
        let guid = if let Cell::Guid(guid) = cell { Some(*guid) } else { None };
        let link = match (guid, &self.links) {
            (Some(guid), Some(links)) => Connected::new(Arc::clone(links), &self.archive, vec![guid], self.languages.clone()).link(&self.archive, guid, file, Some(place)),
            _ => Default::default(),
        };
        let has_name = number.is_some() && shown != Shown::Plain;
        let message = self.view.message(row, id).map(|message| message.clone().into());
        let details = ObjectDetails {
            value: Some(if let Some(guid) = guid { guid.to_string() } else { text }),
            type_name: if number.is_some() { table.columns[id.column as usize].of.clone() } else { None },
            number: number.filter(|_| has_name && shown != Shown::Message),
            file: (shown == Shown::File).then(|| match cell {
                Cell::Text(path) | Cell::File(path) => FileReference::from(&self.archive.named(&at.path, path)),
                _ => unreachable!("only those show as files"),
            }),
            guid: guid.map(|guid| guid.to_string()),
            color: None,
            object_type: None,
            written_at: None,
            list: None,
            link: None,
            message,
            leads_to: link.leads_to,
            others: link.others,
        };
        Some(TablePlace { details, at, is_list: matches!(cell, Cell::Objects(_)) })
    }
}
