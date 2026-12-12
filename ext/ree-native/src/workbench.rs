use nsh_core::element::{JsHost, JsIn, JsKind, JsOwned, JsValue, PropError, TsTypes};
use nsh_core::prelude::*;
use ree_pak_browser as browser;

/// A required field whose value may be null.
#[derive(Debug, Clone)]
pub struct Nullable<T>(pub Option<T>);

impl<T: JsValue> JsValue for Nullable<T> {
    fn ts_type(types: &mut TsTypes) -> String {
        Option::<T>::ts_type(types)
    }

    fn from_js(value: JsIn<'_>) -> Result<Self, PropError> {
        Option::<T>::from_js(value).map(Self)
    }

    fn to_js<'a>(&self, host: &'a dyn JsHost) -> Result<JsOwned<'a>, PropError> {
        self.0.to_js(host)
    }
}

#[derive(Debug, Clone, JsObject)]
pub struct SearchSpec {
    pub text: String,
    pub regex: bool,
    pub case_sensitive: bool,
    /// The folder to search in; absent or null searches the whole archive.
    pub within: Option<u32>,
}

pub enum QuerySource {
    Folder(u32),
    Search(SearchSpec),
    Pak(u32),
}

impl JsValue for QuerySource {
    fn ts_type(types: &mut TsTypes) -> String {
        types.declare("QuerySource", |types| {
            let search = SearchSpec::ts_type(types);
            format!("export type QuerySource = {{ folder: number }} | {{ search: {search} }} | {{ pak: number }};")
        })
    }

    fn from_js(value: JsIn<'_>) -> Result<Self, PropError> {
        let folder = value.field("folder")?;
        let search = value.field("search")?;
        let pak = value.field("pak")?;
        match (folder.get().kind(), search.get().kind(), pak.get().kind()) {
            (kind, JsKind::Undefined, JsKind::Undefined) if kind != JsKind::Undefined => {
                u32::from_js(folder.get()).map(Self::Folder)
            }
            (JsKind::Undefined, kind, JsKind::Undefined) if kind != JsKind::Undefined => {
                SearchSpec::from_js(search.get()).map(Self::Search)
            }
            (JsKind::Undefined, JsKind::Undefined, kind) if kind != JsKind::Undefined => {
                u32::from_js(pak.get()).map(Self::Pak)
            }
            _ => Err(PropError(
                "query source must have exactly one of folder, search or pak".into(),
            )),
        }
    }

    fn to_js<'a>(&self, host: &'a dyn JsHost) -> Result<JsOwned<'a>, PropError> {
        let (key, value) = match self {
            Self::Folder(folder) => ("folder", folder.to_js(host)?),
            Self::Search(search) => ("search", search.to_js(host)?),
            Self::Pak(pak) => ("pak", pak.to_js(host)?),
        };
        let object = JsOwned::new(host, host.new_object()?);
        host.set_field(object.get().raw(), key, value.into_raw())?;
        Ok(object)
    }
}

impl From<QuerySource> for browser::QuerySource {
    fn from(source: QuerySource) -> Self {
        match source {
            QuerySource::Folder(folder) => Self::Folder(folder),
            QuerySource::Pak(pak) => Self::Pak(pak),
            QuerySource::Search(search) => Self::Search(browser::SearchSpec {
                text: search.text,
                regex: search.regex,
                case_sensitive: search.case_sensitive,
                within: search.within,
            }),
        }
    }
}

#[derive(Debug, Clone, JsObject)]
pub struct TextMatch {
    pub text: String,
    pub case_sensitive: bool,
    pub regex: bool,
}

#[derive(Debug, Clone, JsObject)]
pub struct FindResult {
    pub rows: Vec<u32>,
    pub total: u32,
}

#[derive(Debug, Clone, JsObject)]
pub struct QueryFilter {
    pub text: Option<TextMatch>,
    pub kinds: Vec<String>,
    pub paks: Vec<u32>,
}

impl From<QueryFilter> for browser::QueryFilter {
    fn from(filter: QueryFilter) -> Self {
        Self {
            text: filter.text.map(|spec| browser::TextMatch {
                text: spec.text,
                case_sensitive: spec.case_sensitive,
                regex: spec.regex,
            }),
            kinds: filter.kinds,
            paks: filter.paks,
        }
    }
}

#[derive(Debug, Clone, JsObject)]
pub struct KindCount {
    pub kind: String,
    pub count: f64,
}

#[derive(Debug, Clone, JsObject)]
pub struct PakCount {
    pub pak: u32,
    pub count: f64,
}

#[derive(Debug, Clone, JsObject)]
pub struct PakSummary {
    pub index: u32,
    pub path: String,
    pub name: String,
    pub entries: f64,
    pub provides: f64,
    pub overridden: f64,
    pub bytes: f64,
}

impl From<&browser::PakSummary> for PakSummary {
    fn from(summary: &browser::PakSummary) -> Self {
        Self {
            index: summary.index,
            path: summary.path.to_string_lossy().into_owned(),
            name: summary.name.clone(),
            entries: summary.entries as f64,
            provides: summary.provides as f64,
            overridden: summary.overridden as f64,
            bytes: summary.bytes as f64,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum Compression {
    None,
    Deflate,
    Zstd,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PropEnum)]
pub enum Encryption {
    None,
    Encrypted,
}

#[derive(Debug, Clone, JsObject)]
pub struct Override {
    pub pak: u32,
    pub size: f64,
}

#[derive(Debug, Clone, JsObject)]
pub struct FileDetails {
    pub path: String,
    pub named: bool,
    pub hash: String,
    pub size: f64,
    pub compressed_size: f64,
    pub compression: Compression,
    pub encryption: Encryption,
    pub checksum: String,
    pub pak: u32,
    /// Hexadecimal byte offset in the pak; null for an entry in a chunked pak, which has `chunk` instead.
    pub offset: Nullable<String>,
    pub chunk: Nullable<f64>,
    pub overrides: Vec<Override>,
}

#[derive(Debug, Clone, JsObject)]
pub struct FolderDetails {
    pub path: String,
    pub file_count: f64,
    pub size: f64,
}

pub enum Details {
    File(FileDetails),
    Folder(FolderDetails),
}

impl JsValue for Details {
    fn ts_type(types: &mut TsTypes) -> String {
        format!("{} | {}", FileDetails::ts_type(types), FolderDetails::ts_type(types))
    }

    fn from_js(value: JsIn<'_>) -> Result<Self, PropError> {
        if value.field("hash")?.get().kind() == JsKind::Undefined {
            FolderDetails::from_js(value).map(Self::Folder)
        } else {
            FileDetails::from_js(value).map(Self::File)
        }
    }

    fn to_js<'a>(&self, host: &'a dyn JsHost) -> Result<JsOwned<'a>, PropError> {
        match self {
            Self::File(file) => file.to_js(host),
            Self::Folder(folder) => folder.to_js(host),
        }
    }
}

impl From<browser::Details> for Details {
    fn from(details: browser::Details) -> Self {
        match details {
            browser::Details::Folder(folder) => Self::Folder(FolderDetails {
                path: folder.path,
                file_count: folder.file_count as f64,
                size: folder.size as f64,
            }),
            browser::Details::File(file) => Self::File(FileDetails {
                path: file.path,
                named: file.named,
                hash: format!("{:016X}", file.hash),
                size: file.size as f64,
                compressed_size: file.compressed_size as f64,
                compression: match file.compression {
                    browser::Compression::None => Compression::None,
                    browser::Compression::Deflate => Compression::Deflate,
                    browser::Compression::Zstd => Compression::Zstd,
                    browser::Compression::Unknown => Compression::Unknown,
                },
                encryption: if file.encrypted {
                    Encryption::Encrypted
                } else {
                    Encryption::None
                },
                checksum: format!("{:016X}", file.checksum),
                pak: file.pak,
                offset: Nullable(match file.location {
                    browser::Location::Offset(offset) => Some(format!("0x{offset:X}")),
                    browser::Location::Chunk(_) => None,
                }),
                chunk: Nullable(match file.location {
                    browser::Location::Chunk(index) => Some(index as f64),
                    browser::Location::Offset(_) => None,
                }),
                overrides: file
                    .overrides
                    .into_iter()
                    .map(|version| Override {
                        pak: version.pak,
                        size: version.size as f64,
                    })
                    .collect(),
            }),
        }
    }
}

#[derive(Debug, Clone, JsObject)]
pub struct Preview {
    pub detected_kind: Nullable<String>,
    pub text: Nullable<String>,
    pub bytes: Vec<u8>,
    pub truncated: bool,
}

impl From<browser::Preview> for Preview {
    fn from(preview: browser::Preview) -> Self {
        Self {
            detected_kind: Nullable(preview.detected_kind.map(str::to_owned)),
            text: Nullable(preview.text),
            bytes: preview.bytes,
            truncated: preview.truncated,
        }
    }
}
