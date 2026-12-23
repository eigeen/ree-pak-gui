//! Native RE Engine mesh and material parsing. No serialization of vertex buffers.
pub mod formats;
mod preview;
mod read;

use formats::mply;
pub use formats::{mdf::MdfFile, mesh::MeshFile};
pub use preview::{PreviewBounds, PreviewMaterial, PreviewModel, PreviewSubmesh};
pub use read::ParseError;

/// Reads the most detailed level of a mesh. Materials come with their names only; an [`MdfFile`] has the rest.
pub fn parse(mesh: &[u8], version: u32, streaming: Option<&[u8]>) -> Result<PreviewModel, ParseError> {
    if mesh.starts_with(&mply::MPLY_MAGIC.to_le_bytes()) {
        return mply::read(mesh, version);
    }
    MeshFile::read_bytes_with_streaming(mesh, version, streaming)?.to_preview_model()
}
