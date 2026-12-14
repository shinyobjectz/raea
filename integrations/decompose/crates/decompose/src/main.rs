//! raea-decompose: a shipped game in, a kit out (kit.json + models/, images/, audio/, data/), whatever engine made
//! it. Takes a game folder, an Android package (.apk, .apkm, .xapk) or an engine archive (.pck, Paks/), finds the
//! engine, and runs that engine's reader.
//!
//!   raea-decompose INPUT -o KIT_DIR [--name NAME] [--only TEXT] [--limit N] [--aes KEY] [--usmap FILE] [--mono-schema FILE]
//!   raea-decompose export UNITY_DIR OUT [--class N]... [--wav]    a Unity build's objects of those classes as files
//!
//! Unreal needs RAEA_UE_EXPORT (tools/ue-export) and, for UE5, RAEA_UE_MAPPINGS (a folder of <version>.usmap).

use raea_decompose::unpack;

use raea_decompose::kit::{Kind, Kit, Out};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

struct Args {
    input: PathBuf,
    out: PathBuf,
    name: Option<String>,
    only: Option<String>,
    limit: Option<usize>,
    aes: Option<String>,
    usmap: Option<PathBuf>,
    mono_schema: Option<PathBuf>,
}

fn args() -> Result<Args, String> {
    let mut it = std::env::args().skip(1);
    let (mut input, mut out, mut name, mut only, mut limit) = (None, None, None, None, None);
    let (mut aes, mut usmap, mut mono_schema) = (None, None, None);
    while let Some(a) = it.next() {
        let mut val = || it.next().ok_or(format!("{a} needs a value"));
        match a.as_str() {
            "-o" | "--out" => out = Some(PathBuf::from(val()?)),
            "--name" => name = Some(val()?),
            "--only" => only = Some(val()?),
            "--limit" => limit = Some(val()?.parse().map_err(|e| format!("--limit: {e}"))?),
            "--aes" => aes = Some(val()?),
            "--usmap" => usmap = Some(PathBuf::from(val()?)),
            "--mono-schema" => mono_schema = Some(PathBuf::from(val()?)),
            "-h" | "--help" => return Err(USAGE.into()),
            _ if a.starts_with('-') => return Err(format!("unknown option {a}\n{USAGE}")),
            _ => input = Some(PathBuf::from(a)),
        }
    }
    Ok(Args {
        input: input.ok_or(USAGE)?,
        out: out.ok_or(format!("-o KIT_DIR is required\n{USAGE}"))?,
        name,
        only,
        limit,
        aes,
        usmap,
        mono_schema,
    })
}

const USAGE: &str = "usage: raea-decompose INPUT -o KIT_DIR [--name NAME] [--only TEXT] [--limit N] [--aes KEY] [--usmap FILE] [--mono-schema FILE] | raea-decompose --schema";

fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    // the kit schema this build writes: raea-game-kit remakes a kit with an older one
    if argv.first().map(String::as_str) == Some("--schema") {
        return println!("{}", raea_decompose::kit::entity::SCHEMA);
    }
    let done = if argv.first().map(String::as_str) == Some("export") { export(&argv[1..]) } else { run() };
    if let Err(e) = done {
        eprintln!("raea-decompose: {e}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let a = args()?;
    let out = Out::new(&a.out)?;
    let source = unpack::prepare(&a.input, &a.out.join(".work"))?;
    let name = a.name.clone().unwrap_or_else(|| stem(&a.input));
    let mut kit = match &source {
        unpack::Source::Unity(dir) => {
            // stripped MonoBehaviours read through a schema: the one given, or one made from the game's assemblies
            let schema = match &a.mono_schema {
                Some(p) => Some(p.clone()),
                None => raea_decompose::unity::data::generate(dir, &a.out.join(".work")).unwrap_or_else(|e| {
                    eprintln!("raea-decompose: {e}: game data comes without script fields");
                    None
                }),
            };
            let opts = raea_decompose::unity::Options { only: a.only.clone(), limit: a.limit, schema };
            raea_decompose::unity::decompose(dir, &name, &out, &opts)?
        }
        unpack::Source::Godot(pck) => {
            let opts = raea_decompose::godot::Options { only: a.only.clone(), limit: a.limit };
            raea_decompose::godot::decompose(pck, &name, &out, &opts)?
        }
        unpack::Source::Unreal(dir) => {
            let opts = raea_decompose::unreal::Options { only: a.only.clone(), limit: a.limit, aes: a.aes.clone(), usmap: a.usmap.clone() };
            raea_decompose::unreal::decompose(dir, &name, &out, &a.out.join(".work"), &opts)?
        }
    };
    kit.save(&a.out)?;
    summary(&kit, &a.out);
    Ok(())
}

/// `export UNITY_DIR OUT [--class N]... [--wav]`
fn export(argv: &[String]) -> Result<(), String> {
    const USE: &str = "usage: raea-decompose export UNITY_DIR OUT [--class N]... [--wav]";
    let (mut paths, mut classes, mut wav) = (Vec::new(), Vec::new(), false);
    let mut it = argv.iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--class" => classes.push(it.next().ok_or(USE)?.parse::<i32>().map_err(|e| format!("--class: {e}"))?),
            "--wav" => wav = true,
            _ if a.starts_with('-') => return Err(format!("unknown option {a}\n{USE}")),
            _ => paths.push(PathBuf::from(a)),
        }
    }
    let [input, out] = paths.as_slice() else { return Err(USE.into()) };
    print!("{}", raea_decompose::unity::export(input, out, &classes, wav)?);
    Ok(())
}

fn stem(p: &Path) -> String {
    p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "game".into())
}

fn summary(kit: &Kit, dir: &Path) {
    let mut by: BTreeMap<Kind, Vec<&str>> = BTreeMap::new();
    for e in &kit.entities {
        by.entry(e.kind.unwrap_or(Kind::Unknown)).or_default().push(&e.name);
    }
    println!("{} ({:?} {}): {} entities, {} skipped -> {}", kit.game.name, kit.game.engine, kit.game.engine_version,
             kit.entities.len(), kit.skipped.len(), dir.join("kit.json").display());
    for (k, names) in by {
        let shown: Vec<&str> = names.iter().take(6).copied().collect();
        println!("  {:<12} {:>5}  {}{}", format!("{k:?}").to_lowercase(), names.len(), shown.join(", "),
                 if names.len() > 6 { ", ..." } else { "" });
    }
}
