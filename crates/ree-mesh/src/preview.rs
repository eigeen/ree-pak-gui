#[derive(Debug, Clone, Default)]
pub struct PreviewModel {
    pub meshes: Vec<PreviewSubmesh>,
    pub materials: Vec<PreviewMaterial>,
    pub bounds: PreviewBounds,
}

#[derive(Debug, Clone, Default)]
pub struct PreviewSubmesh {
    pub name: String,
    pub material_index: usize,
    pub outline: bool,
    pub positions: Vec<[f32; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub uvs: Vec<[f32; 2]>,
    pub indices: Vec<u32>,
}

#[derive(Debug, Clone, Default)]
pub struct PreviewMaterial {
    pub name: String,
    pub albedo_texture_path: Option<String>,
    pub normal_texture_path: Option<String>,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct PreviewBounds {
    pub min: [f32; 3],
    pub max: [f32; 3],
    pub sphere_center: [f32; 3],
    pub sphere_radius: f32,
}

impl PreviewBounds {
    /// The box around the points, and the sphere around that box.
    pub fn around<'a>(points: impl IntoIterator<Item = &'a [f32; 3]>) -> Self {
        let (mut min, mut max) = ([f32::MAX; 3], [f32::MIN; 3]);
        for point in points {
            for axis in 0..3 {
                min[axis] = min[axis].min(point[axis]);
                max[axis] = max[axis].max(point[axis]);
            }
        }
        let half: [f32; 3] = std::array::from_fn(|i| (max[i] - min[i]) / 2.);
        Self {
            min,
            max,
            sphere_center: std::array::from_fn(|i| min[i] + half[i]),
            sphere_radius: half.iter().map(|v| v * v).sum::<f32>().sqrt(),
        }
    }
}
