//! Reads a file into flat lists.
use std::{collections::HashMap, ops::Range, sync::Arc};

use half::f16;

use crate::{
    reader::{Error, Reader, Result, utf16},
    types::{Field, Kind, Scalar, Types},
    view::Guid,
};

pub(crate) const RSZ_MAGIC: u32 = 0x005a_5352;
pub(crate) const USER_MAGIC: &[u8] = b"USR\0";
const PREFAB_MAGIC: &[u8] = b"PFB\0";
pub(crate) const SCENE_MAGIC: &[u8] = b"SCN\0";
/// How deep structures and blocks of objects are in one another at most.
pub(crate) const MAX_DEPTH: usize = 16;

/// Whether `data` is a file [`Objects`] reads.
pub fn holds_objects(data: &[u8]) -> bool {
    data.get(..4).is_some_and(|magic| [USER_MAGIC, PREFAB_MAGIC, SCENE_MAGIC].contains(&magic))
}

/// The objects of a scene, a prefab or user data.
pub struct Objects {
    // Flat: ranges and indices stand for what is in what.
    pub(crate) types: Arc<Types>,
    pub(crate) instances: Vec<Instance>,
    pub(crate) values: Vec<Stored>,
    pub(crate) nodes: Vec<NodeData>,
    /// The objects its table names.
    pub(crate) table: Vec<u32>,
    /// The nodes under no other.
    pub(crate) tops: Vec<u32>,
    pub(crate) left: usize,
}

pub(crate) struct Instance {
    /// Its index in the types.
    pub kind: Option<u32>,
    /// It was written with another layout than its type now has.
    pub changed: bool,
    pub body: Body,
}

pub(crate) enum Body {
    /// The object that stands for none.
    Null,
    Fields(Range<u32>),
    /// User data in a file of its own.
    File(String),
    /// User data kept in this one: another object, if it has any.
    Embedded(Option<u32>),
    /// What comes before it could not be read, so where it starts is unknown.
    Unread,
}

/// A value; see [`Value`](crate::Value).
pub(crate) enum Stored {
    Bool(bool),
    /// A whole number, and the enum it is of.
    Signed(i64, Option<u32>),
    Unsigned(u64, Option<u32>),
    Float(f32),
    Double(f64),
    Text(Box<str>),
    Guid(Guid),
    GameObject(Guid),
    Color([u8; 4]),
    Floats(Box<[f32]>),
    Numbers(Box<[f64]>),
    Bytes(Box<[u8]>),
    /// An object, by its index among the instances.
    Object(u32),
    Array(Range<u32>),
    Struct(u32, Range<u32>),
}

/// A folder of a scene, or a game object.
pub(crate) struct NodeData {
    pub is_folder: bool,
    pub instance: u32,
    pub components: Vec<u32>,
    pub children: Vec<u32>,
    pub prefab: Option<String>,
    pub guid: Option<Guid>,
}

/// A [`NodeData`] as the file has it, by places in the object table.
struct NodeInfo {
    is_folder: bool,
    object: i32,
    parent: i32,
    components: usize,
    prefab: Option<String>,
    guid: Option<Guid>,
}

impl Objects {
    /// `version` is the number after the file's kind. Fails when the file's tables cannot be read; objects that cannot
    /// are only marked so.
    pub fn read(data: &[u8], version: u32, types: Arc<Types>) -> Result<Self> {
        let reader = Reader::new(data);
        let (nodes, block) = match data.get(..4) {
            Some(USER_MAGIC) => (Vec::new(), reader.fork_at(32)?.u64()?),
            Some(PREFAB_MAGIC) => prefab(reader, version)?,
            Some(SCENE_MAGIC) => scene(reader, version)?,
            _ => return Err(Error::UnknownKind),
        };
        let mut objects = Self { types, instances: Vec::new(), values: Vec::new(), nodes: Vec::new(), table: Vec::new(), tops: Vec::new(), left: 0 };
        objects.table = objects.read_block(reader, block, 0)?;
        objects.link(nodes);
        Ok(objects)
    }

    /// Reads the block of objects at `start`; gives the ones its table names. Their and all indices kept are among the
    /// instances of the whole file. Offsets in a block count from its start, but fields are aligned in the whole file:
    /// a block starts at any even byte.
    fn read_block(&mut self, file: Reader, start: u64, depth: usize) -> Result<Vec<u32>> {
        if depth > MAX_DEPTH {
            return Err(Error::TooDeep);
        }
        let at = |offset: u64| start.checked_add(offset).ok_or(Error::OutOfBounds(offset));
        let mut header = file.fork_at(start)?;
        if header.u32()? != RSZ_MAGIC {
            return Err(Error::NoObjects);
        }
        let version = header.u32()?;
        let object_count = header.u32()?;
        let instance_count = header.u32()?;
        let user_data_count = if version > 3 { header.u64()? } else { 0 };
        let instance_offset = header.u64()?;
        let data_offset = header.u64()?;
        let user_data_offset = if version > 3 { header.u64()? } else { 0 };

        let base = self.instances.len() as u32;
        let table = (0..object_count).map(|_| {
            let index = header.u32()?;
            if index < instance_count { Ok(base + index) } else { Err(Error::NoSuchObject(index.into())) }
        });
        let table = table.collect::<Result<Vec<_>>>()?;

        let mut infos = file.fork_at(at(instance_offset)?)?;
        for _ in 0..instance_count {
            let (id, crc) = (infos.u32()?, infos.u32()?);
            if version <= 3 {
                infos.skip(8)?;
            }
            let kind = self.types.index(id);
            let changed = id != 0 && kind.is_some_and(|kind| self.types.get(kind).crc != crc);
            let body = if id == 0 { Body::Null } else { Body::Unread };
            self.instances.push(Instance { kind, changed, body });
        }

        let mut infos = file.fork_at(at(user_data_offset)?)?;
        for _ in 0..user_data_count {
            let instance = infos.u32()?;
            infos.skip(4)?;
            let body = if version >= 16 {
                Body::File(file.text_at(at(infos.u64()?)?)?)
            } else {
                infos.skip(8)?;
                let embedded = self.read_block(file, at(infos.u64()?)?, depth + 1)?;
                Body::Embedded(embedded.first().copied())
            };
            if instance >= instance_count {
                return Err(Error::NoSuchObject(instance.into()));
            }
            let instance = &mut self.instances[(base + instance) as usize];
            // It is not read from here.
            (instance.body, instance.changed) = (body, false);
        }

        let mut data = file.fork_at(at(data_offset)?)?;
        for index in base..base + instance_count {
            let instance = &self.instances[index as usize];
            if !matches!(instance.body, Body::Unread) {
                continue;
            }
            // Each object starts where the one before ends: after one that cannot be read there is no telling where.
            let Some(kind) = instance.kind else { break };
            let Ok(fields) = self.read_fields(&mut data, kind, base, instance_count, depth) else { break };
            self.instances[index as usize].body = Body::Fields(fields);
        }
        // Blocks in this one come before its fields, so the last to say is the file's own.
        self.left = data.remaining();
        Ok(table)
    }

    fn read_fields(&mut self, data: &mut Reader, kind: u32, base: u32, count: u32, depth: usize) -> Result<Range<u32>> {
        if depth > MAX_DEPTH {
            return Err(Error::TooDeep);
        }
        let types = Arc::clone(&self.types);
        let fields = types.get(kind).fields.iter().map(|field| {
            if !field.array {
                return self.read_value(data, field, base, count, depth);
            }
            data.align(4)?;
            let length = data.u32()? as usize;
            // Every element takes at least a byte.
            if length > data.remaining() {
                return Err(Error::OutOfBounds(length as u64));
            }
            if length > 0 {
                data.align(field.align)?;
            }
            let elements = (0..length).map(|_| self.read_value(data, field, base, count, depth));
            let elements = elements.collect::<Result<Vec<_>>>()?;
            Ok(Stored::Array(self.keep(elements)))
        });
        let fields = fields.collect::<Result<Vec<_>>>()?;
        Ok(self.keep(fields))
    }

    fn keep(&mut self, values: Vec<Stored>) -> Range<u32> {
        let start = self.values.len() as u32;
        self.values.extend(values);
        start..self.values.len() as u32
    }

    fn read_value(&mut self, data: &mut Reader, field: &Field, base: u32, count: u32, depth: usize) -> Result<Stored> {
        if let Kind::Struct(kind) = field.kind {
            return Ok(Stored::Struct(kind, self.read_fields(data, kind, base, count, depth + 1)?));
        }
        if let Kind::Text | Kind::Ascii = field.kind {
            data.align(4)?;
            let length = data.u32()? as usize;
            let text = if field.kind == Kind::Text {
                utf16(data.bytes(length.saturating_mul(2))?.as_chunks().0)
            } else {
                String::from_utf8_lossy(data.bytes(length)?).into_owned()
            };
            return Ok(Stored::Text(text.trim_end_matches('\0').into()));
        }
        data.align(field.align)?;
        let bytes = data.bytes(field.size)?;
        let raw = || Stored::Bytes(bytes.into());
        let unsigned = || {
            let mut wide = [0; 8];
            wide.get_mut(..bytes.len())?.copy_from_slice(bytes);
            Some(u64::from_le_bytes(wide))
        };
        Ok(match field.kind {
            Kind::Bool => Stored::Bool(bytes.iter().any(|&byte| byte != 0)),
            Kind::Unsigned => unsigned().map_or_else(raw, |value| Stored::Unsigned(value, field.enumeration)),
            Kind::Signed => match (unsigned(), 64 - 8 * bytes.len().min(8)) {
                (Some(value), unused @ 0..64) => Stored::Signed((value << unused) as i64 >> unused, field.enumeration),
                _ => raw(),
            },
            Kind::Float => match *bytes {
                [a, b] => Stored::Float(f16::from_le_bytes([a, b]).to_f32()),
                [a, b, c, d] => Stored::Float(f32::from_le_bytes([a, b, c, d])),
                _ => bytes.try_into().map_or_else(|_| raw(), |bytes| Stored::Double(f64::from_le_bytes(bytes))),
            },
            Kind::Guid => bytes.try_into().map_or_else(|_| raw(), |guid| Stored::Guid(Guid(guid))),
            Kind::GameObject => bytes.try_into().map_or_else(|_| raw(), |guid| Stored::GameObject(Guid(guid))),
            Kind::Color => bytes.try_into().map_or_else(|_| raw(), Stored::Color),
            Kind::Object => match unsigned() {
                Some(index) if index < count.into() => Stored::Object(base + index as u32),
                index => return Err(Error::NoSuchObject(index.unwrap_or(u64::MAX))),
            },
            Kind::Numbers(scalar, places) => numbers(bytes, scalar, places).unwrap_or_else(raw),
            Kind::Raw | Kind::Text | Kind::Ascii | Kind::Struct(_) => raw(),
        })
    }

    /// Puts folders and game objects under one another.
    fn link(&mut self, infos: Vec<NodeInfo>) {
        let table = &self.table;
        let instance = |object: usize| table.get(object).copied();
        let infos: Vec<_> = infos.into_iter().filter(|info| instance(info.object as usize).is_some()).collect();
        let by_object: HashMap<i32, u32> = infos.iter().zip(0..).map(|(info, node)| (info.object, node)).collect();
        let parents: Vec<_> = infos.iter().map(|info| by_object.get(&info.parent).copied()).collect();
        self.nodes = infos.into_iter().map(|info| {
            let own = info.object as usize;
            NodeData {
                is_folder: info.is_folder,
                instance: table[own],
                components: (own + 1..=own + info.components).filter_map(instance).collect(),
                children: Vec::new(),
                prefab: info.prefab,
                guid: info.guid,
            }
        }).collect();
        for (node, parent) in (0..).zip(parents) {
            match parent {
                Some(parent) => self.nodes[parent as usize].children.push(node),
                None => self.tops.push(node),
            }
        }
    }
}

fn numbers(bytes: &[u8], scalar: Scalar, places: &[u8]) -> Option<Stored> {
    let four = |place: usize| Some(*bytes.as_chunks::<4>().0.get(place)?);
    if scalar == Scalar::F32 {
        let floats = places.iter().map(|&place| four(place.into()).map(f32::from_le_bytes));
        return Some(Stored::Floats(floats.collect::<Option<_>>()?));
    }
    let number = |&place: &u8| {
        let place = usize::from(place);
        Some(match scalar {
            Scalar::F32 | Scalar::F64 => f64::from_le_bytes(*bytes.as_chunks::<8>().0.get(place)?),
            Scalar::I32 => i32::from_le_bytes(four(place)?).into(),
            Scalar::U32 => u32::from_le_bytes(four(place)?).into(),
            Scalar::Fixed => f64::from(i32::from_le_bytes(four(place)?)) / 65536.0,
        })
    };
    Some(Stored::Numbers(places.iter().map(number).collect::<Option<_>>()?))
}

/// The game objects of a prefab, and where its objects are.
fn prefab(mut reader: Reader, version: u32) -> Result<(Vec<NodeInfo>, u64)> {
    // Up to this version there is no table of the user data in other files.
    let has_user_data = version > 16;
    reader.skip(4)?;
    let count = reader.u32()?;
    reader.skip(8 + if has_user_data { 8 + 24 } else { 16 })?;
    let block = reader.u64()?;
    let nodes = (0..count).map(|_| {
        let (object, parent, components) = (reader.i32()?, reader.i32()?, reader.u32()? as usize);
        Ok(NodeInfo { is_folder: false, object, parent, components, prefab: None, guid: None })
    });
    Ok((nodes.collect::<Result<_>>()?, block))
}

/// The folders and game objects of a scene, and where its objects are.
fn scene(mut reader: Reader, version: u32) -> Result<(Vec<NodeInfo>, u64)> {
    let file = reader;
    reader.skip(4)?;
    let count = reader.u32()?;
    reader.skip(4)?;
    let folder_count = reader.u32()?;
    let (first, second) = (reader.u32()?, reader.u32()?);
    let prefab_count = if version > 19 { first } else { second };
    let folders = reader.u64()?;
    reader.skip(8)?;
    let prefabs = reader.u64()?;
    if version > 18 {
        reader.skip(8)?;
    }
    let block = reader.u64()?;

    let mut entries = file.fork_at(prefabs)?;
    let prefabs = (0..prefab_count).map(|_| {
        let path = entries.u32()?;
        entries.skip(4)?;
        file.text_at(path.into())
    });
    let prefabs = prefabs.collect::<Result<Vec<_>>>()?;

    let objects = (0..count).map(|_| {
        let guid = Some(Guid(reader.array()?));
        let (object, parent) = (reader.i32()?, reader.i32()?);
        let components = reader.u16()?.into();
        let prefab = if version > 19 {
            reader.skip(2)?;
            reader.i32()?
        } else {
            let prefab = reader.i16()?;
            reader.skip(4)?;
            prefab.into()
        };
        let prefab = usize::try_from(prefab).ok().and_then(|prefab| prefabs.get(prefab)).cloned();
        Ok(NodeInfo { is_folder: false, object, parent, components, prefab, guid })
    });
    let objects = objects.collect::<Result<Vec<_>>>()?;
    let mut entries = file.fork_at(folders)?;
    let folders = (0..folder_count).map(|_| {
        let (object, parent) = (entries.i32()?, entries.i32()?);
        Ok(NodeInfo { is_folder: true, object, parent, components: 0, prefab: None, guid: None })
    });
    let mut nodes = folders.collect::<Result<Vec<_>>>()?;
    nodes.extend(objects);
    Ok((nodes, block))
}
