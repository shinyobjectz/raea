//! A command line's flags, read the one way every raea verb reads them: a flag's value is the word after it.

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
    fn trailing_flag_has_no_value() {
        assert_eq!(flag(&args("render --out"), "--out"), None);
        assert!(flags(&args("render --out"), "--out").is_empty());
    }
}
