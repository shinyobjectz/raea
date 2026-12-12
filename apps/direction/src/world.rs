//! `raea check EDIT.tsx --world` (the world source's `--world`, docs/direction.feature DR1): a composition's frames as
//! one world each, read with React stepped and nothing drawn; the page laid out unless `--no-layout`. Not a check: the
//! facts the world source's checks run over, printed. `--find` is one query of them, raea/ecs's find: the entities
//! with every component `with` names, none `without` names, and each `where` field equal (`"Layer.medium": "2d-type"`).

use raea_runtime_world::{Ask, Entity, Facts, Render};
use raea_core_args::flag;
use serde_json::{json, Value};

/// A query: the components an entity has, those it hasn't, and fields (Component.field.field) equal to a value.
#[derive(Debug, Default, PartialEq)]
pub struct Find {
    pub with: Vec<String>,
    pub without: Vec<String>,
    pub fields: Vec<(String, Value)>,
}

impl Find {
    pub fn parse(s: &str) -> Result<Find, String> {
        let v: Value = serde_json::from_str(s).map_err(|e| format!("--find takes JSON ({{\"with\": [...], \"without\": [...], \"where\": {{\"Comp.field\": value}}}}): {e}"))?;
        let names = |k: &str| -> Result<Vec<String>, String> {
            match &v[k] {
                Value::Null => Ok(Vec::new()),
                Value::Array(a) => a.iter().map(|n| n.as_str().map(str::to_string).ok_or_else(|| format!("--find's {k} lists component names"))).collect(),
                _ => Err(format!("--find's {k} is a list of component names")),
            }
        };
        let fields = match &v["where"] {
            Value::Null => Vec::new(),
            Value::Object(m) => m.iter().map(|(k, v)| (k.clone(), v.clone())).collect(),
            _ => return Err("--find's where is an object of \"Component.field\": value".into()),
        };
        let known = ["with", "without", "where"];
        if let Some(k) = v.as_object().and_then(|o| o.keys().find(|k| !known.contains(&k.as_str()))) {
            return Err(format!("--find has no \"{k}\" (it takes with, without and where)"));
        }
        Ok(Find { with: names("with")?, without: names("without")?, fields })
    }

    fn holds(&self, e: &Entity) -> bool {
        let at = |path: &str| -> Option<&Value> {
            let mut keys = path.split('.');
            let mut v = e.components.get(keys.next()?)?;
            for k in keys {
                v = v.get(k)?;
            }
            Some(v)
        };
        self.with.iter().all(|c| e.components.contains_key(c)) && !self.without.iter().any(|c| e.components.contains_key(c)) && self.fields.iter().all(|(p, v)| at(p) == Some(v))
    }
}

/// The entities of `w` that `q` finds, in id order.
pub fn find<'a>(w: &'a Facts, q: &Find) -> Vec<&'a Entity> {
    w.entities.iter().filter(|e| q.holds(e)).collect()
}

/// The frames `--frames` names (raea_core_args::frames), each its own world; frame 0 when it names none.
fn frames(args: &[String]) -> Result<Vec<i64>, String> {
    Ok(raea_core_args::frames(args)?.unwrap_or_else(|| vec![0]))
}

/// One entity as a line: its id, parent and each component's gist.
fn line(e: &Entity) -> String {
    let s = raea_runtime_world::text_of;
    let r2 = |v: &Value| v.as_array().map(|a| a.iter().map(|x| format!("{:.2}", x.as_f64().unwrap_or(0.0))).collect::<Vec<_>>().join(", ")).unwrap_or_default();
    let mut out = format!("#{}{}", e.id, e.parent.map(|p| format!(" in #{p}")).unwrap_or_default());
    for (name, c) in &e.components {
        let gist = match name.as_str() {
            "Layer" => format!("{} at {}{}", s(&c["medium"]), c["order"], if c["opacity"].as_f64().unwrap_or(1.0) < 1.0 { format!(", opacity {}", c["opacity"]) } else { String::new() }),
            "Text" => format!("\"{}\"{}{}{}", s(&c["words"]), c["size"].as_f64().map(|v| format!(" {v} px")).unwrap_or_default(), if c["box"].is_array() { format!(" box ({})", r2(&c["box"])) } else { String::new() }, c["needs"].as_str().map(|n| format!(" (needs {n})")).unwrap_or_default()),
            "Part" => format!("{} \"{}\"{}{}", s(&c["kind"]), s(&c["name"]), if c["min"].is_array() { format!(" box ({}) to ({})", r2(&c["min"]), r2(&c["max"])) } else { " (not measured)".into() }, c["triangles"].as_u64().map(|t| format!(", {t} triangles")).unwrap_or_default()),
            "Camera" => format!("eye ({}) looking at ({}){}", r2(&c["eye"]), r2(&c["look"]), if c["velocity"].is_array() { format!(", moving ({}) m/s", r2(&c["velocity"])) } else { String::new() }),
            "Shot" => format!("{} frames {} to {}", c["name"].as_str().unwrap_or("(unnamed)"), c["from"], c["to"].as_i64().map_or("the end".into(), |t| t.to_string())),
            "Clip" => format!("{} at {}s of it, {} words", s(&c["source"]), c["time"].as_f64().map_or("?".into(), |t| format!("{t:.2}")), c["words"].as_array().map_or(0, Vec::len)),
            "Cue" => format!("{} from {:.2}s{}", s(&c["source"]), c["at"].as_f64().unwrap_or(0.0), c["gain"].as_f64().map(|g| format!(" at {g} dB")).unwrap_or_default()),
            "Line" => format!("\"{}\" from {:.2}s{}", s(&c["text"]), c["from"].as_f64().unwrap_or(0.0), c["needs"].as_str().map(|n| format!(" (needs {n})")).unwrap_or_default()),
            "Source" => format!("{}:{}{}", s(&c["file"]), c["line"], c["component"].as_str().map(|n| format!(" <{n}>")).unwrap_or_default()),
            "Contrast" => format!("{}:1 against its pixels", c["ratio"]),
            "Picture" => picture(c),
            "Onset" => c["at"].as_f64().map_or_else(|| "not heard where it starts".into(), |a| format!("heard at {a:.2}s ({:+} ms)", c["late_ms"].as_f64().unwrap_or(0.0))),
            "Covers" => c.as_array().into_iter().flatten().map(|x| format!("#{} {:.0}%", x["layer"], x["share"].as_f64().unwrap_or(0.0) * 100.0)).collect::<Vec<_>>().join(", "),
            _ => c.get("to").map_or_else(|| c.to_string(), |t| format!("#{t}")),
        };
        out.push_str(&format!("  {name} {gist}"));
    }
    out
}

/// A picture's light and movement as words.
fn picture(c: &Value) -> String {
    let moved = c["motion"].as_f64().map(|m| format!(", motion {m:.3}")).unwrap_or_default();
    format!("luma {:.3}{moved}{}", c["luma"].as_f64().unwrap_or(0.0), c["frames"].as_u64().map(|n| format!(" over {n} frames")).unwrap_or_default())
}

/// The frame's resources as lines: the render its facts came from, its mix and picture, what waits for one.
fn resources(w: &Facts) -> Vec<String> {
    let r = &w.resources;
    let mut out = Vec::new();
    if let Some(x) = r.get("Rendered") {
        let stale = if x["stale"] == true { " (made before the composition last changed: its measures are of that version)" } else { "" };
        out.push(format!("  rendered: {}{}{stale}", raea_runtime_world::text_of(&x["out"]), x["record"].as_str().map(|i| format!(" ({i})")).unwrap_or_default()));
    }
    if let Some(m) = r.get("Mix") {
        out.push(match m["lufs"].as_f64() {
            Some(l) => format!("  mix: {l:.1} LUFS{}", m["peak"].as_f64().map(|p| format!(", true peak {p:.1} dBTP")).unwrap_or_default()),
            None => "  mix: no sound".into(),
        });
    }
    if let Some(p) = r.get("Picture") {
        out.push(format!("  picture: {}", picture(p)));
    }
    if let Some(Value::Object(ws)) = r.get("Waits") {
        let mut by: Vec<(String, Vec<&str>)> = Vec::new();
        for (c, on) in ws {
            let on = raea_runtime_world::text_of(on);
            match by.iter_mut().find(|(o, _)| *o == on) {
                Some((_, cs)) => cs.push(c),
                None => by.push((on, vec![c])),
            }
        }
        out.extend(by.into_iter().map(|(on, cs)| format!("  waits for {on}: {}", cs.join(", "))));
    }
    out
}

/// Which render's facts join: `--render OUT`, none with `--no-render`, else the newest in the project's record. The
/// world source's checks join theirs the same way.
pub(crate) fn render_of(args: &[String]) -> Result<Render, String> {
    match (flag(args, "--render"), args.iter().any(|a| a == "--no-render")) {
        (Some(_), true) => Err("give --render or --no-render, not both".into()),
        (Some(o), false) => Ok(Render::From(o.into())),
        (None, true) => Ok(Render::Off),
        (None, false) => Ok(Render::Newest),
    }
}

/// `raea check-source world EDIT.tsx --world ...`: the frames as facts, its lines (each frame's resources and entities,
/// or what `--find` found) and its report's `facts` (one world, or a list of them; with `--find`, what each found).
pub fn facts(edit: &std::path::Path, args: &[String]) -> Result<raea_app_check::source::Ran, String> {
    if edit.extension().is_none_or(|x| x != "tsx") {
        return Err(format!("--world reads a composition's frames: {} is no EDIT.tsx", edit.display()));
    }
    let q = flag(args, "--find").as_deref().map(Find::parse).transpose()?;
    let ask = Ask { frames: frames(args)?, layout: !args.iter().any(|a| a == "--no-layout"), render: render_of(args)?, join_on: None };
    let (worlds, _) = raea_runtime_world::read(edit, &raea_runtime_bundle::comp_opts(args)?, &ask)?;
    let one = |w: &Facts| match &q {
        Some(q) => json!({"frame": w.frame, "found": find(w, q)}),
        None => serde_json::to_value(w).unwrap_or(Value::Null),
    };
    let facts = if worlds.len() == 1 { one(&worlds[0]) } else { Value::Array(worlds.iter().map(one).collect()) };
    let mut lines = Vec::new();
    for w in &worlds {
        let shown = q.as_ref().map_or_else(|| w.entities.iter().collect(), |q| find(w, q));
        lines.push(format!("frame {} ({}x{} at {} fps): {} of {} entities", w.frame, w.width, w.height, w.fps, shown.len(), w.entities.len()));
        lines.extend(resources(w));
        lines.extend(shown.into_iter().map(line));
    }
    Ok(raea_app_check::source::Ran { lines, report: json!({"facts": facts}), bad: false })
}

#[cfg(test)]
mod tests {
    use super::*;
    use raea_runtime_world::{Layer, Medium, Part, Text};

    fn world() -> Facts {
        let mut w = Facts::new(0, 1920, 1080, 30.0);
        let lyric = w.spawn(None);
        w.put(lyric, &Layer { medium: Medium::Type2d, order: 2, opacity: 1.0, blend: None });
        w.put(lyric, &Text { words: "GIVE IT BACK".into(), font: None, size: Some(96.0), box_: Some([0.1, 0.1, 0.6, 0.2]), extruded: 0.0, lines: Some(1), needs: None });
        let scene = w.spawn(None);
        w.put(scene, &Layer { medium: Medium::Scene3d, order: 0, opacity: 1.0, blend: None });
        let sign = w.spawn(Some(scene));
        w.put(sign, &Text { words: "OPEN".into(), font: None, size: None, box_: None, extruded: 0.2, lines: Some(1), needs: None });
        w.put(sign, &Part { kind: "text3d".into(), name: "sign".into(), tags: vec![], at: [0.0; 3], rotation: [0.0, 0.0, 0.0, 1.0], scale: [1.0; 3], min: None, max: None, own: None, triangles: None, src: None, material: None, color: None });
        let hidden = w.spawn(None);
        w.put(hidden, &Layer { medium: Medium::Type2d, order: 3, opacity: 1.0, blend: None });
        w.put(hidden, &Text { words: "UNDER".into(), font: None, size: None, box_: None, extruded: 0.0, lines: None, needs: None });
        w.relate(hidden, "MaskedBy", sign);
        w
    }

    #[test]
    fn one_find_spans_media() {
        let w = world();
        let flat = Find::parse(r#"{"with": ["Text", "Layer"], "where": {"Layer.medium": "2d-type"}, "without": ["MaskedBy"]}"#).unwrap();
        let got: Vec<u32> = find(&w, &flat).iter().map(|e| e.id).collect();
        assert_eq!(got, vec![0], "the 2D lyric no part masks, not the 3D sign or the masked line");
        let words_in_3d = Find::parse(r#"{"with": ["Text", "Part"], "where": {"Text.extruded": 0.2}}"#).unwrap();
        assert_eq!(find(&w, &words_in_3d).len(), 1);
        assert!(line(&w.entities[0]).contains("\"GIVE IT BACK\" 96 px box (0.10, 0.10, 0.60, 0.20)"), "{}", line(&w.entities[0]));
    }

    #[test]
    fn a_bad_query_or_range_says_what_it_takes() {
        assert!(Find::parse(r#"{"has": ["Text"]}"#).unwrap_err().contains("no \"has\""));
        assert!(Find::parse("Text").is_err());
        let a = |s: &[&str]| s.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(frames(&a(&["e.tsx", "--frames", "3-5"])).unwrap(), vec![3, 4, 5]);
        assert!(frames(&a(&["--frames", "5-3"])).unwrap_err().contains("backwards"));
        assert_eq!(frames(&a(&["--frames", "3,7"])).unwrap(), vec![3, 7], "a list, as render's --at");
        assert_eq!(frames(&a(&["--frames", "12"])).unwrap(), vec![12]);
        assert_eq!(frames(&a(&["e.tsx"])).unwrap(), vec![0]);
        assert!(frames(&a(&["--frames", "x"])).is_err());
        // --render and --no-render together are refused, never one of them picked
        assert!(render_of(&a(&["--render", "o.mp4", "--no-render"])).is_err());
    }
}
