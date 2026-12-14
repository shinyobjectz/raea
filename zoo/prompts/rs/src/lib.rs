//! The prompt registry (zoo/README.md, "Prompts"): every key of zoo/prompts/<ns>.md, so text a model reads is named by
//! its key, never written inline. `keys.rs`, written by zoo/gen.py, holds each key as a const ([`Key`]: version and text)
//! and a fn of its vars that returns the filled [`Prompt`]: the key `guard.data` is `guard::data(what)`.
#[rustfmt::skip]
mod keys;
pub use keys::*;

/// Text a model reads, made only by a key's fn: a `&str` where it's read, a `String` where it's kept.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Prompt(String);

impl std::ops::Deref for Prompt {
    type Target = str;
    fn deref(&self) -> &str {
        &self.0
    }
}

impl From<Prompt> for String {
    fn from(p: Prompt) -> String {
        p.0
    }
}

/// A registry key: its name, its version (`key@hash`) and its text, `{{name}}` where a value goes.
#[derive(Clone, Copy, Debug)]
pub struct Key {
    pub key: &'static str,
    pub version: &'static str,
    pub text: &'static str,
}

impl Key {
    /// The text with each `{{name}}` filled from `vars` (zoo/gen.py has checked that the key's fn gives every one).
    pub fn fill(&self, vars: &[(&str, &str)]) -> Prompt {
        let (mut out, mut rest) = (String::with_capacity(self.text.len()), self.text);
        while let Some(at) = rest.find("{{") {
            out.push_str(&rest[..at]);
            let value = rest[at..].find("}}").and_then(|end| {
                let name = &rest[at + 2..at + end];
                vars.iter()
                    .find(|(n, _)| *n == name)
                    .map(|(_, v)| (at + end + 2, *v))
            });
            let (next, v) = value.unwrap_or((at + 2, "{{"));
            out.push_str(v);
            rest = &rest[next..];
        }
        out.push_str(rest);
        Prompt(out)
    }
}
