//! `raea setup forma` and `raea forma` (docs/forma.feature). forma (github.com/wrong-nebula/forma) is a headless
//! modeller for hard-surface parts: a few lines of its pipe language make a watertight mesh with exact sizes in
//! milliseconds (gears, brackets, threads, enclosures, a lathed vase, a table). forma is GPL-3.0-or-later and raea is
//! FSL, so raea never links forma or ships it: setup downloads forma's own release into ~/.raea/tools/forma, as
//! `raea setup blender` does Blender, and `raea forma` runs it as a program of its own, then fixes the .glb it wrote
//! (glb.rs). What forma makes belongs to whoever made it; the GPL covers forma alone.
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// the .glb forma writes, its colours made linear and its normals smoothed
pub mod glb;

type R<T> = Result<T, String>;

/// The forma raea downloads and is tested with.
pub const VERSION: &str = "0.4.4";
/// Linux: forma's static musl binary from its GitHub release, which needs no Node; each archive's sha256, pinned.
const LINUX: [(&str, &str); 2] = [
    ("x86_64", "52ffc3d60787a9aab9989064624729115e6b1b8d29e53540fde0188443af9470"),
    ("aarch64", "c4788352ce97c432a818d4c8e6f16d60e74e193909ac56ea5b1a066cf967bb5d"),
];
/// Elsewhere: the npm package forma-3d (forma built for WebAssembly, with its CLI and MCP server), run by Node 18+ or
/// Bun; the tarball's sha512, pinned (npm's own integrity for it, in hex).
const NPM_SHA512: &str = "676e7990b32dbc3a035079509c5ac9baa86bd24423a53e57e9b586f4b7ff45b07bda75842f58e795c7a128b8a35bc94bc1eafc8e2f94126bcc5f1c3200626a95";
/// The angle under which `raea forma` smooths a .glb's normals unless --smooth says.
pub const SMOOTH: f32 = 40.0;

pub const USAGE: &str = "raea setup forma [--check] [--download]   (find forma or download it into ~/.raea/tools/forma: forma 0.4.4, a headless modeller for hard-surface parts (GPL-3.0-or-later, so raea runs it as its own program and never ships it), its static binary on Linux, else its npm package run by Node 18+ or Bun, each checked against its pinned hash)\n       raea forma SCRIPT.forma -o OUT.glb|.stl|.obj|.3mf|.step [--unit m|cm|mm|um|in|ft] [--render PREVIEW.png] [--draw BLUEPRINT.svg] [--size PX] [--smooth DEG] [--flat] [--no-strict]   (a forma script made into OUT, each named part its own node; a mesh that isn't watertight is refused with forma's reason unless --no-strict; a .glb's colours are made linear, as glTF reads them, and its normals smoothed where faces meet under DEG degrees (40 unless given; --flat keeps forma's faceted ones); --render's preview draws the last part, raea render draws them all)\n       raea forma fix FILE.glb... [--smooth DEG] [--flat]   (the same fix on a .glb forma wrote by itself (its MCP server's export, its own CLI): colours linear, normals smoothed; a file fixed before is left alone)\n       raea forma spec [--topic deform|curves|uv|remesh|scene] [--gbnf]   (forma's language reference, about 500 tokens: its primitives, operations and selectors)";

/// How forma is run: its own binary, or its npm package's CLI by a JavaScript runtime.
#[derive(Debug, Clone, PartialEq)]
pub enum Forma {
    Native(PathBuf),
    Js { runtime: PathBuf, cli: PathBuf },
}

impl Forma {
    pub fn command(&self) -> Command {
        match self {
            Forma::Native(bin) => Command::new(bin),
            Forma::Js { runtime, cli } => {
                let mut c = Command::new(runtime);
                c.arg(cli);
                c
            }
        }
    }

    fn path(&self) -> &Path {
        match self {
            Forma::Native(p) | Forma::Js { cli: p, .. } => p,
        }
    }
}

/// Where raea keeps its download of forma.
pub fn own_dir() -> R<PathBuf> {
    Ok(raea_io_home::user_home().ok_or("no home folder (HOME)")?.join(".raea/tools/forma"))
}

fn on_path(name: &str) -> Option<PathBuf> {
    let exe = if cfg!(windows) { format!("{name}.exe") } else { name.to_string() };
    std::env::split_paths(&std::env::var_os("PATH")?).map(|d| d.join(&exe)).find(|p| p.is_file())
}

/// Node, else Bun: what runs forma's npm package.
fn js_runtime() -> R<PathBuf> {
    on_path("node").or_else(|| on_path("bun")).ok_or_else(|| "forma runs here on Node.js 18 or later, or Bun, and neither is on PATH: install one (https://nodejs.org), then raea setup forma again".into())
}

/// A forma at a path: a .mjs or .js is forma's npm CLI, anything else its binary.
fn at(p: PathBuf) -> R<Forma> {
    Ok(if p.extension().is_some_and(|x| x == "mjs" || x == "js") { Forma::Js { runtime: js_runtime()?, cli: p } } else { Forma::Native(p) })
}

fn run(cmd: &mut Command, what: &str) -> R<String> {
    let o = cmd.output().map_err(|e| format!("{what}: {e}"))?;
    if !o.status.success() {
        return Err(format!("{what} failed: {}{}", String::from_utf8_lossy(&o.stderr).trim(), String::from_utf8_lossy(&o.stdout).trim()));
    }
    Ok(String::from_utf8_lossy(&o.stdout).into_owned())
}

/// The forma to use and where it came from: `git config --global raea.forma` (a binary or forma's bin/forma.mjs),
/// raea's download, then a `forma` on PATH that says it is forma.
pub fn find() -> R<Option<(Forma, &'static str)>> {
    let configured = run(Command::new("git").args(["config", "--global", "raea.forma"]), "git config").ok().map(|o| PathBuf::from(o.trim()));
    if let Some(p) = configured.filter(|p| p.is_file()) {
        return Ok(Some((at(p)?, "raea.forma in git config")));
    }
    let dir = own_dir()?;
    for p in [dir.join(if cfg!(windows) { "forma.exe" } else { "forma" }), dir.join("package/bin/forma.mjs")] {
        if p.is_file() {
            return Ok(Some((at(p)?, "raea's download")));
        }
    }
    Ok(on_path("forma").map(Forma::Native).filter(|f| version(f).is_ok()).map(|f| (f, "PATH")))
}

/// `forma --version`'s first line ("forma 0.4.4 (WASM)"); an error when the program isn't forma.
pub fn version(f: &Forma) -> R<String> {
    let out = run(f.command().arg("--version"), "forma --version")?;
    out.lines().map(str::trim).find(|l| l.starts_with("forma")).map(str::to_string).ok_or_else(|| format!("{} --version didn't say forma", f.path().display()))
}

/// A file's sha256 or sha512 in hex, by the platform's own tool (as blender.rs and godot.rs check their downloads).
pub fn digest(file: &Path, bits: u32) -> R<String> {
    let out = if cfg!(windows) {
        run(Command::new("certutil").arg("-hashfile").arg(file).arg(format!("SHA{bits}")), "certutil")?.lines().nth(1).unwrap_or_default().replace(' ', "")
    } else if on_path("shasum").is_some() {
        run(Command::new("shasum").args(["-a", &bits.to_string()]).arg(file), "shasum")?.split_whitespace().next().unwrap_or_default().to_string()
    } else {
        run(Command::new(format!("sha{bits}sum")).arg(file), "sha sum")?.split_whitespace().next().unwrap_or_default().to_string()
    };
    Ok(out.to_lowercase())
}

/// Downloads forma into ~/.raea/tools/forma, checked against its pinned hash: Linux's binary, else the npm package.
fn download() -> R<(Forma, String)> {
    let linux = LINUX.iter().find(|(arch, _)| cfg!(target_os = "linux") && *arch == std::env::consts::ARCH);
    let (url, bits, want, file) = match linux {
        Some((arch, sum)) => (format!("https://github.com/wrong-nebula/forma/releases/download/v{VERSION}/forma-linux-{arch}-musl.tar.gz"), 256, *sum, "forma.tar.gz"),
        None => {
            js_runtime()?; // before downloading what nothing here could run
            (format!("https://registry.npmjs.org/forma-3d/-/forma-3d-{VERSION}.tgz"), 512, NPM_SHA512, "forma-3d.tgz")
        }
    };
    let dir = own_dir()?;
    let tmp = dir.with_file_name("forma.download");
    let _ = std::fs::remove_dir_all(&tmp);
    let unpacked = tmp.join("unpacked");
    std::fs::create_dir_all(&unpacked).map_err(|e| format!("{}: {e}", unpacked.display()))?;
    let got = tmp.join(file);
    run(Command::new("curl").args(["-fL", "--retry", "3", "-o"]).arg(&got).arg(&url), "downloading forma")?;
    if digest(&got, bits)? != want {
        return Err(format!("{url} doesn't match its pinned sha{bits}; nothing installed (it's in {})", tmp.display()));
    }
    run(Command::new("tar").arg("-xzf").arg(&got).arg("-C").arg(&unpacked), "unpacking forma")?;
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::rename(&unpacked, &dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let _ = std::fs::remove_dir_all(&tmp);
    let what = if linux.is_some() { "its Linux binary from github.com/wrong-nebula/forma" } else { "its npm package forma-3d" };
    let f = find()?.filter(|(_, from)| *from == "raea's download").ok_or_else(|| format!("{url} held no forma"))?.0;
    Ok((f, format!("downloaded forma {VERSION}, {what}")))
}

/// `raea setup forma [--check] [--download]`.
pub fn setup(args: &[String]) -> R<String> {
    let check = args.iter().any(|a| a == "--check");
    let fresh = args.iter().any(|a| a == "--download");
    let (f, from) = match find()?.filter(|_| !fresh) {
        Some((f, from)) => (f, from.to_string()),
        None if check => return Ok(format!("CHECKED  no forma found (raea.forma, {}, PATH): raea setup forma downloads forma {VERSION}", own_dir()?.display())),
        None => download()?,
    };
    let v = version(&f)?;
    let pinned = if v.contains(VERSION) { String::new() } else { format!(" (raea is tested with {VERSION}: raea setup forma --download fetches it)") };
    let head = if check { "CHECKED " } else { "APPLIED " };
    Ok(format!("{head} {v} ({from}){pinned}\n  {}\n  make: raea forma SCRIPT.forma -o OUT.glb; its language: raea forma spec; agents: the `forma` MCP server (raea skills install adds it)\n  forma is GPL-3.0-or-later and runs as its own program; what it makes is yours", f.path().display()))
}

/// `raea forma`'s arguments, read.
#[derive(Debug, Default, PartialEq)]
pub struct Make {
    pub script: String,
    pub out: String,
    pub unit: Option<String>,
    pub render: Option<String>,
    pub draw: Option<String>,
    pub size: Option<String>,
    pub smooth: Option<f32>,
    pub strict: bool,
}

/// Reads `raea forma SCRIPT -o OUT ...` (args without the verb).
pub fn parse(args: &[String]) -> R<Make> {
    let mut m = Make { smooth: Some(SMOOTH), strict: true, ..Default::default() };
    let mut it = args.iter();
    while let Some(a) = it.next() {
        let mut val = |flag: &str| it.next().cloned().ok_or_else(|| format!("{flag} takes a value: {USAGE}"));
        match a.as_str() {
            "-o" | "--out" => m.out = val(a)?,
            "--unit" => m.unit = Some(val(a)?),
            "--render" => m.render = Some(val(a)?),
            "--draw" => m.draw = Some(val(a)?),
            "--size" => m.size = Some(val(a)?),
            "--smooth" => m.smooth = Some(val(a)?.parse().map_err(|_| "--smooth takes degrees, 40 say".to_string())?),
            "--flat" => m.smooth = None,
            "--no-strict" => m.strict = false,
            f if f.starts_with('-') && f != "-" => return Err(format!("raea forma has no {f}: {USAGE}")),
            s if m.script.is_empty() => m.script = s.to_string(),
            s => return Err(format!("one script at a time ({} and {s})", m.script)),
        }
    }
    if m.script.is_empty() || m.out.is_empty() {
        return Err(format!("usage: {USAGE}"));
    }
    Ok(m)
}

/// forma's own arguments for a make: always one node per named part in a .glb.
pub fn forma_args(m: &Make) -> Vec<String> {
    let mut a: Vec<String> = vec!["eval".into(), if m.strict { "--strict" } else { "--no-strict" }.into()];
    if m.out.to_lowercase().ends_with(".glb") {
        a.push("--scene".into());
    }
    a.extend(["--out".into(), m.out.clone()]);
    for (flag, v) in [("--unit", &m.unit), ("--render", &m.render), ("--size", &m.size), ("--draw", &m.draw)] {
        if let Some(v) = v {
            a.extend([flag.to_string(), v.clone()]);
        }
    }
    a.push(m.script.clone());
    a
}

/// `raea forma fix FILE.glb... [--smooth DEG] [--flat]` (args after `fix`): needs no forma, only its files.
pub fn fix(args: &[String]) -> R<String> {
    let mut smooth = Some(SMOOTH);
    let mut files = Vec::new();
    let mut it = args.iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--smooth" => smooth = Some(it.next().and_then(|v| v.parse().ok()).ok_or("--smooth takes degrees, 40 say")?),
            "--flat" => smooth = None,
            f if f.starts_with('-') => return Err(format!("raea forma fix has no {f}: {USAGE}")),
            f if f.to_lowercase().ends_with(".glb") => files.push(f),
            f => return Err(format!("{f} isn't a .glb: forma's .stl, .obj, .3mf and .step carry no colours to fix")),
        }
    }
    if files.is_empty() {
        return Err(format!("which .glb: {USAGE}"));
    }
    let mut out = Vec::new();
    for f in files {
        let fixed = glb::fix_file(Path::new(f), smooth)?;
        out.push(if fixed.already { format!("CHECKED  {f}: fixed before, left alone") } else { format!("APPLIED  {f}: {} colours made linear, {} meshes' normals smoothed", fixed.colours, fixed.primitives) });
    }
    Ok(out.join("\n"))
}

/// `raea forma ...` (args with the verb): `spec` passes through to forma; a make runs forma, then fixes the .glb.
pub fn forma(args: &[String]) -> R<String> {
    if args.get(1).map(String::as_str) == Some("fix") {
        return fix(&args[2..]);
    }
    let (f, _) = find()?.ok_or("no forma: raea setup forma finds or downloads it")?;
    if args.get(1).map(String::as_str) == Some("spec") {
        return run(f.command().arg("spec").args(&args[2..]), "forma spec");
    }
    let m = parse(&args[1..])?;
    if m.script != "-" && !Path::new(&m.script).is_file() {
        return Err(format!("no script {}", m.script));
    }
    let o = f.command().args(forma_args(&m)).stdin(Stdio::inherit()).output().map_err(|e| format!("{}: {e}", f.path().display()))?;
    let (out, err) = (String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr));
    if !o.status.success() {
        let why = if o.status.code() == Some(3) { " (not watertight: --no-strict writes it anyway)" } else { "" };
        return Err(format!("forma refused {}{why}: {}{}", m.script, err.trim(), if out.trim().is_empty() { String::new() } else { format!("\n{}", out.trim()) }));
    }
    let mut report = out.trim_end().to_string();
    if m.out.to_lowercase().ends_with(".glb") {
        let fixed = glb::fix_file(Path::new(&m.out), m.smooth)?;
        let normals = match m.smooth {
            Some(d) => format!("{} meshes' normals smoothed under {d}°", fixed.primitives),
            None => "normals flat as forma wrote them".into(),
        };
        report += &format!("\nAPPLIED  {}: {} colours made linear, {normals}", m.out, fixed.colours);
    } else {
        report += &format!("\nAPPLIED  {}", m.out);
    }
    Ok(report)
}

/// The verbs here, or None for any other: `setup forma` and `forma ...`.
pub fn cli(args: &[String]) -> Option<R<String>> {
    match (args.first()?.as_str(), args.get(1).map(String::as_str)) {
        ("setup", Some("forma")) => Some(setup(&args[2..])),
        ("forma", _) => Some(forma(args)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(s: &str) -> Vec<String> {
        s.split_whitespace().map(str::to_string).collect()
    }

    #[test]
    fn a_make_reads_its_flags_and_passes_forma_its_own() {
        let m = parse(&args("bolt.forma -o bolt.glb --unit mm --render b.png --smooth 30")).unwrap();
        assert_eq!((m.smooth, m.strict, m.unit.as_deref()), (Some(30.0), true, Some("mm")));
        assert_eq!(forma_args(&m).join(" "), "eval --strict --scene --out bolt.glb --unit mm --render b.png bolt.forma");
        let flat = parse(&args("p.forma -o p.stl --flat --no-strict")).unwrap();
        assert_eq!((flat.smooth, flat.strict), (None, false));
        assert_eq!(forma_args(&flat).join(" "), "eval --no-strict --out p.stl p.forma");
        assert_eq!(parse(&args("p.forma -o p.glb")).unwrap().smooth, Some(SMOOTH));
    }

    #[test]
    fn a_make_refuses_what_it_cant_read() {
        assert!(parse(&args("p.forma")).unwrap_err().starts_with("usage:"));
        assert!(parse(&args("p.forma -o p.glb --bogus")).unwrap_err().contains("no --bogus"));
        assert!(parse(&args("a.forma b.forma -o p.glb")).unwrap_err().contains("one script"));
        assert!(parse(&args("p.forma -o p.glb --smooth soft")).is_err());
        assert!(parse(&args("p.forma -o")).unwrap_err().contains("takes a value"));
    }

    #[test]
    fn every_flag_is_in_the_usage() {
        for f in ["--check", "--download", "--unit", "--render", "--draw", "--size", "--smooth", "--flat", "--no-strict", "--topic", "--gbnf"] {
            assert!(USAGE.contains(&format!("[{f}")), "{f}");
        }
        assert!(cli(&args("setup blender")).is_none() && cli(&args("render x.tsx")).is_none() && cli(&[]).is_none());
    }

    #[test]
    fn digests_of_a_known_file() {
        let f = std::env::temp_dir().join(format!("raea-forma-digest-{}", std::process::id()));
        std::fs::write(&f, b"abc").unwrap();
        let (a, b) = (digest(&f, 256), digest(&f, 512));
        let _ = std::fs::remove_file(&f);
        assert_eq!(a.unwrap(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert!(b.unwrap().starts_with("ddaf35a193617aba"));
    }

    #[test]
    fn fix_takes_only_glb_files() {
        assert!(fix(&args("part.stl")).unwrap_err().contains("isn't a .glb"));
        assert!(fix(&args("--flat")).unwrap_err().starts_with("which .glb"));
        assert!(fix(&args("a.glb --soft")).unwrap_err().contains("no --soft"));
        let d = std::env::temp_dir().join(format!("raea-forma-fix-{}.glb", std::process::id()));
        std::fs::write(&d, glb::write(&serde_json::json!({"asset": {"version": "2.0"}, "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [0.5, 0.5, 0.5, 1.0]}}]}), &[])).unwrap();
        let p = d.to_string_lossy().to_string();
        let (first, again) = (fix(std::slice::from_ref(&p)), fix(&[p]));
        let _ = std::fs::remove_file(&d);
        assert!(first.unwrap().contains("1 colours made linear") && again.unwrap().contains("fixed before"));
    }

    #[test]
    fn a_path_names_its_kind() {
        assert_eq!(at(PathBuf::from("/x/forma")).unwrap(), Forma::Native(PathBuf::from("/x/forma")));
    }
}
