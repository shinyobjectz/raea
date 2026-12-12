//! What is said of planned detail once the frames are read: the table `raea check --world` prints (MK23).

use crate::lod_plan::{Seen, level};

/// What a row says of its part: closer than planned, never as close as planned, or as planned.
fn verdict(s: &Seen) -> &'static str {
    match (s.planned, s.level()) {
        (Some(p), Some(l)) if l < p => "CLOSER than planned",
        (Some(p), Some(l)) if l > p => "never this close: planned finer than any frame shows it",
        (Some(_), _) => "as planned",
        (None, _) => "no plan",
    }
}

/// The rows in reading order: seen closer than planned (the widest gap first), the rest of the planned, then the
/// unplanned, each by how large it gets.
pub fn ordered(mut seen: Vec<Seen>) -> Vec<Seen> {
    let gap = |s: &Seen| s.planned.zip(s.level()).map_or(0, |(p, l)| p.saturating_sub(l));
    let size = |s: &Seen| s.finest.map_or(0.0, |f| f.1);
    seen.sort_by(|a, b| (gap(b), b.planned.is_some()).cmp(&(gap(a), a.planned.is_some())).then(size(b).total_cmp(&size(a))).then(a.name.cmp(&b.name)));
    seen
}

/// The table: a row a part, its plan beside the finest level a frame showed it at, how much of the frame it spanned
/// there, at which frame, and how many frames it was in.
pub fn table(seen: &[Seen]) -> Vec<String> {
    let mut t = vec![format!("{:<32} {:>7} {:>5} {:>7} {:>7} {:>7}  ", "part", "planned", "seen", "largest", "at", "frames")];
    let n = |l: Option<u8>| l.map_or("-".into(), |l| l.to_string());
    for s in seen {
        let (at, span) = s.finest.map_or(("-".into(), "-".into()), |(f, sp)| (f.to_string(), format!("{:.0}%", sp * 100.0)));
        t.push(format!("{:<32} {:>7} {:>5} {:>7} {:>7} {:>7}  {}", s.name.chars().take(32).collect::<String>(), n(s.planned), n(s.finest.map(|f| level(f.1))), span, at, s.frames, verdict(s)));
    }
    t
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(name: &str, planned: Option<u8>, span: f32) -> Seen {
        Seen { name: name.into(), planned, frames: 10, finest: Some((4, span)), closer: 0 }
    }

    #[test]
    fn the_table_reads_closer_than_planned_first_then_planned_then_the_rest_by_size() {
        let rows = ordered(vec![row("floor", None, 1.0), row("desk", Some(0), 0.6), row("kiosk", Some(3), 0.3), row("tower", Some(4), 0.05), row("lamp", None, 0.1), row("phone", Some(0), 0.04)]);
        assert_eq!(rows.iter().map(|r| r.name.as_str()).collect::<Vec<_>>(), ["kiosk", "tower", "desk", "phone", "floor", "lamp"]);
        let t = table(&rows);
        assert!(t[1].starts_with("kiosk") && t[1].ends_with("CLOSER than planned"), "{}", t[1]);
        assert!(t[3].ends_with("as planned"), "{}", t[3]);
        assert!(t[4].ends_with("never this close: planned finer than any frame shows it"), "{}", t[4]);
        assert!(t[5].ends_with("no plan"), "{}", t[5]);
    }
}
