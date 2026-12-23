//! gpuView("ree/model"): model key, hidden indices, wireframe, #rrggbb[aa], yaw, pitch, distance; and to play a motion,
//! motions key, motion index, time in seconds, inPlace.
//! Emits load { model, bounds } on upload and error { model, reason } on failure.
use super::{MODELS, Scene, bounds, motion::{PLAYABLE, Playable}};
use nsh_gpu::{
    GpuFrame, GpuRenderer,
    wgpu::{self as w, util::DeviceExt},
};
use serde_json::{Value, json};
use std::{
    borrow::Cow,
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex, OnceLock},
};

const SHADER: &str = r#"
struct Camera {
    center_distance: vec4f,
    right: vec4f,
    up: vec4f,
    back: vec4f,
    projection: vec4f,
    // Half the grid's cell, its height, whether the bones move the vertices.
    floor_grid: vec4f,
}
@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var albedo: texture_2d<f32>;
@group(0) @binding(2) var filtering: sampler;
@group(1) @binding(0) var<storage, read> bones: array<mat4x4f>;
// Six words for each vertex: eight bones of 16 bits, then their weights of 8.
@group(1) @binding(1) var<storage, read> skin: array<u32>;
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
fn moved(vertex: u32) -> mat4x4f {
    if camera.floor_grid.z == 0. {
        return mat4x4f(1.,0.,0.,0., 0.,1.,0.,0., 0.,0.,1.,0., 0.,0.,0.,1.);
    }
    var sum = mat4x4f();
    var weights = 0.;
    for (var i = 0u; i < 8u; i++) {
        let weight = f32((skin[vertex*6u+4u+i/4u] >> (i%4u*8u)) & 255u);
        if weight > 0. {
            sum += bones[(skin[vertex*6u+i/2u] >> (i%2u*16u)) & 65535u] * weight;
            weights += weight;
        }
    }
    return sum * (1./weights);
}
@vertex fn vertex(@builtin(vertex_index) i: u32, @location(0) pos: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f) -> Vertex {
    let m = moved(i);
    return Vertex(project((m*vec4f(pos,1.)).xyz),(m*vec4f(normal,0.)).xyz,uv);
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
// Drawn a little nearer than the faces, so the lines of the ones in front lie on them.
@vertex fn wire_vertex(@builtin(vertex_index) i: u32, @location(0) pos: vec3f) -> @builtin(position) vec4f {
    let clip = project((moved(i)*vec4f(pos,1.)).xyz);
    return vec4f(clip.xy, clip.z - clip.w * camera.projection.w / (camera.projection.w - camera.projection.z) * 0.002, clip.w);
}
@fragment fn wire_color() -> @location(0) vec4f {
    return vec4f(0.6,0.66,1.0,0.45);
}
@fragment fn outline(in: Vertex) -> @location(0) vec4f {
    return vec4f(0.055,0.05,0.047,1.0);
}
"#;
const DEPTH: w::TextureFormat = w::TextureFormat::Depth32Float;

struct Draw {
    vertices: w::Buffer,
    indices: w::Buffer,
    /// The triangles' sides, two indices each: twice `count`.
    sides: w::Buffer,
    count: u32,
    vertex_count: u32,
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
    wire: w::RenderPipeline,
    camera: w::Buffer,
    images: Vec<w::BindGroup>,
    skins: w::BindGroupLayout,
    /// Bound where nothing moves.
    still: w::BindGroup,
}

/// A motion file's skins on the device, and the bones they follow.
struct Moving {
    source: Arc<Playable>,
    bones: w::Buffer,
    /// One for each of the model's meshes.
    skins: Vec<w::BindGroup>,
}
impl Moving {
    fn new(device: &w::Device, layout: &w::BindGroupLayout, source: Arc<Playable>, model: &Uploaded) -> Result<Self, String> {
        let bones = device.create_buffer(&w::BufferDescriptor {
            label: None,
            size: source.source.rig.bones() as u64 * 64,
            usage: w::BufferUsages::STORAGE | w::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut skins = Vec::new();
        for (skin, draw) in source.source.skins.iter().zip(&model.draws) {
            let words: Vec<[u32; 6]> = (0..draw.vertex_count as usize)
                .map(|vertex| {
                    let mut words = [0; 6];
                    for (i, (bone, weight)) in skin.influences(vertex).into_iter().take(8).enumerate() {
                        words[i / 2] |= u32::from(bone) << (i % 2 * 16);
                        words[4 + i / 4] |= ((weight * 255.).round() as u32) << (i % 4 * 8);
                    }
                    words
                })
                .collect();
            if size_of_val(&words[..]) as u64 > device.limits().max_storage_buffer_binding_size {
                return Err("The model is too large to animate on this graphics card".into());
            }
            let contents = if words.is_empty() { &[0; 24] } else { bytemuck::cast_slice(&words) };
            let skin = device.create_buffer_init(&w::util::BufferInitDescriptor { label: None, contents, usage: w::BufferUsages::STORAGE });
            skins.push(skin_group(device, layout, &bones, &skin));
        }
        Ok(Self { source, bones, skins })
    }
}
fn skin_group(device: &w::Device, layout: &w::BindGroupLayout, bones: &w::Buffer, skin: &w::Buffer) -> w::BindGroup {
    device.create_bind_group(&w::BindGroupDescriptor {
        label: None,
        layout,
        entries: &[
            w::BindGroupEntry { binding: 0, resource: bones.as_entire_binding() },
            w::BindGroupEntry { binding: 1, resource: skin.as_entire_binding() },
        ],
    })
}

#[derive(Clone, Copy, PartialEq)]
enum Layer {
    Body,
    Outline,
    Grid,
    Wire,
}
const LAYERS: [Layer; 4] = [Layer::Body, Layer::Outline, Layer::Grid, Layer::Wire];
fn pipeline(
    device: &w::Device,
    format: w::TextureFormat,
    layout: &w::PipelineLayout,
    layer: Layer,
) -> w::RenderPipeline {
    let grid = layer == Layer::Grid;
    let lines = grid || layer == Layer::Wire;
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
            entry_point: Some(match layer {
                Layer::Grid => "grid_vertex",
                Layer::Wire => "wire_vertex",
                Layer::Body | Layer::Outline => "vertex",
            }),
            compilation_options: Default::default(),
            buffers: if grid { &[] } else { &buffers },
        },
        fragment: Some(w::FragmentState {
            module: &module,
            entry_point: Some(match layer {
                Layer::Grid => "grid_color",
                Layer::Outline => "outline",
                Layer::Wire => "wire_color",
                Layer::Body => "fragment",
            }),
            compilation_options: Default::default(),
            targets: &[Some(w::ColorTargetState {
                format,
                blend: lines.then_some(w::BlendState::ALPHA_BLENDING),
                write_mask: w::ColorWrites::ALL,
            })],
        }),
        primitive: w::PrimitiveState {
            topology: if lines {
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
    mips: u32,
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
        mip_level_count: mips,
        sample_count: 1,
        dimension: w::TextureDimension::D2,
        format,
        usage,
        view_formats: &[],
    })
}
/// The image at half its size, each pixel the average of the four it covers; a side of 1 stays 1.
/// Alpha is averaged like the colors: in these textures it is material data, not coverage.
fn next_mip(rgba: &[u8], width: u32, height: u32) -> Vec<u8> {
    let [width, height] = [width as usize, height as usize];
    let pixel = |x: usize, y: usize, c: usize| u32::from(rgba[(y.min(height - 1) * width + x.min(width - 1)) * 4 + c]);
    let mut out = Vec::with_capacity((width / 2).max(1) * (height / 2).max(1) * 4);
    for y in (0..(height / 2).max(1)).map(|y| y * 2) {
        for x in (0..(width / 2).max(1)).map(|x| x * 2) {
            for c in 0..4 {
                let sum = pixel(x, y, c) + pixel(x + 1, y, c) + pixel(x, y + 1, c) + pixel(x + 1, y + 1, c);
                out.push(((sum + 2) / 4) as u8);
            }
        }
    }
    out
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
            mipmap_filter: w::MipmapFilterMode::Linear,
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

        let skins = device.create_bind_group_layout(&w::BindGroupLayoutDescriptor {
            label: None,
            entries: &[0, 1].map(|binding| w::BindGroupLayoutEntry {
                binding,
                visibility: w::ShaderStages::VERTEX,
                ty: w::BindingType::Buffer {
                    ty: w::BufferBindingType::Storage { read_only: true },
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }),
        });
        let nothing = device.create_buffer(&w::BufferDescriptor {
            label: None,
            size: 64,
            usage: w::BufferUsages::STORAGE,
            mapped_at_creation: false,
        });
        let still = skin_group(device, &skins, &nothing, &nothing);
        let layout = device.create_pipeline_layout(&w::PipelineLayoutDescriptor {
            label: None,
            bind_group_layouts: &[Some(&layout), Some(&skins)],
            immediate_size: 0,
        });
        let [body, outline, grid, wire] = LAYERS.map(|o| pipeline(device, format, &layout, o));
        Self {
            gpu,
            format,
            layout,
            body,
            outline,
            grid,
            wire,
            camera,
            images,
            skins,
            still,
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
                width.max(height).ilog2() + 1,
                w::TextureFormat::Rgba8Unorm,
                w::TextureUsages::COPY_DST | w::TextureUsages::TEXTURE_BINDING,
            );
            // Each level halves the one before, so a texture seen from afar does not turn to noise.
            let mut level = Cow::Borrowed(rgba);
            for mip in 0..tex.mip_level_count() {
                let size = tex.size().mip_level_size(mip, w::TextureDimension::D2);
                if mip > 0 {
                    let before = tex.size().mip_level_size(mip - 1, w::TextureDimension::D2);
                    level = Cow::Owned(next_mip(&level, before.width, before.height));
                }
                queue.write_texture(
                    w::TexelCopyTextureInfo {
                        mip_level: mip,
                        ..tex.as_image_copy()
                    },
                    &level,
                    w::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(size.width * 4),
                        rows_per_image: None,
                    },
                    size,
                );
            }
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
            let sides: Vec<[u32; 6]> =
                mesh.indices.as_chunks::<3>().0.iter().map(|&[a, b, c]| [a, b, b, c, c, a]).collect();
            draws.push(Draw {
                sides: buffer(bytemuck::cast_slice(&sides), w::BufferUsages::INDEX),
                vertices: buffer(bytemuck::cast_slice(&vertices), w::BufferUsages::VERTEX),
                indices: buffer(bytemuck::cast_slice(&mesh.indices), w::BufferUsages::INDEX),
                count: mesh.indices.len() as u32,
                vertex_count: mesh.positions.len() as u32,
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
    wireframe: bool,
    yaw: f32,
    pitch: f32,
    distance: f32,
    model: Option<View>,
    /// The key of the motions to play, 0 for none, with which of them and where in it.
    motions: u32,
    motion: u32,
    time: f32,
    in_place: bool,
    moving: Option<Moving>,
    /// The motion, by its file's key and its index, that could not be played.
    unplayable: Option<(u32, u32)>,
    depth: Option<(u32, u32, w::TextureView)>,
}
impl Renderer {
    fn upload(&mut self, f: &mut GpuFrame<'_>) -> Result<(), String> {
        let scene = MODELS.find(self.key).ok_or("Model released")?;
        let gpu = scene.lock().unwrap().upload(f.device(), f.queue())?;
        self.model = Some(View::new(f.device(), f.format(), gpu.clone()));
        self.moving = None;
        let b = &gpu.bounds;
        f.emit(
            "load",
            json!({"model":self.key,"bounds":{"center":b.center,"radius":b.radius,"min":b.min,"max":b.max}}),
        );
        Ok(())
    }
    /// Puts the bones where the motion has them now.
    fn play(&mut self, device: &w::Device, queue: &w::Queue) -> Result<(), String> {
        let Some(model) = self.model.as_ref().filter(|_| self.motions != 0) else {
            self.moving = None;
            return Ok(());
        };
        let moving = match &mut self.moving {
            Some(moving) => moving,
            None => {
                let source = PLAYABLE.find(self.motions).ok_or("Motions released")?;
                self.moving.insert(Moving::new(device, &model.skins, source, &model.gpu)?)
            }
        };
        let pose = moving.source.pose(self.motion, self.time, self.in_place)?;
        queue.write_buffer(&moving.bones, 0, bytemuck::cast_slice(&pose));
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
            "motions" => {
                let key = v.as_f64().unwrap_or_default() as u32;
                if key != self.motions {
                    self.motions = key;
                    self.moving = None;
                }
            }
            "motion" => self.motion = v.as_f64().unwrap_or_default() as u32,
            "time" => self.time = number(),
            "inPlace" => self.in_place = v.as_bool().unwrap_or(false),
            "grid" => self.grid = v.as_bool().unwrap_or(false),
            "wireframe" => self.wireframe = v.as_bool().unwrap_or(false),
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
            [view.body, view.outline, view.grid, view.wire] =
                LAYERS.map(|o| pipeline(f.device(), view.format, &view.layout, o));
        }
        if self.depth.as_ref().is_none_or(|(x, y, _)| (*x, *y) != (width, height)) {
            self.depth = Some((
                width,
                height,
                surface(f.device(), width, height, 1, DEPTH, w::TextureUsages::RENDER_ATTACHMENT)
                    .create_view(&Default::default()),
            ));
        }
        let wanted = Some((self.motions, self.motion));
        if self.unplayable != wanted
            && let Err(reason) = self.play(f.device(), f.queue())
        {
            self.moving = None;
            self.unplayable = wanted;
            f.emit("motionError", json!({"motions":self.motions,"reason":reason}));
        }
        let moves = self.moving.is_some();
        if let Some(m) = &self.model {
            let (sy, cy) = self.yaw.sin_cos();
            let (sp, cp) = self.pitch.sin_cos();
            let b = &m.gpu.bounds;
            let [x, y, z] = [b.center[0] as f32, b.center[1] as f32, b.center[2] as f32];
            let radius = (b.radius as f32).max(0.001);
            let distance = if self.distance > 0. { self.distance } else { 3. * radius };
            // A motion reaches past the bounds the model has at rest.
            let far = distance + if moves { 20. } else { 2. } * radius;
            let focal = 1. / (std::f32::consts::FRAC_PI_8).tan();
            let data = [
                [x, y, z, distance],
                [cy, 0., -sy, 0.],
                [-sy * sp, cp, -cy * sp, 0.],
                [sy * cp, sp, cy * cp, 0.],
                [focal * height as f32 / width as f32, focal, radius * 0.001, far],
                [radius * 0.14, b.min[1] as f32, f32::from(moves), 0.],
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
                pass.set_bind_group(1, &m.still, &[]);
                pass.draw(0..84, 0..1);
            }
            let wire = self.wireframe.then_some((false, &m.wire, true));
            for (outline, pipeline, lines) in [(true, &m.outline, false), (false, &m.body, false)].into_iter().chain(wire) {
                pass.set_pipeline(pipeline);
                for (i, d) in m.gpu.draws.iter().enumerate() {
                    if d.outline != outline || d.count < 3 || self.hidden.contains(&(i as u32)) {
                        continue;
                    }
                    pass.set_bind_group(0, &m.images[d.material], &[]);
                    let skin = self.moving.as_ref().map_or(&m.still, |moving| &moving.skins[i]);
                    pass.set_bind_group(1, skin, &[]);
                    pass.set_vertex_buffer(0, d.vertices.slice(..));
                    let (indices, count) = if lines { (&d.sides, d.count / 3 * 6) } else { (&d.indices, d.count) };
                    pass.set_index_buffer(indices.slice(..), w::IndexFormat::Uint32);
                    pass.draw_indexed(0..count, 0, 0..1);
                }
            }
        }
    }
}

/// The device thumbnails are drawn on, apart from the window's: a thumbnail never holds up a frame.
fn thumbnail_device() -> Result<&'static Mutex<(w::Device, w::Queue)>, String> {
    static DEVICE: OnceLock<Result<Mutex<(w::Device, w::Queue)>, String>> = OnceLock::new();
    DEVICE
        .get_or_init(|| {
            let instance = w::Instance::default();
            let adapter =
                pollster::block_on(instance.request_adapter(&Default::default())).map_err(|error| error.to_string())?;
            pollster::block_on(adapter.request_device(&Default::default()))
                .map(Mutex::new)
                .map_err(|error| error.to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// Draws `scene` from the preview's first angle on a clear ground: RGBA, `size` pixels a side. It is drawn at twice the
/// size and averaged down, which smooths its edges.
pub(super) fn thumbnail(scene: &Scene, size: u32) -> Result<Vec<u8>, String> {
    let drawn = size * 2;
    // Rows of a texture copied to a buffer start on this boundary.
    let stride = (drawn * 4).next_multiple_of(w::COPY_BYTES_PER_ROW_ALIGNMENT);
    let format = w::TextureFormat::Rgba8Unorm;
    // One at a time: each holds a whole model on the device.
    let guard = thumbnail_device()?.lock().unwrap();
    let (device, queue) = &*guard;
    let gpu = Arc::new(Uploaded::new(device, queue, scene)?);
    let mut renderer = Renderer { model: Some(View::new(device, format, gpu)), yaw: -0.6, pitch: 0.35, ..Default::default() };
    let usage = w::TextureUsages::RENDER_ATTACHMENT | w::TextureUsages::COPY_SRC;
    let texture = surface(device, drawn, drawn, 1, format, usage);
    let target = texture.create_view(&Default::default());
    let mut encoder = device.create_command_encoder(&Default::default());
    renderer.render(&mut GpuFrame::new(nsh_gpu::GpuFrameParts::new(
        device,
        queue,
        &target,
        format,
        (drawn, drawn),
        1.,
        Default::default(),
        &mut encoder,
        &mut vec![],
    )));
    let buffer = device.create_buffer(&w::BufferDescriptor {
        label: None,
        size: u64::from(stride) * u64::from(drawn),
        usage: w::BufferUsages::COPY_DST | w::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    encoder.copy_texture_to_buffer(
        texture.as_image_copy(),
        w::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: w::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(stride), rows_per_image: None },
        },
        texture.size(),
    );
    queue.submit([encoder.finish()]);
    let (sender, mapped) = std::sync::mpsc::channel();
    buffer.slice(..).map_async(w::MapMode::Read, move |result| {
        let _ = sender.send(result);
    });
    device.poll(w::PollType::wait_indefinitely()).map_err(|error| error.to_string())?;
    mapped.recv().map_err(|error| error.to_string())?.map_err(|error| error.to_string())?;
    let pixels = buffer.slice(..).get_mapped_range().map_err(|error| error.to_string())?;
    Ok(halved(&pixels, stride as usize, size as usize))
}

/// Averages each 2 by 2 block of `pixels` into one of `size` a side; what is clear lends no color.
fn halved(pixels: &[u8], stride: usize, size: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(size * size * 4);
    for y in 0..size {
        for x in 0..size {
            let mut sum = [0u32; 4];
            for (dx, dy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
                let at = (y * 2 + dy) * stride + (x * 2 + dx) * 4;
                let alpha = u32::from(pixels[at + 3]);
                (0..3).for_each(|c| sum[c] += u32::from(pixels[at + c]) * alpha);
                sum[3] += alpha;
            }
            let color = |c: usize| (sum[c] / sum[3].max(1)) as u8;
            out.extend([color(0), color(1), color(2), (sum[3] / 4) as u8]);
        }
    }
    out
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
            renderer.set_prop("wireframe", Some(&json!(size == 96)));
            let target = surface(&device, size, 64, 1, format, w::TextureUsages::RENDER_ATTACHMENT)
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
