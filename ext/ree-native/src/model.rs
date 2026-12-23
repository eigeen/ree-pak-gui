//! JS owns a compact handle. Only the GPU thread reads the vertex arrays.
use super::*;
use browser::model::Model as Scene;
use std::sync::{Mutex, Weak, atomic::AtomicU32};
mod motion;
mod render;
pub(super) use motion::{MotionFile, Motions, MotionsOpen, files as motion_files};
pub(super) use render::Renderer;

/// Model `id` drawn on a clear ground, `size` pixels a side.
pub(super) fn thumbnail(archive: &browser::Archive, id: u32, size: u32) -> Result<browser::Texture, String> {
    let scene = archive.model(id, false, &Default::default()).map_err(|error| error.to_string())?;
    let rgba = render::thumbnail(&scene, size)?;
    Ok(browser::Texture { width: size, height: size, format: String::new(), pixel_width: size, pixel_height: size, rgba })
}

/// What JS handles hold, for the renderer to find by the key it gets as a prop. Keys start at 1.
struct Registry<T>(Mutex<Vec<(u32, Weak<T>)>>);
impl<T> Registry<T> {
    const fn new() -> Self {
        Self(Mutex::new(Vec::new()))
    }
    fn add(&self, asset: &Arc<T>) -> u32 {
        static NEXT: AtomicU32 = AtomicU32::new(1);
        let key = NEXT.fetch_add(1, Ordering::Relaxed);
        let mut entries = self.0.lock().unwrap();
        entries.retain(|(_, weak)| weak.strong_count() != 0);
        entries.push((key, Arc::downgrade(asset)));
        key
    }
    fn find(&self, key: u32) -> Option<Arc<T>> {
        self.0.lock().unwrap().iter().find(|(own, _)| *own == key)?.1.upgrade()
    }
}
static MODELS: Registry<Mutex<render::Asset>> = Registry::new();
#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum Resolution {
    Standard,
    High,
}
/// A cancellable mesh and material lookup.
#[class]
pub struct ModelOpen {
    source: Option<(Arc<browser::Archive>, u32, Resolution)>,
    progress: Arc<browser::ExportProgress>,
}
impl ModelOpen {
    pub(super) fn new(archive: Arc<browser::Archive>, id: u32, resolution: Resolution) -> Self {
        Self {
            source: Some((archive, id, resolution)),
            progress: Arc::default(),
        }
    }
}
#[class]
impl ModelOpen {
    /// Stop reading or decoding further resources.
    pub fn cancel(&self) {
        self.progress.cancel()
    }
    /// Load the model once. Null on cancellation.
    pub async fn run(this: Instance<Self>) -> Result<Option<Instance<Model>>, String> {
        let (source, p) = this.with_mut(|s| (s.source.take(), s.progress.clone()));
        let (archive, id, resolution) = source.ok_or("Already started")?;
        let q = p.clone();
        let result = blocking(move || archive.model(id, resolution == Resolution::High, &q))
            .await
            .map_err(|e| e.to_string())?;
        if p.is_cancelled() {
            return Ok(None);
        }
        let scene = result.map_err(|e| e.to_string())?;
        Ok(Some(Instance::new(Model::new(scene))))
    }
}
#[derive(Clone, Debug, JsObject)]
pub struct MeshInfo {
    pub index: u32,
    pub name: String,
    pub material: u32,
}
#[derive(Clone, Debug, JsObject)]
pub struct MaterialInfo {
    pub name: String,
    pub albedo: Option<String>,
    pub normal: Option<String>,
    pub texture: Option<String>,
    pub mip: Option<u32>,
    pub texture_error: Option<String>,
}
#[derive(Clone, Debug, JsObject)]
pub struct Bounds {
    pub min: Vec<f64>,
    pub max: Vec<f64>,
    pub center: Vec<f64>,
    pub radius: f64,
}
fn bounds(s: &Scene) -> Bounds {
    let b = s.geometry.bounds;
    Bounds {
        min: b.min.map(f64::from).to_vec(),
        max: b.max.map(f64::from).to_vec(),
        center: b.sphere_center.map(f64::from).to_vec(),
        radius: b.sphere_radius.into(),
    }
}
/// Hold for the lifetime of gpuView("ree/model"). Angles in radians, distance in mesh units.
#[class]
pub struct Model {
    key: u32,
    asset: Arc<Mutex<render::Asset>>,
    bounds: Bounds,
    meshes: Vec<MeshInfo>,
    materials: Vec<MaterialInfo>,
    has_bones: bool,
}
impl Model {
    fn new(scene: Scene) -> Self {
        let bounds = bounds(&scene);
        let meshes = scene
            .geometry
            .meshes
            .iter()
            .enumerate()
            .map(|(i, m)| MeshInfo {
                index: i as u32,
                name: m.name.clone(),
                material: m.material_index as u32,
            })
            .collect();
        let materials = scene
            .geometry
            .materials
            .iter()
            .enumerate()
            .map(|(i, m)| {
                let image = scene.albedo[i].map(|j| &scene.textures[j]);
                MaterialInfo {
                    name: m.name.clone(),
                    albedo: m.albedo_texture_path.clone(),
                    normal: m.normal_texture_path.clone(),
                    texture: image.map(|v| v.path.clone()),
                    mip: image.map(|v| v.mip),
                    texture_error: scene.texture_errors[i].clone(),
                }
            })
            .collect();
        let has_bones = !scene.geometry.bones.is_empty();
        let asset = Arc::new(Mutex::new(render::Asset::Cpu(scene)));
        Self {
            key: MODELS.add(&asset),
            bounds,
            meshes,
            materials,
            has_bones,
            asset,
        }
    }
}
#[class]
impl Model {
    /// Pass as the view's model prop.
    #[getter]
    pub fn key(&self) -> u32 {
        self.key
    }
    /// The bounding box and orbit sphere.
    #[getter]
    pub fn bounds(&self) -> Bounds {
        self.bounds.clone()
    }
    /// Whether motions can move it.
    #[getter]
    pub fn has_bones(&self) -> bool {
        self.has_bones
    }
    /// Indices used by the hidden prop and the materials list.
    #[getter]
    pub fn meshes(&self) -> Vec<MeshInfo> {
        self.meshes.clone()
    }
    /// Missing or undecodable albedo references expose textureError and keep the geometry visible.
    #[getter]
    pub fn materials(&self) -> Vec<MaterialInfo> {
        self.materials.clone()
    }
}
