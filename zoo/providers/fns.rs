//! The typed prompt functions from Rust (zoo/README.md, "Prompt functions"), the twin of providers/fns.ts: a function
//! is a folder zoo/fns/<id>/ and a zoo/fns.tsv row, which zoo/gen.py writes into zoo/fns.rs as a module with its
//! version (`id@hash`) and a typed input. This renders its request, asks OpenRouter through the zoo's one client, and
//! reads the answer: the provider's structured output where the row says `schema`, a lenient parse, the answer held to
//! out.schema.json, and one re-ask with what's wrong. What still fails is an FnError with the raw text, never a default.

use serde_json::{Value as J, json};

use crate::openrouter::OpenRouter;

/// How the answer is held to out.schema.json: by the provider (OpenRouter's structured output, only from providers
/// that support it), as a JSON object read leniently and checked here, or as JSON lines (one object a line, each held
/// to out.schema.json: an answer a caller can read as it streams).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Output {
    Schema,
    Json,
    Lines,
}

/// A function as zoo/gen.py writes it: its version, its model by zoo key and the id that key sends, its templates and
/// schemas (JSON text), and the example input its request snapshot is rendered from.
pub struct Fn {
    pub id: &'static str,
    pub version: &'static str,
    pub key: &'static str,
    pub model: &'static str,
    pub output: Output,
    pub params: &'static str,
    pub system: &'static str,
    pub user: &'static str,
    pub reask: &'static str,
    pub in_schema: &'static str,
    pub out_schema: &'static str,
    pub example: &'static str,
}

/// An answer, with the version that asked and what it cost.
#[derive(Debug)]
pub struct Called {
    pub out: J,
    pub version: &'static str,
    pub model: String,
    pub raw: String,
    pub cents: f64,
    pub tries: usize,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Input,
    Parse,
    Schema,
    Finish,
    Http,
}

/// Why a call gave no answer, with the last raw text and what it spent.
#[derive(Debug)]
pub struct FnError {
    pub kind: Kind,
    pub version: &'static str,
    pub errors: Vec<String>,
    pub raw: String,
    pub cents: f64,
}

impl std::fmt::Display for FnError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let raw: String = self.raw.chars().take(160).collect();
        write!(f, "{} {:?}: {}", self.version, self.kind, self.errors.iter().take(5).cloned().collect::<Vec<_>>().join("; "))?;
        if raw.is_empty() { Ok(()) } else { write!(f, " (answer began: {raw})") }
    }
}

/// JSON with every object's keys sorted and no spaces (the same as fns.ts and gen.py write, whatever serde_json's
/// features in this build).
pub fn canon(v: &J) -> String {
    match v {
        J::Array(a) => format!("[{}]", a.iter().map(canon).collect::<Vec<_>>().join(",")),
        J::Object(o) => {
            let mut keys: Vec<&String> = o.keys().collect();
            keys.sort();
            format!("{{{}}}", keys.iter().map(|k| format!("{}:{}", J::String(k.to_string()), canon(&o[k.as_str()]))).collect::<Vec<_>>().join(","))
        }
        other => other.to_string(),
    }
}

/// A template's {{name}}s filled from the input: text as it is, anything else as canon JSON.
pub fn fill(template: &str, input: &J) -> Result<String, String> {
    let mut out = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(a) = rest.find("{{") {
        let Some(b) = rest[a + 2..].find("}}").map(|b| a + 2 + b) else { break };
        let name = &rest[a + 2..b];
        if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            out.push_str(&rest[..a + 1]);
            rest = &rest[a + 1..];
            continue;
        }
        out.push_str(&rest[..a]);
        match &input[name] {
            J::Null => return Err(format!("template names {{{{{name}}}}}, which the input lacks")),
            J::String(s) => out.push_str(s),
            v => out.push_str(&canon(v)),
        }
        rest = &rest[b + 2..];
    }
    out.push_str(rest);
    Ok(out)
}

fn kind(x: &J) -> &'static str {
    match x { J::Null => "null", J::Bool(_) => "boolean", J::Number(_) => "number", J::String(_) => "string", J::Array(_) => "array", J::Object(_) => "object" }
}

/// Where a value doesn't fit a schema: the JSON Schema words gen.py lets a function use.
pub fn schema_errors(x: &J, s: &J, at: &str) -> Vec<String> {
    if let Some(any) = s["anyOf"].as_array() {
        // the closest alternative: one of the right type, with the fewest errors
        let tries: Vec<Vec<String>> = any.iter().map(|o| schema_errors(x, o, at)).collect();
        let wrong_type = |t: &Vec<String>| t.len() == 1 && t[0].starts_with(&format!("{at}: expected "));
        let typed: Vec<&Vec<String>> = tries.iter().filter(|t| !wrong_type(t)).collect();
        let pick = if typed.is_empty() { tries.iter().collect() } else { typed };
        return pick.into_iter().min_by_key(|t| t.len()).cloned().unwrap_or_default();
    }
    let fits = match s["type"].as_str() {
        None => true,
        Some("integer") => x.as_i64().is_some() || x.as_u64().is_some() || x.as_f64().is_some_and(|f| f.fract() == 0.0),
        Some(t) => kind(x) == t,
    };
    if !fits {
        return vec![format!("{at}: expected {}, got {}", s["type"].as_str().unwrap_or("?"), kind(x))];
    }
    let mut out = Vec::new();
    if let Some(e) = s["enum"].as_array().filter(|e| !e.contains(x)) {
        out.push(format!("{at}: {x} isn't one of {}", e.iter().map(|v| v.as_str().map_or(v.to_string(), str::to_string)).collect::<Vec<_>>().join(", ")));
    }
    if let (Some(n), Some(m)) = (x.as_f64(), s["minimum"].as_f64()) && n < m {
        out.push(format!("{at}: {x} is under {m}"));
    }
    if let (Some(n), Some(m)) = (x.as_f64(), s["maximum"].as_f64()) && n > m {
        out.push(format!("{at}: {x} is over {m}"));
    }
    if let (Some(a), true) = (x.as_array(), s["items"].is_object()) {
        for (i, v) in a.iter().enumerate() {
            out.extend(schema_errors(v, &s["items"], &format!("{at}[{i}]")));
        }
    }
    if let Some(o) = x.as_object() {
        for r in s["required"].as_array().into_iter().flatten().filter_map(J::as_str) {
            if !o.contains_key(r) {
                out.push(format!("{at}: needs {r}"));
            }
        }
        for (k, v) in o {
            let here = format!("{at}.{k}");
            if s["properties"][k].is_object() {
                out.extend(schema_errors(v, &s["properties"][k], &here));
            } else if s["additionalProperties"].is_object() {
                out.extend(schema_errors(v, &s["additionalProperties"], &here));
            } else if s["additionalProperties"] == J::Bool(false) {
                out.push(format!("{at}: {k} isn't one of its fields"));
            }
        }
    }
    out
}

/// The answer's JSON, read leniently: a code fence stripped, else the outermost braces; None when there's none.
pub fn lenient(text: &str) -> Option<J> {
    let t = text.trim();
    let t = t.strip_prefix("```json").or_else(|| t.strip_prefix("```")).unwrap_or(t);
    let t = t.trim().strip_suffix("```").unwrap_or(t).trim();
    serde_json::from_str(t).ok().or_else(|| {
        let (a, b) = (t.find('{')?, t.rfind('}')?);
        (b > a).then(|| serde_json::from_str(&t[a..=b]).ok()).flatten()
    })
}

/// A `lines` answer: one JSON object a line (a fence, a line that isn't an object and a trailing comma passed over), in
/// order; None when no line is one.
pub fn lines(text: &str) -> Option<J> {
    let out: Vec<J> = text
        .lines()
        .filter_map(|l| {
            let t = l.trim();
            let t = t.strip_prefix("```json").or_else(|| t.strip_prefix("```")).unwrap_or(t);
            let t = t.strip_suffix("```").unwrap_or(t);
            let t = t.strip_suffix(',').unwrap_or(t);
            if !t.starts_with('{') {
                return None;
            }
            serde_json::from_str::<J>(t).ok().filter(J::is_object)
        })
        .collect();
    (!out.is_empty()).then_some(J::Array(out))
}

/// One of a function's JSON texts (zoo/gen.py writes only JSON it has read, so a failure here is a broken generator)
fn parsed(text: &str, what: &str) -> J {
    serde_json::from_str(text).unwrap_or_else(|e| panic!("zoo/fns.rs: {what} isn't JSON ({e}): run python3 zoo/gen.py"))
}

/// A function's typed input (zoo/fns.rs writes one per function): its Fn and itself as JSON.
pub trait Input {
    const FN: &'static Fn;
    fn json(&self) -> J;
}

/// One call of the function whose input this is: `fns::call(&client, &fns::story_extract::In { script })`.
pub fn call<I: Input>(client: &OpenRouter, input: &I) -> Result<Called, FnError> {
    I::FN.call(client, &input.json())
}

impl Fn {
    fn fail(&self, kind: Kind, errors: Vec<String>, raw: String, cents: f64) -> FnError {
        FnError { kind, version: self.version, errors, raw, cents }
    }

    /// The request a call sends first; an input off in.schema.json is refused before anything is sent.
    pub fn request(&self, input: &J) -> Result<J, FnError> {
        let errors = schema_errors(input, &parsed(self.in_schema, "in_schema"), "input");
        if !errors.is_empty() {
            return Err(self.fail(Kind::Input, errors, String::new(), 0.0));
        }
        let text = |t: &str| fill(t, input).map_err(|e| self.fail(Kind::Input, vec![e], String::new(), 0.0));
        let mut body = json!({"model": self.model, "messages": [{"role": "system", "content": text(self.system)?}, {"role": "user", "content": text(self.user)?}]});
        if let J::Object(p) = parsed(self.params, "params") {
            for (k, v) in p {
                body[k] = v;
            }
        }
        body["usage"] = json!({"include": true});
        if self.output == Output::Schema {
            body["response_format"] = json!({"type": "json_schema", "json_schema": {"name": self.id.replace(|c: char| !c.is_ascii_alphanumeric(), "_"), "strict": true, "schema": parsed(self.out_schema, "out_schema")}});
            body["provider"] = json!({"require_parameters": true});
        } else if self.output == Output::Json {
            body["response_format"] = json!({"type": "json_object"});
        }
        Ok(body)
    }

    /// One call: the answer held to out.schema.json, with one re-ask on what's wrong.
    pub fn call(&self, client: &OpenRouter, input: &J) -> Result<Called, FnError> {
        let mut body = self.request(input)?;
        let schema = match self.output {
            Output::Lines => json!({"type": "array", "items": parsed(self.out_schema, "out_schema")}),
            _ => parsed(self.out_schema, "out_schema"),
        };
        let (mut cents, mut raw, mut kind, mut errors) = (0.0, String::new(), Kind::Parse, Vec::new());
        for n in 1..=2 {
            let v = client.chat(&body).map_err(|e| self.fail(Kind::Http, vec![e], raw.clone(), cents))?;
            cents += v["usage"]["cost"].as_f64().unwrap_or(0.0) * 100.0;
            raw = v["choices"][0]["message"]["content"].as_str().unwrap_or("").to_string();
            if v["choices"][0]["finish_reason"] == "length" {
                return Err(self.fail(Kind::Finish, vec![format!("cut off at max_tokens {}", body["max_tokens"])], raw, cents));
            }
            let read = if self.output == Output::Lines { lines(&raw) } else { lenient(&raw) };
            (kind, errors) = match read {
                None if self.output == Output::Lines => (Kind::Parse, vec!["no line of the answer is a JSON object".to_string()]),
                None => (Kind::Parse, vec!["the answer isn't one JSON object".to_string()]),
                Some(out) => match schema_errors(&out, &schema, "$") {
                    e if e.is_empty() => return Ok(Called { out, version: self.version, model: body["model"].as_str().unwrap_or(self.model).to_string(), raw, cents, tries: n }),
                    e => (Kind::Schema, e),
                },
            };
            let list = errors.iter().take(20).map(|e| format!("- {e}")).collect::<Vec<_>>().join("\n");
            let ask = fill(self.reask, &json!({"errors": list})).map_err(|e| self.fail(Kind::Input, vec![e], raw.clone(), cents))?;
            let msgs = body["messages"].as_array_mut().expect("request writes messages");
            msgs.push(json!({"role": "assistant", "content": raw}));
            msgs.push(json!({"role": "user", "content": ask}));
        }
        Err(self.fail(kind, errors, raw, cents))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The request snapshots: each function's example rendered here is the one gen.py wrote (and fns.test.ts reads).
    #[test]
    fn requests_match_their_snapshots() {
        let fns = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("fns");
        assert!(!crate::fns::ALL.is_empty());
        for f in crate::fns::ALL {
            let snap = std::fs::read_to_string(fns.join(f.id).join("request.snap.json")).expect(f.id);
            let ours = f.request(&parsed(f.example, "example")).unwrap_or_else(|e| panic!("{e}"));
            assert_eq!(canon(&ours), canon(&parsed(&snap, "the snapshot")), "{}: run python3 zoo/gen.py", f.id);
        }
    }

    #[test]
    fn answers_are_read_leniently_and_held_to_the_schema() {
        assert_eq!(lenient("```json\n{\"a\": 1}\n```"), Some(json!({"a": 1})));
        assert_eq!(lenient("Here: {\"a\": [2]} done"), Some(json!({"a": [2]})));
        assert_eq!(lenient("no json"), None);
        assert_eq!(lines("```json\n{\"t\": 1},\nnot one\n{\"t\": 2}\n```"), Some(json!([{"t": 1}, {"t": 2}])));
        assert_eq!(lines("no json"), None);
        let s = json!({"type": "object", "additionalProperties": false, "required": ["a"], "properties": {"a": {"anyOf": [{"type": "string"}, {"type": "array", "items": {"type": "integer", "maximum": 3}}]}}});
        assert!(schema_errors(&json!({"a": [1, 3]}), &s, "$").is_empty());
        assert_eq!(schema_errors(&json!({"a": [4], "b": 1}), &s, "$"), vec!["$.a[0]: 4 is over 3", "$: b isn't one of its fields"]);
        assert_eq!(schema_errors(&json!({}), &s, "$"), vec!["$: needs a"]);
        assert_eq!(fill("x {{a}} {{b}} {{ c }}", &json!({"a": "t", "b": {"z": 1, "y": [true]}})).unwrap(), "x t {\"y\":[true],\"z\":1} {{ c }}");
        assert!(fill("{{gone}}", &json!({})).is_err());
    }
}
