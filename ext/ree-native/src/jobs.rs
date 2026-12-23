use super::*;
use browser::{
    output::Outputs,
    repack::{Pack, Plan},
};

#[module]
/// Prepare a new pak or one per input.
pub struct Repack;
#[module]
impl Repack {
    /// Freeze the source order and conflict scope before walking the inputs.
    pub fn plan(sources: Vec<String>, merged: bool, file_name_hash: bool) -> RepackPreparation {
        RepackPreparation {
            sources: Some(sources.into_iter().map(PathBuf::from).collect()),
            merged,
            file_name_hash,
            progress: Arc::default(),
        }
    }
}
#[class]
/// Cancellable manifest scan.
pub struct RepackPreparation {
    sources: Option<Vec<PathBuf>>,
    merged: bool,
    file_name_hash: bool,
    progress: Arc<browser::ExportProgress>,
}
#[class]
impl RepackPreparation {
    /// Request cancellation. Await the outstanding call for cleanup.
    pub fn cancel(&self) {
        self.progress.cancel()
    }
    /// Read the manifest once, returning null if cancelled.
    pub async fn run(this: Instance<Self>) -> Result<Option<Instance<RepackPlan>>, String> {
        let (paths, merged, hash, p) =
            this.with_mut(|s| (s.sources.take(), s.merged, s.file_name_hash, s.progress.clone()));
        let paths = paths.ok_or("Already started")?;
        blocking(move || {
            let plan = Plan::build(&paths, merged, hash, &p);
            if p.is_cancelled() {
                return Ok(None);
            }
            plan.map(|plan| {
                Some(RepackPlan {
                    chosen: plan.choices(),
                    plan: Arc::new(plan),
                })
            })
            .map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| e.to_string())?
        .map(|v| v.map(Instance::new))
    }
}
#[derive(Clone, Debug, JsObject)]
pub struct PackSource {
    pub root: String,
    pub file_count: u32,
    pub name: String,
}
#[derive(Clone, Debug, JsObject)]
pub struct PackCandidate {
    pub id: u32,
    pub source: u32,
    pub path: Option<String>,
    pub size: f64,
    pub modified: Option<f64>,
}
#[derive(Clone, Debug, JsObject)]
pub struct PackConflict {
    pub key: String,
    pub output: u32,
    pub candidates: Vec<PackCandidate>,
    pub chosen: Option<u32>,
}
#[class]
/// Select one candidate per hash within each output.
pub struct RepackPlan {
    plan: Arc<Plan>,
    chosen: Vec<Option<usize>>,
}
fn job_path(path: &std::path::Path) -> String {
    dunce::simplified(path).display().to_string()
}
fn millis(t: Option<std::time::SystemTime>) -> Option<f64> {
    t.and_then(|v| v.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as f64)
}
#[class]
impl RepackPlan {
    #[getter]
    /// Detected roots, input counts and individual filenames.
    pub fn sources(&self) -> Vec<PackSource> {
        self.plan
            .sources
            .iter()
            .map(|s| PackSource {
                root: job_path(&s.root),
                name: s.name.clone(),
                file_count: s.count as u32,
            })
            .collect()
    }
    #[getter]
    /// Number of entries before resolving duplicates.
    pub fn file_count(&self) -> u32 {
        self.plan.items.len() as u32
    }
    #[getter]
    /// Number of groups needing a choice.
    pub fn conflict_count(&self) -> u32 {
        self.plan.conflicts.len() as u32
    }
    /// Read a half-open page of conflicts in scan order.
    pub fn conflicts(&self, start: u32, end: u32) -> Vec<PackConflict> {
        self.plan
            .conflicts
            .iter()
            .enumerate()
            .take(end as usize)
            .skip(start as usize)
            .map(|(index, c)| PackConflict {
                key: format!("{:016X}", self.plan.items[c.candidates[0]].hash),
                output: c.output as u32,
                chosen: self.chosen[index].map(|id| id as u32),
                candidates: c
                    .candidates
                    .iter()
                    .map(|&id| {
                        let i = &self.plan.items[id];
                        PackCandidate {
                            id: id as u32,
                            source: i.source as u32,
                            path: i.path.clone(),
                            size: i.size as f64,
                            modified: millis(i.modified),
                        }
                    })
                    .collect(),
            })
            .collect()
    }
    /// Conflict ordinal disambiguates the same hash in two independent outputs.
    pub fn choose(&mut self, index: u32, candidate: Option<u32>) -> Result<(), String> {
        let c = self.plan.conflicts.get(index as usize).ok_or("Invalid conflict")?;
        let id = candidate.map(|i| i as usize);
        if id.is_some_and(|id| !c.candidates.contains(&id)) {
            return Err("Invalid candidate".into());
        }
        self.chosen[index as usize] = id;
        Ok(())
    }
    /// Freeze the choices and destination. Empty outputs are omitted.
    pub async fn write(this: Instance<Self>, dest: String) -> Result<OutputJob, String> {
        let (plan, chosen) = this.with(|s| (s.plan.clone(), s.chosen.clone()));
        blocking(move || {
            let (outputs, groups) = plan
                .freeze(std::path::Path::new(&dest), &chosen)
                .map_err(|e| e.to_string())?;
            Ok(OutputJob::new(outputs, Work::Pack(Pack { plan, groups })))
        })
        .await
        .map_err(|e| e.to_string())?
    }
}

pub(super) enum Work {
    Audio(Vec<browser::sound::AudioExport>),
    Pack(Pack),
    Model(Arc<browser::Archive>, browser::model::MotionExport),
}
#[class]
/// A single write of frozen outputs. Scan before run.
pub struct OutputJob {
    work: Option<(Outputs, Work)>,
    banks: Option<super::sound::BankSelection>,
    found: Option<Vec<browser::ExportConflict>>,
    progress: Arc<browser::ExportProgress>,
}
impl OutputJob {
    pub(super) fn banks(selection: super::sound::BankSelection) -> Self {
        Self {
            banks: Some(selection),
            work: None,
            found: None,
            progress: Arc::default(),
        }
    }
    pub(super) fn new(outputs: Outputs, work: Work) -> Self {
        Self {
            work: Some((outputs, work)),
            banks: None,
            found: None,
            progress: Arc::default(),
        }
    }
}
#[class]
impl OutputJob {
    #[getter]
    /// Absolute output paths before the job starts.
    pub fn outputs(&self) -> Vec<String> {
        self.work
            .as_ref()
            .map(|(o, _)| o.files.iter().map(|f| job_path(&f.path)).collect())
            .unwrap_or_default()
    }
    /// Request cancellation. Await the outstanding call for cleanup.
    pub fn cancel(&self) {
        self.progress.cancel()
    }
    /// Find existing destinations. Returns null on cancellation.
    pub async fn scan(this: Instance<Self>) -> Result<Option<u32>, String> {
        let (work, banks, p) = this.with_mut(|s| (s.work.take(), s.banks.take(), s.progress.clone()));
        let work = if let Some(selection) = banks {
            let result = selection.prepare(p.clone()).await;
            if p.is_cancelled() {
                return Ok(None);
            }
            Some(result?)
        } else {
            work
        };
        let work = work.ok_or("Job busy or finished")?;
        let (work, result) = blocking(move || {
            let result = work.0.scan(&p);
            (
                work,
                if p.is_cancelled() {
                    Ok(None)
                } else {
                    result.map(Some).map_err(|e| e.to_string())
                },
            )
        })
        .await
        .map_err(|e| e.to_string())?;
        this.with_mut(|s| {
            s.work = Some(work);
            s.found = None;
            let found = result?;
            let count = found.as_ref().map(|v| v.len() as u32);
            s.found = found;
            Ok(count)
        })
    }
    /// Read a half-open page of conflicts in scan order.
    pub fn conflicts(&self, start: u32, end: u32) -> Vec<ExportConflict> {
        self.found
            .as_deref()
            .unwrap_or_default()
            .iter()
            .take(end as usize)
            .skip(start as usize)
            .map(|c| ExportConflict {
                path: c.path.clone(),
                size: c.size as f64,
                existing_size: c.existing_size as f64,
                existing_modified: millis(c.existing_modified),
            })
            .collect()
    }
    /// files counts committed outputs, bytesDone counts source payload bytes.
    pub async fn run(
        this: Instance<Self>,
        skip: Vec<u32>,
        #[args(status)] on_progress: Callback<ExportStatus>,
    ) -> Result<ExportSummary, String> {
        let ((mut outputs, work), found, p) = this
            .with_mut(|s| {
                if s.work.is_none() || s.found.is_none() {
                    return None;
                }
                Some((s.work.take()?, s.found.take()?, s.progress.clone()))
            })
            .ok_or("Scan the job before running it once")?;
        let progress = p.clone();
        let task = blocking(move || {
            let mut report = outputs.decide(&found, &skip, &p).map_err(|e| e.to_string())?;
            match work {
                Work::Audio(audio) => browser::sound::AudioExport::run_batch(&audio, &outputs, &p, &mut report),
                Work::Pack(pack) => pack.run(&outputs, &p, &mut report),
                Work::Model(archive, export) => export.run(&archive, &outputs, &p, &mut report),
            }
            Ok(ExportSummary {
                files: report.files as f64,
                bytes: report.bytes as f64,
                failed_count: report.failed_count as f64,
                skipped: report.skipped as f64,
                incomplete: report.incomplete.into_iter().map(|f| ExportFailure { path: f.path, error: f.error }).collect(),
                cancelled: p.is_cancelled(),
                dest: job_path(&outputs.dest),
                failures: report
                    .failures
                    .into_iter()
                    .map(|f| ExportFailure {
                        path: f.path,
                        error: f.error,
                    })
                    .collect(),
            })
        });
        while !task.is_finished() {
            timer(PROGRESS_INTERVAL).await;
            if !task.is_finished() {
                on_progress.post(status(&progress))
            }
        }
        task.await.map_err(|e| e.to_string())?
    }
}
