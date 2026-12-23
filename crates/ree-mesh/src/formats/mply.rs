//! Meshlet meshes ("MPLY"): small clusters with their own compressed vertices, merged here into one
//! submesh per part and material. Layout after REE-Lib's MplyMeshFile
//! (https://github.com/kagenocookie/RE-Engine-Lib, MIT License, Copyright (c) 2025 shadowcookie).
use super::mesh::{MeshSerializerVersion, dequantize_normal, is_outline, read_half2};
use crate::{
    preview::{PreviewBounds, PreviewMaterial, PreviewModel, PreviewSubmesh},
    read::{ParseError, ParseResult, Reader},
};

pub const MPLY_MAGIC: u32 = 0x594c_504d;

// Bits shared by every version of a cluster's flags.
const UNIFORM_NORMAL: u32 = 1 << 0;
const UNIFORM_UV0: u32 = 1 << 1;
const POSITION_10_BIT: u32 = 1 << 12;
// Newer versions only.
const SMALL_NORMAL: u32 = 1 << 5;
const POSITION_8_BIT: u32 = 1 << 13;
const TANGENT_SIGNS: u32 = 1 << 15;
// The 2024 layout only.
const SMALL_NORMAL_2024: u32 = 1 << 6;

struct Header {
    /// The first layout, used by games of 2024.
    old: bool,
    names: u64,
    bones: u64,
    name_count: u16,
    clusters: u64,
    layout: u64,
}
impl Header {
    fn read(file: &Reader<'_>, file_version: u32) -> ParseResult<Self> {
        let old = MeshSerializerVersion::resolve(file.fork_at(4)?.read_u32()?, file_version) == MeshSerializerVersion::Dd2;
        let [name_count, clusters, layout, bones, names] = if old {
            [20, 160, 40, 128, 136]
        } else {
            [20, 40, 56, 120, 152]
        };
        let offset = |at| file.fork_at(at)?.read_u64();
        Ok(Self {
            old,
            names: offset(names)?,
            bones: offset(bones)?,
            name_count: file.fork_at(name_count)?.read_u16()?,
            clusters: offset(clusters)?,
            layout: offset(layout)?,
        })
    }
    /// The name table holds the materials' names, then the bones'. Clusters index it directly: the file's list of
    /// material indices is not between them, unlike in other meshes.
    fn material_names(&self, file: &Reader<'_>) -> ParseResult<Vec<String>> {
        let bones = match self.bones {
            0 => 0,
            at => file.fork_at(at)?.read_u32()? as usize,
        };
        let mut names = file.fork_at(self.names)?;
        (0..usize::from(self.name_count).saturating_sub(bones))
            .map(|_| names.read_offset_ascii_string())
            .collect()
    }
}

struct Cluster {
    part: u8,
    material: u8,
    positions: Vec<[f32; 3]>,
    normals: Vec<[f32; 3]>,
    uvs: Vec<[f32; 2]>,
    faces: Vec<u8>,
}
impl Cluster {
    /// `data` starts at the cluster's level of detail block; alignment counts from there.
    fn read(data: &Reader<'_>, at: u64, old: bool) -> ParseResult<Self> {
        let mut r = data.fork_at(at)?;
        let center = r.read_vec3()?;
        let [vertices, faces, material, part] = [r.read_u8()?, r.read_u8()?, r.read_u8()?, r.read_u8()?];
        let vertices = usize::from(vertices);
        // Per axis an offset and a size, of which only the offset moves vertices.
        let mut offset = [0.; 3];
        for axis in &mut offset {
            *axis = f32::from(r.read_u16()?) * (1. / 65535.) - 0.5;
            r.skip(2)?;
        }
        let flags = r.read_u32()?;
        let has = |bit| flags & bit != 0;

        let faces = r.read_bytes(usize::from(faces) * 3)?.to_vec();
        r.align(4)?;
        let (scale, offset) = scaling(flags, offset, old);
        let mut positions = Vec::with_capacity(vertices);
        for _ in 0..vertices {
            let local = if !old && has(POSITION_8_BIT) {
                [r.read_u8()?, r.read_u8()?, r.read_u8()?].map(|v| (f32::from(v) * (1. / 255.) - 0.5) / 256.)
            } else if has(POSITION_10_BIT) {
                let v = r.read_u32()?;
                [v, v >> 10, v >> 20].map(|v| ((v & 0x3ff) as f32 / 1023. - 0.5) / 64.)
            } else {
                [r.read_u16()?, r.read_u16()?, r.read_u16()?].map(|v| f32::from(v) / 65535. - 0.5)
            };
            positions.push(std::array::from_fn(|i| (local[i] + offset[i]) * scale + center[i]));
        }
        r.align(4)?;

        let small = has(if old { SMALL_NORMAL_2024 } else { SMALL_NORMAL });
        let normal = |r: &mut Reader<'_>| {
            let normal = dequantize_normal(r)?;
            if !small {
                r.skip(4)?; // tangent
            }
            Ok(normal)
        };
        let normals = repeated(&mut r, vertices, has(UNIFORM_NORMAL), normal)?;
        if !old && small && has(TANGENT_SIGNS) {
            r.skip(vertices.div_ceil(8))?;
            r.align(4)?;
        }
        let uvs = repeated(&mut r, vertices, has(UNIFORM_UV0), read_half2)?;
        Ok(Self {
            part,
            material,
            positions,
            normals,
            uvs,
            faces,
        })
    }
}
/// Reads one value for each vertex, or a single one they all share.
fn repeated<T: Copy>(
    r: &mut Reader<'_>,
    vertices: usize,
    uniform: bool,
    mut read: impl FnMut(&mut Reader<'_>) -> ParseResult<T>,
) -> ParseResult<Vec<T>> {
    if uniform {
        return Ok(vec![read(r)?; vertices]);
    }
    (0..vertices).map(|_| read(r)).collect()
}
/// The cluster's scale, and its offset in units of that scale.
fn scaling(flags: u32, offset: [f32; 3], old: bool) -> (f32, [f32; 3]) {
    if old {
        let mut scale = 4. * (1u32 << ((flags >> 16) & 0xf)) as f32;
        for (bit, divisor) in [(23, 2.), (20, 4.), (21, 64.), (22, 512.)] {
            if flags & (1 << bit) != 0 {
                scale /= divisor;
            }
        }
        return (scale, [0.; 3]);
    }
    // Two float exponents: the cluster's scale, and that of its offset.
    let [offset_exponent, exponent] = [(flags >> 16) & 0xff, flags >> 24].map(|v| v as i32);
    let ratio = 2f32.powi(offset_exponent - exponent);
    (2f32.powi(exponent - 127), offset.map(|v| v * ratio))
}

/// Reads the most detailed level.
pub fn read(data: &[u8], file_version: u32) -> ParseResult<PreviewModel> {
    let file = Reader::new(data);
    let header = Header::read(&file, file_version)?;
    let names = header.material_names(&file)?;

    // Behind a pointer, two corners with small fields and the level bits come the levels' offsets.
    let level = file.fork_at(header.layout + 40)?.read_u32()?;
    let data = file.tail(header.clusters)?;
    let mut offsets = data.fork_at(level.into())?;
    let mut clusters = (0..offsets.read_u32()?)
        .map(|_| Cluster::read(&data, offsets.read_u32()?.into(), header.old))
        .collect::<ParseResult<Vec<_>>>()?;
    if clusters.is_empty() {
        return Err(ParseError::Unsupported("meshlet mesh has no clusters"));
    }
    clusters.sort_by_key(|c| (c.part, c.material));

    let meshes: Vec<_> = clusters
        .chunk_by(|a, b| (a.part, a.material) == (b.part, b.material))
        .map(|clusters| {
            let (part, material) = (clusters[0].part, usize::from(clusters[0].material));
            let material_name = names.get(material).map_or("NO_MATERIAL", String::as_str);
            let mut mesh = PreviewSubmesh {
                name: format!("Group_{part}__{material_name}"),
                outline: is_outline(material_name),
                material_index: material,
                ..Default::default()
            };
            for cluster in clusters {
                let base = mesh.positions.len() as u32;
                mesh.indices.extend(cluster.faces.iter().map(|&i| base + u32::from(i)));
                mesh.positions.extend(&cluster.positions);
                mesh.normals.extend(&cluster.normals);
                mesh.uvs.extend(&cluster.uvs);
            }
            mesh
        })
        .collect();
    Ok(PreviewModel {
        bounds: PreviewBounds::around(meshes.iter().flat_map(|m| &m.positions)),
        meshes,
        materials: names
            .into_iter()
            .map(|name| PreviewMaterial { name, ..Default::default() })
            .collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Flags seen in game files, with the scale and offset ratio they stand for.
    #[test]
    fn cluster_scale_and_offset_are_float_exponents() {
        for (flags, scale, ratio) in [
            (0b10000011_10000011u32, 16., 1.),
            (0b10000010_10000011, 8., 2.),
            (0b01111100_01111101, 0.125, 2.),
            (0b01111111_10000010, 1., 8.),
        ] {
            assert_eq!(scaling(flags << 16, [0.5; 3], false), (scale, [0.5 * ratio; 3]), "{flags:b}");
        }
    }
}
