//! Local samples only. Set REE_GAME to the install folder and REE_LIST to a cached name list.
//! Example: C:\Program Files (x86)\Steam\steamapps\common\Dragons Dogma 2
use crate::*;
use std::{
    fs::File,
    io::{BufRead, BufReader, Read},
    path::PathBuf,
    time::Instant,
};

fn sample() -> Archive {
    let root = PathBuf::from(std::env::var_os("REE_GAME").unwrap());
    let mut names = BufReader::new(File::open(std::env::var_os("REE_LIST").unwrap()).unwrap());
    names.read_line(&mut String::new()).unwrap();
    Archive::open_with_list(&discover(&[root]).unwrap(), Some(&mut names)).unwrap()
}
#[test]
#[ignore = "requires REE_GAME and REE_LIST"]
fn real_pack() {
    let a = sample();
    let t = tempfile::tempdir().unwrap();
    let dir = t.path().join("input");
    let mut entries = vec![];
    for (id, n) in a.tree().nodes.iter().enumerate() {
        if n.is_dir() || n.size() == 0 || n.size() > 1 << 20 {
            continue;
        }
        let path = a.path(id as u32);
        if !path.starts_with("natives/STM/") {
            continue;
        }
        entries.push(id as u32);
        if entries.len() == 128 {
            break;
        }
    }
    assert!(!entries.is_empty());
    let report = a.export(
        entries.clone(),
        &dir,
        &ExportOptions {
            layout: ExportLayout::FullPath,
            ..Default::default()
        },
        &ExportProgress::default(),
    );
    assert_eq!(report.failed_count, 0);
    let start = Instant::now();
    let p = ExportProgress::default();
    let plan = repack::Plan::build(&[dir], true, false, &p).unwrap();
    let (mut outputs, groups) = plan.freeze(t.path(), &plan.choices()).unwrap();
    let mut r = outputs.decide(&[], &[], &p).unwrap();
    repack::Pack {
        plan: std::sync::Arc::new(plan),
        groups,
    }
    .run(&outputs, &p, &mut r);
    assert_eq!(r.files, 1);
    let read = Archive::open(&[outputs.files[0].path.clone()], None).unwrap();
    for &id in &entries {
        let mut x = vec![];
        let mut y = vec![];
        a.reader(id).unwrap().read_to_end(&mut x).unwrap();
        read.reader(read.node_of_hash(a.info(id).unwrap().hash.unwrap()).unwrap())
            .unwrap()
            .read_to_end(&mut y)
            .unwrap();
        assert_eq!(x, y);
    }
    println!(
        "pack + verify {} files {} bytes {:?}",
        entries.len(),
        r.bytes,
        start.elapsed()
    );
}

#[test]
#[ignore = "requires REE_GAME, REE_LIST and GitHub access or REE_VGMSTREAM"]
fn real_audio() {
    let a = std::sync::Arc::new(sample());
    let t = tempfile::tempdir().unwrap();
    let dir = t.path().join("声音 缓存");
    let p = ExportProgress::default();
    let cli = std::env::var_os("REE_VGMSTREAM").map(PathBuf::from).unwrap_or_else(|| {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(sound::tool::install(t.path(), &p))
            .unwrap();
        sound::tool::executable(t.path())
    });
    let id = (0..a.tree().nodes.len() as u32)
        .filter(|&i| a.is_sound_bank(i))
        .max_by_key(|&i| a.tree().get(i).size())
        .unwrap();
    let start = Instant::now();
    let bank = sound::Bank::open(a.clone(), id, &p).unwrap();
    println!(
        "{} bank {} bytes {} media index {:?}",
        a.path(id),
        a.tree().get(id).size(),
        bank.entries.len(),
        start.elapsed()
    );
    for i in [0, bank.entries.len() - 1] {
        let start = Instant::now();
        let preview = bank.preview(i as u32, &dir, &cli, &p).unwrap();
        println!(
            "{} WEM {} bytes WAV {} bytes {:?}",
            i,
            bank.entries[i].size,
            preview.path.metadata().unwrap().len(),
            start.elapsed()
        );
        assert_eq!(sound::cache_bytes(&dir, true).unwrap(), 0);
        drop(preview);
        assert!(sound::cache_bytes(&dir, true).unwrap() > 0);
    }

    let last = bank.entries.len() as u32 - 1;
    let (mut outputs, job) = std::sync::Arc::new(bank)
        .export(vec![last, 0], &dir, Some(cli))
        .unwrap();
    let mut report = outputs.decide(&[], &[], &p).unwrap();
    job.run(&outputs, &p, &mut report);
    assert_eq!(report.files, 2, "{:?}", report.failures);
}

#[test]
#[ignore = "requires REE_GAME and REE_LIST"]
fn real_model() {
    let a = sample();
    let node = (0..a.tree().nodes.len() as u32)
        .filter(|&id| a.is_model(id))
        .max_by_key(|&id| a.tree().get(id).size())
        .unwrap();
    println!("{} {} bytes", a.path(node), a.tree().get(node).size());
    for high in [false, true] {
        let start = Instant::now();
        let m = a.model(node, high, &ExportProgress::default()).unwrap();
        println!(
            "high={high} meshes={} materials={} textures={} vertices={} elapsed={:?}",
            m.geometry.meshes.len(),
            m.geometry.materials.len(),
            m.textures.len(),
            m.geometry.meshes.iter().map(|s| s.positions.len()).sum::<usize>(),
            start.elapsed()
        );
        assert!(m.geometry.meshes.iter().any(|s| !s.indices.is_empty()));
        assert!(
            m.geometry
                .meshes
                .iter()
                .all(|s| s.indices.iter().all(|&i| (i as usize) < s.positions.len()))
        );
    }
}

/// Reads the objects of every scene, prefab and user data. Set REE_TYPES to a dump of the game's types.
#[test]
#[ignore = "requires REE_GAME, REE_LIST and REE_TYPES"]
fn real_objects() {
    use objects::{Text, doubts};
    use ree_rsz::Types;
    use std::sync::{Arc, Mutex, atomic::{AtomicUsize, Ordering::Relaxed}};
    let a = sample();
    let start = Instant::now();
    let mut types = Types::read(&std::fs::read(std::env::var_os("REE_TYPES").unwrap()).unwrap()).unwrap();
    println!("types {:?}", start.elapsed());
    let start = Instant::now();
    types.read_enums(&std::fs::read(std::env::var_os("REE_ENUMS").unwrap()).unwrap()).unwrap();
    println!("types' enums {:?}", start.elapsed());
    let types = Arc::new(types);
    // Values of enums, those with a name.
    let named = [const { AtomicUsize::new(0) }; 2];
    let files: Vec<_> = (0..a.tree().nodes.len() as u32)
        .filter(|&id| !a.tree().get(id).is_dir())
        .filter(|&id| [".user.", ".pfb.", ".scn."].iter().any(|kind| a.tree().get(id).name.contains(kind)))
        .collect();
    let next = AtomicUsize::new(0);
    // Files, those not read, those with objects unread, those changed, objects, objects unread.
    let counts = [const { AtomicUsize::new(0) }; 6];
    // Bytes of all as text, the most lines of one.
    let written = [const { AtomicUsize::new(0) }; 2];
    let bad = Mutex::new(Vec::new());
    let left = Mutex::new(std::collections::BTreeMap::new());
    let slowest = Mutex::new((std::time::Duration::ZERO, String::new()));
    let start = Instant::now();
    std::thread::scope(|scope| {
        for _ in 0..8 {
            scope.spawn(|| {
                while let Some(&id) = files.get(next.fetch_add(1, Relaxed)) {
                    if start.elapsed().as_secs() > 50 {
                        break;
                    }
                    let began = Instant::now();
                    let contents = a.contents(id, || Some(Arc::clone(&types)));
                    counts[0].fetch_add(1, Relaxed);
                    let Ok(contents::Contents::Objects(Some(objects), _)) = contents else {
                        counts[1].fetch_add(1, Relaxed);
                        bad.lock().unwrap().push(format!("not read {}", a.path(id)));
                        continue;
                    };
                    let (changed, unread) = doubts(&objects);
                    for fields in objects.iter().filter(|object| !object.is_changed()).filter_map(|object| object.fields()) {
                        for (index, value) in fields.indices().map(|index| (index, objects.value(index))) {
                            let indices = value.as_array().map_or(index..index + 1, |array| array.indices());
                            for index in indices.filter(|&index| objects.enum_type(index).is_some()) {
                                named[0].fetch_add(1, Relaxed);
                                named[1].fetch_add(objects.enum_name(index).is_some() as usize, Relaxed);
                            }
                        }
                    }
                    let text = Text::new(&objects);
                    written[0].fetch_add(text.text.len(), Relaxed);
                    written[1].fetch_max(text.text.lines().count(), Relaxed);
                    if unread == 0 && objects.left() > 0 {
                        *left.lock().unwrap().entry((objects.left().min(64), changed > 0)).or_insert(0) += 1;
                        if objects.left() > 15 {
                            bad.lock().unwrap().push(format!("{} left, {changed} changed {}", objects.left(), a.path(id)));
                        }
                    }
                    counts[2].fetch_add((unread > 0) as usize, Relaxed);
                    counts[3].fetch_add((changed > 0) as usize, Relaxed);
                    counts[4].fetch_add(objects.len(), Relaxed);
                    counts[5].fetch_add(unread, Relaxed);
                    if unread > 0 {
                        bad.lock().unwrap().push(format!("{unread}/{} unread, {changed} changed {}", objects.len(), a.path(id)));
                    }
                    let took = began.elapsed();
                    let mut slowest = slowest.lock().unwrap();
                    if took > slowest.0 {
                        *slowest = (took, a.path(id));
                    }
                }
            });
        }
    });
    let counts = counts.map(AtomicUsize::into_inner);
    println!("{} files listed; read, failed, with unread, with changed, objects, unread: {counts:?} in {:?}", files.len(), start.elapsed());
    println!("files' numbers of enums, those named {named:?}");
    println!("text of all files, most lines {written:?}");
    println!("slowest {:?}", slowest.into_inner().unwrap());
    println!("files with bytes left, by how many and whether changed: {:?}", left.into_inner().unwrap());
    let bad = bad.into_inner().unwrap();
    bad.iter().filter(|line| line.contains(" left,")).chain(&bad).take(30).for_each(|line| println!("{line}"));
    assert_eq!(counts[1], 0);
}

/// The GUIDs of every file, and how many lead somewhere. Set REE_TYPES to a dump of the game's types.
#[test]
#[ignore = "requires REE_GAME, REE_LIST and REE_TYPES"]
fn real_links() {
    use std::{collections::HashSet, sync::Arc};
    let a = sample();
    let types = Arc::new(ree_rsz::Types::read(&std::fs::read(std::env::var_os("REE_TYPES").unwrap()).unwrap()).unwrap());
    let start = Instant::now();
    let links = a.links(&types, &ExportProgress::default()).unwrap();
    println!("links {} in {:?}", links.len(), start.elapsed());
    let guids: HashSet<_> = links.guids().collect();
    let [mut messages, mut defined, mut shared] = [0; 3];
    for &guid in &guids {
        messages += links.message(guid).is_some() as usize;
        defined += links.definition(guid).is_some() as usize;
        shared += (links.uses(guid).len() > 1) as usize;
    }
    println!("links' files: {} GUIDs, {shared} in several places, {defined} defined, {messages} messages", guids.len());
    assert!(defined > 0);
}
