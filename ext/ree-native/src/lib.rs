//! What the app's TSX imports from `ree-native`: opening pak sets, browsing and exporting them. The archive, its
//! listings and their selections live here; TSX holds where the browser is (location, history) and asks for rows a
//! page at a time, so no call moves more than a page between the two sides.

mod contents;
mod file_lists;
mod fonts;
mod jobs;
mod links;
mod search;
mod logs;
use jobs::{OutputJob, Repack, RepackPlan, RepackPreparation};
mod sound;
mod storage;
mod table;
mod model;
mod texture;
mod workbench;
mod zoom;

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use nsh_core::file_dialog::{FileFilter, OpenDialog};
use nsh_core::prelude::*;
use ree_pak_browser as browser;

use file_lists::{FileListFetch, FileLists, ReadyList};
use texture::{Channels, Texture, TextureImage};
use workbench::{Details, FindResult, KindCount, PakCount, PakSummary, Preview, QueryFilter, QuerySource};

#[native_module("ree-native")]
fn native(registry: &mut Registry) {
    use nsh_gpu::GpuRegistry;
    registry.module::<logs::Logs>().module::<storage::StorageLocation>().module::<fonts::Fonts>().module::<zoom::Zoom>();
    registry.class::<model::ModelOpen>().class::<model::Model>().class::<model::MotionsOpen>().class::<model::Motions>()
        .gpu_renderer("ree/model", model::Renderer::default);
    registry.module::<sound::AudioCache>().module::<sound::Vgmstream>().class::<sound::VgmstreamInstall>()
        .class::<sound::BankOpen>().class::<sound::SoundBank>().class::<sound::AudioPreview>().class::<sound::AudioClip>();
    registry.module::<Repack>().class::<RepackPreparation>().class::<RepackPlan>().class::<OutputJob>();
    registry.module::<Desktop>().module::<FileLists>().class::<FileListFetch>().class::<ReadyList>()
        .class::<Archive>().class::<Listing>().class::<Export>()
        .class::<contents::Contents>().class::<links::LinkScan>().class::<links::Links>().class::<links::LinkUses>().class::<table::TableScan>().class::<table::ObjectTable>()
        .class::<search::TextSearch>()
        .class::<Texture>().register::<TextureImage>().register::<fonts::AppFonts>();
}

/// System dialogs.
#[module]
pub struct Desktop;

#[module]
impl Desktop {
    /// Asks for a folder, showing `start` first when given; `null` when cancelled.
    pub async fn pick_folder(start: Option<String>) -> Result<Option<String>, String> {
        let dialog = match start {
            Some(start) => OpenDialog::folders().directory(start),
            None => OpenDialog::folders(),
        };
        let picked = pick_paths(dialog).await?;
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

    /// Opens folder `path` in the system's file manager, making it first when it is not there yet.
    pub async fn open_folder(path: String) -> Result<(), String> {
        std::fs::create_dir_all(&path).map_err(|error| error.to_string())?;
        open_path(path).await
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
    /// For a folder, the files and folders directly in it.
    pub child_count: u32,
    /// The file name of the pak providing a file, empty for folders.
    pub pak: String,
    /// The containing archive path for flat lists; empty for folder lists.
    pub folder: String,
    /// How deep the row is in a folder listing's outline: 0 for the folder's own items.
    pub depth: u32,
    /// A folder opened in place, its items listed under it.
    pub expanded: bool,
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

/// Whether `node` opens in the viewer: a texture, a model, sound, or a file whose contents are listed.
fn is_viewable(archive: &browser::Archive, node: u32) -> bool {
    archive.is_texture(node) || archive.is_model(node) || archive.is_sound_bank(node) || archive.has_contents(node)
}

#[class]
impl Archive {
    /// Whether this file opens in the viewer.
    pub fn is_viewable(&self, node: u32) -> bool { is_viewable(&self.inner, node) }

    /// Whether this file has a versioned mesh extension.
    pub fn is_model(&self, node: u32) -> bool { self.inner.is_model(node) }

    /// Prepare LOD0 and its albedo textures for the chosen resolution.
    pub fn model(&self, node: u32, resolution: model::Resolution) -> model::ModelOpen {
        model::ModelOpen::new(self.inner.clone(), node, resolution)
    }

    /// The motion files to choose from for a model, the likeliest first.
    pub async fn motion_files(this: Instance<Self>, model: u32) -> Result<Vec<model::MotionFile>, String> {
        let archive = this.with(|archive| archive.inner.clone());
        blocking(move || model::motion_files(&archive, model)).await.map_err(|error| error.to_string())
    }

    /// Prepare a motion file for a model.
    pub fn motions(&self, model: u32, file: u32) -> model::MotionsOpen { model::MotionsOpen::new(self.inner.clone(), model, file) }

    /// Whether this node has a Wwise container extension.
    pub fn is_sound_bank(&self, node: u32) -> bool { self.inner.is_sound_bank(node) }

    /// Index banks during the cancellable scan, then export into one folder per bank.
    pub fn export_banks(&self, nodes: Vec<u32>, dest: String, format: sound::AudioFormat) -> OutputJob {
        OutputJob::banks(sound::BankSelection { archive: self.inner.clone(), nodes, dest: dest.into(), format })
    }

    /// Prepare a cancellable bank index lookup.
    pub fn sound_bank(&self, node: u32) -> sound::BankOpen { sound::BankOpen::new(self.inner.clone(), node) }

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

    /// Rebuild the overlay off the UI thread, using indices in the current order.
    pub async fn reordered(this: Instance<Self>, order: Vec<u32>) -> Result<Archive, String> {
        let (archive, choice_id) = this.with(|a| (a.inner.clone(), a.choice_id.clone()));
        blocking(move || {
            let inner = archive.reordered(&order).map_err(|e| e.to_string())?;
            Ok(Archive { inner: Arc::new(inner), choice_id })
        }).await.map_err(|e| e.to_string())?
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

    /// The folder to go up to from `node`: past those that hold only the way to it, listed as one row with it.
    pub fn folder_above(&self, node: u32) -> Option<u32> {
        self.inner.folder_above(node)
    }

    /// The files whose names hold every word of `text`, the best `limit` of them in order.
    pub async fn find_files(this: Instance<Self>, text: String, limit: u32) -> Result<Vec<Row>, String> {
        let archive = this.with(|archive| Arc::clone(&archive.inner));
        blocking(move || archive.find_files(&text, limit as usize).into_iter().filter_map(|node| row(&archive, node, true)).collect())
            .await
            .map_err(|error| error.to_string())
    }

    /// The file of a hash as `details` gives it, whatever it is named; `null` when no pak has it.
    pub fn node_of_hash(&self, hash: String) -> Option<u32> {
        self.inner.node_of_hash(u64::from_str_radix(&hash, 16).ok()?)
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

    /// Returns a folder, search, or pak listing; a folder listing shows the `expanded` folders opened in place. The
    /// same source and filter keep their selection.
    pub async fn query(
        this: Instance<Self>,
        source: QuerySource,
        filter: Option<QueryFilter>,
        sort: SortKey,
        descending: bool,
        expanded: Vec<u32>,
        keep: Option<Instance<Listing>>,
    ) -> Result<Listing, String> {
        let archive = this.with(|a| Arc::clone(&a.inner));
        let previous = keep.and_then(|keep| {
            keep.with(|listing| {
                Arc::ptr_eq(&archive, &listing.archive)
                    .then(|| (listing.query.clone(), Arc::clone(&listing.nodes), listing.selection.clone()))
            })
        });
        let query = browser::Query::new(source.into(), filter.map(Into::into)).with_expanded(expanded);
        blocking(move || -> Result<Listing, String> {
            let result = archive.query(&query, sort.into(), descending).map_err(|error| error.to_string())?;
            let selection = archive.carry_selection(&query, &result.nodes, previous.as_ref()
                .map(|(query, nodes, selection)| (query, nodes.as_slice(), selection)));
            let kind_counts = result.kind_counts.into_iter().map(|count| KindCount {
                kind: count.kind, count: count.count as f64,
            }).collect();
            let pak_counts = result.pak_counts.into_iter().map(|count| PakCount {
                pak: count.pak, count: count.count as f64,
            }).collect();
            Ok(Listing {
                archive,
                query,
                nodes: Arc::new(result.nodes),
                chains: result.chains,
                matched_folders: result.matched_folders,
                depths: result.depths,
                box_base: browser::Selection::new(0),
                selection,
                kind_counts,
                pak_counts,
            })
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

    /// Finds where the GUIDs in the archive's files lead, objects read by the downloaded types of `game`.
    pub fn link_scan(&self, game: String) -> links::LinkScan {
        links::LinkScan::new(Arc::clone(&self.inner), game)
    }

    /// Finds every object of the type `type_name`, read by the downloaded types of `game`.
    pub fn table_scan(&self, type_name: String, game: String) -> table::TableScan {
        table::TableScan::new(Arc::clone(&self.inner), type_name, game)
    }

    /// Prepares a search for `text` in all messages and objects, messages rather shown in the first of `languages`,
    /// objects read by the downloaded types of `game`.
    pub fn text_search(&self, text: String, scope: search::TextScope, languages: Vec<u32>, game: Option<String>) -> search::TextSearch {
        search::TextSearch::new(Arc::clone(&self.inner), text, scope, languages, game)
    }

    /// Reads the whole of file `node` for what it lists: messages, materials, motions, objects, or the files it names.
    /// Objects are read by the downloaded types of `game`.
    pub async fn contents(this: Instance<Self>, node: u32, game: Option<String>) -> Result<contents::Contents, String> {
        let archive = this.with(|archive| Arc::clone(&archive.inner));
        blocking(move || contents::Contents::read(archive, node, || file_lists::types(&game?))).await.map_err(|error| error.to_string())?
    }

    /// Decodes texture `node` at its largest mip within `maxSize` pixels a side, from its streamed copy when that is
    /// larger, showing `channels` (`auto` when left out); rejects with why when it cannot.
    pub async fn texture(this: Instance<Self>, node: u32, max_size: u32, channels: Option<Channels>) -> Result<Texture, String> {
        let archive = this.with(|archive| Arc::clone(&archive.inner));
        let texture = blocking(move || archive.texture(node, max_size).map_err(|error| error.to_string()))
            .await
            .map_err(|error| error.to_string())??;
        Ok(Texture::new(texture, channels.unwrap_or_default()))
    }

    /// A thumbnail of texture or model `node` within `maxSize` pixels a side: the texture from its own mips, the model
    /// drawn as the preview first shows it.
    pub async fn thumbnail(this: Instance<Self>, node: u32, max_size: u32) -> Result<Texture, String> {
        let archive = this.with(|archive| Arc::clone(&archive.inner));
        let texture = blocking(move || {
            if archive.is_model(node) {
                return model::thumbnail(&archive, node, max_size);
            }
            archive.thumbnail(node, max_size).map_err(|error| error.to_string())
        })
            .await
            .map_err(|error| error.to_string())??;
        Ok(Texture::new(texture, Channels::Auto))
    }
}

/// One ordered result set and its selection; rows are read a range at a time.
#[class]
pub struct Listing {
    archive: Arc<browser::Archive>,
    query: browser::Query,
    nodes: Arc<Vec<u32>>,
    /// Each row's depth in a folder listing's outline; empty for flat listings.
    depths: Vec<u16>,
    chains: browser::FolderChains,
    matched_folders: browser::MatchedFolders,
    selection: browser::Selection,
    /// The selection a drag's box began on, which each step of the box adds its rows to.
    box_base: browser::Selection,
    kind_counts: Vec<KindCount>,
    pak_counts: Vec<PakCount>,
}

impl Listing {
    /// Whether `node` has a thumbnail: a texture or a model.
    fn has_thumbnail(&self, node: u32) -> bool {
        self.archive.is_texture(node) || self.archive.is_model(node)
    }
}

#[class]
impl Listing {
    /// How many rows.
    #[getter]
    pub fn length(&self) -> u32 {
        self.nodes.len() as u32
    }

    /// How many items the place holds: for a folder, its own, not those of the folders opened in it.
    #[getter]
    pub fn item_count(&self) -> u32 {
        if self.depths.is_empty() {
            return self.nodes.len() as u32;
        }
        self.depths.iter().filter(|&&depth| depth == 0).count() as u32
    }

    /// Whether the rows are a flat result set with containing folder paths.
    #[getter]
    pub fn flat(&self) -> bool {
        self.query.flat()
    }

    /// File types in the source (after intersection when filtering by text), most frequent first.
    pub fn kind_counts(&self) -> Vec<KindCount> {
        self.kind_counts.clone()
    }

    /// Providing paks in the source (after intersection when filtering by text), most frequent first.
    pub fn pak_counts(&self) -> Vec<PakCount> {
        self.pak_counts.clone()
    }

    /// Folder paths to open for text matches, or null when over the expansion budget.
    pub fn matched_folders(&self, limit: u32) -> Option<Vec<u32>> {
        self.matched_folders.collect(&self.archive, limit)
    }

    /// First matching row indices and the full hit count in this outline.
    pub fn find(&self, text: String, limit: u32) -> FindResult {
        let (rows, total) = self.archive.find_rows(&self.nodes, &self.chains, &text, limit);
        FindResult { rows, total }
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
                let node = self.nodes[index];
                let mut row = row(&self.archive, node, self.query.flat())?;
                row.depth = self.depths.get(index).copied().unwrap_or(0).into();
                row.expanded = row.is_dir && self.query.is_expanded(node);
                if let Some(&first) = self.chains.get(&node) {
                    row.name = self.archive.chain_name(first, node);
                }
                Some(row)
            })
            .collect()
    }

    /// Whether row `index` is selected.
    pub fn is_selected(&self, index: u32) -> bool {
        self.selection.contains(index as usize)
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

    /// Starts a drag's box: it adds to the selection with `additive` (a modifier held), else replaces it.
    pub fn begin_box(&mut self, additive: bool) {
        self.box_base = if additive { self.selection.clone() } else { browser::Selection::new(self.nodes.len()) };
    }

    /// Selects rows `start` up to `end` besides what the box began on; returns how many rows are selected.
    pub fn box_to(&mut self, start: u32, end: u32) -> u32 {
        self.selection.select_box(&self.box_base, start as usize, end as usize);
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

    /// The row of `node`, or of the chain of folders it is in; `null` when the listing does not show it.
    pub fn row_of(&self, node: u32) -> Option<u32> {
        let row = |node| self.nodes.iter().position(|&n| n == node).map(|index| index as u32);
        row(node).or_else(|| row(self.archive.listed_as(node)))
    }

    /// The row of the folder opened in place that row `index` is listed under, `null` at the outline's top level.
    pub fn parent_row(&self, index: u32) -> Option<u32> {
        let depth = *self.depths.get(index as usize)?;
        self.depths[..index as usize].iter().rposition(|&d| d < depth).map(|row| row as u32)
    }

    /// The end of the rows listed under row `index` (a folder opened in place): `index + 1` when there are none.
    pub fn subtree_end(&self, index: u32) -> u32 {
        let Some(&depth) = self.depths.get(index as usize) else { return index + 1 };
        let after = &self.depths[index as usize + 1..];
        index + 1 + after.iter().position(|&d| d <= depth).unwrap_or(after.len()) as u32
    }

    /// Selects `node` alone; returns its row, `null` when it is not in this folder.
    pub fn select_node(&mut self, node: u32) -> Option<u32> {
        let index = self.row_of(node)?;
        self.selection.select_only(index as usize);
        Some(index)
    }

    /// Bank actions apply only when every selected row is an audio bank.
    pub fn selection_is_banks(&self) -> bool {
        self.selection.iter().all(|i| self.archive.is_sound_bank(self.nodes[i]))
    }

    /// Freeze the selected node IDs before opening a destination picker.
    pub fn selected_nodes(&self) -> Vec<u32> {
        self.selection.iter().map(|i| self.nodes[i]).collect()
    }

    /// The archive paths of the selected rows, in listing order.
    pub fn selected_paths(&self) -> Vec<String> {
        self.selection.iter().map(|index| self.archive.path(self.nodes[index])).collect()
    }

    /// The share of the place's own files (not those of folders opened in it) that have thumbnails, 0 with no files.
    #[getter]
    pub fn thumbnail_share(&self) -> f64 {
        let (mut files, mut shown) = (0u32, 0u32);
        for (index, &node) in self.nodes.iter().enumerate() {
            if self.depths.get(index).is_some_and(|&depth| depth > 0) || self.archive.is_dir(node) {
                continue;
            }
            files += 1;
            shown += u32::from(self.has_thumbnail(node));
        }
        if files == 0 { 0.0 } else { f64::from(shown) / f64::from(files) }
    }

    /// The rows of files that open in the viewer, in order: what it steps through.
    pub fn viewable_rows(&self) -> Vec<u32> {
        (0..self.nodes.len() as u32).filter(|&index| is_viewable(&self.archive, self.nodes[index as usize])).collect()
    }

    /// Whether the selection holds a texture or a folder, which may: what an export as PNG writes.
    pub fn selection_has_textures(&self) -> bool {
        self.selection.iter().any(|index| {
            let node = self.nodes[index];
            self.archive.is_dir(node) || self.archive.is_texture(node)
        })
    }

    /// Whether the selection holds a model or a folder, which may: what an export as glTF or FBX writes.
    pub fn selection_has_models(&self) -> bool {
        self.selection.iter().any(|index| {
            let node = self.nodes[index];
            self.archive.is_dir(node) || self.archive.is_model(node)
        })
    }

    /// Whether the selection holds a scene, a prefab, user data or a folder, which may: what an export as JSON writes.
    pub fn selection_has_objects(&self) -> bool {
        self.selection.iter().any(|index| {
            let node = self.nodes[index];
            self.archive.is_dir(node) || self.archive.is_objects(node)
        })
    }

    /// What the filter leaves in the folder `node`, at any depth: what exporting it writes.
    pub fn folder_totals(&self, node: u32) -> FolderTotals {
        let (files, size) = self.query.shown(&self.matched_folders).totals(&self.archive, node);
        FolderTotals { files: files as f64, size: size as f64 }
    }

    /// Freezes the selected rows, folders with what the filter leaves in them, for a later call to `scan` and `run`.
    pub fn export_selection(&self, layout: ExportLayout, format: Option<ExportFormat>) -> Export {
        Export {
            archive: Arc::clone(&self.archive),
            nodes: Arc::clone(&self.nodes),
            selection: Some(self.selection.clone()),
            options: browser::ExportOptions {
                layout: layout.into(),
                format: format.unwrap_or_default().into(),
                shown: self.query.shown(&self.matched_folders),
                ..Default::default()
            },
            conflicts: Arc::default(),
            progress: Arc::default(),
            game: None,
        }
    }
}

/// The files in a folder and their size.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct FolderTotals {
    pub files: f64,
    pub size: f64,
}

/// Where the selected items go under the destination.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PropEnum)]
pub enum ExportLayout {
    /// Each at the destination's top.
    #[default]
    Selection,
    /// Under the folders it is in within the archive.
    FullPath,
}

impl From<ExportLayout> for browser::ExportLayout {
    fn from(layout: ExportLayout) -> Self {
        match layout {
            ExportLayout::Selection => browser::ExportLayout::Selection,
            ExportLayout::FullPath => browser::ExportLayout::FullPath,
        }
    }
}

/// What each exported file is written as.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PropEnum)]
pub enum ExportFormat {
    /// As the archive holds it.
    #[default]
    Raw,
    /// Textures only, each as a full-size PNG.
    Png,
    /// Textures as DDS with a DX10 header, other files unchanged.
    Dds,
    /// Models only, each as binary glTF with its textures and skeleton.
    Glb,
    /// The same as FBX.
    Fbx,
    /// Scenes, prefabs and user data only, each as JSON; needs `readBy`.
    Json,
}

impl From<ExportFormat> for browser::ExportFormat {
    fn from(format: ExportFormat) -> Self {
        match format {
            ExportFormat::Raw => browser::ExportFormat::Raw,
            ExportFormat::Png => browser::ExportFormat::Png,
            ExportFormat::Dds => browser::ExportFormat::Dds,
            ExportFormat::Glb => browser::ExportFormat::Glb,
            ExportFormat::Fbx => browser::ExportFormat::Fbx,
            ExportFormat::Json => browser::ExportFormat::Json,
        }
    }
}

/// A file at the destination that an export would replace.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct ExportConflict {
    /// Relative to the destination.
    pub path: String,
    /// The archive file's size.
    pub size: f64,
    pub existing_size: f64,
    /// When the existing file last changed, in milliseconds since 1970; `null` when the system does not say.
    pub existing_modified: Option<f64>,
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
    /// Files left as they were (`run`'s `skip`).
    pub skipped: f64,
    /// A limited sample of the textures that written models go without.
    pub incomplete: Vec<ExportFailure>,
    pub cancelled: bool,
    /// Where the files went.
    pub dest: String,
}

/// The other part of a file being exported.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct OtherPart {
    /// Inside the game.
    pub path: String,
    pub size: f64,
}

/// Files being written out of the archive, off the UI thread.
#[class]
pub struct Export {
    archive: Arc<browser::Archive>,
    nodes: Arc<Vec<u32>>,
    selection: Option<browser::Selection>,
    /// Where and as what the files go; `run` fills in what to skip and replace.
    options: browser::ExportOptions,
    /// What the last `scan` found, which `run`'s `skip` indexes.
    conflicts: Arc<Vec<browser::ExportConflict>>,
    progress: Arc<browser::ExportProgress>,
    /// Whose downloaded types objects are read by.
    game: Option<String>,
}

/// How often a running export reports its progress.
const PROGRESS_INTERVAL: Duration = Duration::from_millis(150);

#[class]
impl Export {
    /// The files' parts that would be left behind, kept at their other path, plain or `streaming`. None for textures
    /// and models written as another format, which are put together from both.
    pub async fn other_parts(this: Instance<Self>) -> Result<Vec<OtherPart>, String> {
        let (archive, nodes, selection, options) = this
            .with(|export| {
                let selection = export.selection.clone()?;
                Some((Arc::clone(&export.archive), Arc::clone(&export.nodes), selection, export.options.clone()))
            })
            .ok_or("This export has already started")?;
        if options.format != browser::ExportFormat::Raw {
            return Ok(Vec::new());
        }
        blocking(move || {
            archive
                .missing_parts(selection.iter().map(|index| nodes[index]), &options.shown)
                .into_iter()
                .filter_map(|node| Some(OtherPart { path: archive.path(node), size: archive.info(node)?.size as f64 }))
                .collect()
        })
        .await
        .map_err(|error| error.to_string())
    }

    /// Reads objects by the downloaded types of `game`.
    pub fn read_by(&mut self, game: String) {
        self.game = Some(game);
    }

    /// Writes the other parts too.
    pub fn include_other_parts(&mut self) {
        self.options.other_parts = true;
    }

    /// Looks for files at `dest` that the export would replace; resolves to how many, read with `conflicts`, or to
    /// null once `cancel` stops it.
    pub async fn scan(this: Instance<Self>, dest: String) -> Result<Option<f64>, String> {
        let (archive, nodes, selection, options, progress) = this
            .with(|export| {
                export.selection.clone().map(|selection| {
                    (Arc::clone(&export.archive), Arc::clone(&export.nodes), selection, export.options.clone(), Arc::clone(&export.progress))
                })
            })
            .ok_or("This export has already started")?;
        let found = blocking(move || {
            archive.export_conflicts(selection.iter().map(|index| nodes[index]), &PathBuf::from(dest), &options, &progress)
        })
        .await
        .map_err(|e| e.to_string())?;
        let Some(found) = found else { return Ok(None) };
        let count = found.len() as f64;
        this.with_mut(|export| export.conflicts = Arc::new(found));
        Ok(Some(count))
    }

    /// The conflicts `start` to `end` that the last `scan` found.
    pub fn conflicts(&self, start: u32, end: u32) -> Vec<ExportConflict> {
        let end = (end as usize).min(self.conflicts.len());
        let start = (start as usize).min(end);
        self.conflicts[start..end]
            .iter()
            .map(|conflict| ExportConflict {
                path: conflict.path.clone(),
                size: conflict.size as f64,
                existing_size: conflict.existing_size as f64,
                existing_modified: conflict
                    .existing_modified
                    .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|since| since.as_millis() as f64),
            })
            .collect()
    }

    /// Writes the files, leaving the conflicts at the indexes in `skip` as they are and replacing the others, and
    /// calling `onProgress` while it does; resolves when done or cancelled. A file found in a target's place that
    /// `scan` did not list stays, and its file fails.
    pub async fn run(
        this: Instance<Self>,
        dest: String,
        skip: Vec<u32>,
        #[args(status)] on_progress: Callback<ExportStatus>,
    ) -> Result<ExportSummary, String> {
        let game = this.with(|export| export.game.clone());
        let (archive, nodes, selection, mut options, progress) = this
            .with_mut(|export| {
                export.selection.take().map(|selection| {
                    let mut kept = vec![false; export.conflicts.len()];
                    for &index in &skip {
                        if let Some(flag) = kept.get_mut(index as usize) {
                            *flag = true;
                        }
                    }
                    let nodes_where = |keep: bool| export.conflicts.iter().zip(&kept).filter(move |&(_, &k)| k == keep).map(|(c, _)| c.node);
                    let (skip, replace) = (nodes_where(true).collect(), nodes_where(false).collect());
                    let options = browser::ExportOptions { skip, replace, ..export.options.clone() };
                    export.conflicts = Arc::default();
                    (Arc::clone(&export.archive), Arc::clone(&export.nodes), selection, options, Arc::clone(&export.progress))
                })
            })
            .ok_or("This export has already started")?;
        let dest = PathBuf::from(dest);
        let counters = Arc::clone(&progress);
        let target = dest.clone();
        let task =
            blocking(move || {
                options.types = game.and_then(|game| file_lists::types(&game));
                archive.export(selection.iter().map(|index| nodes[index]), &target, &options, &counters)
            });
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
            skipped: report.skipped as f64,
            incomplete: report.incomplete.into_iter().map(|f| ExportFailure { path: f.path, error: f.error }).collect(),
            cancelled: report.cancelled,
            dest: display(dest),
        })
    }

    /// Stops the scan, or the export after the files being written; their partial copies are removed.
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
        child_count: info.child_count as u32,
        pak,
        folder,
        depth: 0,
        expanded: false,
    })
}
