//! Exports selected archive nodes using compact jobs and a fixed number of streaming workers.

mod paths;

use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};

use rustc_hash::FxHashSet;
use tempfile::Builder;

use crate::archive::Archive;
use crate::tree::{NodeId, NodeKind};

const BUFFER_SIZE: usize = 1 << 20;
const MAX_WORKERS: usize = 8;
const FAILURE_SAMPLES: usize = 20;

/// Counters and cancellation shared by the export and its caller.
#[derive(Debug, Default)]
pub struct ExportProgress {
    pub files_total: AtomicU64,
    pub bytes_total: AtomicU64,
    pub files_done: AtomicU64,
    /// Bytes written so far, including partial output in temporary files.
    pub bytes_done: AtomicU64,
    bytes_committed: AtomicU64,
    cancelled: AtomicBool,
}

impl ExportProgress {
    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Relaxed)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ExportFailure {
    /// Where the file or directory was to go, relative to the destination.
    pub path: String,
    pub error: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ExportReport {
    pub files: u64,
    pub bytes: u64,
    pub failed_count: u64,
    pub failures: Vec<ExportFailure>,
    pub cancelled: bool,
}

#[derive(Clone, Copy)]
struct Job {
    offset: u64,
    pak: u32,
    node: NodeId,
    directory: u32,
}

impl Job {
    fn disk_order(self) -> (u32, u64) {
        (self.pak, self.offset)
    }
}

struct Directory {
    node: NodeId,
    parent: u32,
    files: u64,
}

struct Plan {
    jobs: Vec<Job>,
    directories: Vec<Directory>,
    alias_directories: FxHashSet<u32>,
    bytes: u64,
}

#[derive(Default)]
struct Failures {
    count: u64,
    samples: Vec<ExportFailure>,
}

impl Failures {
    fn record(&mut self, count: u64, relative: &Path, error: io::Error) {
        self.count += count;
        if self.samples.len() < FAILURE_SAMPLES {
            self.samples.push(ExportFailure { path: relative.display().to_string(), error: error.to_string() });
        }
    }

    fn report(self, progress: &ExportProgress) -> ExportReport {
        ExportReport {
            files: progress.files_done.load(Ordering::Relaxed),
            bytes: progress.bytes_committed.load(Ordering::Relaxed),
            failed_count: self.count,
            failures: self.samples,
            cancelled: progress.is_cancelled(),
        }
    }
}

impl Archive {
    /// Exports selected siblings. A folder includes its descendants, and only a complete file replaces an existing one.
    pub fn export(&self, nodes: impl IntoIterator<Item = NodeId>, dest: &Path, progress: &ExportProgress) -> ExportReport {
        let mut failures = Failures::default();
        let Some(mut plan) = self.plan(nodes, progress) else {
            return failures.report(progress);
        };
        progress.bytes_total.store(plan.bytes, Ordering::Relaxed);
        progress.files_total.store(plan.jobs.len() as u64, Ordering::Relaxed);

        if progress.is_cancelled() || plan.jobs.is_empty() {
            return failures.report(progress);
        }
        if let Err(error) = fs::create_dir_all(dest) {
            failures.record(plan.jobs.len() as u64, Path::new("."), error);
            return failures.report(progress);
        }
        let directories = self.create_directories(&plan.directories, dest, progress, &mut failures);
        if progress.is_cancelled() {
            return failures.report(progress);
        }
        self.keep_writable_jobs(&mut plan, &directories, progress, &mut failures);
        if progress.is_cancelled() || plan.jobs.is_empty() {
            return failures.report(progress);
        }

        plan.jobs.sort_unstable_by_key(|job| job.disk_order());
        if progress.is_cancelled() {
            return failures.report(progress);
        }

        let next = AtomicUsize::new(0);
        let failures = Mutex::new(failures);
        let workers = std::thread::available_parallelism().map_or(1, |n| n.get()).min(MAX_WORKERS).min(plan.jobs.len());
        std::thread::scope(|scope| {
            for _ in 0..workers {
                scope.spawn(|| {
                    let mut buffer = vec![0; BUFFER_SIZE];
                    while !progress.is_cancelled() {
                        let Some(job) = plan.jobs.get(next.fetch_add(1, Ordering::Relaxed)) else { break };
                        let node = self.tree().get(job.node);
                        let directory = directories[job.directory as usize].as_ref().expect("writable directory");
                        let mut target = dest.join(directory);
                        target.push(paths::component(job.node, &node.name).as_ref());
                        match self.write_file(job.node, &target, &mut buffer, progress) {
                            Ok(Some(bytes)) => {
                                progress.bytes_committed.fetch_add(bytes, Ordering::Relaxed);
                                progress.files_done.fetch_add(1, Ordering::Relaxed);
                            }
                            Ok(None) => break,
                            Err(error) => failures.lock().unwrap().record(
                                1,
                                target.strip_prefix(dest).unwrap_or(&target),
                                error,
                            ),
                        }
                    }
                });
            }
        });
        failures.into_inner().unwrap().report(progress)
    }

    /// Keeps only a directory index and archive location per job, regardless of path length.
    fn plan(&self, nodes: impl IntoIterator<Item = NodeId>, progress: &ExportProgress) -> Option<Plan> {
        let tree = self.tree();
        let mut plan = Plan { jobs: Vec::new(), directories: Vec::new(), alias_directories: FxHashSet::default(), bytes: 0 };
        let mut picked = nodes.into_iter();
        let mut stack: Vec<(u32, std::slice::Iter<'_, NodeId>)> = Vec::new();
        while !progress.is_cancelled() {
            let (directory, id) = match stack.last_mut() {
                Some((directory, children)) => {
                    let Some(&child) = children.next() else {
                        stack.pop();
                        continue;
                    };
                    (*directory, child)
                }
                None => {
                    let Some(id) = picked.next() else { return Some(plan) };
                    (0, id)
                }
            };
            let Some(node) = tree.node(id) else { continue };
            match &node.kind {
                NodeKind::File { slot, size, .. } => {
                    let (pak, offset) = self.disk_order(*slot);
                    plan.jobs.push(Job { offset, pak, node: id, directory });
                    plan.bytes += size;
                    if paths::can_alias(&node.name) {
                        plan.alias_directories.insert(directory);
                    }
                }
                NodeKind::Dir { children, file_count, .. } => {
                    plan.directories.push(Directory { node: id, parent: directory, files: *file_count });
                    stack.push((plan.directories.len() as u32, children.iter()));
                }
            }
        }
        None
    }

    fn create_directories(
        &self,
        plan: &[Directory],
        dest: &Path,
        progress: &ExportProgress,
        failures: &mut Failures,
    ) -> Vec<Option<PathBuf>> {
        let mut directories = Vec::with_capacity(plan.len() + 1);
        directories.push(Some(PathBuf::new()));
        let mut names = FxHashSet::default();
        for dir in plan {
            if progress.is_cancelled() {
                break;
            }
            let Some(parent) = &directories[dir.parent as usize] else {
                directories.push(None);
                continue;
            };
            let node = self.tree().get(dir.node);
            let name = paths::component(dir.node, &node.name);
            let relative = parent.join(name.as_ref());
            if !names.insert((dir.parent, paths::case_key(&name))) {
                failures.record(dir.files, &relative, name_collision());
                directories.push(None);
                continue;
            }
            let target = dest.join(&relative);
            match fs::create_dir(&target) {
                Ok(()) => directories.push(Some(relative)),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists && target.is_dir() => {
                    directories.push(Some(relative));
                }
                Err(error) => {
                    failures.record(dir.files, &relative, error);
                    directories.push(None);
                }
            }
        }
        directories
    }

    /// An archive may contain two names that map to the same output, but unrelated existing files remain replaceable.
    fn keep_writable_jobs(
        &self,
        plan: &mut Plan,
        directories: &[Option<PathBuf>],
        progress: &ExportProgress,
        failures: &mut Failures,
    ) {
        let mut names = FxHashSet::default();
        plan.jobs.retain(|job| {
            if progress.is_cancelled() {
                return false;
            }
            let Some(directory) = &directories[job.directory as usize] else { return false };
            // Ordinary ASCII siblings already have distinct names in the archive tree.
            if !plan.alias_directories.contains(&job.directory) {
                return true;
            }
            let name = paths::component(job.node, &self.tree().get(job.node).name);
            if names.insert((job.directory, paths::case_key(&name))) {
                return true;
            }
            failures.record(1, &directory.join(name.as_ref()), name_collision());
            false
        });
    }

    fn write_file(
        &self,
        id: NodeId,
        target: &Path,
        buffer: &mut [u8],
        progress: &ExportProgress,
    ) -> io::Result<Option<u64>> {
        if progress.is_cancelled() {
            return Ok(None);
        }
        let mut reader = self.reader(id).map_err(io::Error::other)?;
        let expected = self.tree().get(id).size();
        write_checked(&mut reader, target, expected, buffer, progress)
    }
}

fn name_collision() -> io::Error {
    io::Error::new(io::ErrorKind::AlreadyExists, "archive paths map to the same destination name")
}

fn write_checked(
    reader: &mut impl Read,
    target: &Path,
    expected: u64,
    buffer: &mut [u8],
    progress: &ExportProgress,
) -> io::Result<Option<u64>> {
    if progress.is_cancelled() {
        return Ok(None);
    }
    let parent = target.parent().expect("export target parent");
    let mut temp = Builder::new().prefix(".ree-pak-").tempfile_in(parent)?;
    let mut written = 0;
    while !progress.is_cancelled() {
        let read = match reader.read(buffer) {
            Ok(0) => break,
            Ok(read) => read,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        written += read as u64;
        if written > expected {
            break;
        }
        temp.write_all(&buffer[..read])?;
        progress.bytes_done.fetch_add(read as u64, Ordering::Relaxed);
    }
    if progress.is_cancelled() {
        return Ok(None);
    }
    if written != expected {
        return Err(io::Error::new(io::ErrorKind::InvalidData, format!("expected {expected} bytes, read {written}")));
    }
    if progress.is_cancelled() {
        return Ok(None);
    }
    temp.persist(target).map_err(|error| error.error)?;
    Ok(Some(written))
}

#[cfg(test)]
mod tests {
    use std::fs::File;
    use std::io::Write;

    use ree_pak_core::filename::FileNameTable;
    use ree_pak_core::write::{FileOptions, PakWriter};

    use super::*;

    fn open_pak(dir: &Path, files: &[(&str, &[u8])]) -> Archive {
        let pak = dir.join("re_chunk_000.pak");
        let mut writer = PakWriter::new(File::create(&pak).unwrap(), files.len() as u64);
        for &(name, bytes) in files {
            writer.start_file(name, FileOptions::default()).unwrap();
            writer.write_all(bytes).unwrap();
        }
        writer.finish().unwrap();
        let names = FileNameTable::from_list(files.iter().map(|(name, _)| name)).unwrap();
        Archive::open(&[pak], Some(&names)).unwrap()
    }

    #[test]
    fn exports_folders_recursively_and_replaces_an_existing_file() {
        let dir = tempfile::tempdir().unwrap();
        let archive = open_pak(
            dir.path(),
            &[("natives/STM/ui/a.tex.1", b"aaaa"), ("natives/STM/ui/deep/b.tex.1", b"bb"), ("natives/STM/c.msg.2", b"c")],
        );
        let stm = archive.resolve("natives/STM").unwrap();
        let picked = archive.query(&crate::Query::new(crate::QuerySource::Folder(stm), None), crate::SortKey::Name, false).unwrap().nodes;

        let out = dir.path().join("out");
        fs::create_dir(&out).unwrap();
        fs::write(out.join("c.msg.2"), b"old contents").unwrap();
        let progress = ExportProgress::default();
        let report = archive.export(picked, &out, &progress);

        assert_eq!(report, ExportReport { files: 3, bytes: 7, failed_count: 0, failures: vec![], cancelled: false });
        assert_eq!(fs::read(out.join("ui/a.tex.1")).unwrap(), b"aaaa");
        assert_eq!(fs::read(out.join("ui/deep/b.tex.1")).unwrap(), b"bb");
        assert_eq!(fs::read(out.join("c.msg.2")).unwrap(), b"c");
        assert_eq!(progress.bytes_total.load(Ordering::Relaxed), 7);
    }

    #[test]
    fn cancelled_write_advances_progress_without_adding_bytes_to_the_report() {
        struct CancelOnSecondRead<'a> {
            progress: &'a ExportProgress,
            sent: bool,
        }

        impl Read for CancelOnSecondRead<'_> {
            fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
                if self.sent {
                    assert_eq!(self.progress.bytes_done.load(Ordering::Relaxed), 3);
                    self.progress.cancel();
                    return Ok(0);
                }
                self.sent = true;
                buffer[..3].copy_from_slice(b"new");
                Ok(3)
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("file.bin");
        fs::write(&target, b"old").unwrap();
        let progress = ExportProgress::default();
        let mut reader = CancelOnSecondRead { progress: &progress, sent: false };
        assert_eq!(write_checked(&mut reader, &target, 6, &mut [0; 4], &progress).unwrap(), None);
        let report = Failures::default().report(&progress);
        assert!(report.cancelled);
        assert_eq!(report.bytes, 0);
        assert_eq!(fs::read(&target).unwrap(), b"old");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[cfg(windows)]
    #[test]
    fn failed_replacement_preserves_a_locked_windows_file() {
        use std::fs::OpenOptions;
        use std::os::windows::fs::OpenOptionsExt;

        let dir = tempfile::tempdir().unwrap();
        let archive = open_pak(dir.path(), &[("file.bin", b"new")]);
        let out = dir.path().join("out");
        fs::create_dir(&out).unwrap();
        let target = out.join("file.bin");
        fs::write(&target, b"old").unwrap();
        let lock = OpenOptions::new().read(true).share_mode(1).open(&target).unwrap();

        let report = archive.export([archive.resolve("file.bin").unwrap()], &out, &ExportProgress::default());

        drop(lock);
        assert_eq!((report.files, report.bytes, report.failed_count), (0, 0, 1));
        assert_eq!(fs::read(&target).unwrap(), b"old");
        assert_eq!(fs::read_dir(&out).unwrap().count(), 1);
    }

    #[test]
    fn rejects_a_short_entry_without_replacing_the_destination() {
        let dir = tempfile::tempdir().unwrap();
        let pak = dir.path().join("short.pak");
        let name = "file.bin";
        let mut writer = PakWriter::new(File::create(&pak).unwrap(), 1);
        writer.start_file(name, FileOptions::default()).unwrap();
        writer.write_all(b"no").unwrap();
        writer.finish().unwrap();
        // The V2 header is 16 bytes and the first entry's uncompressed length starts at byte 24.
        let mut data = fs::read(&pak).unwrap();
        data[40..48].copy_from_slice(&3u64.to_le_bytes());
        fs::write(&pak, data).unwrap();

        let names = FileNameTable::from_list([name]).unwrap();
        let archive = Archive::open(&[pak], Some(&names)).unwrap();
        let id = archive.resolve(name).unwrap();
        let out = dir.path().join("out");
        fs::create_dir(&out).unwrap();
        let target = out.join(name);
        fs::write(&target, b"old").unwrap();

        let report = archive.export([id], &out, &ExportProgress::default());

        assert_eq!((report.files, report.bytes, report.failed_count), (0, 0, 1));
        assert_eq!(report.failures[0].path, name);
        assert_eq!(fs::read(&target).unwrap(), b"old");
        assert_eq!(fs::read_dir(&out).unwrap().count(), 1);
    }

    #[test]
    fn maps_invalid_windows_components_and_keeps_a_legal_tilde() {
        let dir = tempfile::tempdir().unwrap();
        let cases = [
            ("../outside.bin", "~2E~2E/outside.bin"),
            ("./inside.bin", "~2E/inside.bin"),
            ("C:/drive.bin", "C~3A/drive.bin"),
            ("//absolute.bin", "absolute.bin"),
            ("CON.txt", "~43ON.txt"),
            ("bad?.bin", "bad~3F.bin"),
            ("literal~3F.bin", "literal~3F.bin"),
            ("trail. ", "trail~2E~20"),
        ];
        let files: Vec<_> = cases.iter().map(|&(name, _)| (name, &b"ok"[..])).collect();
        let archive = open_pak(dir.path(), &files);
        let out = dir.path().join("out");
        let picked = archive.query(&crate::Query::new(crate::QuerySource::Folder(archive.root()), None), crate::SortKey::Name, false).unwrap().nodes;
        let report = archive.export(picked, &out, &ExportProgress::default());

        assert_eq!(report.files, cases.len() as u64);
        assert_eq!(report.failed_count, 0);
        for (_, expected) in cases {
            assert_eq!(fs::read(out.join(expected)).unwrap(), b"ok", "{expected}");
        }
        assert!(!dir.path().join("outside.bin").exists());
    }

    #[test]
    fn a_mapped_file_name_collision_reports_one_failure() {
        let dir = tempfile::tempdir().unwrap();
        let archive = open_pak(dir.path(), &[("bad?.bin", b"escaped"), ("bad~3F.bin", b"literal")]);
        let out = dir.path().join("out");
        let escaped = archive.resolve("bad?.bin").unwrap();
        let literal = archive.resolve("bad~3F.bin").unwrap();

        let report = archive.export([escaped, literal], &out, &ExportProgress::default());

        assert_eq!((report.files, report.bytes, report.failed_count), (1, 7, 1));
        assert_eq!(report.failures[0].path, "bad~3F.bin");
        assert_eq!(fs::read(out.join("bad~3F.bin")).unwrap(), b"escaped");
    }

    #[test]
    fn a_blocked_directory_reports_once_and_zero_byte_files_count_as_done() {
        let dir = tempfile::tempdir().unwrap();
        let archive = open_pak(
            dir.path(),
            &[("blocked/one.bin", b"abc"), ("blocked/sub/two.bin", b"def"), ("empty.bin", b"")],
        );
        let out = dir.path().join("out");
        fs::create_dir(&out).unwrap();
        fs::write(out.join("blocked"), b"leave this file").unwrap();
        let progress = ExportProgress::default();
        let picked = archive.query(&crate::Query::new(crate::QuerySource::Folder(archive.root()), None), crate::SortKey::Name, false).unwrap().nodes;

        let report = archive.export(picked, &out, &progress);

        assert_eq!(progress.files_total.load(Ordering::Relaxed), 3);
        assert_eq!(progress.files_done.load(Ordering::Relaxed), 1);
        assert_eq!((report.files, report.bytes, report.failed_count), (1, 0, 2));
        assert_eq!(report.failures.len(), 1);
        assert_eq!(report.failures[0].path, "blocked");
        assert_eq!(fs::read(out.join("blocked")).unwrap(), b"leave this file");
        assert!(fs::read(out.join("empty.bin")).unwrap().is_empty());
    }

    #[test]
    fn caps_failure_samples_without_losing_the_failed_file_count() {
        let dir = tempfile::tempdir().unwrap();
        let names: Vec<_> = (0..25).map(|i| format!("file{i}")).collect();
        let files: Vec<_> = names.iter().map(|name| (name.as_str(), &b"ok"[..])).collect();
        let archive = open_pak(dir.path(), &files);
        let out = dir.path().join("out");
        fs::create_dir(&out).unwrap();
        for name in &names {
            fs::create_dir(out.join(name)).unwrap();
        }
        let picked = archive.query(&crate::Query::new(crate::QuerySource::Folder(archive.root()), None), crate::SortKey::Name, false).unwrap().nodes;
        let report = archive.export(picked, &out, &ExportProgress::default());

        assert_eq!((report.files, report.bytes, report.failed_count), (0, 0, 25));
        assert_eq!(report.failures.len(), 20);
        assert_eq!(fs::read_dir(&out).unwrap().count(), 25);
    }
}
