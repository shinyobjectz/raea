//! `raea gen …`: the verbs over flows and made's catalog. Each returns what it prints.

use std::path::{Path, PathBuf};

use serde_json::{Value as J, json};

use crate::flow::{Flow, Step};
use crate::run::{Local, Run};
use raea_core_args::{flag_str, flags};
use raea_zoo::made::Made;

pub const USAGE: &str = "raea gen models [--kind image|video|audio] [--query WORDS] | balance | flow FLOW.ts [-o FLOW.json]
       raea gen image|video|music|sfx|speech|mesh|text \"PROMPT\" [--model M] [--image FILE]... [--seconds S] [--aspect W:H] [-o DIR] [--max-cents N] [--plan]   (mesh: --model tripo:H3.1|tripo:P2|fal:<endpoint>)
       raea gen mesh \"PROMPT\" [--image FILE] [--h METRES] [--dims W,D,H] [--turn DEG]   (the model checked and fitted: its real height, origin at the bottom centre)
       raea gen plan FLOW.json|FLOW.ts | raea gen run FLOW.json|FLOW.ts [-o DIR] [--max-cents N] [--no-local] [--no-tripo]";

/// A JSON file's value, or an error naming the file.
fn read_json(p: impl AsRef<Path>) -> Result<J, String> {
    let p = p.as_ref();
    let b = std::fs::read(p).map_err(|e| format!("{}: {e}", p.display()))?;
    serde_json::from_slice(&b).map_err(|e| format!("{}: not JSON ({e})", p.display()))
}

/// A flow file: JSON as it is, or TypeScript (the flow as its default export) run with bun under the SDK's import names
/// (tsflow.rs).
fn read_flow(p: &str) -> Result<Flow, String> {
    if ![".ts", ".mts", ".tsx"].iter().any(|e| p.ends_with(e)) {
        return Flow::parse(&read_json(p)?);
    }
    let file = std::path::absolute(p).map_err(|e| format!("{p}: {e}"))?;
    let v = crate::tsflow::run(&file, &raea_io_home::home().join("sdk")).map_err(|e| format!("{p}: {e}"))?;
    Flow::parse(&v)
}

fn write_or_print(v: &J, out: Option<&str>) -> Result<String, String> {
    let text = serde_json::to_string_pretty(v).unwrap_or_default();
    match out {
        Some(o) => std::fs::write(o, &text).map(|_| format!("wrote {o}")).map_err(|e| format!("{o}: {e}")),
        None => Ok(text),
    }
}

/// The flags a verb that spends takes, each with whether a value follows it. Anything else is refused, so a misspelt
/// guard (`--no-tripoo`) or a cap that doesn't read (`--max-cents 2.50`) stops the run instead of spending past it.
const RUN_FLAGS: &[(&str, bool)] = &[("-o", true), ("--max-cents", true), ("--no-local", false), ("--no-tripo", false)];
const MAKE_FLAGS: &[(&str, bool)] = &[("--model", true), ("--image", true), ("--seconds", true), ("--aspect", true), ("--plan", false), ("--h", true), ("--dims", true), ("--turn", true), ("--faces", true)];

/// args (after the verb's positional ones, from `from`) refused when any isn't one of `known`, or a flag's value is missing.
fn only(args: &[String], from: usize, known: &[&[(&str, bool)]]) -> Result<(), String> {
    let mut i = from;
    while let Some(a) = args.get(i) {
        let Some(&(_, takes)) = known.iter().flat_map(|k| k.iter()).find(|(f, _)| f == a) else {
            return Err(format!("raea gen {}: {a:?} isn't one of its flags\n{USAGE}", args[0]));
        };
        if takes && args.get(i + 1).is_none() {
            return Err(format!("raea gen {}: {a} takes a value", args[0]));
        }
        i += if takes { 2 } else { 1 };
    }
    Ok(())
}

fn runner<'a>(args: &[String], base: &Path, local: Option<&'a dyn Local>) -> Result<Run<'a>, String> {
    let dir = flag_str(args, "-o").map(PathBuf::from).unwrap_or_else(|| base.join("gen"));
    let mut r = Run::new(dir, base.to_path_buf());
    if let Some(c) = flag_str(args, "--max-cents") {
        r.max_cents = c.parse().map_err(|_| format!("--max-cents takes whole cents (250 for $2.50), got {c:?}"))?;
    }
    r.policy.tripo = !args.iter().any(|a| a == "--no-tripo") && raea_zoo::tripo::available();
    r.policy.keys = crate::route::Keys::here();
    if let Some(l) = local.filter(|_| !args.iter().any(|a| a == "--no-local")) {
        r.policy.local = l.names();
        r.local = Some(l);
    }
    Ok(r)
}

pub fn command(args: &[String], local: Option<&dyn Local>) -> Result<String, String> {
    let verb = args.first().map(String::as_str).unwrap_or("");
    match verb {
        "models" => {
            let kind = flag_str(args, "--kind");
            let q = flag_str(args, "--query").map(str::to_ascii_lowercase);
            let mut out = String::new();
            for m in Made::from_settings()?.models()? {
                if kind.is_some_and(|k| m["kind"] != k) || q.as_ref().is_some_and(|q| !m.to_string().to_ascii_lowercase().contains(q)) {
                    continue;
                }
                out += &format!("{:<34} {:<6} {}\n", m["id"].as_str().unwrap_or(""), m["kind"].as_str().unwrap_or(""), m["pricing"]["display"].as_str().unwrap_or(""));
            }
            Ok(out.trim_end().to_string())
        }
        "balance" => {
            let made = Made::from_settings().and_then(|m| m.balance_cents()).map(|c| format!("{:.1} credits (${:.2}) on made.app", c as f64 / 10.0, c as f64 / 100.0)).unwrap_or_else(|e| format!("made.app: {e}"));
            // a Tripo key's credits are its API wallet (raea_zoo::tripo::BILLING), not Tripo's app dashboard's
            let tripo = raea_zoo::tripo::balance().map(|(b, f)| format!("{b} credits ({f} frozen) on Tripo's API wallet, {}", raea_zoo::tripo::BILLING)).unwrap_or_else(|e| format!("tripo: {e}"));
            Ok(format!("{made}\n{tripo}"))
        }
        "plan" | "run" => {
            let path = args.get(1).ok_or(USAGE)?;
            only(args, 2, &[RUN_FLAGS])?;
            let flow = read_flow(path)?;
            let base = Path::new(path).parent().map(Path::to_path_buf).unwrap_or_default();
            let r = runner(args, &base, local)?;
            if verb == "plan" {
                return write_or_print(&r.plan(&flow)?, None);
            }
            let mut done = r.run(&flow)?;
            crate::fit::after_run(&flow, &mut done);
            write_or_print(&done, None)
        }
        "image" | "video" | "music" | "sfx" | "speech" | "mesh" | "text" => {
            let prompt = args.get(1).filter(|p| !p.starts_with("--")).ok_or(USAGE)?;
            only(args, 2, &[RUN_FLAGS, MAKE_FLAGS])?;
            let images = flags(args, "--image");
            let mut flow = Flow::default();
            for (k, f) in images.iter().enumerate() {
                let abs = dunce::canonicalize(f).map_err(|e| format!("{f}: {e}"))?;
                flow.steps.insert(format!("in{k}"), Step::new("media.load", json!({"path": abs})));
            }
            let refs: Vec<J> = (0..images.len()).map(|k| json!(format!("@in{k}"))).collect();
            let (op, mut inputs) = match verb {
                "image" if refs.is_empty() => ("image.generate", json!({"prompt": prompt})),
                "image" => ("image.edit", json!({"prompt": prompt, "image": if refs.len() == 1 { refs[0].clone() } else { J::Array(refs.clone()) }})),
                "video" => ("video.generate", match refs.len() { 0 => json!({"prompt": prompt}), 1 => json!({"prompt": prompt, "start_image": refs[0]}), _ => json!({"prompt": prompt, "start_image": refs[0], "end_image": refs[1]}) }),
                "music" => ("audio.music", json!({"prompt": prompt})),
                "sfx" => ("audio.sfx", json!({"prompt": prompt})),
                "speech" => ("audio.speech", json!({"text": prompt})),
                "mesh" => ("mesh.generate", if refs.is_empty() { json!({"prompt": prompt}) } else { json!({"prompt": prompt, "image": refs[0]}) }),
                _ => ("text.generate", if refs.is_empty() { json!({"prompt": prompt}) } else { json!({"prompt": prompt, "image": refs[0]}) }),
            };
            if let Some(s) = flag_str(args, "--seconds").and_then(|s| s.parse::<f64>().ok()) {
                inputs["seconds"] = json!(s);
            }
            if let Some(a) = flag_str(args, "--aspect") {
                inputs["aspect_ratio"] = json!(a);
            }
            // a mesh's fit: its real height and box, and a turn to face +z (raea check's mesh source, fit.rs, after it's made)
            if verb == "mesh" {
                let mut fit = serde_json::Map::new();
                for k in ["h", "turn", "faces"] {
                    if let Some(v) = flag_str(args, &format!("--{k}")) {
                        fit.insert(k.into(), json!(v.parse::<f64>().map_err(|_| format!("--{k} takes a number, got {v:?}"))?));
                    }
                }
                if let Some(d) = flag_str(args, "--dims") {
                    let v: Vec<f64> = d.split(',').filter_map(|x| x.trim().parse().ok()).collect();
                    if v.len() != 3 {
                        return Err(format!("--dims takes W,D,H in metres, got {d:?}"));
                    }
                    fit.insert("dims".into(), json!(v));
                }
                if !fit.is_empty() {
                    inputs["size"] = J::Object(fit);
                }
            }
            let mut step = Step::new(op, inputs);
            step.model = flag_str(args, "--model").map(|m| if m.contains(':') { m.to_string() } else { format!("made:{m}") });
            flow.steps.insert("out".into(), step);
            flow.out = vec!["out".into()];
            flow.check()?;
            let cwd = std::env::current_dir().map_err(|e| e.to_string())?;
            let r = runner(args, &cwd, local)?;
            if args.iter().any(|a| a == "--plan") {
                return write_or_print(&r.plan(&flow)?, None);
            }
            let mut done = r.run(&flow)?;
            crate::fit::after_run(&flow, &mut done);
            write_or_print(&done, None)
        }
        "flow" => write_or_print(&read_flow(args.get(1).ok_or(USAGE)?)?.to_json(), flag_str(args, "-o")),
        _ => Err(USAGE.to_string()),
    }
}
