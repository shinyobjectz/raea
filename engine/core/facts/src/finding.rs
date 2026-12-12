//! One finding, for every command (docs/direction.feature DR3): what the clipping check, scene.contact (`raea check`), `raea check`
//! and the rest write, in one shape, so "everything found about this part" is one query and a count means the same
//! thing whichever command printed it. raea check's ranks and lint's words map onto its three levels. Its TypeScript
//! type is written from this one (sdk/raea/src/facts.gen.ts, by components.rs `declarations`).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// How bad: an error stops a render's exit (unless `--despite`), a warn is shown, a note is said. Ordered worst first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Error,
    Warn,
    Note,
}

impl Level {
    /// raea check's ranks: P0 and P1 are errors, P2 a warn, P3 (and anything past it) a note.
    pub fn of_rank(p: u8) -> Level {
        match p {
            0 | 1 => Level::Error,
            2 => Level::Warn,
            _ => Level::Note,
        }
    }

    /// lint's and the older commands' words: "error", "warning" or "warn"; anything else is a note.
    pub fn of_word(w: &str) -> Level {
        match w {
            "error" => Level::Error,
            "warning" | "warn" => Level::Warn,
            _ => Level::Note,
        }
    }

    fn word(self) -> &'static str {
        match self {
            Level::Error => "error",
            Level::Warn => "warn",
            Level::Note => "note",
        }
    }
}

/// An entity a finding is about, by what names it across renders: its layer key (a Source's key, "file:line:col…")
/// when it has one, and the name it goes by (a part's label, a text's words).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct About {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    #[ts(optional)]
    pub key: Option<String>,
}

/// The number a finding turns on: what was measured, its value and unit, and the limit it was held to.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct Measure {
    pub name: String,
    pub value: f64,
    pub unit: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    #[ts(optional)]
    pub limit: Option<f64>,
}

/// Where a finding is: the file it's in, the goal it was checked for, its frames or seconds, and the entities it's about.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct Where {
    #[serde(default)]
    pub file: Option<String>,
    #[serde(default)]
    pub goal: Option<String>,
    /// from its first frame to the frame after its last; None when it is about the whole piece
    #[serde(default)]
    pub frames: Option<[i64; 2]>,
    /// its first second and the second it ends, in a file's own time
    #[serde(default)]
    pub seconds: Option<[f64; 2]>,
    #[serde(default)]
    pub about: Vec<About>,
}

/// What a finding rests on: the number it turns on, and what found it (a command, or the ask a note's check was written
/// for, DR6).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
pub struct Evidence {
    #[serde(default)]
    pub measure: Option<Measure>,
    #[serde(default)]
    pub by: String,
}

/// One thing found: its id, the rule (source) that found it, how bad, where, what is wrong in a sentence, how to fix it,
/// and what it rests on. Read from JSON by `read`, which takes this shape and the flat one raea wrote before it.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
pub struct Finding {
    /// the same in every run while it stands (`id_of`)
    pub id: String,
    pub source: String,
    pub severity: Level,
    #[serde(rename = "where")]
    pub r#where: Where,
    pub what: String,
    pub fix: Option<String>,
    pub evidence: Evidence,
}

/// A finding's id: its source and a short hash of its file and what it is about (each entity's key, else its name), or
/// of its words when it names nothing; never its frames, which move as the piece is cut, so a fault that moved is the
/// same finding. raea/check's `findingId` computes the same id in TypeScript.
pub fn id_of(source: &str, file: Option<&str>, about: &[About], what: &str) -> String {
    let named: Vec<&str> = about.iter().map(|a| a.key.as_deref().unwrap_or(&a.name)).collect();
    let text = format!("{}\0{}", file.unwrap_or(""), if named.is_empty() { what.to_string() } else { named.join("\0") });
    format!("{source}#{:06x}", fnv1a(text.as_bytes()) & 0x00ff_ffff)
}

/// FNV-1a, 64 bits: a short, stable hash of bytes, the same on every machine and in every build (std's isn't).
pub fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(*b)).wrapping_mul(0x0100_0000_01b3))
}

/// The shape a finding is written in, read back (its id made when it has none)
#[derive(Deserialize)]
struct Written {
    #[serde(default)]
    id: String,
    source: String,
    severity: Level,
    #[serde(default, rename = "where")]
    at: Where,
    what: String,
    #[serde(default)]
    fix: Option<String>,
    #[serde(default)]
    evidence: Evidence,
}

impl<'de> Deserialize<'de> for Finding {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Finding, D::Error> {
        let v = serde_json::Value::deserialize(d)?;
        Finding::read(&v, "").ok_or_else(|| serde::de::Error::custom("not a finding"))
    }
}

impl Finding {
    pub fn new(check: &str, level: Level, says: impl Into<String>, by: &str) -> Finding {
        let what = says.into();
        Finding { id: id_of(check, None, &[], &what), source: check.into(), severity: level, r#where: Where::default(), what, fix: None, evidence: Evidence { measure: None, by: by.into() } }
    }

    /// The id again, after what it is about changed
    fn keyed(mut self) -> Finding {
        self.id = id_of(&self.source, self.r#where.file.as_deref(), &self.r#where.about, &self.what);
        self
    }

    pub fn about(mut self, name: impl Into<String>, key: Option<String>) -> Finding {
        self.r#where.about.push(About { name: name.into(), key });
        self.keyed()
    }

    pub fn frames(mut self, from: i64, to: i64) -> Finding {
        self.r#where.frames = Some([from, to]);
        self
    }

    pub fn measure(mut self, name: &str, value: f64, unit: &str, limit: Option<f64>) -> Finding {
        self.evidence.measure = Some(Measure { name: name.into(), value, unit: unit.into(), limit });
        self
    }

    pub fn fix(mut self, fix: impl Into<String>) -> Finding {
        self.fix = Some(fix.into());
        self
    }

    /// One kept as JSON, read back: this shape, or the flat one raea wrote before it (a record's or a manifest's
    /// `{check, level, about, frames, says, measure, fix, by}`, and the older commands' `{check, level, says}` with
    /// what it is about as `part`, `into`, `on` or `file`: scene lint, gen check, solid info). `by` is what found it
    /// when the JSON doesn't say. None for what isn't a finding, and for an older command's "ok", a pass. A `fix` that
    /// is an object says its command (`run`) or else itself as JSON.
    pub fn read(v: &serde_json::Value, by: &str) -> Option<Finding> {
        if v.get("what").is_some_and(serde_json::Value::is_string) {
            let w = Written::deserialize(v).ok()?;
            let mut f = Finding { id: w.id, source: w.source, severity: w.severity, r#where: w.at, what: w.what, fix: w.fix, evidence: w.evidence };
            if f.evidence.by.is_empty() {
                f.evidence.by = by.into();
            }
            return Some(if f.id.is_empty() { f.keyed() } else { f });
        }
        let (word, says) = (v["level"].as_str()?, v["says"].as_str()?);
        if word == "ok" {
            return None;
        }
        let mut f = Finding::new(v["check"].as_str().unwrap_or(by), Level::of_word(word), says, v["by"].as_str().unwrap_or(by));
        f.r#where.about = serde_json::from_value(v["about"].clone()).unwrap_or_default();
        f.r#where.about.extend(["part", "into", "on"].iter().filter_map(|k| v[*k].as_str()).map(|name| About { name: name.into(), key: None }));
        // the deliverable and the goal a v1 report named are v2's where.file and where.goal, as raea cloud's and the
        // desktop's readers take them, so an old report reads the same everywhere
        f.r#where.file = v["file"].as_str().map(str::to_string);
        f.r#where.goal = v["goal"].as_str().map(str::to_string);
        f.r#where.frames = serde_json::from_value(v["frames"].clone()).unwrap_or_default();
        f.evidence.measure = serde_json::from_value(v["measure"].clone()).unwrap_or_default();
        f.fix = match &v["fix"] {
            serde_json::Value::String(s) => Some(s.clone()),
            o if o.is_object() => Some(o["run"].as_str().map_or_else(|| o.to_string(), str::to_string)),
            _ => None,
        };
        Some(f.keyed())
    }

    /// One line: `error clips  frames 120-139  seat, rider: the rider is 4 cm into the seat (fix: …)`.
    pub fn line(&self) -> String {
        let mut s = format!("{:<5} {}", self.severity.word(), self.source);
        if let Some([a, b]) = self.r#where.frames {
            s.push_str(&if b <= a + 1 { format!("  frame {a}") } else { format!("  frames {a}-{}", b - 1) });
        }
        if let Some(file) = &self.r#where.file {
            s.push_str("  ");
            s.push_str(file);
        }
        if !self.r#where.about.is_empty() {
            s.push_str("  ");
            s.push_str(&self.r#where.about.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", "));
        }
        s.push_str(": ");
        s.push_str(&self.what);
        if let Some(f) = &self.fix {
            s.push_str(&format!(" (fix: {f})"));
        }
        s
    }
}

static SAID: std::sync::Mutex<Vec<Finding>> = std::sync::Mutex::new(Vec::new());
/// Held by a test that says and takes, so two such tests don't take each other's findings
#[cfg(test)]
pub(crate) static SAYING: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Findings a command has said as it went (a render's clipping, from its own thread), kept for its count at the end.
pub fn said(fs: &[Finding]) {
    SAID.lock().unwrap_or_else(|e| e.into_inner()).extend(fs.iter().cloned());
}

/// A finding about frame `f` alone, said: printed and kept, unless the same finding is running on the frames just before
/// it, which it then joins (a render's black frames with paint on them say one line a run, and count once: #96).
pub fn said_frame(found: Finding, f: i64) {
    let mut all = SAID.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(run) = all.iter_mut().rev().find(|x| x.source == found.source && x.what == found.what && x.r#where.frames.is_some_and(|[_, b]| b == f)) {
        run.r#where.frames = run.r#where.frames.map(|[a, _]| [a, f + 1]);
        return;
    }
    let found = found.frames(f, f + 1);
    eprintln!("raea: {}", found.line());
    all.push(found);
}

/// Every finding said so far, taken: what the command ends by counting.
pub fn taken() -> Vec<Finding> {
    std::mem::take(&mut *SAID.lock().unwrap_or_else(|e| e.into_inner()))
}

/// The findings said so far, written to `to` (beside a video in the export cache, which is copied later instead of
/// drawn and checked again): whether they were.
pub fn keep_to(to: &std::path::Path) -> bool {
    serde_json::to_vec(&*SAID.lock().unwrap_or_else(|e| e.into_inner())).is_ok_and(|b| std::fs::write(to, b).is_ok())
}

/// Findings kept by keep_to, said again as when they were found: printed, and counted at the end.
pub fn replay(from: &std::path::Path) {
    let fs: Vec<Finding> = std::fs::read(from).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    for f in &fs {
        eprintln!("raea: {}", f.line());
    }
    said(&fs);
}

/// Findings worst first, each level in the order found.
pub fn ranked(mut fs: Vec<Finding>) -> Vec<Finding> {
    fs.sort_by_key(|f| f.severity);
    fs
}

/// The count a command prints last: "2 errors, 1 warn, 3 notes".
pub fn count(fs: &[Finding]) -> String {
    let say = |l: Level| match fs.iter().filter(|f| f.severity == l).count() {
        1 => format!("1 {}", l.word()),
        k => format!("{k} {}s", l.word()),
    };
    [Level::Error, Level::Warn, Level::Note].map(say).join(", ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_finding_on_frames_in_a_row_is_one_finding_over_them() {
        let _held = SAYING.lock().unwrap_or_else(|e| e.into_inner());
        let _ = taken();
        let lost = || Finding::new("black-frame", Level::Warn, "drew all black", "raea render");
        for f in [22, 23, 24, 30] {
            said_frame(lost(), f);
        }
        said_frame(Finding::new("black-frame", Level::Warn, "other", "raea render"), 25);
        let got: Vec<_> = taken().into_iter().map(|x| (x.what, x.r#where.frames)).collect();
        assert_eq!(got, vec![("drew all black".to_string(), Some([22, 25])), ("drew all black".into(), Some([30, 31])), ("other".into(), Some([25, 26]))]);
    }

    #[test]
    fn the_old_ranks_and_words_map_onto_three_levels() {
        assert_eq!([0, 1, 2, 3].map(Level::of_rank), [Level::Error, Level::Error, Level::Warn, Level::Note]);
        assert_eq!(["error", "warning", "warn", "info"].map(Level::of_word), [Level::Error, Level::Warn, Level::Warn, Level::Note]);
    }

    #[test]
    fn a_finding_reads_as_one_line_and_as_json_and_back() {
        let f = Finding::new("clips", Level::Error, "the rider is 4 cm into the seat", "raea render")
            .about("rider", Some("scene.tsx:12:5".into()))
            .about("seat", None)
            .frames(120, 140)
            .measure("depth", 0.04, "m", Some(0.005))
            .fix("raise the rider 4 cm");
        assert_eq!(f.line(), "error clips  frames 120-139  rider, seat: the rider is 4 cm into the seat (fix: raise the rider 4 cm)");
        let j = serde_json::to_value(&f).unwrap();
        assert_eq!((j["id"].as_str(), j["severity"].as_str(), j["where"]["about"][1].get("key"), j["evidence"]["by"].as_str()), (Some("clips#31e825"), Some("error"), None, Some("raea render")));
        assert_eq!(serde_json::from_value::<Finding>(j).unwrap(), f);
    }

    #[test]
    fn an_id_is_the_same_wherever_the_fault_moves_and_the_same_as_typescripts() {
        let a = Finding::new("clips", Level::Error, "4 cm in", "x").about("rider", Some("scene.tsx:12:5".into())).about("seat", None);
        let b = Finding::new("clips", Level::Error, "6 cm in", "x").about("rider", Some("scene.tsx:12:5".into())).about("seat", None).frames(40, 50);
        assert_eq!((a.id.as_str(), b.id.as_str()), ("clips#31e825", "clips#31e825"));
        // sdk/goal/test/finding.test.ts holds raea/check's findingId to these same ids
        assert_eq!(id_of("loudness", Some("out/a.mp4"), &[], "too loud: \u{2212}9 LUFS"), "loudness#457cab");
    }

    #[test]
    fn a_record_kept_in_the_old_flat_shape_reads_as_this_one_and_back() {
        let v1 = serde_json::json!({"check": "clips", "level": "error", "about": [{"name": "rider", "key": "scene.tsx:12:5"}, {"name": "seat"}], "frames": [120, 140], "says": "the rider is 4 cm into the seat", "measure": {"name": "depth", "value": 0.04, "unit": "m", "limit": 0.005}, "fix": "raise the rider 4 cm", "by": "raea render"});
        let f = Finding::read(&v1, "").unwrap();
        let built = Finding::new("clips", Level::Error, "the rider is 4 cm into the seat", "raea render")
            .about("rider", Some("scene.tsx:12:5".into()))
            .about("seat", None)
            .frames(120, 140)
            .measure("depth", 0.04, "m", Some(0.005))
            .fix("raise the rider 4 cm");
        assert_eq!(f, built);
        // written back, it is the new shape, and it reads back the same
        let v2 = serde_json::to_value(&f).unwrap();
        assert_eq!((v2.get("says"), v2["what"].as_str()), (None, Some("the rider is 4 cm into the seat")));
        assert_eq!(Finding::read(&v2, "").unwrap(), f);
        // a record entry of old findings reads whole
        let entry = serde_json::json!({"id": "e", "at": 1, "by": "raea render", "of": "edit.tsx", "findings": [v1, v2]});
        let e: crate::record::Entry = serde_json::from_value(entry).unwrap();
        assert_eq!(e.findings, vec![f.clone(), f]);
    }

    #[test]
    fn the_older_commands_json_reads_as_findings_and_a_pass_as_none() {
        let v = serde_json::json!({"check": "format", "level": "error", "file": "chair.fbx", "says": "raea loads glTF", "fix": {"run": "raea blender run convert.py"}});
        let f = Finding::read(&v, "raea gen check").unwrap();
        assert_eq!((f.severity, f.r#where.file.as_deref(), f.fix.as_deref(), f.evidence.by.as_str()), (Level::Error, Some("chair.fbx"), Some("raea blender run convert.py"), "raea gen check"));
        assert!(f.r#where.about.is_empty() && f.line().contains("chair.fbx"), "a v1 file is where's, and its line names it");
        assert_eq!(Finding::read(&serde_json::json!({"check": "expect.volume", "level": "warning", "says": "s", "fix": {"scale": 2}}), "x").unwrap().fix.as_deref(), Some("{\"scale\":2}"));
        assert_eq!(Finding::read(&serde_json::json!({"check": "expect.volume", "level": "ok", "says": "within"}), "x"), None);
        assert_eq!(Finding::read(&serde_json::json!({"frames": [1, 2]}), "x"), None, "not a finding");
    }

    #[test]
    fn findings_rank_worst_first_and_count() {
        let fs = vec![Finding::new("a", Level::Note, "n", "x"), Finding::new("b", Level::Error, "e", "x"), Finding::new("c", Level::Warn, "w", "x")];
        let fs = ranked(fs);
        assert_eq!(fs.iter().map(|f| f.source.as_str()).collect::<Vec<_>>(), ["b", "c", "a"]);
        assert_eq!(count(&fs), "1 error, 1 warn, 1 note");
    }
}
