//! What the app's TSX imports from `ree-native`: opening pak sets, browsing and exporting them. The archive, its
//! listings and their selections live here; TSX holds where the browser is (location, history) and asks for rows a
//! page at a time, so no call moves more than a page between the two sides.

mod file_lists;
mod workbench;

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use nsh_core::file_dialog::{FileFilter, OpenDialog};
use nsh_core::prelude::*;
use ree_pak_browser as browser;

use file_lists::{FileListFetch, FileLists, ReadyList};
use workbench::{Details, KindCount, PakCount, PakSummary, Preview, QueryFilter, QuerySource};

#[native_module("ree-native")]
fn native(registry: &mut Registry) {
    registry.module::<Desktop>().module::<FileLists>().class::<FileListFetch>().class::<ReadyList>()
        .class::<Archive>().class::<Listing>().class::<Export>();
}

/// System dialogs.
#[module]
pub struct Desktop;

#[module]
impl Desktop {
    /// Asks for a game folder; `null` when cancelled.
    pub async fn pick_folder() -> Result<Option<String>, String> {
        let picked = pick_paths(OpenDialog::folders()).await?;
        Ok(picked.and_then(|paths| paths.into_iter().next()).map(display))
    }

    /// Asks for pak files; `null` when cancelled.
    pub async fn pick_paks() -> Result<Option<Vec<String>>, String> {
        let dialog = OpenDialog::files().multiple(true).filter(FileFilter::new("PAK", ["pak"]));
        let picked = pick_paths(dialog).await?;
        Ok(picked.map(|paths| paths.into_iter().map(display).collect()))
    }

    /// Shows `path` in the system's file manager.
    pub async fn reveal(path: String) -> Result<(), String> {
        reveal_path(path).await
    }
}

fn display(path: PathBuf) -> String {
    path.display().to_string()
}

/// What a listing is ordered by; folders always come first.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PropEnum)]
pub enum SortKey {
    #[default]
    Name,
    Kind,
    Size,
    Pak,
}

impl From<SortKey> for browser::SortKey {
    fn from(key: SortKey) -> Self {
        match key {
            SortKey::Name => browser::SortKey::Name,
            SortKey::Kind => browser::SortKey::Kind,
            SortKey::Size => browser::SortKey::Size,
            SortKey::Pak => browser::SortKey::Pak,
        }
    }
}

/// One file or folder as a row shows it.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Row {
    /// The node, which stays the same while the archive is open.
    pub node: u32,
    pub name: String,
    pub is_dir: bool,
    /// The file kind (`tex`, `mesh`), empty for folders and unnamed files.
    pub kind: String,
    /// Uncompressed bytes; for a folder, of every file under it.
    pub size: f64,
    /// For a folder, the files under it.
    pub file_count: f64,
    /// The file name of the pak providing a file, empty for folders.
    pub pak: String,
    pub selected: bool,
    /// The containing archive path for flat lists; empty for folder lists.
    pub folder: String,
}

/// A folder as the sidebar's tree shows it.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct Folder {
    pub node: u32,
    pub name: String,
    /// The files under it, at any depth.
    pub file_count: f64,
    /// It holds folders of its own, so it expands.
    pub has_folders: bool,
}

/// A set of paks opened as one read-only tree.
#[class]
pub struct Archive {
    inner: Arc<browser::Archive>,
    choice_id: Option<String>,
}

#[derive(Debug, Clone, JsObject)]
pub struct ArchiveNaming {
    pub choice_id: Option<String>,
    pub named_files: f64,
    pub total_files: f64,
}

#[class]
impl Archive {
    /// Opens a game folder or pak files, naming files from a ready list when given.
    pub async fn open(paths: Vec<String>, list: Option<Instance<ReadyList>>) -> Result<Archive, String> {
        let list = list.map(|list| list.with(|list| list.inner.clone()));
        blocking(move || -> Result<Archive, String> {
            let inputs: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
            let paks = browser::discover(&inputs).map_err(|e| e.to_string())?;
            let inner = match &list {
                Some(list) => list.read(|reader| browser::Archive::open_with_list(&paks, Some(reader)))
                    .map_err(|error| error.to_string())?,
                None => browser::Archive::open_with_list(&paks, None),
            }.map_err(|error| error.to_string())?;
            Ok(Archive { inner: Arc::new(inner), choice_id: list.map(|list| list.choice_id) })
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Builds a new tree over the same pak handles without changing this snapshot.
    pub async fn with_file_list(this: Instance<Self>, list: Instance<ReadyList>) -> Result<Archive, String> {
        let archive = this.with(|archive| Arc::clone(&archive.inner));
        let list = list.with(|list| list.inner.clone());
        blocking(move || {
            let inner = list.read(|reader| archive.with_file_list(reader)).map_err(|error| error.to_string())?
                .map_err(|error| error.to_string())?;
            Ok(Archive { inner: Arc::new(inner), choice_id: Some(list.choice_id) })
        }).await.map_err(|error| error.to_string())?
    }

    /// Applied list ID and coverage of the winning pak entries.
    #[getter]
    pub fn naming(&self) -> ArchiveNaming {
        let (named, total) = self.inner.naming_coverage();
        ArchiveNaming { choice_id: self.choice_id.clone(), named_files: named as f64, total_files: total as f64 }
    }

    /// The paks in load order, as file paths.
    #[getter]
    pub fn paks(&self) -> Vec<String> {
        self.inner.paks().iter().map(|pak| pak.path.display().to_string()).collect()
    }

    /// The top folder.
    #[getter]
    pub fn root(&self) -> u32 {
        self.inner.root()
    }

    /// The folder holding `node`, `null` for the top folder.
    pub fn parent(&self, node: u32) -> Option<u32> {
        self.inner.parent(node)
    }

    /// The path inside the game (`natives/STM/...`), empty for the top folder.
    pub fn path(&self, node: u32) -> String {
        self.inner.path(node)
    }

    /// The node at a path (case-insensitive, `/` or `\`), `null` when there is none.
    pub fn resolve(&self, path: String) -> Option<u32> {
        self.inner.resolve(&path)
    }

    /// The row of one node.
    pub fn row(&self, node: u32) -> Option<Row> {
        row(&self.inner, node, false)
    }

    /// The folders directly under `dir`, by name.
    pub fn folders(&self, dir: u32) -> Vec<Folder> {
        self.inner.folders(dir).into_iter().filter_map(|node| {
            let info = self.inner.info(node)?;
            let has_folders = self.inner.has_folders(node);
            Some(Folder { node, name: info.name, file_count: info.file_count as f64, has_folders })
        }).collect()
    }

    /// Returns a folder, search, or pak listing. The same source and filter keep their selection.
    pub async fn query(
        this: Instance<Self>,
        source: QuerySource,
        filter: Option<QueryFilter>,
        sort: SortKey,
        descending: bool,
        keep: Option<Instance<Listing>>,
    ) -> Result<Listing, String> {
        let archive = this.with(|a| Arc::clone(&a.inner));
        let previous = keep.and_then(|keep| {
            keep.with(|listing| {
                Arc::ptr_eq(&archive, &listing.archive)
                    .then(|| (listing.query.clone(), Arc::clone(&listing.nodes), listing.selection.clone()))
            })
        });
        let query = browser::Query::new(source.into(), filter.map(Into::into));
        blocking(move || -> Result<Listing, String> {
            let result = archive.query(&query, sort.into(), descending).map_err(|error| error.to_string())?;
            let selection = query.selection(&result.nodes, previous.as_ref()
                .map(|(query, nodes, selection)| (query, nodes.as_slice(), selection)));
            let kind_counts = result.kind_counts.into_iter().map(|count| KindCount {
                kind: count.kind, count: count.count as f64,
            }).collect();
            let pak_counts = result.pak_counts.into_iter().map(|count| PakCount {
                pak: count.pak, count: count.count as f64,
            }).collect();
            Ok(Listing { archive, query, nodes: Arc::new(result.nodes), selection, kind_counts, pak_counts })
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Entry and overlay counts for each pak, in load order.
    pub fn pak_summaries(&self) -> Vec<PakSummary> {
        self.inner.pak_summaries().iter().map(Into::into).collect()
    }

    /// File metadata and older versions, or the aggregate information of a folder.
    pub fn details(&self, node: u32) -> Option<Details> {
        self.inner.details(node).map(Into::into)
    }

    /// Reads up to maxBytes of decompressed data for text and hexadecimal previews.
    pub async fn preview(this: Instance<Self>, node: u32, max_bytes: u32) -> Result<Preview, String> {
        let archive = this.with(|archive| Arc::clone(&archive.inner));
        blocking(move || archive.preview(node, max_bytes).map(Into::into).map_err(|error| error.to_string()))
            .await.map_err(|error| error.to_string())?
    }
}

/// One ordered result set and its selection; rows are read a range at a time.
#[class]
pub struct Listing {
    archive: Arc<browser::Archive>,
    query: browser::Query,
    nodes: Arc<Vec<u32>>,
    selection: browser::Selection,
    kind_counts: Vec<KindCount>,
    pak_counts: Vec<PakCount>,
}

#[class]
impl Listing {
    /// How many rows.
    #[getter]
    pub fn length(&self) -> u32 {
        self.nodes.len() as u32
    }

    /// Whether the rows are a flat result set with containing folder paths.
    #[getter]
    pub fn flat(&self) -> bool {
        self.query.flat()
    }

    /// File types in the unfiltered source, most frequent first.
    pub fn kind_counts(&self) -> Vec<KindCount> {
        self.kind_counts.clone()
    }

    /// Providing paks in the unfiltered source, most frequent first.
    pub fn pak_counts(&self) -> Vec<PakCount> {
        self.pak_counts.clone()
    }

    /// How many rows are selected.
    #[getter]
    pub fn selected_count(&self) -> u32 {
        self.selection.count() as u32
    }

    /// The row anchoring a range selection, or `null` until there is an anchor.
    #[getter]
    pub fn anchor_row(&self) -> Option<u32> {
        self.selection.anchor().map(|index| index as u32)
    }

    /// Rows `start` up to `end` (clamped to the listing).
    pub fn rows(&self, start: u32, end: u32) -> Vec<Row> {
        let end = (end as usize).min(self.nodes.len());
        let start = (start as usize).min(end);
        (start..end)
            .filter_map(|index| {
                let mut row = row(&self.archive, self.nodes[index], self.query.flat())?;
                row.selected = self.selection.contains(index);
                Some(row)
            })
            .collect()
    }

    /// The first selected node, to select again when coming back to this folder.
    pub fn first_selected(&self) -> Option<u32> {
        self.selection.iter().next().map(|index| self.nodes[index])
    }

    /// Selects row `index` alone (a plain press, the arrow keys); returns how many rows are selected.
    pub fn select(&mut self, index: u32) -> u32 {
        self.selection.select_only(index as usize);
        self.selected_count()
    }

    /// Adds row `index` to the selection or takes it out (the toggle modifier); returns how many rows are selected.
    pub fn toggle(&mut self, index: u32) -> u32 {
        self.selection.toggle(index as usize);
        self.selected_count()
    }

    /// Selects from the last pressed row to `index` (Shift); returns how many rows are selected.
    pub fn extend(&mut self, index: u32) -> u32 {
        self.selection.extend_to(index as usize);
        self.selected_count()
    }

    /// Selects every row; returns how many rows are selected.
    pub fn select_all(&mut self) -> u32 {
        self.selection.select_all();
        self.selected_count()
    }

    /// Clears the selection without moving the range anchor; returns zero.
    pub fn clear_selection(&mut self) -> u32 {
        self.selection.clear();
        0
    }

    /// Selects `node` alone; returns its row, `null` when it is not in this folder.
    pub fn select_node(&mut self, node: u32) -> Option<u32> {
        let index = self.nodes.iter().position(|&n| n == node)?;
        self.selection.select_only(index);
        Some(index as u32)
    }

    /// Freezes the selected rows for a later call to `run`.
    pub fn export_selection(&self) -> Export {
        Export {
            archive: Arc::clone(&self.archive),
            nodes: Arc::clone(&self.nodes),
            selection: Some(self.selection.clone()),
            progress: Arc::default(),
        }
    }
}

/// How far an export is.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct ExportStatus {
    pub files_done: f64,
    pub files_total: f64,
    pub bytes_done: f64,
    pub bytes_total: f64,
}

/// One sampled error from an export.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct ExportFailure {
    /// Relative to the destination.
    pub path: String,
    pub error: String,
}

/// How an export ended.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct ExportSummary {
    pub files: f64,
    pub bytes: f64,
    /// Failed files, including files skipped after a directory could not be made.
    pub failed_count: f64,
    /// A limited sample of failures.
    pub failures: Vec<ExportFailure>,
    pub cancelled: bool,
    /// Where the files went.
    pub dest: String,
}

/// Files being written out of the archive, off the UI thread.
#[class]
pub struct Export {
    archive: Arc<browser::Archive>,
    nodes: Arc<Vec<u32>>,
    selection: Option<browser::Selection>,
    progress: Arc<browser::ExportProgress>,
}

/// How often a running export reports its progress.
const PROGRESS_INTERVAL: Duration = Duration::from_millis(150);

#[class]
impl Export {
    /// Writes the files, calling `onProgress` while it does; resolves when done or cancelled.
    pub async fn run(
        this: Instance<Self>,
        dest: String,
        #[args(status)] on_progress: Callback<ExportStatus>,
    ) -> Result<ExportSummary, String> {
        let (archive, nodes, selection, progress) = this
            .with_mut(|export| {
                export.selection.take().map(|selection| {
                    (Arc::clone(&export.archive), Arc::clone(&export.nodes), selection, Arc::clone(&export.progress))
                })
            })
            .ok_or("This export has already started")?;
        let dest = PathBuf::from(dest);
        let counters = Arc::clone(&progress);
        let target = dest.clone();
        let task = blocking(move || archive.export(selection.iter().map(|index| nodes[index]), &target, &counters));
        while !task.is_finished() {
            timer(PROGRESS_INTERVAL).await;
            if !task.is_finished() {
                on_progress.post(status(&progress));
            }
        }
        let report = task.await.map_err(|e| e.to_string())?;
        Ok(ExportSummary {
            files: report.files as f64,
            bytes: report.bytes as f64,
            failed_count: report.failed_count as f64,
            failures: report.failures.into_iter().map(|f| ExportFailure { path: f.path, error: f.error }).collect(),
            cancelled: report.cancelled,
            dest: display(dest),
        })
    }

    /// Stops after the files being written; their partial copies are removed.
    pub fn cancel(&self) {
        self.progress.cancel();
    }
}

fn status(progress: &browser::ExportProgress) -> ExportStatus {
    let load = |counter: &std::sync::atomic::AtomicU64| counter.load(Ordering::Relaxed) as f64;
    ExportStatus {
        files_done: load(&progress.files_done),
        files_total: load(&progress.files_total),
        bytes_done: load(&progress.bytes_done),
        bytes_total: load(&progress.bytes_total),
    }
}

fn row(archive: &browser::Archive, node: u32, flat: bool) -> Option<Row> {
    let info = archive.info(node)?;
    let pak = info
        .pak
        .and_then(|index| archive.paks().get(index as usize))
        .and_then(|pak| pak.path.file_name())
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let kind = if info.is_dir { String::new() } else { browser::file_kind(&info.name).to_owned() };
    let folder = if flat { archive.parent(node).map(|dir| archive.path(dir)).unwrap_or_default() } else { String::new() };
    Some(Row {
        node,
        name: info.name,
        is_dir: info.is_dir,
        kind,
        size: info.size as f64,
        file_count: info.file_count as f64,
        pak,
        selected: false,
        folder,
    })
}
