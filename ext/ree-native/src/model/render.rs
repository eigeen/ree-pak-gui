//! gpuView("ree/model"): model key, hidden indices, #rrggbb[aa], yaw, pitch, distance.
//! Emits load { model, bounds } on upload and error { model, reason } on failure.
use super::{Scene, bounds, registry};
use nsh_gpu::{
    GpuFrame, GpuRenderer,
    wgpu::{self as w, util::DeviceExt},
};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
};

const SHADER: &str = r#"
struct Camera {
    center_distance: vec4f,
    right: vec4f,
    up: vec4f,
    back: vec4f,
    projection: vec4f,
    floor_grid: vec4f,
}
@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var albedo: texture_2d<f32>;
@group(0) @binding(2) var filtering: sampler;
struct Vertex {
    @builtin(position) clip: vec4f,
    @location(0) normal: vec3f,
    @location(1) uv: vec2f,
}
fn project(pos:vec3f)->vec4f {
    let rel = pos - camera.center_distance.xyz;
    let depth = camera.center_distance.w - dot(rel,camera.back.xyz);
    let p = camera.projection;
    return vec4f(dot(rel,camera.right.xyz)*p.x,dot(rel,camera.up.xyz)*p.y,
                        (depth-p.z)*p.w/(p.w-p.z),depth);
}
@vertex fn vertex(@location(0) pos: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f) -> Vertex {
    return Vertex(project(pos),normal,uv);
}
// Two sets of 21 ground lines, spanning the model at its minimum Y.
@vertex fn grid_vertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
    let a = f32(i / 2u % 21u) - 10.;
    let b = select(-10., 10., i % 2u == 1u);
    let xz = select(vec2f(a,b),vec2f(b,a), i >= 42u) * camera.floor_grid.x;
    let center = camera.center_distance.xyz;
    return project(vec3f(center.x+xz.x, camera.floor_grid.y, center.z+xz.y));
}
@fragment fn grid_color()->@location(0) vec4f {
    return vec4f(0.5,0.5,0.5,0.38);
}
@fragment fn fragment(in: Vertex) -> @location(0) vec4f {
    let n = in.normal * inverseSqrt(max(dot(in.normal,in.normal),0.00001));
    let light = 0.35 + 0.65 * max(dot(n,normalize(vec3f(0.45,0.75,0.35))),0.0);
    return vec4f(textureSample(albedo,filtering,in.uv).rgb*light,1.0);
}
@fragment fn outline(in: Vertex) -> @location(0) vec4f {
    return vec4f(0.055,0.05,0.047,1.0);
}
"#;
const DEPTH: w::TextureFormat = w::TextureFormat::Depth32Float;

struct Draw {
    vertices: w::Buffer,
    indices: w::Buffer,
    count: u32,
    material: usize,
    outline: bool,
}

// The JS handle keeps just one representation. Remounts reuse immutable device buffers.
pub(super) enum Asset {
    Cpu(Scene),
    Gpu(Arc<Uploaded>),
}
impl Asset {
    fn upload(&mut self, device: &w::Device, queue: &w::Queue) -> Result<Arc<Uploaded>, String> {
        match self {
            Self::Gpu(gpu) => Ok(gpu.clone()),
            Self::Cpu(scene) => {
                let gpu = Arc::new(Uploaded::new(device, queue, scene)?);
                *self = Self::Gpu(gpu.clone());
                Ok(gpu)
            }
        }
    }
}
pub(super) struct Uploaded {
    images: Vec<w::TextureView>,
    draws: Vec<Draw>,
    bounds: super::Bounds,
}
struct View {
    gpu: Arc<Uploaded>,
    format: w::TextureFormat,
    layout: w::PipelineLayout,
    body: w::RenderPipeline,
    outline: w::RenderPipeline,
    grid: w::RenderPipeline,
    camera: w::Buffer,
    images: Vec<w::BindGroup>,
}

#[derive(Clone, Copy, PartialEq)]
enum Layer {
    Body,
    Outline,
    Grid,
}
const LAYERS: [Layer; 3] = [Layer::Body, Layer::Outline, Layer::Grid];
fn pipeline(
    device: &w::Device,
    format: w::TextureFormat,
    layout: &w::PipelineLayout,
    layer: Layer,
) -> w::RenderPipeline {
    let grid = layer == Layer::Grid;
    let module = device.create_shader_module(w::ShaderModuleDescriptor {
        label: Some("REE mesh"),
        source: w::ShaderSource::Wgsl(SHADER.into()),
    });
    let attrs = w::vertex_attr_array![0=>Float32x3,1=>Float32x3,2=>Float32x2];
    let buffers = [Some(w::VertexBufferLayout {
        array_stride: 32,
        step_mode: w::VertexStepMode::Vertex,
        attributes: &attrs,
    })];
    device.create_render_pipeline(&w::RenderPipelineDescriptor {
        label: Some("REE mesh"),
        layout: Some(layout),
        vertex: w::VertexState {
            module: &module,
            entry_point: Some(if grid { "grid_vertex" } else { "vertex" }),
            compilation_options: Default::default(),
            buffers: if grid { &[] } else { &buffers },
        },
        fragment: Some(w::FragmentState {
            module: &module,
            entry_point: Some(match layer {
                Layer::Grid => "grid_color",
                Layer::Outline => "outline",
                Layer::Body => "fragment",
            }),
            compilation_options: Default::default(),
            targets: &[Some(w::ColorTargetState {
                format,
                blend: grid.then_some(w::BlendState::ALPHA_BLENDING),
                write_mask: w::ColorWrites::ALL,
            })],
        }),
        primitive: w::PrimitiveState {
            topology: if grid {
                w::PrimitiveTopology::LineList
            } else {
                w::PrimitiveTopology::TriangleList
            },
            ..Default::default()
        },
        depth_stencil: Some(w::DepthStencilState {
            format: DEPTH,
            depth_write_enabled: Some(layer == Layer::Body),
            depth_compare: Some(w::CompareFunction::Less),
            stencil: Default::default(),
            bias: Default::default(),
        }),
        multisample: Default::default(),
        multiview_mask: None,
        cache: None,
    })
}
fn surface(
    device: &w::Device,
    width: u32,
    height: u32,
    format: w::TextureFormat,
    usage: w::TextureUsages,
) -> w::Texture {
    device.create_texture(&w::TextureDescriptor {
        label: None,
        size: w::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: w::TextureDimension::D2,
        format,
        usage,
        view_formats: &[],
    })
}
// FNV-1a on UTF-16 code units, then HSL(hue, 0.45, 0.62) as in the WebGL preview.
fn material_color(name: &str) -> [u8; 4] {
    let hash = name
        .encode_utf16()
        .fold(2166136261u32, |h, c| (h ^ u32::from(c)).wrapping_mul(16777619));
    let hue = (hash % 360) as f32 / 60.;
    let channel = |shift: f32| {
        let k = (hue + shift) % 6.;
        let t = (k - 3.).abs() - 1.;
        ((0.62 + 0.45 * 0.38 * (2. * t.clamp(0., 1.) - 1.)) * 255.).round() as u8
    };
    [channel(0.), channel(4.), channel(2.), 255]
}
impl View {
    fn new(device: &w::Device, format: w::TextureFormat, gpu: Arc<Uploaded>) -> Self {
        let layout = device.create_bind_group_layout(&w::BindGroupLayoutDescriptor {
            label: None,
            entries: &[
                w::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: w::ShaderStages::VERTEX,
                    ty: w::BindingType::Buffer {
                        ty: w::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                w::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: w::ShaderStages::FRAGMENT,
                    ty: w::BindingType::Texture {
                        sample_type: w::TextureSampleType::Float { filterable: true },
                        view_dimension: w::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                w::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: w::ShaderStages::FRAGMENT,
                    ty: w::BindingType::Sampler(w::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });
        let camera = device.create_buffer(&w::BufferDescriptor {
            label: None,
            size: 96,
            usage: w::BufferUsages::UNIFORM | w::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&w::SamplerDescriptor {
            address_mode_u: w::AddressMode::Repeat,
            address_mode_v: w::AddressMode::Repeat,
            min_filter: w::FilterMode::Linear,
            mag_filter: w::FilterMode::Linear,
            ..Default::default()
        });
        let images = gpu
            .images
            .iter()
            .map(|view| {
                device.create_bind_group(&w::BindGroupDescriptor {
                    label: None,
                    layout: &layout,
                    entries: &[
                        w::BindGroupEntry {
                            binding: 0,
                            resource: camera.as_entire_binding(),
                        },
                        w::BindGroupEntry {
                            binding: 1,
                            resource: w::BindingResource::TextureView(view),
                        },
                        w::BindGroupEntry {
                            binding: 2,
                            resource: w::BindingResource::Sampler(&sampler),
                        },
                    ],
                })
            })
            .collect();

        let layout = device.create_pipeline_layout(&w::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let [body, outline, grid] = LAYERS.map(|o| pipeline(device, format, &layout, o));
        Self {
            gpu,
            format,
            layout,
            body,
            outline,
            grid,
            camera,
            images,
        }
    }
}
impl Uploaded {
    fn new(device: &w::Device, queue: &w::Queue, s: &Scene) -> Result<Self, String> {
        let limit = device.limits().max_texture_dimension_2d;
        let upload = |width: u32, height: u32, rgba: &[u8]| {
            let tex = surface(
                device,
                width,
                height,
                w::TextureFormat::Rgba8Unorm,
                w::TextureUsages::COPY_DST | w::TextureUsages::TEXTURE_BINDING,
            );
            queue.write_texture(
                tex.as_image_copy(),
                rgba,
                w::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(width * 4),
                    rows_per_image: None,
                },
                tex.size(),
            );
            tex.create_view(&Default::default())
        };
        let mut images = vec![];
        let mut colors = HashMap::new();
        let mapped: Vec<_> = s
            .textures
            .iter()
            .map(|image| {
                if image.width.max(image.height) > limit {
                    return None;
                }
                images.push(upload(image.width, image.height, &image.rgba));
                Some(images.len() - 1)
            })
            .collect();
        let buffer = |contents: &[u8], usage| {
            device.create_buffer_init(&w::util::BufferInitDescriptor {
                label: None,
                contents,
                usage,
            })
        };
        let mut draws = vec![];
        for mesh in &s.geometry.meshes {
            if mesh.indices.iter().any(|&i| i as usize >= mesh.positions.len()) {
                return Err(format!("Invalid indices in {}", mesh.name));
            }
            let mut vertices = Vec::with_capacity(mesh.positions.len());
            for (i, &[x, y, z]) in mesh.positions.iter().enumerate() {
                let [nx, ny, nz] = mesh.normals.get(i).copied().unwrap_or([0., 1., 0.]);
                let [u, v] = mesh.uvs.get(i).copied().unwrap_or_default();
                vertices.push([x, y, z, nx, ny, nz, u, v]);
            }
            draws.push(Draw {
                vertices: buffer(bytemuck::cast_slice(&vertices), w::BufferUsages::VERTEX),
                indices: buffer(bytemuck::cast_slice(&mesh.indices), w::BufferUsages::INDEX),
                count: mesh.indices.len() as u32,
                outline: mesh.outline,
                material: s
                    .albedo
                    .get(mesh.material_index)
                    .copied()
                    .flatten()
                    .and_then(|i| mapped[i])
                    .unwrap_or_else(|| {
                        let name = s
                            .geometry
                            .materials
                            .get(mesh.material_index)
                            .map_or(mesh.name.as_str(), |m| m.name.as_str());
                        *colors.entry(name).or_insert_with(|| {
                            images.push(upload(1, 1, &material_color(name)));
                            images.len() - 1
                        })
                    }),
            });
        }
        Ok(Self {
            images,
            draws,
            bounds: bounds(s),
        })
    }
}
#[derive(Default)]
pub(crate) struct Renderer {
    key: u32,
    pending: bool,
    hidden: HashSet<u32>,
    background: w::Color,
    grid: bool,
    yaw: f32,
    pitch: f32,
    distance: f32,
    model: Option<View>,
    depth: Option<(u32, u32, w::TextureView)>,
}
impl Renderer {
    fn upload(&mut self, f: &mut GpuFrame<'_>) -> Result<(), String> {
        let scene = registry()
            .lock()
            .unwrap()
            .iter()
            .find(|(k, _)| *k == self.key)
            .and_then(|(_, s)| s.upgrade())
            .ok_or("Model released")?;
        let gpu = scene.lock().unwrap().upload(f.device(), f.queue())?;
        self.model = Some(View::new(f.device(), f.format(), gpu.clone()));
        let b = &gpu.bounds;
        f.emit(
            "load",
            json!({"model":self.key,"bounds":{"center":b.center,"radius":b.radius,"min":b.min,"max":b.max}}),
        );
        Ok(())
    }
}
impl GpuRenderer for Renderer {
    fn set_prop(&mut self, name: &str, value: Option<&Value>) {
        let v = value.unwrap_or(&Value::Null);
        let number = || v.as_f64().unwrap_or_default() as f32;
        match name {
            "model" => {
                let key = v.as_f64().unwrap_or_default() as u32;
                if key != self.key {
                    self.key = key;
                    self.model = None;
                    self.pending = key != 0
                }
            }
            "grid" => self.grid = v.as_bool().unwrap_or(false),
            "hidden" => {
                self.hidden = v
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|v| v.as_f64().map(|n| n as u32))
                    .collect()
            }
            "yaw" => self.yaw = number(),
            "pitch" => self.pitch = number(),
            "distance" => self.distance = number(),
            "background" => {
                self.background = Default::default();
                let text = v.as_str().unwrap_or("");
                let hex = text.strip_prefix('#').unwrap_or(text);
                if !matches!(hex.len(), 6 | 8) || !hex.bytes().all(|v| v.is_ascii_hexdigit()) {
                    return;
                }
                if let Ok(rgba) = u32::from_str_radix(hex, 16) {
                    let [r, g, b, a] = if hex.len() == 6 {
                        (rgba << 8 | 255).to_be_bytes()
                    } else {
                        rgba.to_be_bytes()
                    };
                    let channel = |n: u8| f64::from(n) / 255.;
                    self.background = w::Color {
                        r: channel(r),
                        g: channel(g),
                        b: channel(b),
                        a: channel(a),
                    };
                }
            }
            _ => (),
        }
    }
    fn render(&mut self, f: &mut GpuFrame<'_>) {
        let (width, height) = (f.width(), f.height());
        if width == 0 || height == 0 {
            return;
        }
        if self.pending {
            self.pending = false;
            self.model = None;
            if let Err(reason) = self.upload(f) {
                f.emit("error", json!({"model":self.key,"reason":reason}));
            }
        }
        if let Some(view) = &mut self.model
            && view.format != f.format()
        {
            view.format = f.format();
            [view.body, view.outline, view.grid] = LAYERS.map(|o| pipeline(f.device(), view.format, &view.layout, o));
        }
        if self.depth.as_ref().is_none_or(|(x, y, _)| (*x, *y) != (width, height)) {
            self.depth = Some((
                width,
                height,
                surface(f.device(), width, height, DEPTH, w::TextureUsages::RENDER_ATTACHMENT)
                    .create_view(&Default::default()),
            ));
        }
        if let Some(m) = &self.model {
            let (sy, cy) = self.yaw.sin_cos();
            let (sp, cp) = self.pitch.sin_cos();
            let b = &m.gpu.bounds;
            let [x, y, z] = [b.center[0] as f32, b.center[1] as f32, b.center[2] as f32];
            let radius = (b.radius as f32).max(0.001);
            let distance = if self.distance > 0. { self.distance } else { 3. * radius };
            let far = distance + 2. * radius;
            let focal = 1. / (std::f32::consts::FRAC_PI_8).tan();
            let data = [
                [x, y, z, distance],
                [cy, 0., -sy, 0.],
                [-sy * sp, cp, -cy * sp, 0.],
                [sy * cp, sp, cy * cp, 0.],
                [focal * height as f32 / width as f32, focal, radius * 0.001, far],
                [radius * 0.14, b.min[1] as f32, 0., 0.],
            ];
            f.queue().write_buffer(&m.camera, 0, bytemuck::cast_slice(&data));
        }
        let target = f.target().clone();
        let mut pass = f.encoder().begin_render_pass(&w::RenderPassDescriptor {
            color_attachments: &[Some(w::RenderPassColorAttachment {
                view: &target,
                depth_slice: None,
                resolve_target: None,
                ops: w::Operations {
                    load: w::LoadOp::Clear(self.background),
                    store: w::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: Some(w::RenderPassDepthStencilAttachment {
                view: &self.depth.as_ref().unwrap().2,
                depth_ops: Some(w::Operations {
                    load: w::LoadOp::Clear(1.),
                    store: w::StoreOp::Discard,
                }),
                stencil_ops: None,
            }),
            ..Default::default()
        });
        if let Some(m) = &self.model {
            if self.grid
                && let Some(group) = m.images.first()
            {
                pass.set_pipeline(&m.grid);
                pass.set_bind_group(0, group, &[]);
                pass.draw(0..84, 0..1);
            }
            for (outline, pipeline) in [(true, &m.outline), (false, &m.body)] {
                pass.set_pipeline(pipeline);
                for (i, d) in m.gpu.draws.iter().enumerate() {
                    if d.outline != outline || d.count == 0 || self.hidden.contains(&(i as u32)) {
                        continue;
                    }
                    pass.set_bind_group(0, &m.images[d.material], &[]);
                    pass.set_vertex_buffer(0, d.vertices.slice(..));
                    pass.set_index_buffer(d.indices.slice(..), w::IndexFormat::Uint32);
                    pass.draw_indexed(0..d.count, 0, 0..1);
                }
            }
        }
    }
}

/// Validate WGSL and bindings on the actual backend; no window or TSX required.
#[test]
#[ignore = "requires a graphics adapter"]
fn offscreen_pipeline() {
    let instance = w::Instance::default();
    let adapter = pollster::block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = pollster::block_on(adapter.request_device(&Default::default())).unwrap();
    let mut model = Scene {
        geometry: Default::default(),
        textures: vec![ree_pak_browser::model::Image {
            width: device.limits().max_texture_dimension_2d + 1,
            height: 1,
            rgba: vec![],
            path: "large".into(),
            mip: 0,
        }],
        albedo: vec![Some(0)],
        texture_errors: vec![None],
    };
    for outline in [true, false] {
        model.geometry.meshes.push(Default::default());
        let mesh = model.geometry.meshes.last_mut().unwrap();
        mesh.outline = outline;
        mesh.positions = vec![[0., 0., 0.], [1., 0., 0.], [0., 1., 0.]];
        mesh.indices = vec![0, 1, 2];
    }
    let mut asset = Asset::Cpu(model);
    let gpu = asset.upload(&device, &queue).unwrap();
    assert!(Arc::ptr_eq(&gpu, &asset.upload(&device, &queue).unwrap()));
    let mut renderer = Renderer {
        model: Some(View::new(&device, w::TextureFormat::Rgba8Unorm, gpu)),
        ..Default::default()
    };
    for format in [w::TextureFormat::Rgba8Unorm, w::TextureFormat::Bgra8Unorm] {
        for size in [64, 96] {
            renderer.set_prop("grid", Some(&json!(size == 96)));
            let target = surface(&device, size, 64, format, w::TextureUsages::RENDER_ATTACHMENT)
                .create_view(&Default::default());
            let mut encoder = device.create_command_encoder(&Default::default());
            let mut events = vec![];
            renderer.render(&mut GpuFrame::new(nsh_gpu::GpuFrameParts::new(
                &device,
                &queue,
                &target,
                format,
                (size, 64),
                1.,
                Default::default(),
                &mut encoder,
                &mut events,
            )));
            queue.submit([encoder.finish()]);
            assert!(events.is_empty());
        }
    }
}
