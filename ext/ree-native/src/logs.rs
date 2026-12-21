use super::*;
use chrono::{Local, NaiveDate};
use std::{
    fs::{self, OpenOptions},
    io::{BufWriter, Write},
    path::Path,
    sync::{OnceLock, mpsc},
};

/// Daily application logs.
#[module]
pub struct Logs;

/// Deletes the logs 7 or more days old.
fn prune(dir: &Path) -> std::io::Result<()> {
    let today = Local::now().date_naive();
    for entry in fs::read_dir(dir)?.flatten() {
        let path = entry.path();
        if path.extension().is_some_and(|ext| ext == "log")
            && let Some(name) = path.file_stem().and_then(|s| s.to_str())
            && let Ok(date) = NaiveDate::parse_from_str(name, "%Y-%m-%d")
            && (today - date).num_days() >= 7
        {
            let _ = fs::remove_file(path);
        }
    }
    Ok(())
}

/// Writes the lines to the day's file in the logs folder, following it when the storage moves.
fn write_logs(lines: mpsc::Receiver<(NaiveDate, String)>) -> std::io::Result<()> {
    if let Ok(dir) = storage::logs() {
        fs::create_dir_all(&dir)?;
        prune(&dir)?;
    }
    let mut output: Option<(PathBuf, NaiveDate, BufWriter<fs::File>)> = None;
    while let Ok(first) = lines.recv() {
        let Ok(dir) = storage::logs() else { continue };
        for (date, line) in std::iter::once(first).chain(lines.try_iter().take(255)) {
            if !matches!(&output, Some((at, day, _)) if *at == dir && *day == date) {
                fs::create_dir_all(&dir)?;
                let file = OpenOptions::new().create(true).append(true).open(dir.join(format!("{date}.log")))?;
                output = Some((dir.clone(), date, BufWriter::new(file)));
            }
            if let Some((_, _, writer)) = &mut output {
                writeln!(writer, "{line}")?;
            }
        }
        if let Some((_, _, writer)) = &mut output {
            writer.flush()?;
        }
    }
    Ok(())
}

#[module]
impl Logs {
    /// Append without blocking the app or reporting log failures back to the console.
    pub fn append(line: String) {
        static QUEUE: OnceLock<mpsc::SyncSender<(NaiveDate, String)>> = OnceLock::new();
        // Here on the engine thread, where the storage learns its folders before the writer asks.
        if storage::logs().is_err() {
            return;
        }
        let tx = QUEUE.get_or_init(|| {
            let (tx, rx) = mpsc::sync_channel(4096);
            let _ = std::thread::Builder::new().name("logs".into()).spawn(move || {
                let _ = write_logs(rx);
            });
            tx
        });
        let _ = tx.try_send((Local::now().date_naive(), line));
    }

    /// Folder containing the daily logs.
    pub fn folder() -> Result<String, String> {
        storage::logs().map(display)
    }
}
