//! raea's JS engine, V8 (the `v8` crate, src/v8host.rs), behind one trait (docs/decisions/one-js-engine.md). Every
//! raea host that runs JS (js-exec and the Node shim in raea-native, a page's roots in raea-runtime-js, React's thread
//! in raea-runtime-react, a Rune app in raea-rune-js) runs it through this: the host evaluates scripts, calls globals
//! by name with strings and numbers, and installs its natives as Rust functions. `start()` gives a host its engine.

use std::cell::RefCell;
use std::rc::Rc;

mod upkeep;
mod v8host;
pub use upkeep::{Upkeep, inspect};

/// An argument to a global function.
pub enum Arg<'a> {
    Num(f64),
    Str(&'a str),
    Null,
}

/// What a native hands back to JS.
pub enum Ret {
    Undefined,
    Num(f64),
    Str(String),
}

/// A native's body: its arguments as passed (each as JS's String(v)) to its value, or Err to throw an Error with that
/// message.
pub type Native = Box<dyn Fn(&[String]) -> Result<Ret, String>>;

thread_local! {
    static T0: std::time::Instant = std::time::Instant::now();
    static HELD: std::cell::Cell<Option<f64>> = const { std::cell::Cell::new(None) };
}

/// ms since this thread first asked: the clock a host's JS timers run on (or the time `at_clock` holds it at).
pub fn now_ms() -> f64 {
    HELD.with(|h| h.get()).unwrap_or_else(|| T0.with(|t| t.elapsed().as_secs_f64() * 1e3))
}

/// `f` run with this thread's JS clock held at `ms`: a root stepped on a composition's frames (an app screen, frame
/// over fps) sees the same timers and performance.now in a render and its play, so the render repeats.
pub fn at_clock<T>(ms: f64, f: impl FnOnce() -> T) -> T {
    let was = HELD.with(|h| h.replace(Some(ms)));
    let out = f();
    HELD.with(|h| h.set(was));
    out
}

/// A native answering `now_ms()`, a host's `now` for its JS.
pub fn clock() -> Native {
    Box::new(|_| Ok(Ret::Num(now_ms())))
}

/// A native's argument `i`, "" when it wasn't passed.
pub fn arg(args: &[String], i: usize) -> &str {
    args.get(i).map_or("", String::as_str)
}

/// An ES module's source by its URL (the host has already rewritten each import to the URL it loads from), or why it
/// can't be loaded (the import then fails with that).
pub type Fetch = Box<dyn Fn(&str) -> Result<String, String>>;

/// A JS engine with one global scope, used from the thread that made it. Calls into it run its promise jobs
/// (microtasks) before they return.
pub trait JsEngine {
    /// The engine's name, for logs and benchmarks ("v8").
    fn name(&self) -> &'static str;
    /// `name` on the global object, a function backed by `f`.
    fn native(&mut self, name: &str, f: Native) -> Result<(), String>;
    /// `src` run as a classic script (`file` names it in stack traces); Err is what it threw.
    fn eval(&mut self, src: &str, file: &str) -> Result<(), String>;
    /// The global function `func` called with `args`: its value as a number (NaN when it isn't one), what it threw, or
    /// None when there's no such function.
    fn call(&mut self, func: &str, args: &[Arg]) -> Option<Result<f64, String>>;
    /// `src` run as the ES module `url`, its imports from `fetch`; what its evaluation settles to (a promise: top-level
    /// await) is kept as the global `global`, for `watch`; a module that fails to load or throws rejects it.
    fn module(&mut self, url: &str, src: &str, fetch: Fetch, global: &str) -> Result<(), String>;
    /// A script running longer than `limit` is stopped: what it was running fails with an uncatchable error, which
    /// `stopped` recognizes.
    fn time_limit(&mut self, limit: std::time::Duration);
    /// A garbage collection now (between frames, or when a run is done with its garbage).
    fn collect(&mut self);
    /// What its heap holds now, as one JSON object, for the heap log (Upkeep): V8's heap statistics.
    fn heap(&mut self) -> String;
}

/// Whether `error` is a run stopped by its time limit (the watchdog's terminate_execution).
pub fn stopped(error: &str) -> bool {
    error.contains("JavaScript execution terminated")
}

/// What a watched promise settled to: None while pending, Ok when fulfilled, Err(its reason and stack) when rejected.
pub type Watch = Rc<RefCell<Option<Result<(), String>>>>;

/// The promise kept as the global `global` (JsEngine::module's), watched from Rust.
pub fn watch(js: &mut dyn JsEngine, global: &str) -> Result<Watch, String> {
    let cell = Rc::new(RefCell::new(None));
    let c = cell.clone();
    let native = format!("{global}_settle");
    js.native(
        &native,
        Box::new(move |a| {
            *c.borrow_mut() = Some(if a.first().is_some_and(|s| s == "1") { Ok(()) } else { Err(a.get(1).cloned().unwrap_or_default()) });
            Ok(Ret::Undefined)
        }),
    )?;
    js.eval(&format!("Promise.resolve(globalThis.{global}).then(() => {native}(1), (e) => {native}(2, e && e.stack ? String(e) + '\\n' + e.stack : String(e)));"), "watch")?;
    Ok(cell)
}

/// A fresh engine with no natives yet.
pub fn start() -> Result<Box<dyn JsEngine>, String> {
    Ok(Box::new(v8host::V8::new()?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::rc::Rc;

    /// Natives in and out, a call's number, what a script throws.
    #[test]
    fn natives() {
        let mut js = start().unwrap();
        let seen = Rc::new(RefCell::new(Vec::new()));
        let s = seen.clone();
        js.native("note", Box::new(move |a| {
            s.borrow_mut().push(a.join("|"));
            Ok(Ret::Undefined)
        }))
        .unwrap();
        js.native("twice", Box::new(|a| Ok(Ret::Num(a[0].parse::<f64>().map_err(|e| e.to_string())? * 2.0)))).unwrap();
        js.native("shout", Box::new(|a| Ok(Ret::Str(a[0].to_uppercase())))).unwrap();
        js.native("fail", Box::new(|_| Err("no".into()))).unwrap();
        js.eval("note('a', 1, twice(4), shout('x')); function add(a, b) { return a + Number(b); }", "t.js").unwrap();
        // a promise job runs before the eval that queued it returns
        js.eval("Promise.resolve().then(() => note('job'))", "t.js").unwrap();
        assert_eq!(seen.borrow().as_slice(), ["a|1|8|X", "job"]);
        assert_eq!(js.call("add", &[Arg::Num(2.0), Arg::Str("3")]).unwrap().unwrap(), 5.0);
        assert!(js.call("missing", &[]).is_none());
        let thrown = js.eval("try { fail() } catch (e) { note(String(e.message)) } throw new Error('out')", "t.js");
        assert!(thrown.unwrap_err().contains("out"), "{}", js.name());
        assert_eq!(seen.borrow().last().unwrap(), "no");
    }

    /// ES modules through the host's fetch, their completion watched, and a run stopped by its time limit.
    #[test]
    fn modules() {
        let mut js = start().unwrap();
        let seen = Rc::new(RefCell::new(Vec::new()));
        let s = seen.clone();
        js.native("note", Box::new(move |a| {
            s.borrow_mut().push(a.join("|"));
            Ok(Ret::Undefined)
        }))
        .unwrap();
        let fetch: Fetch = Box::new(|url| match url {
            "file:///m/b.mjs" => Ok("export const b = 2; export default await Promise.resolve(3);".into()),
            other => Err(format!("{other}: no such module")),
        });
        js.module("file:///m/a.mjs", "import c, { b } from 'file:///m/b.mjs'; note('a', b, c);", fetch, "__entry").unwrap();
        let w = watch(&mut *js, "__entry").unwrap();
        js.eval("0", "turn").unwrap();
        assert_eq!(w.borrow().clone(), Some(Ok(())), "{}", js.name());
        js.module("file:///m/meta.mjs", "note(import.meta.url);", Box::new(|u| Err(u.to_string())), "__meta").unwrap();
        // import() from a module, resolved against it, settling with the namespace (raea goal's runner, MK32)
        let fetch: Fetch = Box::new(|url| match url {
            "file:///m/d.mjs" => Ok("export default await Promise.resolve(7);".into()),
            other => Err(format!("{other}: no such module")),
        });
        js.module("file:///m/dyn.mjs", "const d = await import('./d.mjs'); note('dyn', d.default);", fetch, "__dyn").unwrap();
        let w = watch(&mut *js, "__dyn").unwrap();
        js.eval("0", "turn").unwrap();
        assert_eq!(w.borrow().clone(), Some(Ok(())), "{}", js.name());
        assert_eq!(seen.borrow().as_slice(), ["a|2|3", "file:///m/meta.mjs", "dyn|7"]);

        let fetch: Fetch = Box::new(|url| Err(format!("{url}: refused")));
        js.module("file:///m/c.mjs", "import 'file:///m/gone.mjs';", fetch, "__bad").unwrap();
        let w = watch(&mut *js, "__bad").unwrap();
        for _ in 0..8 {
            js.eval("0", "turn").unwrap();
        }
        assert!(w.borrow().clone().is_some_and(|r| r.is_err()), "{}: {:?}", js.name(), w.borrow().clone());

        js.time_limit(std::time::Duration::from_millis(100));
        let e = js.eval("for (;;) {}", "spin").unwrap_err();
        assert!(stopped(&e), "{}: {e}", js.name());
    }

    /// What a composition formats (#169: these threw on Windows and Linux when the engine there had no Intl): numbers,
    /// money, percents and compact counts, dates in a zone, plural rules, relative times, lists, and words sorted. Each
    /// case is [expression, its answer].
    const INTL: [(&str, &str); 14] = [
        ("(1234567.891).toLocaleString('en-US')", "1,234,567.891"),
        ("(1234567.891).toLocaleString('de-DE')", "1.234.567,891"),
        ("new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(12.5)", "$12.50"),
        ("new Intl.NumberFormat('en-US', { style: 'currency', currency: 'EUR' }).format(5000)", "\u{20ac}5,000.00"),
        ("new Intl.NumberFormat('en', { notation: 'compact' }).format(1234567)", "1.2M"),
        ("(0.256).toLocaleString('en-US', { style: 'percent' })", "26%"),
        ("new Intl.NumberFormat('zh-TW').format(1234.5)", "1,234.5"),
        ("new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 19)))", "19 November 2026"),
        ("new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 19)))", "jeudi 19 novembre"),
        ("new Date(Date.UTC(2026, 10, 19, 15, 4)).toLocaleDateString('en-US', { timeZone: 'UTC' })", "11/19/2026"),
        ("[new Intl.PluralRules('en-US').select(2), new Intl.PluralRules('ru').select(3)].join(' ')", "other few"),
        ("new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-1, 'day')", "yesterday"),
        ("new Intl.ListFormat('en', { type: 'conjunction' }).format(['a', 'b', 'c'])", "a, b, and c"),
        ("['b', 'a', 'B', '\\u00e1'].sort((x, y) => x.localeCompare(y)).join(',')", "a,\u{e1},b,B"),
    ];

    /// Each INTL case's answer, or what it threw.
    #[test]
    fn intl() {
        let mut js = start().unwrap();
        let seen = Rc::new(RefCell::new(Vec::new()));
        let s = seen.clone();
        js.native("note", Box::new(move |a| {
            s.borrow_mut().push(a.join("|"));
            Ok(Ret::Undefined)
        }))
        .unwrap();
        for (expr, _) in INTL {
            js.eval(&format!("try {{ note({expr}) }} catch (e) {{ note('threw ' + e) }}"), "intl.js").unwrap();
        }
        assert_eq!(seen.take(), INTL.map(|(_, want)| want.to_string()));
    }
}
