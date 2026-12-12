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
