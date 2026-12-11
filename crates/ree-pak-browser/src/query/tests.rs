use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::time::{Duration, Instant};

use tempfile::TempDir;

use crate::archive::tests::write_pak;
use crate::{Details, discover};

use super::*;

fn fixture() -> (TempDir, Archive) {
    let dir = tempfile::tempdir().unwrap();
    let base = dir.path().join("base.pak");
    let update = dir.path().join("update.pak");
    write_pak(
        &base,
        &[
            ("natives/UI/Icon.tex.1", b"old"),
            ("natives/UI/Menu.msg.1", b"local"),
            ("natives/UI/Sub/icon.tex.2", b"child"),
            ("natives/UIExtra/icon.tex.2", b"neighbor"),
            ("natives/UI/Other.tex.1", b"base"),
        ],
    );
    write_pak(&update, &[("natives/UI/Icon.tex.1", b"new")]);
    let names = b"natives/UI/Icon.tex.1\nnatives/UI/Menu.msg.1\nnatives/UI/Sub/icon.tex.2\nnatives/UIExtra/icon.tex.2\nnatives/UI/Other.tex.1\n";
    let archive = Archive::open_with_list(&[base, update], Some(&mut names.as_slice())).unwrap();
    (dir, archive)
}

fn search(text: &str, regex: bool, case_sensitive: bool, within: Option<NodeId>) -> Query {
    Query::new(
        QuerySource::Search(SearchSpec {
            text: text.to_owned(),
            regex,
            case_sensitive,
            within,
        }),
        None,
    )
}

fn display_paths(archive: &Archive, result: QueryResult) -> Vec<String> {
    result.nodes.iter().map(|&id| archive.path(id)).collect()
}

#[test]
fn searches_full_paths_with_case_and_folder_boundaries() {
    let (_dir, archive) = fixture();
    let ui = archive.resolve("natives/UI").unwrap();
    let find = |query| display_paths(&archive, archive.query(&query, SortKey::Name, false).unwrap());

    assert_eq!(
        find(search("UIExtra/icon", false, true, None)),
        ["natives/UIExtra/icon.tex.2"]
    );
    assert_eq!(find(search("Icon", false, true, None)), ["natives/UI/Icon.tex.1"]);
    let within = find(search("icon", false, false, Some(ui)));
    assert_eq!(within, ["natives/UI/Icon.tex.1", "natives/UI/Sub/icon.tex.2"]);
    let mut equal_names = find(search(r"/icon\.tex\.2$", true, true, None));
    equal_names.sort_unstable();
    assert_eq!(equal_names, ["natives/UI/Sub/icon.tex.2", "natives/UIExtra/icon.tex.2"]);
    assert!(find(search("", false, false, None)).is_empty());
    assert!(
        archive
            .query(&search("[", true, false, None), SortKey::Name, false)
            .unwrap_err()
            .to_string()
            .contains("unclosed character class")
    );
}

#[test]
fn filters_files_but_keeps_folders_and_unfiltered_counts() {
    let (_dir, archive) = fixture();
    let ui = archive.resolve("natives/UI").unwrap();
    let filter = QueryFilter {
        kinds: vec!["tex".into()],
        paks: vec![1],
    };
    let query = Query::new(QuerySource::Folder(ui), Some(filter.clone()));
    let result = archive.query(&query, SortKey::Name, true).unwrap();

    assert_eq!(
        result.kind_counts,
        [
            KindCount {
                kind: "tex".into(),
                count: 2
            },
            KindCount {
                kind: "msg".into(),
                count: 1
            }
        ]
    );
    assert_eq!(
        result.pak_counts,
        [PakCount { pak: 0, count: 2 }, PakCount { pak: 1, count: 1 }]
    );
    assert_eq!(display_paths(&archive, result), ["natives/UI/Sub", "natives/UI/Icon.tex.1"]);
    assert!(!query.flat());

    let pak = Query::new(QuerySource::Pak(0), None);
    let paths = display_paths(&archive, archive.query(&pak, SortKey::Name, false).unwrap());
    assert_eq!(paths.len(), 4);
    assert!(!paths.iter().any(|path| path.ends_with("Icon.tex.1")));
    assert!(
        paths
            .iter()
            .all(|path| archive.resolve(path).is_some_and(|node| !archive.is_dir(node)))
    );
    assert!(pak.flat());

    let flat = Query::new(
        QuerySource::Search(SearchSpec {
            text: "natives/UI".into(),
            regex: false,
            case_sensitive: false,
            within: None,
        }),
        Some(filter),
    );
    let result = archive.query(&flat, SortKey::Name, false).unwrap();
    assert_eq!(
        result.kind_counts[0],
        KindCount {
            kind: "tex".into(),
            count: 4
        }
    );
    assert_eq!(display_paths(&archive, result), ["natives/UI/Icon.tex.1"]);
}

#[test]
fn preserves_selection_and_anchor_only_if_source_and_filters_match() {
    let (_dir, archive) = fixture();
    let ui = archive.resolve("natives/UI").unwrap();
    let before = Query::new(
        QuerySource::Folder(ui),
        Some(QueryFilter {
            kinds: vec!["msg".into(), "tex".into()],
            paks: vec![1, 0],
        }),
    );
    let after = Query::new(
        QuerySource::Folder(ui),
        Some(QueryFilter {
            kinds: vec!["tex".into(), "msg".into(), "tex".into()],
            paks: vec![0, 1],
        }),
    );
    let old = archive.query(&before, SortKey::Name, false).unwrap().nodes;
    let new = archive.query(&after, SortKey::Name, true).unwrap().nodes;
    let mut picked = Selection::new(old.len());
    picked.select_only(1);
    picked.toggle(2);
    let prior = Some((&before, old.as_slice(), &picked));

    let kept = after.selection(&new, prior);
    let mut actual: Vec<_> = kept.iter().map(|row| new[row]).collect();
    actual.sort_unstable();
    let mut expected = vec![old[1], old[2]];
    expected.sort_unstable();
    assert_eq!(actual, expected);
    assert_eq!(kept.anchor().map(|row| new[row]), Some(old[2]));
    let changed_source = Query::new(QuerySource::Pak(1), Some(before.filter.clone()));
    let changed_filter = Query::new(before.source.clone(), None);
    assert_eq!(changed_source.selection(&new, prior).count(), 0);
    assert_eq!(changed_filter.selection(&new, prior).count(), 0);
}

fn timed_query(archive: &Archive, query: &Query) -> (usize, Duration) {
    let start = Instant::now();
    let result = archive.query(query, SortKey::Name, false).unwrap();
    (result.nodes.len(), start.elapsed())
}

#[test]
#[ignore = "requires DD2 and a cached Content Editor list"]
fn dd2_workbench_benchmark() {
    let root = PathBuf::from(std::env::var_os("REE_PAK_DD2_DIR").expect("set REE_PAK_DD2_DIR"));
    let source = File::open(std::env::var_os("REE_PAK_DD2_LIST").expect("set REE_PAK_DD2_LIST")).unwrap();
    let mut reader = BufReader::new(source);
    if std::env::var_os("REE_PAK_DD2_LIST_ENVELOPE").is_some() {
        reader.read_line(&mut String::new()).unwrap();
    }
    let archive = Archive::open_with_list(&discover(&[root]).unwrap(), Some(&mut reader)).unwrap();
    println!("coverage {:?}", archive.naming_coverage());

    let start = Instant::now();
    let index = archive.path_index.get_or_init(|| PathIndex::build(archive.tree()));
    println!("index {:.2?}, {} retained bytes", start.elapsed(), index.retained_bytes());

    let (matches, substring) = timed_query(&archive, &search(".tex.", false, false, None));
    let (regex_matches, regex) = timed_query(&archive, &search(r"/[^/]+\.mesh\.[0-9]+$", true, false, None));
    println!("substring {substring:.2?} ({matches} matches), regex {regex:.2?} ({regex_matches} matches)");

    let latest_pak = archive
        .pak_summaries()
        .iter()
        .rev()
        .find(|pak| pak.provides > 0)
        .unwrap()
        .index;
    let latest = archive
        .query(&Query::new(QuerySource::Pak(latest_pak), None), SortKey::Size, true)
        .unwrap();
    let inspect_id = latest.nodes[0];
    let start = Instant::now();
    let Details::File(details) = archive.details(inspect_id).unwrap() else {
        unreachable!()
    };
    let first_details = start.elapsed();
    let mut samples: Vec<_> = (0..64)
        .map(|_| {
            let start = Instant::now();
            std::hint::black_box(archive.details(inspect_id).unwrap());
            start.elapsed()
        })
        .collect();
    samples.sort_unstable();
    println!(
        "details pak {}, {} overrides: first {first_details:.2?}, median {:.2?}, p95 {:.2?}",
        details.pak,
        details.overrides.len(),
        samples[32],
        samples[60]
    );

    let (size, id) = archive
        .tree()
        .nodes
        .iter()
        .enumerate()
        .filter_map(|(id, node)| {
            let slot = node.slot()?;
            let entry = &archive.paks()[slot.pak as usize].entries()[slot.entry as usize];
            (entry.encryption_type() == ree_pak_core::pak::EncryptionType::None).then_some((node.size(), id as NodeId))
        })
        .max()
        .unwrap();
    let start = Instant::now();
    let preview = archive.preview(id, 256 * 1024).unwrap();
    let first_preview = start.elapsed();
    let warm = Instant::now();
    std::hint::black_box(archive.preview(id, 256 * 1024).unwrap());
    println!(
        "preview {} of {size} bytes: first {first_preview:.2?}, warm {:.2?}",
        preview.bytes.len(),
        warm.elapsed()
    );
    assert!(preview.truncated);
}
