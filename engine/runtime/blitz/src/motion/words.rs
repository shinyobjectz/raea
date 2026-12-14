//! A render manifest's text from the pieces it's set in (manifest.rs): its words read as one run, and how near words set
//! in boxes of their own come as drawn.

/// The narrowest gap between a box and the next one right of it on its line (the two overlapping by half the shorter's
/// height), negative where they overlap: words set in boxes of their own, as drawn
pub(super) fn apart(boxes: &[[f64; 4]]) -> Option<f64> {
    boxes
        .iter()
        .filter_map(|a| {
            let line = |b: &&[f64; 4]| b[0] > a[0] && (a[1] + a[3]).min(b[1] + b[3]) - a[1].max(b[1]) >= 0.5 * a[3].min(b[3]);
            boxes.iter().filter(line).min_by(|b, c| b[0].total_cmp(&c[0])).map(|b| b[0] - (a[0] + a[2]))
        })
        .min_by(f64::total_cmp)
}

/// A run's words from its text nodes, in order: joined by a space, as caption words set one a span are; or, when every
/// one is a single letter (a word revealed letter by letter, its spaces spans of their own), as the letters read
/// ("49 BC", not "4 9 B C"). None when the run is only white space.
pub(super) fn run_text(pieces: &[String]) -> Option<String> {
    let words: Vec<&str> = pieces.iter().map(|p| p.trim()).filter(|p| !p.is_empty()).collect();
    if words.is_empty() {
        return None;
    }
    if words.iter().all(|w| w.chars().count() == 1) {
        return Some(pieces.concat().split_whitespace().collect::<Vec<_>>().join(" "));
    }
    Some(words.join(" "))
}

#[cfg(test)]
mod tests {
    use super::{apart, run_text};

    #[test]
    fn words_in_boxes_of_their_own_are_as_near_as_their_nearest_two_on_a_line() {
        // three words 16 px apart; the middle one scaled up 12 px past each edge; then 26 px, over its neighbours
        assert_eq!(apart(&[[100.0, 0.0, 150.0, 80.0], [266.0, 0.0, 180.0, 80.0], [462.0, 0.0, 140.0, 80.0]]), Some(16.0));
        assert_eq!(apart(&[[100.0, 0.0, 150.0, 80.0], [254.0, -8.0, 204.0, 96.0], [462.0, 0.0, 140.0, 80.0]]), Some(4.0));
        assert_eq!(apart(&[[100.0, 0.0, 150.0, 80.0], [240.0, -14.0, 232.0, 108.0], [462.0, 0.0, 140.0, 80.0]]), Some(-10.0));
        // a word on the next line is no neighbour, however near its left edge
        assert_eq!(apart(&[[100.0, 0.0, 150.0, 80.0], [252.0, 84.0, 150.0, 80.0]]), None);
        assert_eq!(apart(&[]), None);
    }

    #[test]
    fn letters_set_one_a_span_read_as_their_words() {
        let s = |v: &[&str]| v.iter().map(|p| p.to_string()).collect::<Vec<_>>();
        assert_eq!(run_text(&s(&["4", "9", " ", "B", "C"])).as_deref(), Some("49 BC"));
        assert_eq!(run_text(&s(&["won", "a", "civil war,"])).as_deref(), Some("won a civil war,"), "word spans keep a space between");
        assert_eq!(run_text(&s(&[" ", "\n"])), None);
    }
}
