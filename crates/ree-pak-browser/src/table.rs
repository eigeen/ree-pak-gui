//! All objects of one type, wherever they are, or those of a list, as the rows of a table, and tables joined by what
//! their numbers and GUIDs are of.
mod ids;
mod view;

use std::{
    collections::{HashMap, HashSet},
    io,
    sync::{Arc, atomic::Ordering::Relaxed},
    thread,
};

use rayon::prelude::*;
use ree_rsz::{Array, Fields, Guid, Kinds, Object, Objects, State, Types, Value};
use rustc_hash::FxHashMap;

use crate::{
    Archive, ExportProgress, NodeId,
    contents::is_objects_name,
    links::{Links, Place, WORKERS},
    objects::{number, plain, widen},
};
pub use ids::{IdNames, Ids};
pub use view::{ColumnId, Shown, Sort, View};

/// A table ends with the file that brings it to as many cells: they are all held.
const MOST_CELLS: usize = 4_000_000;
/// Files read at a time.
const PART: usize = 256;
/// How deep objects in objects have columns of their own.
const DEPTH: usize = 5;
/// Characters shown of a list.
const LIST: usize = 120;
/// How many of a type's objects have a number of their own, by hundredths, for others to name them by it: files of
/// additional content bring some again.
const UNIQUE: usize = 97;

/// What a field of an object has, apart from the file it is in.
#[derive(Debug, Clone, PartialEq, Default)]
pub enum Cell {
    /// The object has no such field, or nothing in it.
    #[default]
    None,
    Bool(bool),
    Signed(i64),
    Unsigned(u64),
    Float(f64),
    /// Text, or a path.
    Text(Box<str>),
    /// The file user data is in.
    File(Box<str>),
    Guid(Guid),
    /// Numbers, colours and short lists, as they show.
    Other(Box<str>),
    /// So many objects.
    Objects(u32),
}

/// What a value names one thing by.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Key {
    Number(i64),
    Guid([u8; 16]),
}

impl Cell {
    pub fn key(&self) -> Option<Key> {
        match *self {
            Self::Signed(value) => Some(Key::Number(value)),
            Self::Unsigned(value) => Some(Key::Number(value as i64)),
            Self::Guid(guid) => Some(Key::Guid(guid.0)),
            _ => None,
        }
    }

    fn of(objects: &Objects, value: Value) -> Self {
        match value {
            Value::Bool(value) => Self::Bool(value),
            Value::Signed(value) => Self::Signed(value),
            Value::Unsigned(value) => Self::Unsigned(value),
            Value::Float(value) => Self::Float(widen(value)),
            Value::Double(value) => Self::Float(value),
            Value::Text(text) => Self::Text(text.into()),
            Value::Guid(guid) if guid.0 == [0; 16] => Self::None,
            Value::Guid(guid) => Self::Guid(guid),
            Value::GameObject(guid) => match objects.game_object(guid).and_then(|node| node.name()) {
                Some(name) => Self::Other(name.into()),
                None => Self::of(objects, Value::Guid(guid)),
            },
            Value::Array(array) => list(objects, array),
            Value::Object(object) => match object.state() {
                State::File(path) => Self::File(path.into()),
                _ => Self::None,
            },
            Value::Struct(_) => Self::None,
            value => plain(value).map_or(Self::None, |text| Self::Other(text.trim_matches('"').into())),
        }
    }
}

fn list(objects: &Objects, array: Array) -> Cell {
    if array.is_empty() {
        return Cell::None;
    }
    if matches!(array.get(0), Some(Value::Object(_) | Value::Struct(_))) {
        return Cell::Objects(array.len() as u32);
    }
    let mut text = String::new();
    for (index, value) in array.indices().zip(array.iter()) {
        if text.chars().count() > LIST {
            text.push_str(", …");
            break;
        }
        if !text.is_empty() {
            text.push_str(", ");
        }
        match (objects.enum_name(index), value) {
            (Some(name), _) => text.push_str(&name),
            (None, Value::Text(one)) => text.push_str(one),
            (None, value) => text.push_str(plain(value).unwrap_or_default().trim_matches('"')),
        }
    }
    Cell::Other(text.into())
}

/// A field of the objects, or of an object or a structure in them.
#[derive(Debug, Clone, Default)]
pub struct Column {
    /// The names of the fields that lead to it, with dots between.
    pub path: String,
    /// The full name of what its numbers are of: an enum, or what the game's ids say.
    pub of: Option<String>,
    /// What its numbers are called, those there are.
    names: HashMap<i64, Box<str>>,
    /// Whether the objects do not all have the same.
    pub varies: bool,
    /// The type it is in, and its name there.
    pub type_name: String,
    pub is_numeric: bool,
    pub has_guids: bool,
}

impl Column {
    /// What `value` is called.
    pub fn name(&self, value: i64) -> Option<&str> {
        self.names.get(&value).map(|name| &**name)
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Row {
    pub file: NodeId,
    /// The object in it.
    pub place: Place,
}

/// The objects of a type.
pub struct Table {
    pub type_name: String,
    pub rows: Vec<Row>,
    pub columns: Vec<Column>,
    /// Row by row, with the number of the value in the file each is of.
    cells: Vec<(u32, Cell)>,
    /// Whether these are all there are.
    pub is_whole: bool,
}

/// A table whose objects can be named by some column's values.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Target {
    pub type_name: String,
    /// The path of the column that has their numbers.
    pub key: String,
    /// How many there are.
    pub count: usize,
}

/// What a column's values are, to find what else has them.
#[derive(Debug, Clone)]
pub enum Naming {
    /// Numbers of an enum, or what the game's ids call them.
    Numbers(String),
    Guids(HashSet<[u8; 16]>),
}

impl Archive {
    /// Every object of the type `type_name` in the scenes, prefabs and user data; `None` when cancelled.
    pub fn table(&self, type_name: &str, types: &Arc<Types>, ids: &Ids, progress: &ExportProgress) -> Option<Table> {
        let mut making = Making::default();
        let is_whole = self.read_kinds(&self.object_files(), &types.named(type_name), types, progress, |file, objects| {
            let of_type = |object: &Object| object.state() == State::Read && object.type_name() == Some(type_name);
            for object in objects.iter().filter(of_type) {
                let Some(fields) = object.fields() else { continue };
                making.add(file, objects, Place::Object(object.index()), Some(fields), ids);
            }
            making.cells < MOST_CELLS
        })?;
        Some(making.finish(type_name.to_owned(), is_whole))
    }

    /// The types with a number of its own for each object, among them those `naming` uses; those of most objects first.
    /// `links` tells where GUIDs are. `None` when cancelled.
    pub fn targets(&self, naming: &Naming, types: &Arc<Types>, ids: &Ids, links: Option<&Links>, progress: &ExportProgress) -> Option<Vec<Target>> {
        #[derive(Default)]
        struct Seen {
            count: usize,
            keys: HashSet<Key>,
        }
        let (files, kinds) = match naming {
            Naming::Numbers(wanted) => (self.object_files(), types.with_field(|of, name, enumeration| enumeration.or_else(|| ids.of(of, name)) == Some(&**wanted))),
            Naming::Guids(guids) => {
                let definitions = guids.iter().filter_map(|&guid| links?.definition(Guid(guid))).filter(|one| matches!(one.place, Place::Value(_)));
                let mut files: Vec<_> = definitions.map(|one| one.file).collect();
                files.sort_unstable();
                files.dedup();
                (files, types.with_field(|_, _, _| true))
            }
        };
        let mut seen = HashMap::<(String, String), Seen>::new();
        self.read_kinds(&files, &kinds, types, progress, |_, objects| {
            for object in objects.iter().filter(|object| object.state() == State::Read) {
                let (Some(own), Some(fields)) = (object.type_name(), object.fields()) else { continue };
                leaves(fields, &mut String::new(), 0, &mut |path, of, name, index, value| {
                    let key = match (naming, value) {
                        (Naming::Numbers(wanted), Value::Signed(_) | Value::Unsigned(_)) => {
                            (objects.enum_type(index).or_else(|| ids.of(of, name)) == Some(wanted)).then(|| Cell::of(objects, value).key()).flatten()
                        }
                        (Naming::Guids(guids), Value::Guid(guid)) => guids.contains(&guid.0).then_some(Key::Guid(guid.0)),
                        _ => None,
                    };
                    if let Some(key) = key {
                        let seen = seen.entry((own.to_owned(), path.to_owned())).or_default();
                        seen.count += 1;
                        seen.keys.insert(key);
                    }
                });
            }
            true
        })?;
        let own_numbers = |seen: &Seen| seen.count > 1 && seen.keys.len() * 100 >= seen.count * UNIQUE;
        let mut targets: Vec<_> = seen.into_iter().filter(|(_, seen)| own_numbers(seen)).map(|((type_name, key), seen)| Target { type_name, key, count: seen.count }).collect();
        targets.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| (&a.type_name, &a.key).cmp(&(&b.type_name, &b.key))));
        Some(targets)
    }

    /// The scenes, prefabs and user data, in the order of their paths' ids.
    fn object_files(&self) -> Vec<NodeId> {
        (0..self.tree().nodes.len() as NodeId).filter(|&id| self.tree().node(id).is_some_and(|node| !node.is_dir() && is_objects_name(&node.name))).collect()
    }

    /// Gives `take` those of `files` with objects of `kinds`, in their order, as long as it asks for more. Tells whether
    /// that was all of them; `None` when cancelled. One that cannot be read is left out.
    fn read_kinds(&self, files: &[NodeId], kinds: &Kinds, types: &Arc<Types>, progress: &ExportProgress, mut take: impl FnMut(NodeId, &Objects) -> bool + Send) -> Option<bool> {
        progress.files_total.store(files.len() as u64, Relaxed);
        let read = |&file: &NodeId| -> io::Result<Option<Objects>> {
            if progress.is_cancelled() {
                return Ok(None);
            }
            let data = self.whole(file)?;
            progress.files_done.fetch_add(1, Relaxed);
            let version = crate::contents::version(&self.tree().get(file).name).unwrap_or(u32::MAX);
            if !kinds.are_in(&data, version) {
                return Ok(None);
            }
            Objects::read(&data, version, Arc::clone(types)).map(Some).map_err(io::Error::other)
        };
        let workers = thread::available_parallelism().map_or(1, usize::from).min(WORKERS);
        let pool = rayon::ThreadPoolBuilder::new().num_threads(workers).build().ok()?;
        for part in files.chunks(PART) {
            let read: Vec<_> = pool.install(|| part.par_iter().map(|file| read(file).ok().flatten()).collect());
            if progress.is_cancelled() {
                return None;
            }
            for (&file, objects) in part.iter().zip(&read) {
                if let Some(objects) = objects
                    && !take(file, objects)
                {
                    return Some(false);
                }
            }
        }
        Some(true)
    }
}

/// Gives `visit` the fields without parts of their own: the path to each, the type it is in, its name there, its number and
/// its value.
fn leaves<'a>(fields: Fields<'a>, path: &mut String, depth: usize, visit: &mut impl FnMut(&str, &'a str, &'a str, u32, Value<'a>)) {
    for ((name, value), index) in fields.iter().zip(fields.indices()) {
        let length = path.len();
        if length > 0 {
            path.push('.');
        }
        path.push_str(name);
        let inner = match value {
            Value::Struct(inner) => Some(inner),
            Value::Object(object) => object.fields(),
            _ => None,
        };
        match inner {
            // Objects can name one another in a circle.
            Some(inner) if depth < DEPTH => leaves(inner, path, depth + 1, visit),
            Some(_) => {}
            None => visit(path, fields.type_name(), name, index, value),
        }
        path.truncate(length);
    }
}

/// The fields of an element of a list, `Some(None)` for one that is empty; `None` for what makes no row.
fn element(value: Value) -> Option<Option<Fields>> {
    match value {
        Value::Object(object) if object.state() == State::Null => Some(None),
        Value::Object(object) => object.fields().map(Some),
        Value::Struct(fields) => Some(Some(fields)),
        _ => None,
    }
}

/// The type of the objects of a list; `None` when they are of more than one, or there is nothing to tell of them.
pub(crate) fn listed(array: Array<'_>) -> Option<&str> {
    let mut of = None;
    for value in array.iter() {
        let Some(fields) = element(value)? else { continue };
        if fields.indices().is_empty() || *of.get_or_insert(fields.type_name()) != fields.type_name() {
            return None;
        }
    }
    of
}

#[derive(Default)]
struct Making {
    rows: Vec<Row>,
    columns: Vec<Column>,
    by_path: FxHashMap<String, u32>,
    /// The columns in the order to show: one first come upon later is next to those before it in its object.
    order: Vec<u32>,
    /// By row, the columns it has something in.
    found: Vec<Vec<(u32, u32, Cell)>>,
    cells: usize,
}

impl Making {
    /// `fields` are those of the object at `place`, without which its row is empty.
    fn add(&mut self, file: NodeId, objects: &Objects, place: Place, fields: Option<Fields>, ids: &Ids) {
        let mut row = Vec::with_capacity(self.columns.len());
        let mut last = None;
        let mut visit = |path: &str, type_name: &str, name: &str, index: u32, value: Value| {
            let cell = Cell::of(objects, value);
            let at = self.by_path.get(path).copied().unwrap_or_else(|| {
                let at = self.columns.len() as u32;
                self.columns.push(Column { path: path.to_owned(), type_name: type_name.to_owned(), ..Column::default() });
                self.by_path.insert(path.to_owned(), at);
                let after = last.and_then(|last| self.order.iter().position(|&one| one == last)).map_or(0, |last| last + 1);
                self.order.insert(after, at);
                at
            });
            last = Some(at);
            let column = &mut self.columns[at as usize];
            if let Cell::Signed(_) | Cell::Unsigned(_) = cell {
                if column.of.is_none() {
                    column.of = objects.enum_type(index).or_else(|| ids.of(type_name, name)).map(str::to_owned);
                }
                if let Some(Key::Number(number)) = cell.key()
                    && column.of.is_some()
                    && !column.names.contains_key(&number)
                    && let Some(name) = objects.enum_name(index)
                {
                    column.names.insert(number, (&*name).into());
                }
            }
            column.is_numeric |= matches!(cell, Cell::Signed(_) | Cell::Unsigned(_) | Cell::Float(_));
            column.has_guids |= matches!(cell, Cell::Guid(_));
            if cell != Cell::None {
                row.push((at, index, cell));
            }
        };
        if let Some(fields) = fields {
            leaves(fields, &mut String::new(), 0, &mut visit);
        }
        self.cells += self.columns.len();
        self.rows.push(Row { file, place });
        self.found.push(row);
    }

    fn finish(mut self, type_name: String, is_whole: bool) -> Table {
        let width = self.columns.len();
        let mut place = vec![0; width];
        self.order.iter().enumerate().for_each(|(to, &from)| place[from as usize] = to);
        let mut cells = vec![(u32::MAX, Cell::None); width * self.rows.len()];
        for (row, found) in self.found.into_iter().enumerate() {
            for (column, index, cell) in found {
                cells[row * width + place[column as usize]] = (index, cell);
            }
        }
        let mut columns: Vec<_> = self.order.iter().map(|&at| std::mem::take(&mut self.columns[at as usize])).collect();
        for (at, column) in columns.iter_mut().enumerate() {
            let mut all = cells.iter().skip(at).step_by(width).map(|(_, cell)| cell);
            let first = all.next();
            column.varies = all.any(|cell| Some(cell) != first);
        }
        Table { type_name, rows: self.rows, columns, cells, is_whole }
    }
}

impl Table {
    /// The objects of the list that is the value `index` of `file`; `None` when they are not of one type.
    pub fn of_list(file: NodeId, objects: &Objects, index: u32, ids: &Ids) -> Option<Self> {
        let Value::Array(array) = objects.value(index) else { return None };
        let type_name = listed(array)?;
        let mut making = Making::default();
        for (index, value) in array.indices().zip(array.iter()) {
            making.add(file, objects, Place::Value(index), element(value)?, ids);
        }
        Some(making.finish(type_name.to_owned(), true))
    }

    pub fn cell(&self, row: u32, column: u32) -> &Cell {
        &self.cells[row as usize * self.columns.len() + column as usize].1
    }

    /// Where in its file a cell's value is; its object as a whole when it has none.
    pub fn place(&self, row: u32, column: u32) -> Place {
        match self.cells[row as usize * self.columns.len() + column as usize].0 {
            u32::MAX => self.rows[row as usize].place,
            index => Place::Value(index),
        }
    }

    pub fn column(&self, path: &str) -> Option<u32> {
        self.columns.iter().position(|column| column.path == path).map(|at| at as u32)
    }

    /// What the values of a column are; `None` for those that name nothing.
    pub fn naming(&self, column: u32) -> Option<Naming> {
        if let Some(of) = &self.columns[column as usize].of {
            return Some(Naming::Numbers(of.clone()));
        }
        let guids: HashSet<_> = (0..self.rows.len() as u32).filter_map(|row| if let Cell::Guid(guid) = self.cell(row, column) { Some(guid.0) } else { None }).collect();
        (!guids.is_empty()).then_some(Naming::Guids(guids))
    }

    /// Every GUID in it.
    pub fn guids(&self) -> impl Iterator<Item = Guid> {
        self.cells.iter().filter_map(|(_, cell)| if let Cell::Guid(guid) = cell { Some(*guid) } else { None })
    }
}

/// How a cell shows without the names of what it is of.
fn shown(cell: &Cell) -> String {
    match cell {
        Cell::None => String::new(),
        Cell::Bool(value) => value.to_string(),
        Cell::Signed(value) => value.to_string(),
        Cell::Unsigned(value) => value.to_string(),
        Cell::Float(value) => number(*value),
        Cell::Text(text) | Cell::File(text) | Cell::Other(text) => text.to_string(),
        Cell::Guid(guid) => guid.to_string(),
        Cell::Objects(count) => count.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::archive::tests::write_pak;

    const TYPES: &[u8] = br#"{
      "10": {"name": "app.Item", "crc": "a", "fields": [
        {"name": "Id", "type": "S32", "original_type": "System.Int32", "size": 4, "align": 4, "array": false},
        {"name": "Kind", "type": "S32", "original_type": "app.Kind", "size": 4, "align": 4, "array": false}]},
      "20": {"name": "app.Recipe", "crc": "b", "fields": [
        {"name": "Makes", "type": "S32", "original_type": "app.ItemId", "size": 4, "align": 4, "array": false},
        {"name": "Tools", "type": "S32", "original_type": "app.Kind", "size": 4, "align": 4, "array": true}]},
      "30": {"name": "app.Book", "crc": "c", "fields": [
        {"name": "Page", "type": "Object", "size": 4, "align": 4, "array": false},
        {"name": "Recipes", "type": "Object", "size": 4, "align": 4, "array": true},
        {"name": "Any", "type": "Object", "size": 4, "align": 4, "array": true}]}
    }"#;

    /// User data with objects, each of numbers, the first of which is the one others are in.
    fn user(objects: &[([u32; 2], &[u32])]) -> Vec<u8> {
        let mut data = b"USR\0".to_vec();
        let u32s = |data: &mut Vec<u8>, values: &[u32]| data.extend(values.iter().flat_map(|value| value.to_le_bytes()));
        u32s(&mut data, &[0, 0, 0, 0, 0, 0, 0, 48, 0, 0, 0]);
        let fields = (64 + 8 * (objects.len() as u32 + 1)).next_multiple_of(16);
        u32s(&mut data, &[0x005a_5352, 16, 1, objects.len() as u32 + 1, 0, 0, 64, 0, fields, 0, fields, 0, 1, 0, 0, 0]);
        u32s(&mut data, &[0, 0]);
        objects.iter().for_each(|(kind, _)| u32s(&mut data, kind));
        data.resize(48 + fields as usize, 0);
        objects.iter().for_each(|(_, values)| u32s(&mut data, values));
        data
    }

    const ITEM: [u32; 2] = [0x10, 0xa];
    const RECIPE: [u32; 2] = [0x20, 0xb];
    const BOOK: [u32; 2] = [0x30, 0xc];

    #[test]
    fn a_list_of_objects_of_one_type_is_a_table() {
        // A book in a book, whose first list has two recipes and nothing between them, its other one of each kind.
        let data = user(&[(BOOK, &[2, 0, 0]), (BOOK, &[0, 3, 3, 0, 4, 2, 5, 3]), (RECIPE, &[9, 1, 2]), (RECIPE, &[5, 0]), (ITEM, &[7, 1])]);
        let objects = Objects::read(&data, 3, Arc::new(Types::read(TYPES).unwrap())).unwrap();
        let text = crate::objects::Text::new(&objects);
        let details = |field: &str| text.details(&objects, text.text.lines().position(|line| line.trim().starts_with(field)).unwrap() as u32).unwrap();
        let list = details("Recipes: [ // 3").list.unwrap();
        // What is in the list tells of it too.
        assert_eq!((details("Makes: 5").list, details("Any: [ // 2").list, details("Id: 7").list), (Some(list), None, None));

        let trail = text.trail(&objects, list);
        assert_eq!(trail.iter().map(|step| (&*step.name, step.is_list)).collect::<Vec<_>>(), [("Book", false), ("Page", false), ("Recipes", true)]);

        let table = Table::of_list(0, &objects, list, &Ids::default()).unwrap();
        assert_eq!((&*table.type_name, table.column("Makes")), ("app.Recipe", Some(0)));
        assert_eq!([0, 1, 2].map(|row| table.cell(row, 0).clone()), [Cell::Signed(9), Cell::None, Cell::Signed(5)]);
        // A row with nothing leads to its place in the list.
        let line = text.text.lines().position(|line| line.trim().starts_with("null, // 1")).map(|line| line as u32);
        assert_eq!(text.line_of(table.place(1, 0)), line);
    }

    #[test]
    fn objects_of_a_type_are_joined_by_what_their_numbers_are_of() {
        let items = user(&[(ITEM, &[7, 1]), (ITEM, &[9, 2]), (ITEM, &[8, 1])]);
        let recipes = user(&[(RECIPE, &[9, 2, 1, 2]), (RECIPE, &[5, 0]), (RECIPE, &[9, 1, 2])]);
        let files = [("natives/STM/a.user.3", items), ("natives/STM/b.user.3", recipes)];
        let dir = tempfile::tempdir().unwrap();
        let pak = dir.path().join("a.pak");
        write_pak(&pak, &files.each_ref().map(|(name, data)| (*name, &data[..])));
        let names = ree_pak_core::filename::FileNameTable::from_list(files.each_ref().map(|(name, _)| *name)).unwrap();
        let archive = Archive::open(&[pak], Some(&names)).unwrap();
        let mut types = Types::read(TYPES).unwrap();
        types.read_enums(br#"{"app.Kind": [{"name": "Wood", "value": 1}, {"name": "Steel", "value": 2}]}"#).unwrap();
        let types = Arc::new(types);
        let ids: Ids = serde_json::from_str(r#"{"fields": {"app.Item.Id": "app.ItemId"}, "names": {}}"#).unwrap();
        let progress = ExportProgress::default();
        let table = |name| archive.table(name, &types, &ids, &progress).unwrap();

        let recipes = table("app.Recipe");
        let naming = recipes.naming(0).unwrap();
        let targets = archive.targets(&naming, &types, &ids, None, &progress).unwrap();
        // Two recipes make the same: their own numbers tell none apart.
        assert_eq!(targets, [Target { type_name: "app.Item".into(), key: "Id".into(), count: 3 }]);

        let mut view = View::new(recipes, Arc::new(ids.clone()));
        let at = |source, column| ColumnId { source, column };
        view.join(at(0, 0), table("app.Item"), 0);
        let row = |row| [at(0, 0), at(0, 1), at(1, 1)].map(|id| view.shown(row, id).0);
        assert_eq!([0, 1, 2].map(row), [["9", "Wood, Steel", "Steel"], ["5", "", ""], ["9", "Steel", "Steel"]]);
        let all = [at(0, 0), at(0, 1), at(1, 1)];
        assert_eq!(view.arranged("steel WOOD", &all, None), [0]);
        assert_eq!(view.arranged("", &all, Some(Sort { by: at(1, 1), descending: true })), [0, 2, 1]);
        view.leave(1);
        assert_eq!(view.shown(0, at(1, 1)).0, "");
    }
}
