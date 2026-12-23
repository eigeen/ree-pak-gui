use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use nsh_core::file_dialog::{FileFilter, OpenDialog};
use nsh_core::prelude::*;
use ree_pak_browser::file_lists as core;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum ListSource {
    Ours,
    ContentEditor,
    Local,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum RemoteListSource {
    Ours,
    ContentEditor,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum SourceAvailability {
    Live,
    Cached,
    Unavailable,
}

#[derive(Debug, Clone, JsObject)]
pub struct ListChoice {
    pub id: String,
    pub source: ListSource,
    pub label: String,
    pub cached: bool,
}

impl From<core::Choice> for ListChoice {
    fn from(choice: core::Choice) -> Self {
        let source = match choice.source {
            core::Source::Ours => ListSource::Ours,
            core::Source::ContentEditor => ListSource::ContentEditor,
            core::Source::Local => ListSource::Local,
        };
        Self {
            id: choice.id,
            source,
            label: choice.label,
            cached: choice.cached,
        }
    }
}

#[derive(Debug, Clone, JsObject)]
pub struct GameLists {
    pub key: String,
    pub choices: Vec<ListChoice>,
}

#[derive(Debug, Clone, JsObject)]
pub struct SourceState {
    pub source: RemoteListSource,
    pub state: SourceAvailability,
    pub error: Option<String>,
}

#[derive(Debug, Clone, JsObject)]
pub struct ListCatalog {
    pub games: Vec<GameLists>,
    pub sources: Vec<SourceState>,
}

impl From<core::Catalog> for ListCatalog {
    fn from(catalog: core::Catalog) -> Self {
        let games = catalog
            .games
            .into_iter()
            .map(|game| GameLists {
                key: game.key,
                choices: game.choices.into_iter().map(Into::into).collect(),
            })
            .collect();
        let sources = catalog
            .sources
            .into_iter()
            .map(|source| SourceState {
                source: match source.source {
                    core::Source::Ours => RemoteListSource::Ours,
                    core::Source::ContentEditor => RemoteListSource::ContentEditor,
                    core::Source::Local => unreachable!("a local list has no catalog"),
                },
                state: match source.state {
                    core::SourceAvailability::Live => SourceAvailability::Live,
                    core::SourceAvailability::Cached => SourceAvailability::Cached,
                    core::SourceAvailability::Unavailable => SourceAvailability::Unavailable,
                },
                error: source.error,
            })
            .collect();
        Self { games, sources }
    }
}

#[derive(Debug, Clone, JsObject)]
pub struct GameMatch {
    pub key: Option<String>,
    pub candidates: Vec<String>,
}

#[derive(Debug, Clone, JsObject)]
pub struct ListProgress {
    pub bytes_done: f64,
    pub bytes_total: Option<f64>,
}

/// Catalog and filename lists shared by game archives.
#[module]
pub struct FileLists;

#[module]
impl FileLists {
    /// Uses cached catalogs, or refreshes both sources when requested.
    pub async fn catalog(refresh: bool) -> Result<ListCatalog, String> {
        let root = cache_root()?;
        runtime()?
            .spawn(async move {
                let lists = service(root)?;
                Ok(lists.catalog(refresh).await.into())
            })
            .await
            .map_err(|error| error.to_string())?
    }

    /// Finds a game by executable aliases from the cached indexes.
    pub async fn detect_game(paths: Vec<String>) -> Result<GameMatch, String> {
        let root = cache_root()?;
        blocking(move || {
            let paths: Vec<_> = paths.into_iter().map(PathBuf::from).collect();
            let matched = service(root)?.detect_game(&paths).map_err(|error| error.to_string())?;
            Ok(GameMatch {
                key: matched.key,
                candidates: matched.candidates,
            })
        })
        .await
        .map_err(|error| error.to_string())?
    }

    /// Chooses a local .list; null means the dialog was cancelled.
    pub async fn pick_local() -> Result<Option<ListChoice>, String> {
        let dialog = OpenDialog::files().filter(FileFilter::new("File list", ["list"]));
        let picked = pick_paths(dialog).await?;
        Ok(picked
            .and_then(|paths| paths.into_iter().next())
            .as_deref()
            .map(core::FileLists::local_choice)
            .map(Into::into))
    }

    /// Where the types of a game's objects are downloaded from, `null` for a game REasy has none of.
    pub fn types_url(game: String) -> Result<Option<String>, String> {
        Ok(service(cache_root()?)?.types_url(&game).map(Into::into))
    }

    /// Whether the types of a game's objects are downloaded.
    pub fn has_types(game: String) -> Result<bool, String> {
        Ok(service(cache_root()?)?.has_types(&game))
    }

    /// Prepares a download of the types of a game's objects, or of a newer version of those that are there.
    pub fn fetch_types(game: String) -> TypesFetch {
        TypesFetch { game, cancel: core::CancellationToken::new() }
    }

    /// Bytes the downloaded lists and types take.
    pub async fn cache_size() -> Result<f64, String> {
        let root = cache_root()?;
        blocking(move || Ok(service(root)?.cache_size() as f64)).await.map_err(|error| error.to_string())?
    }

    /// Removes the downloaded lists and types but the lists in `keep` (choice ids) and the types of `game`; resolves
    /// to the bytes freed.
    pub async fn clear_cache(keep: Vec<String>, game: Option<String>) -> Result<f64, String> {
        let root = cache_root()?;
        blocking(move || {
            let keep: Vec<&str> = keep.iter().map(String::as_str).collect();
            Ok(service(root)?.clear_cache(&keep, game.as_deref()) as f64)
        })
        .await
        .map_err(|error| error.to_string())?
    }

    /// Where the lists and types are kept.
    pub fn cache_folder() -> Result<String, String> {
        Ok(cache_root()?.display().to_string())
    }

    /// Prepares a cache-first load of a local or remote list.
    pub fn fetch(choice_id: String) -> FileListFetch {
        FileListFetch {
            choice_id: Some(choice_id),
            check_update: false,
            cancel: core::CancellationToken::new(),
        }
    }

    /// Prepares a conditional request for a newer remote list.
    pub fn check_update(choice_id: String) -> FileListFetch {
        FileListFetch {
            choice_id: Some(choice_id),
            check_update: true,
            cancel: core::CancellationToken::new(),
        }
    }
}

/// One cancellable list load.
#[class]
pub struct FileListFetch {
    choice_id: Option<String>,
    check_update: bool,
    cancel: core::CancellationToken,
}

#[class]
impl FileListFetch {
    /// Runs the task; null denotes cancellation or an unchanged list on update checks.
    pub async fn run(
        this: Instance<Self>,
        #[args(p)] on_progress: Callback<ListProgress>,
    ) -> Result<Option<Instance<ReadyList>>, String> {
        let (id, check_update, cancel) =
            this.with_mut(|job| (job.choice_id.take(), job.check_update, job.cancel.clone()));
        let id = id.ok_or("This file list request has already started")?;
        let root = cache_root()?;
        let progress = Arc::new(core::Progress::default());
        let counters = Arc::clone(&progress);
        let task = runtime()?.spawn(async move {
            let lists = service(root)?;
            match lists.fetch(&id, check_update, &cancel, &counters).await {
                Ok(list) => Ok(list),
                Err(core::Error::Cancelled) => Ok(None),
                Err(error) => Err(error.to_string()),
            }
        });
        let list = follow(task, &progress, on_progress).await?;
        Ok(list.map(|inner| Instance::new(ReadyList { inner })))
    }

    /// Cancels the load, including an in-flight network request.
    pub fn cancel(&self) {
        self.cancel.cancel();
    }
}

/// One cancellable download of types.
#[class]
pub struct TypesFetch {
    game: String,
    cancel: core::CancellationToken,
}

#[class]
impl TypesFetch {
    /// Runs the task; resolves to whether there are types that were not there before.
    pub async fn run(this: Instance<Self>, #[args(p)] on_progress: Callback<ListProgress>) -> Result<bool, String> {
        let (game, cancel) = this.with(|job| (job.game.clone(), job.cancel.clone()));
        let root = cache_root()?;
        let progress = Arc::new(core::Progress::default());
        let counters = Arc::clone(&progress);
        let task = runtime()?.spawn(async move {
            match service(root)?.fetch_types(&game, &cancel, &counters).await {
                Err(core::Error::Cancelled) => Ok(false),
                result => result.map_err(|error| error.to_string()),
            }
        });
        follow(task, &progress, on_progress).await
    }

    /// Cancels the download, including an in-flight network request.
    pub fn cancel(&self) {
        self.cancel.cancel();
    }
}

/// Waits for a download, telling how far it is.
async fn follow<T>(
    task: tokio::task::JoinHandle<Result<T, String>>,
    progress: &core::Progress,
    on_progress: Callback<ListProgress>,
) -> Result<T, String> {
    while !task.is_finished() {
        timer(Duration::from_millis(100)).await;
        if !task.is_finished() {
            let (done, total) = progress.status();
            on_progress.post(ListProgress {
                bytes_done: done as f64,
                bytes_total: total.map(|size| size as f64),
            });
        }
    }
    task.await.map_err(|error| error.to_string())?
}

/// An open, ready local or cached list.
#[class]
pub struct ReadyList {
    pub(super) inner: core::ReadyList,
}

#[class]
impl ReadyList {
    /// The normalized URL or local path of this list.
    #[getter]
    pub fn choice_id(&self) -> String {
        self.inner.choice_id.clone()
    }
}

/// The types of a game's objects, when they are downloaded.
pub(super) fn types(game: &str) -> Option<Arc<ree_rsz::Types>> {
    service(cache_root().ok()?).ok()?.types(game)
}

fn cache_root() -> Result<PathBuf, String> {
    super::storage::file_lists()
}

pub(super) fn runtime() -> Result<&'static tokio::runtime::Runtime, String> {
    static RUNTIME: OnceLock<Result<tokio::runtime::Runtime, String>> = OnceLock::new();
    RUNTIME
        .get_or_init(|| {
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()
                .map_err(|error| error.to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

fn service(root: PathBuf) -> Result<Arc<core::FileLists>, String> {
    static LISTS: Mutex<Option<(PathBuf, Arc<core::FileLists>)>> = Mutex::new(None);
    let mut lists = LISTS.lock().map_err(|_| "File list service failed".to_owned())?;
    if let Some((path, instance)) = &*lists
        && path == Path::new(&root)
    {
        return Ok(Arc::clone(instance));
    }
    let instance = Arc::new(core::FileLists::new(root.clone()).map_err(|error| error.to_string())?);
    *lists = Some((root, Arc::clone(&instance)));
    Ok(instance)
}
