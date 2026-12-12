//! Verdicts given on the scene source's scene.faults and scene.motion findings by their keys (docs/notice.feature NT4,
//! NT10), as `raea check EDIT.tsx --only scene.faults|scene.motion` takes them and the notice bench's clips do:
//! `--real KEY` and `--fine KEY` (each may repeat), `--by NAME` (an agent that looked says claude; a person when it
//! isn't said), and the sizes a motion verdict covers, in the finding's own units (`--real-from N`, `--real-upto N`,
//! `--fine-from N`, `--fine-upto N`: a pinky's small bends fine, its big one real). The one reading of those flags,
//! and the one gate on what a run keeps (Keep): every key found before anything is written.

use raea_core_args::{flag, flags};

/// The verdict flags, each of which takes a value: what raea check hands the scene source.
pub const FLAGS: [&str; 7] = ["--real", "--fine", "--by", "--real-from", "--real-upto", "--fine-from", "--fine-upto"];

/// The verdicts a run was given.
pub struct Given {
    /// each key with whether it was called real, in the order given
    pub keys: Vec<(String, bool)>,
    /// who gave them: `--by NAME`, else a person ("marked")
    pub by: String,
    real: (f32, f32),
    fine: (f32, f32),
}

impl Given {
    /// The verdicts `args` give; a size that is no number is refused, never dropped.
    pub fn of(args: &[String]) -> Result<Given, String> {
        let size = |name: &str, or: f32| match flag(args, name) {
            Some(v) => v.parse::<f32>().map_err(|_| format!("{name} takes a size in the finding's own units, got {v:?}")),
            None => Ok(or),
        };
        let keys = [("--real", true), ("--fine", false)].into_iter().flat_map(|(n, real)| flags(args, n).into_iter().map(move |k| (k, real))).collect();
        Ok(Given {
            keys,
            by: flag(args, "--by").unwrap_or_else(|| "marked".into()),
            real: (size("--real-from", f32::NEG_INFINITY)?, size("--real-upto", f32::INFINITY)?),
            fine: (size("--fine-from", f32::NEG_INFINITY)?, size("--fine-upto", f32::INFINITY)?),
        })
    }

    /// Whether a verdict (`real` or fine) covers a finding of size `v`.
    pub fn covers(&self, real: bool, v: f32) -> bool {
        let (from, upto) = if real { self.real } else { self.fine };
        v >= from && v <= upto
    }

    /// The keys given that no finding in `used` has, each refused: a verdict on nothing is never kept silently.
    pub fn unused(&self, used: &[String]) -> Result<(), String> {
        match self.keys.iter().find(|(k, _)| !used.contains(k)) {
            Some((k, real)) => Err(format!("--{} {k}: no scene.faults or scene.motion finding here has that key, or none within the sizes given (each finding is about its key)", if *real { "real" } else { "fine" })),
            None => Ok(()),
        }
    }
}

/// What a run keeps beside the project (verdicts, labels, the critic's examples, each shot's findings for the next run
/// to set against), held until every verdict given has found its finding: then written in order, and when one key is
/// refused, none is.
#[derive(Default)]
pub struct Keep(Vec<Box<dyn FnOnce() -> Result<(), String>>>);

impl Keep {
    /// A write held for the end of the run.
    pub fn later(&mut self, write: impl FnOnce() -> Result<(), String> + 'static) {
        self.0.push(Box::new(write));
    }

    /// Every key `given` checked against the keys the verdicts went to (`used`), then every write held; a key no
    /// finding has refuses the whole run with nothing written.
    pub fn write(self, given: &Given, used: &[String]) -> Result<(), String> {
        given.unused(used)?;
        self.0.into_iter().try_for_each(|w| w())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn a(s: &[&str]) -> Vec<String> {
        s.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn real_and_fine_repeat_and_sizes_bound_them() {
        let g = Given::of(&a(&["e.tsx", "--real", "floats:a|b", "--fine", "bent:LeftPinky", "--real", "skate:LeftFoot", "--fine-upto", "20", "--by", "claude"])).unwrap();
        assert_eq!(g.keys, vec![("floats:a|b".into(), true), ("skate:LeftFoot".into(), true), ("bent:LeftPinky".into(), false)]);
        assert_eq!(g.by, "claude");
        assert!(g.covers(false, 12.0) && !g.covers(false, 25.0) && g.covers(true, 25.0));
        assert_eq!(Given::of(&a(&["e.tsx"])).unwrap().by, "marked");
        assert!(Given::of(&a(&["--real-from", "x"])).err().is_some_and(|e| e.contains("--real-from")));
    }

    #[test]
    fn a_key_no_finding_has_is_refused() {
        let g = Given::of(&a(&["--fine", "floats:a|b", "--real", "skate:LeftFoot"])).unwrap();
        assert!(g.unused(&["floats:a|b".into(), "skate:LeftFoot".into()]).is_ok());
        assert!(g.unused(&["floats:a|b".into()]).unwrap_err().starts_with("--real skate:LeftFoot"));
    }
}
