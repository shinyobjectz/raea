//! A command line's flags, read the one way every raea verb reads them: a flag's value is the word after it, and
//! `--frames` names frames one way everywhere.

/// A flag's value (`--out x`), borrowed from the arguments; `None` when the flag isn't given or ends the line.
pub fn flag_str<'a>(args: &'a [String], name: &str) -> Option<&'a str> {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).map(String::as_str)
}

/// A flag's value (`--out x`) as its own string.
pub fn flag(args: &[String], name: &str) -> Option<String> {
    flag_str(args, name).map(String::from)
}

/// Each value of a flag given more than once (`--real a --real b`), in order.
pub fn flags(args: &[String], name: &str) -> Vec<String> {
    args.iter().zip(args.iter().skip(1)).filter(|(k, _)| *k == name).map(|(_, v)| v.clone()).collect()
}

/// A command's words: its arguments that are neither flags nor a flag's value (`takes`: the flags that take one).
/// What a check checks is its first; `raea workspace` and `raea project` read theirs the same way.
pub fn words<'a>(args: &'a [String], takes: &[&str]) -> Vec<&'a str> {
    args.iter().enumerate().filter(|(i, a)| !a.starts_with('-') && !(*i > 0 && takes.contains(&args[i - 1].as_str()))).map(|(_, a)| a.as_str()).collect()
}

/// The frames `--frames` names, in order: one (N), a range (A-B, each frame of it) or a list (A,B,C); None when it
/// isn't given. A range that runs backwards, or a word that is no frame number, is refused.
pub fn frames(args: &[String]) -> Result<Option<Vec<i64>>, String> {
    let Some(r) = flag_str(args, "--frames") else { return Ok(None) };
    let n = |s: &str| s.trim().parse::<i64>().map_err(|_| format!("--frames takes frame numbers (N, A-B or A,B), got \"{s}\""));
    match r.split_once('-') {
        Some((a, b)) => {
            let (a, b) = (n(a)?, n(b)?);
            if b < a {
                return Err(format!("--frames {r} runs backwards"));
            }
            Ok(Some((a..=b).collect()))
        }
        None => r.split(',').map(n).collect::<Result<Vec<i64>, String>>().map(Some),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(s: &str) -> Vec<String> {
        s.split_whitespace().map(String::from).collect()
    }

    #[test]
    fn value_after_flag() {
        let a = args("render edit.tsx --out x.mp4 --real a --real b");
        assert_eq!(flag_str(&a, "--out"), Some("x.mp4"));
        assert_eq!(flag(&a, "--real").as_deref(), Some("a"));
        assert_eq!(flags(&a, "--real"), ["a", "b"]);
        assert_eq!(flag(&a, "--missing"), None);
    }

    #[test]
    fn frames_one_range_or_list() {
        assert_eq!(frames(&args("check e.tsx")), Ok(None));
        assert_eq!(frames(&args("check --frames 3")), Ok(Some(vec![3])));
        assert_eq!(frames(&args("check --frames 3-5")), Ok(Some(vec![3, 4, 5])));
        assert_eq!(frames(&args("check --frames 0,48,96")), Ok(Some(vec![0, 48, 96])));
        assert!(frames(&args("check --frames 5-3")).unwrap_err().contains("runs backwards"));
        assert!(frames(&args("check --frames x")).unwrap_err().contains("frame numbers"));
    }

    #[test]
    fn trailing_flag_has_no_value() {
        assert_eq!(flag(&args("render --out"), "--out"), None);
        assert!(flags(&args("render --out"), "--out").is_empty());
    }
}
