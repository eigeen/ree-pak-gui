//! Where the app keeps its own files: logs, tools, the audio cache and the downloaded file lists. They live in the
//! app's data folder (the lists in its cache folder) until the user picks another folder, which the data folder
//! remembers in `location`; moving there takes the files along.
use super::*;
use std::fs;
use std::path::Path;
use std::sync::RwLock;

/// The error for a folder inside the files to move, which the settings word themselves.
const INSIDE: &str = "inside-storage";

/// The folders kept, relative to the chosen folder.
const PARTS: [&str; 3] = ["logs", "tools", "cache"];

/// The app's folders, read from the engine on its thread the first time any is asked for: off it (the log writer, a
/// move in the background) the engine gives none.
#[derive(Clone)]
struct State {
    data: PathBuf,
    /// The file lists' default folder; `None` with disk caching off.
    lists: Option<PathBuf>,
    /// The folder the user chose, `None` for the default.
    chosen: Option<PathBuf>,
    /// The folder chosen when it was not there as the app started (a drive unplugged): the default stands in for it
    /// until a start finds it again, or the user moves the files or goes back to the default.
    missing: Option<PathBuf>,
}

static STATE: RwLock<Option<State>> = RwLock::new(None);

fn state() -> Result<State, String> {
    if let Some(state) = STATE.read().map_err(|_| "Storage failed")?.as_ref() {
        return Ok(state.clone());
    }
    let data = nsh_core::data_dir().ok_or("Missing application data folder")?;
    let state = State::load(data, nsh_core::cache_dir().map(|root| root.join("file-lists")));
    *STATE.write().map_err(|_| "Storage failed")? = Some(state.clone());
    Ok(state)
}

impl State {
    /// The folders as a start finds them: the folder `location` in `data` names, or the default when there is none
    /// or it is not there.
    fn load(data: PathBuf, lists: Option<PathBuf>) -> State {
        let saved = fs::read_to_string(data.join("location")).ok();
        let saved = saved.map(|text| PathBuf::from(text.trim())).filter(|path| path.is_absolute());
        let (chosen, missing) = match saved {
            Some(folder) if !folder.is_dir() => (None, Some(folder)),
            saved => (saved, None),
        };
        State { data, lists, chosen, missing }
    }

    fn root(&self) -> PathBuf {
        self.chosen.clone().unwrap_or_else(|| self.data.clone())
    }

    fn lists(&self) -> Result<PathBuf, String> {
        match &self.chosen {
            Some(root) => Ok(root.join("cache/file-lists")),
            None => self.lists.clone().ok_or_else(|| "Application cache is unavailable".into()),
        }
    }
}

/// The folder holding logs, tools and the audio cache.
pub(crate) fn root() -> Result<PathBuf, String> {
    Ok(state()?.root())
}

pub(crate) fn logs() -> Result<PathBuf, String> {
    Ok(root()?.join("logs"))
}

pub(crate) fn tools() -> Result<PathBuf, String> {
    Ok(root()?.join("tools"))
}

pub(crate) fn audio_cache() -> Result<PathBuf, String> {
    Ok(root()?.join("cache/audio"))
}

pub(crate) fn file_lists() -> Result<PathBuf, String> {
    state()?.lists()
}

/// Moves `from` to `to`, merging into what is there: a rename where it can, else entry by entry, copying across
/// volumes. Files still open (the day's log) move too, Windows letting go of them on delete.
fn move_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    if !from.exists() {
        return Ok(());
    }
    if !to.exists() {
        if let Some(parent) = to.parent() {
            fs::create_dir_all(parent)?;
        }
        if fs::rename(from, to).is_ok() {
            return Ok(());
        }
    }
    if from.is_dir() {
        fs::create_dir_all(to)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            move_tree(&entry.path(), &to.join(entry.file_name()))?;
        }
        return fs::remove_dir(from);
    }
    if fs::rename(from, to).is_err() {
        fs::copy(from, to)?;
        fs::remove_file(from)?;
    }
    Ok(())
}

/// The pairs of folders a move from `now` to `next` takes along: the lists first, as by default they are outside the
/// root and else inside its `cache`.
fn moves(now: &State, next: &State) -> Vec<(PathBuf, PathBuf)> {
    let mut pairs: Vec<_> = now.lists().ok().zip(next.lists().ok()).into_iter().collect();
    pairs.extend(PARTS.iter().map(|part| (now.root().join(part), next.root().join(part))));
    pairs
}

/// Moves the files to `target` (`None`: back to the default) and keeps them there from now on.
fn relocate(target: Option<PathBuf>) -> Result<(), String> {
    let now = state()?;
    if let Some(folder) = &target {
        if !folder.is_absolute() {
            return Err("Choose an absolute folder".into());
        }
        let root = now.root();
        // An update of the app replaces everything in its folder.
        let app = std::env::current_exe().ok().and_then(|exe| exe.parent().map(Path::to_owned));
        if app.is_some_and(|app| folder.starts_with(app))
            || folder != &root && PARTS.iter().any(|part| folder.starts_with(root.join(part)))
        {
            return Err(INSIDE.into());
        }
    }
    let next = State { chosen: target.filter(|folder| folder != &now.data), missing: None, ..now.clone() };
    if next.chosen == now.chosen && now.missing.is_none() {
        return Ok(());
    }
    // Moved first, then switched: a move that fails part way keeps the old place, and trying again moves the rest.
    if let Some(folder) = &next.chosen {
        fs::create_dir_all(folder).map_err(|error| error.to_string())?;
    }
    for (from, to) in moves(&now, &next) {
        if from != to {
            move_tree(&from, &to).map_err(|error| format!("{}: {error}", from.display()))?;
        }
    }
    let pointer = now.data.join("location");
    match &next.chosen {
        Some(folder) => fs::write(pointer, folder.display().to_string()).map_err(|error| error.to_string())?,
        None => match fs::remove_file(pointer) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error.to_string()),
            _ => {}
        },
    }
    *STATE.write().map_err(|_| "Storage failed")? = Some(next);
    Ok(())
}

/// Where the app keeps its logs, tools and caches.
#[module]
pub struct StorageLocation;

#[module]
impl StorageLocation {
    /// The folder in use.
    pub fn folder() -> Result<String, String> {
        root().map(display)
    }

    /// Whether it is the app's own data folder.
    pub fn is_default() -> bool {
        state().is_ok_and(|state| state.chosen.is_none())
    }

    /// The folder chosen that was not there as the app started, the default standing in for it.
    pub fn unavailable() -> Option<String> {
        state().ok().and_then(|state| state.missing).map(display)
    }

    /// Moves the files to `folder` (`null`: back to the app's data folder) and keeps them there from now on.
    pub async fn move_to(folder: Option<String>) -> Result<(), String> {
        // The engine gives its folders on its own thread only.
        state()?;
        let target = folder.map(PathBuf::from);
        blocking(move || relocate(target)).await.map_err(|error| error.to_string())?
    }
}

#[cfg(test)]
mod tests {
    use super::{State, move_tree};
    use std::fs;

    #[test]
    fn a_chosen_folder_not_there_at_start_falls_back_to_the_default() {
        let base = std::env::temp_dir().join(format!("ree-storage-load-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let (data, chosen) = (base.join("data"), base.join("chosen"));
        fs::create_dir_all(&data).unwrap();
        fs::write(data.join("location"), chosen.display().to_string()).unwrap();

        let unplugged = State::load(data.clone(), None);
        assert_eq!((unplugged.root(), unplugged.missing.as_ref()), (data.clone(), Some(&chosen)));

        fs::create_dir_all(&chosen).unwrap();
        let back = State::load(data.clone(), None);
        assert_eq!((back.root(), back.missing), (chosen, None));
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn move_tree_merges_into_existing_folders() {
        let base = std::env::temp_dir().join(format!("ree-storage-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let (from, to) = (base.join("old/cache"), base.join("new/cache"));
        fs::create_dir_all(from.join("audio")).unwrap();
        fs::write(from.join("audio/a.wav"), "a").unwrap();
        fs::create_dir_all(to.join("file-lists")).unwrap();
        fs::write(to.join("file-lists/x.list"), "x").unwrap();

        move_tree(&from, &to).unwrap();

        assert!(!from.exists());
        assert_eq!(fs::read_to_string(to.join("audio/a.wav")).unwrap(), "a");
        assert_eq!(fs::read_to_string(to.join("file-lists/x.list")).unwrap(), "x");
        fs::remove_dir_all(&base).unwrap();
    }
}
