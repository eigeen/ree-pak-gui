//! Native RE Engine mesh and material parsing. No serialization of vertex buffers.
pub mod formats;
mod preview;
mod read;

pub use formats::{mdf::MdfFile, mesh::MeshFile};
pub use preview::{PreviewBounds, PreviewMaterial, PreviewModel, PreviewSubmesh};
pub use read::ParseError;

/// Convert LOD0 and align optional MDF materials with the mesh's material indices.
pub fn parse(
    mesh: &[u8],
    version: u32,
    streaming: Option<&[u8]>,
    mdf: Option<(&[u8], u32)>,
) -> Result<PreviewModel, ParseError> {
    let mesh = MeshFile::read_bytes_with_streaming(mesh, version, streaming)?;
    let mut preview = mesh.to_preview_model()?;
    if let Some((bytes, v)) = mdf {
        preview.materials = MdfFile::read_bytes(bytes, v)?.preview_materials_for(&mesh.material_names);
    }
    Ok(preview)
}
