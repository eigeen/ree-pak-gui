use super::*;
use browser::sound::{Bank, tool};
fn cache() -> Result<PathBuf, String> {
    storage::audio_cache()
}
fn tools() -> Result<PathBuf, String> {
    storage::tools()
}
fn cli() -> Result<PathBuf, String> {
    let path = tool::executable(&tools()?);
    if !path.is_file() {
        return Err("Install vgmstream first".into());
    }
    Ok(path)
}

/// Cancellable index lookup, retaining the archive even after navigation.
#[class]
pub struct BankOpen {
    source: Option<(Arc<browser::Archive>, u32)>,
    progress: Arc<browser::ExportProgress>,
}
impl BankOpen {
    pub(super) fn new(a: Arc<browser::Archive>, id: u32) -> Self {
        Self {
            source: Some((a, id)),
            progress: Arc::default(),
        }
    }
}
#[class]
impl BankOpen {
    /// Read the media index once, returning null if cancelled.
    pub async fn run(this: Instance<Self>) -> Result<Option<Instance<SoundBank>>, String> {
        let (source, p) = this.with_mut(|s| (s.source.take(), s.progress.clone()));
        let (a, id) = source.ok_or("Already started")?;
        let q = p.clone();
        let result = blocking(move || Bank::open(a, id, &q))
            .await
            .map_err(|e| e.to_string())?;
        if p.is_cancelled() {
            return Ok(None);
        }
        Ok(Some(Instance::new(SoundBank {
            bank: Arc::new(result.map_err(|e| e.to_string())?),
        })))
    }
    /// Stop reading the bank.
    pub fn cancel(&self) {
        self.progress.cancel()
    }
}
#[derive(Clone, Debug, JsObject)]
pub struct AudioEntry {
    pub index: u32,
    pub id: u32,
    pub size: f64,
    pub duration: Option<f64>,
    pub language_id: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum AudioFormat {
    Wem,
    Wav,
}
/// Indexed Wwise media. Index, not media ID, distinguishes language variants.
#[class]
pub struct SoundBank {
    bank: Arc<Bank>,
}
#[class]
impl SoundBank {
    /// Number of media rows.
    #[getter]
    pub fn count(&self) -> u32 {
        self.bank.entries.len() as u32
    }
    /// A half-open page in bank order.
    pub fn entries(&self, start: u32, end: u32) -> Vec<AudioEntry> {
        self.page((start..end.min(self.count())).collect())
    }
    /// Bank indices in display order, including language variants.
    pub fn matching(&self, text: String) -> Vec<u32> {
        self.bank.entries.iter().enumerate().filter_map(|(i, e)| {
            (text.is_empty() || i.to_string().contains(&text) || e.id.to_string().contains(&text))
                .then_some(i as u32)
        }).collect()
    }
    /// Read only the headers needed for this filtered page.
    pub fn page(&self, indices: Vec<u32>) -> Vec<AudioEntry> {
        let times = self.bank.durations(&indices);
        indices.into_iter().zip(times).filter_map(|(index, duration)| {
            let e = self.bank.entries.get(index as usize)?;
            Some(AudioEntry { index, duration, id: e.id, size: e.size as f64, language_id: e.language_id })
        }).collect()
    }
    /// Prepare a cancellable decode. Hold the resulting clip until AudioPlayer.dispose().
    pub fn preview(&self, index: u32) -> AudioPreview {
        AudioPreview {
            source: Some((self.bank.clone(), index)),
            progress: Arc::default(),
        }
    }
    /// Freeze distinct indices in disk order; names are hash-index-id.wem or .wav.
    pub async fn export(
        this: Instance<Self>,
        indices: Vec<u32>,
        dest: String,
        format: AudioFormat,
    ) -> Result<OutputJob, String> {
        let bank = this.with(|s| s.bank.clone());
        let cli = matches!(format, AudioFormat::Wav).then(cli).transpose()?;
        blocking(move || {
            let (outputs, work) = bank
                .export(indices, std::path::Path::new(&dest), cli)
                .map_err(|e| e.to_string())?;
            Ok(OutputJob::new(outputs, jobs::Work::Audio(vec![work])))
        })
        .await
        .map_err(|e| e.to_string())?
    }
}
/// A single decode request.
#[class]
pub struct AudioPreview {
    source: Option<(Arc<Bank>, u32)>,
    progress: Arc<browser::ExportProgress>,
}
#[class]
impl AudioPreview {
    /// Decode to a cache lease or null on cancellation.
    pub async fn run(this: Instance<Self>) -> Result<Option<Instance<AudioClip>>, String> {
        let dir = cache()?;
        let cli = cli()?;
        let (source, p) = this.with_mut(|s| (s.source.take(), s.progress.clone()));
        let (bank, index) = source.ok_or("Already started")?;
        let q = p.clone();
        let result = blocking(move || bank.preview(index, &dir, &cli, &q))
            .await
            .map_err(|e| e.to_string())?;
        if p.is_cancelled() {
            return Ok(None);
        }
        let clip = result.map_err(|e| e.to_string())?;
        let url = url::Url::from_file_path(&clip.path)
            .map_err(|_| "Invalid preview path")?
            .to_string();
        Ok(Some(Instance::new(AudioClip { _clip: clip, url })))
    }
    /// Stop the decoder and wait for run() to settle before reusing its resources.
    pub fn cancel(&self) {
        self.progress.cancel()
    }
}
/// A leased WAV file. Call dispose() after disposing its player.
#[class]
pub struct AudioClip {
    _clip: browser::sound::Preview,
    url: String,
}
#[class]
impl AudioClip {
    /// Local file URL for AudioPlayer.
    #[getter]
    pub fn url(&self) -> String {
        self.url.clone()
    }
}
/// Cached WAV files only.
#[module]
pub struct AudioCache;
async fn bytes(clear: bool) -> Result<f64, String> {
    let dir = cache()?;
    blocking(move || {
        browser::sound::cache_bytes(&dir, clear)
            .map(|n| n as f64)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[module]
impl AudioCache {
    /// Current size in bytes.
    pub async fn size() -> Result<f64, String> {
        bytes(false).await
    }
    /// Remove inactive WAVs and return the bytes freed.
    pub async fn clear() -> Result<f64, String> {
        bytes(true).await
    }
    /// Folder holding the decoded WAVs.
    pub fn folder() -> Result<String, String> {
        Ok(display(cache()?))
    }
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum DecoderStatus {
    Missing,
    Installed,
}
/// The optional WEM decoder.
#[module]
pub struct Vgmstream;
#[module]
impl Vgmstream {
    /// Whether the CLI has been installed.
    pub fn status() -> Result<DecoderStatus, String> {
        Ok(if tool::executable(&tools()?).is_file() {
            DecoderStatus::Installed
        } else {
            DecoderStatus::Missing
        })
    }
    /// Installed release tag, local marker or unknown for older installations.
    pub fn version() -> Result<Option<String>, String> {
        let path = tools()?.join("vgmstream/version");
        match std::fs::read_to_string(path) {
            Ok(version) => Ok(Some(version)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    /// Directory containing the installed decoder.
    pub fn folder() -> Result<String, String> {
        Ok(display(tools()?.join("vgmstream")))
    }
    /// Pick an official release archive.
    pub async fn pick_zip() -> Result<Option<String>, String> {
        let paths = pick_paths(OpenDialog::files().filter(FileFilter::new("ZIP", ["zip"]))).await?;
        Ok(paths.and_then(|v| v.into_iter().next()).map(display))
    }
    /// Remove the installed decoder and its libraries.
    pub async fn remove() -> Result<(), String> {
        let dir = tools()?.join("vgmstream");
        blocking(move || std::fs::remove_dir_all(dir).map_err(|e| e.to_string()))
            .await.map_err(|e| e.to_string())?
    }
    /// Create an install request.
    pub fn install(file: Option<String>) -> VgmstreamInstall {
        VgmstreamInstall {
            progress: Arc::default(),
            file,
            started: false,
        }
    }
}
/// Download and verify the CLI before it becomes visible.
#[class]
pub struct VgmstreamInstall {
    progress: Arc<browser::ExportProgress>,
    file: Option<String>,
    started: bool,
}
#[class]
impl VgmstreamInstall {
    /// Request cancellation of the current installation.
    pub fn cancel(&self) {
        self.progress.cancel()
    }
    /// Reports bytes downloaded. Resolves false on cancellation and rejects on failure.
    pub async fn run(
        this: Instance<Self>,
        #[args(status)] on_progress: Callback<ExportStatus>,
    ) -> Result<bool, String> {
        let root = tools()?;
        let (p, file) = this
            .with_mut(|s| {
                if s.started {
                    None
                } else {
                    s.started = true;
                    Some((s.progress.clone(), s.file.take()))
                }
            })
            .ok_or("Already started")?;
        let q = p.clone();
        let task = blocking(move || {
            if let Some(file) = file {
                return tool::install_local(&root, std::path::Path::new(&file), &q).map_err(|e| e.to_string());
            }
            file_lists::runtime()?
                .block_on(tool::install(&root, &q))
                .map_err(|e| e.to_string())
        });
        while !task.is_finished() {
            timer(PROGRESS_INTERVAL).await;
            if !task.is_finished() {
                on_progress.post(status(&p))
            }
        }
        let result = task.await.map_err(|e| e.to_string())?;
        if p.is_cancelled() {
            return Ok(false);
        }
        result.map(|_| true)
    }
}

pub(super) struct BankSelection {
    pub archive: Arc<browser::Archive>,
    pub nodes: Vec<u32>,
    pub dest: PathBuf,
    pub format: AudioFormat,
}
impl BankSelection {
    pub(super) async fn prepare(
        self,
        p: Arc<browser::ExportProgress>,
    ) -> Result<(browser::output::Outputs, jobs::Work), String> {
        let cli = matches!(self.format, AudioFormat::Wav).then(cli).transpose()?;
        let (outputs, jobs) =
            blocking(move || browser::sound::AudioExport::batch(self.archive, self.nodes, &self.dest, cli, &p))
                .await
                .map_err(|e| e.to_string())?
                .map_err(|e| e.to_string())?;
        Ok((outputs, jobs::Work::Audio(jobs)))
    }
}
