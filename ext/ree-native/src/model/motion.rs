//! A motion file chosen for a model: its motions, played by the renderer and exported with the model.
use super::*;
use crate::ExportFormat;
use crate::jobs::Work;
use browser::model::{ModelFormat, MotionExport, MotionPick, Motions as Source};
use ree_formats::motion::Bound;

/// What the renderer plays from.
pub(super) struct Playable {
    pub source: Source,
    /// The motion read last, by its index.
    bound: Mutex<Option<(u32, Arc<Bound>)>>,
}

impl Playable {
    /// Where the bones move the vertices `seconds` into a motion.
    pub fn pose(&self, motion: u32, seconds: f32, in_place: bool) -> Result<Vec<[f32; 16]>, String> {
        let entry = self.source.list.entries().get(motion as usize).ok_or("No such motion")?;
        let bound = {
            let mut held = self.bound.lock().unwrap();
            match &*held {
                Some((index, bound)) if *index == motion => bound.clone(),
                _ => {
                    let read = self.source.list.motion(motion as usize).map_err(|error| error.to_string())?;
                    let bound = Arc::new(self.source.rig.bind(read));
                    *held = Some((motion, bound.clone()));
                    bound
                }
            }
        };
        Ok(self.source.rig.pose(&bound, seconds * entry.fps, in_place))
    }
}

pub(super) static PLAYABLE: Registry<Playable> = Registry::new();

/// One motion file in the list to choose from.
#[derive(Clone, Debug, JsObject)]
pub struct MotionFile {
    pub node: u32,
    /// The file's name without its version.
    pub name: String,
    pub folder: String,
}

pub(crate) fn files(archive: &browser::Archive, model: u32) -> Vec<MotionFile> {
    archive
        .motion_files(model)
        .into_iter()
        .map(|node| {
            let path = archive.path(node);
            let (folder, name) = path.rsplit_once('/').unwrap_or(("", &path));
            MotionFile { node, name: name.split('.').next().unwrap_or(name).to_owned(), folder: folder.to_owned() }
        })
        .collect()
}

#[derive(Clone, Debug, JsObject)]
pub struct MotionInfo {
    pub index: u32,
    pub name: String,
    pub seconds: f64,
}

/// A cancellable read of a motion file and the model's skeleton.
#[class]
pub struct MotionsOpen {
    source: Option<(Arc<browser::Archive>, u32, u32)>,
    progress: Arc<browser::ExportProgress>,
}

impl MotionsOpen {
    pub(crate) fn new(archive: Arc<browser::Archive>, model: u32, file: u32) -> Self {
        Self { source: Some((archive, model, file)), progress: Arc::default() }
    }
}

#[class]
impl MotionsOpen {
    /// Stop reading.
    pub fn cancel(&self) {
        self.progress.cancel()
    }
    /// Read the file once. Null on cancellation.
    pub async fn run(this: Instance<Self>) -> Result<Option<Instance<Motions>>, String> {
        let (source, p) = this.with_mut(|s| (s.source.take(), s.progress.clone()));
        let (archive, model, file) = source.ok_or("Already started")?;
        let (a, q) = (archive.clone(), p.clone());
        let result = blocking(move || {
            let source = a.motions(model, file, &q).map_err(|error| error.to_string())?;
            let moves = |index| source.list.motion(index).is_ok_and(|motion| source.rig.bind(motion).matched() > 0);
            let fits = (0..source.list.entries().len()).any(moves);
            Ok::<_, String>((source, fits))
        })
        .await
        .map_err(|error| error.to_string())?;
        if p.is_cancelled() {
            return Ok(None);
        }
        let (source, fits) = result?;
        let asset = Arc::new(Playable { source, bound: Mutex::default() });
        Ok(Some(Instance::new(Motions { key: PLAYABLE.add(&asset), archive, model, file, fits, asset })))
    }
}

/// A motion file read for one model. Hold for as long as a view plays it.
#[class]
pub struct Motions {
    key: u32,
    archive: Arc<browser::Archive>,
    model: u32,
    file: u32,
    fits: bool,
    asset: Arc<Playable>,
}

#[class]
impl Motions {
    /// Pass as the view's motions prop.
    #[getter]
    pub fn key(&self) -> u32 {
        self.key
    }
    /// The file's motions, in its order.
    #[getter]
    pub fn list(&self) -> Vec<MotionInfo> {
        let entries = self.asset.source.list.entries().iter().enumerate();
        entries.map(|(index, entry)| MotionInfo { index: index as u32, name: entry.name.clone(), seconds: entry.seconds().into() }).collect()
    }
    /// Whether any of the motions moves any of the model's bones.
    #[getter]
    pub fn fits(&self) -> bool {
        self.fits
    }
    /// Export the model with one motion, or with all of the file's. The format is Glb or Fbx.
    pub fn export(&self, motion: Option<u32>, dest: String, format: ExportFormat) -> Result<OutputJob, String> {
        let format = match format {
            ExportFormat::Glb => ModelFormat::Glb,
            ExportFormat::Fbx => ModelFormat::Fbx,
            _ => return Err("Models export as glTF or FBX".into()),
        };
        let name = match motion {
            Some(index) => self.asset.source.list.entries().get(index as usize).ok_or("No such motion")?.name.clone(),
            None => self.archive.path(self.file).rsplit('/').next().and_then(|name| name.split('.').next()).unwrap_or_default().to_owned(),
        };
        let export = MotionExport { model: self.model, motions: MotionPick { file: self.file, index: motion }, format };
        let outputs = export.outputs(&self.archive, &name, std::path::Path::new(&dest)).map_err(|error| error.to_string())?;
        Ok(OutputJob::new(outputs, Work::Model(self.archive.clone(), export)))
    }
}
