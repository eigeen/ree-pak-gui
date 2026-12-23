//! Native RE Engine mesh and material parsing, and writing the models as glTF and FBX.
pub mod export;
pub mod formats;
mod math;
pub mod motion;
mod preview;
mod read;
mod skeleton;

use formats::mply;
pub use formats::{mdf::MdfFile, mesh::MeshFile};
pub use preview::{AlbedoAlpha, Bone, NormalChannels, PreviewBounds, PreviewMaterial, PreviewModel, PreviewSubmesh, Skin};
pub use read::ParseError;

/// How much of a mesh to read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Detail {
    /// What a preview draws.
    Preview,
    /// Also the skeleton's weights, tangents, vertex colors and all UV sets.
    Full,
}

/// Reads the most detailed level of a mesh. Materials come with their names only; an [`MdfFile`] has the rest.
pub fn parse(mesh: &[u8], version: u32, streaming: Option<&[u8]>, detail: Detail) -> Result<PreviewModel, ParseError> {
    if mesh.starts_with(&mply::MPLY_MAGIC.to_le_bytes()) {
        return mply::read(mesh, version, detail);
    }
    MeshFile::read_bytes_with_streaming(mesh, version, streaming, detail)?.to_preview_model()
}
