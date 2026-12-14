//! V8 through the `v8` crate (Deno's rusty_v8): the one engine on every platform (docs/decisions/one-js-engine.md).
//! One isolate and one context per engine, used from the thread that made it. Natives are closures the engine owns,
//! reached from V8 through an External; promise jobs run (an explicit microtask checkpoint) after every eval, call and
//! module, so a host sees a call's jobs done when it returns. A run longer than the time limit is terminated by a
//! watchdog thread, per entry into JS.

use std::cell::RefCell;
use std::collections::HashMap;
use std::ffi::c_void;
use std::rc::Rc;
use std::sync::{Arc, Condvar, Mutex, Once};
use std::time::{Duration, Instant};

use crate::jsengine::{Arg, Fetch, JsEngine, Native, Ret};

/// V8 and its ICU data, once per process. Intl uses Deno's full ICU data: the crate's own cut-down data hung Intl's
/// locale lookups (the pre-merge V8 host, 10-13).
fn init() {
    static INIT: Once = Once::new();
    INIT.call_once(|| {
        if let Err(e) = v8::icu::set_common_data_78(deno_core_icudata::ICU_DATA) {
            eprintln!("raea_runtime_native::jsengine: v8: ICU data refused ({e}); Intl falls back to V8's own");
        }
        let platform = v8::new_default_platform(0, false).make_shared();
        v8::V8::initialize_platform(platform);
        v8::V8::initialize();
    });
}

/// The modules an engine has loaded, by URL, and each one's URL by V8's identity hash (for import.meta.url and for
/// resolving an import against its importer). Kept in an isolate slot so V8's callbacks reach it.
#[derive(Default)]
struct Loader {
    fetch: Option<Fetch>,
    modules: HashMap<String, v8::Global<v8::Module>>,
    urls: HashMap<i32, String>,
}

type LoaderSlot = Rc<RefCell<Loader>>;

/// A thread that terminates the isolate's run when the armed deadline passes.
struct Watchdog {
    state: Arc<(Mutex<Guard>, Condvar)>,
    thread: Option<std::thread::JoinHandle<()>>,
    // how long one run may take; Duration::MAX (the start) is no limit, as Instant::checked_add has no deadline past it
    limit: Duration,
}

#[derive(Default)]
struct Guard {
    deadline: Option<Instant>,
    quit: bool,
}

impl Watchdog {
    fn new(isolate: v8::IsolateHandle) -> Watchdog {
        let state = Arc::new((Mutex::new(Guard::default()), Condvar::new()));
        let s = state.clone();
        let thread = std::thread::Builder::new()
            .name("raea-js-watchdog".into())
            .spawn(move || {
                let (lock, wake) = &*s;
                let mut g = lock.lock().unwrap_or_else(|e| e.into_inner());
                while !g.quit {
                    g = match g.deadline {
                        None => wake.wait(g).unwrap_or_else(|e| e.into_inner()),
                        Some(at) if Instant::now() >= at => {
                            isolate.terminate_execution();
                            g.deadline = None;
                            g
                        }
                        Some(at) => wake.wait_timeout(g, at - Instant::now()).unwrap_or_else(|e| e.into_inner()).0,
                    };
                }
            });
        // without its thread a time limit can't stop a run: said once, and the engine runs on unlimited
        let thread = match thread {
            Ok(t) => Some(t),
            Err(e) => {
                eprintln!("raea: no JavaScript watchdog thread ({e}), so time limits are off");
                None
            }
        };
        Watchdog { state, thread, limit: Duration::MAX }
    }

    /// a run starting now: terminated when it outlasts the limit
    fn start(&self) {
        self.arm(Instant::now().checked_add(self.limit));
    }

    fn arm(&self, deadline: Option<Instant>) {
        let (lock, wake) = &*self.state;
        lock.lock().unwrap_or_else(|e| e.into_inner()).deadline = deadline;
        wake.notify_one();
    }
}

impl Drop for V8 {
    // OwnedIsolate's own drop exits it, and requires it to be the current one
    fn drop(&mut self) {
        unsafe { self.isolate.enter() };
    }
}

impl Drop for Watchdog {
    fn drop(&mut self) {
        let (lock, wake) = &*self.state;
        lock.lock().unwrap_or_else(|e| e.into_inner()).quit = true;
        wake.notify_one();
        if let Some(t) = self.thread.take() {
            if t.join().is_err() {
                eprintln!("raea: the JavaScript watchdog thread panicked");
            }
        }
    }
}

pub struct V8 {
    // dropped in this order: the context's handle and the loader's modules before the isolate they belong to
    context: v8::Global<v8::Context>,
    loader: LoaderSlot,
    watchdog: Watchdog,
    isolate: v8::OwnedIsolate,
    natives: Vec<Box<Native>>,
}

impl V8 {
    pub fn new() -> Result<V8, String> {
        init();
        let mut isolate = v8::Isolate::new(Default::default());
        isolate.set_microtasks_policy(v8::MicrotasksPolicy::Explicit);
        isolate.set_host_initialize_import_meta_object_callback(import_meta);
        isolate.set_host_import_module_dynamically_callback(dynamic_import);
        let loader: LoaderSlot = Rc::default();
        isolate.set_slot(loader.clone());
        let context = {
            v8::scope!(let scope, &mut isolate);
            let context = v8::Context::new(scope, Default::default());
            v8::Global::new(scope, context)
        };
        let watchdog = Watchdog::new(isolate.thread_safe_handle());
        // rusty_v8 enters an isolate when it's made, and V8 takes the last one entered as the thread's current one. A
        // page with frames makes an engine per frame on one thread, so each engine enters its own isolate for each
        // call and exits after (`run`), and enters it once more to be dropped (Drop).
        unsafe { isolate.exit() };
        Ok(V8 { context, loader, watchdog, isolate, natives: Vec::new() })
    }

    /// `f` run in the context under a TryCatch, the watchdog armed; then the promise jobs it queued. Err is what it
    /// threw (its stack when it has one).
    fn run<T>(&mut self, f: impl FnOnce(&mut v8::PinScope<'_, '_>) -> Option<T>) -> Result<T, String> {
        self.entered(|v8| v8.run_entered(f))
    }

    /// `f` with this engine's isolate the thread's current one (V8's enter/exit nest, so an engine called from inside
    /// another's run, as a frame's parent is, restores the other's on the way out).
    fn entered<T>(&mut self, f: impl FnOnce(&mut Self) -> T) -> T {
        unsafe { self.isolate.enter() };
        let out = f(self);
        unsafe { self.isolate.exit() };
        out
    }

    fn run_entered<T>(&mut self, f: impl FnOnce(&mut v8::PinScope<'_, '_>) -> Option<T>) -> Result<T, String> {
        self.watchdog.start();
        let out = {
            let context = &self.context;
            v8::scope_with_context!(let scope, &mut self.isolate, context);
            v8::tc_scope!(let tc, scope);
            match f(tc) {
                Some(v) if !tc.has_caught() => Ok(v),
                // what it threw, as text: an Error's stack (its message first), any other value as String(v); a run the
                // watchdog stopped as "JavaScript execution terminated", which `stopped` recognizes
                _ if tc.has_terminated() => Err("JavaScript execution terminated".into()),
                _ => Err(match (tc.stack_trace().filter(|s| s.is_string()), tc.exception()) {
                    (Some(stack), _) => stack.to_rust_string_lossy(tc),
                    (None, Some(e)) => e.to_rust_string_lossy(tc),
                    (None, None) => "the script failed".into(),
                }),
            }
        };
        self.watchdog.arm(None);
        self.isolate.cancel_terminate_execution();
        self.jobs();
        out
    }

    /// The promise jobs queued, run until none is left.
    fn jobs(&mut self) {
        let context = &self.context;
        v8::scope_with_context!(let scope, &mut self.isolate, context);
        scope.perform_microtask_checkpoint();
    }

    fn set_global(scope: &mut v8::PinScope<'_, '_>, name: &str, value: v8::Local<'_, v8::Value>) -> Option<()> {
        let global = scope.get_current_context().global(scope);
        let key = v8::String::new(scope, name)?;
        global.set(scope, key.into(), value).map(|_| ())
    }
}

/// A native's trampoline: its arguments as String(v), its Ret as a JS value, its Err thrown as an Error.
fn trampoline(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Ok(data) = v8::Local::<v8::External>::try_from(args.data()) else { return };
    // SAFETY: the External was made by `native` from a Box the engine owns for as long as its isolate lives
    let f = unsafe { &*(data.value() as *const Native) };
    let mut a = Vec::with_capacity(args.length().max(0) as usize);
    for i in 0..args.length() {
        // String(v) throws for a Symbol: the exception is pending, so the native isn't run
        let Some(s) = args.get(i).to_string(scope) else { return };
        a.push(s.to_rust_string_lossy(scope));
    }
    match f(&a) {
        Ok(Ret::Undefined) => {}
        Ok(Ret::Num(n)) => rv.set_double(n),
        Ok(Ret::Str(s)) => {
            if let Some(s) = v8::String::new(scope, &s) {
                rv.set(s.into());
            }
        }
        Err(e) => {
            let Some(m) = v8::String::new(scope, &e) else { return };
            let ex = v8::Exception::error(scope, m);
            scope.throw_exception(ex);
        }
    }
}

/// `src` compiled as the ES module `url`, and recorded in the loader.
fn compile_module<'s>(scope: &mut v8::PinScope<'s, '_>, src: &str, url: &str) -> Option<v8::Local<'s, v8::Module>> {
    let code = v8::String::new(scope, src)?;
    let name = v8::String::new(scope, url)?;
    let origin = v8::ScriptOrigin::new(scope, name.into(), 0, 0, false, 0, None, false, false, true, None);
    let mut source = v8::script_compiler::Source::new(code, Some(&origin));
    let module = v8::script_compiler::compile_module(scope, &mut source)?;
    if let Some(loader) = scope.get_slot::<LoaderSlot>().cloned() {
        let mut l = loader.borrow_mut();
        l.urls.insert(module.get_identity_hash().get(), url.to_string());
        l.modules.insert(url.to_string(), v8::Global::new(scope, module));
    }
    Some(module)
}

/// Imports name their modules by URL already (the host rewrote them); one relative to its importer is joined to its
/// folder.
fn joined(base: &str, name: &str) -> String {
    if !name.starts_with('.') {
        return name.to_string();
    }
    let dir = base.rsplit_once('/').map_or("", |(d, _)| d);
    format!("{dir}/{}", name.trim_start_matches("./"))
}

fn throw(scope: &mut v8::PinScope, message: &str) {
    if let Some(m) = v8::String::new(scope, message) {
        let ex = v8::Exception::error(scope, m);
        scope.throw_exception(ex);
    }
}

fn resolve<'a>(
    context: v8::Local<'a, v8::Context>,
    specifier: v8::Local<'a, v8::String>,
    _attributes: v8::Local<'a, v8::FixedArray>,
    referrer: v8::Local<'a, v8::Module>,
) -> Option<v8::Local<'a, v8::Module>> {
    // SAFETY: called by V8 during instantiation, on the isolate's own thread
    v8::callback_scope!(unsafe let scope, context);
    let loader = scope.get_slot::<LoaderSlot>()?.clone();
    let name = specifier.to_rust_string_lossy(scope);
    let base = loader.borrow().urls.get(&referrer.get_identity_hash().get()).cloned().unwrap_or_default();
    let url = joined(&base, &name);
    if let Some(m) = loader.borrow().modules.get(&url) {
        return Some(v8::Local::new(scope, m));
    }
    let src = match loader.borrow().fetch.as_ref().map(|f| f(&url)) {
        Some(Ok(src)) => src,
        Some(Err(e)) => {
            throw(scope, &e);
            return None;
        }
        None => {
            throw(scope, &format!("{url}: no module loader"));
            return None;
        }
    };
    compile_module(scope, &src, &url)
}

/// `import(specifier)` from a script or module named `resource`: the module loaded through the same loader (resolved
/// against its importer, fetched, compiled, instantiated), evaluated, and the promise resolved with its namespace once
/// its evaluation settles (top-level await included); a module that won't load rejects it with what it threw.
fn dynamic_import<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    _options: v8::Local<'s, v8::Data>,
    resource: v8::Local<'s, v8::Value>,
    specifier: v8::Local<'s, v8::String>,
    _attributes: v8::Local<'s, v8::FixedArray>,
) -> Option<v8::Local<'s, v8::Promise>> {
    let resolver = v8::PromiseResolver::new(scope)?;
    let promise = resolver.get_promise(scope);
    let url = joined(&resource.to_rust_string_lossy(scope), &specifier.to_rust_string_lossy(scope));
    v8::tc_scope!(let tc, scope);
    let settled = load_and_evaluate(tc, &url);
    match settled {
        Some(done) => {
            resolver.resolve(tc, done.into());
        }
        None => {
            let reason = match tc.exception() {
                Some(e) => e,
                None => v8::String::new(tc, &format!("{url}: import failed"))?.into(),
            };
            tc.reset();
            resolver.reject(tc, reason);
        }
    }
    Some(promise)
}

/// The module at `url` (loaded now unless it already is) evaluated: a promise of its namespace, settling when its
/// evaluation does. None with an exception pending when it won't load.
fn load_and_evaluate<'s>(scope: &mut v8::PinScope<'s, '_>, url: &str) -> Option<v8::Local<'s, v8::Promise>> {
    let loader = scope.get_slot::<LoaderSlot>()?.clone();
    let known = loader.borrow().modules.get(url).map(|m| v8::Local::new(scope, m));
    let module = match known {
        Some(m) => m,
        None => {
            let src = match loader.borrow().fetch.as_ref().map(|f| f(url)) {
                Some(Ok(src)) => src,
                Some(Err(e)) => {
                    throw(scope, &e);
                    return None;
                }
                None => {
                    throw(scope, &format!("{url}: no module loader"));
                    return None;
                }
            };
            compile_module(scope, &src, url)?
        }
    };
    if module.get_status() == v8::ModuleStatus::Uninstantiated {
        module.instantiate_module(scope, resolve)?;
    }
    let evaluated = module.evaluate(scope)?;
    let ns = module.get_module_namespace();
    // the namespace once the evaluation's promise settles: (p, ns) => Promise.resolve(p).then(() => ns)
    let code = v8::String::new(scope, "(p, ns) => Promise.resolve(p).then(() => ns)")?;
    let then = v8::Script::compile(scope, code, None)?.run(scope)?;
    let then = v8::Local::<v8::Function>::try_from(then).ok()?;
    let undefined = v8::undefined(scope).into();
    let out = then.call(scope, undefined, &[evaluated, ns])?;
    v8::Local::<v8::Promise>::try_from(out).ok()
}

/// import.meta.url, the module's own URL (Node's createRequire(import.meta.url) needs it).
unsafe extern "C" fn import_meta(context: v8::Local<v8::Context>, module: v8::Local<v8::Module>, meta: v8::Local<v8::Object>) {
    // SAFETY: called by V8 on the isolate's own thread, with its context
    v8::callback_scope!(unsafe let scope, context);
    let Some(loader) = scope.get_slot::<LoaderSlot>().cloned() else { return };
    let Some(url) = loader.borrow().urls.get(&module.get_identity_hash().get()).cloned() else { return };
    if let (Some(k), Some(v)) = (v8::String::new(scope, "url"), v8::String::new(scope, &url)) {
        meta.create_data_property(scope, k.into(), v.into());
    }
}

impl JsEngine for V8 {
    fn name(&self) -> &'static str {
        "v8"
    }

    fn native(&mut self, name: &str, f: Native) -> Result<(), String> {
        let boxed = Box::new(f);
        let ptr = &*boxed as *const Native as *mut c_void;
        self.natives.push(boxed);
        self.run(|scope| {
            let data = v8::External::new(scope, ptr);
            let func = v8::Function::builder(trampoline).data(data.into()).build(scope)?;
            let key = v8::String::new(scope, name)?;
            func.set_name(key);
            V8::set_global(scope, name, func.into())
        })
    }

    fn eval(&mut self, src: &str, file: &str) -> Result<(), String> {
        self.run(|scope| {
            let code = v8::String::new(scope, src)?;
            let name = v8::String::new(scope, file)?;
            let origin = v8::ScriptOrigin::new(scope, name.into(), 0, 0, false, 0, None, false, false, false, None);
            let script = v8::Script::compile(scope, code, Some(&origin))?;
            script.run(scope).map(|_| ())
        })
        .map_err(|e| format!("{file}: {e}"))
    }

    fn call(&mut self, func: &str, args: &[Arg]) -> Option<Result<f64, String>> {
        let mut missing = false;
        let r = self.run(|scope| {
            let global = scope.get_current_context().global(scope);
            let key = v8::String::new(scope, func)?;
            let value = global.get(scope, key.into())?;
            let Ok(f) = v8::Local::<v8::Function>::try_from(value) else {
                missing = true;
                return Some(f64::NAN);
            };
            let mut argv: Vec<v8::Local<v8::Value>> = Vec::with_capacity(args.len());
            for a in args {
                argv.push(match a {
                    Arg::Num(n) => v8::Number::new(scope, *n).into(),
                    Arg::Str(s) => v8::String::new(scope, s)?.into(),
                    Arg::Null => v8::null(scope).into(),
                });
            }
            let this = v8::undefined(scope).into();
            let v = f.call(scope, this, &argv)?;
            Some(if v.is_number() { v.number_value(scope).unwrap_or(f64::NAN) } else { f64::NAN })
        });
        if missing { None } else { Some(r) }
    }

    fn module(&mut self, url: &str, src: &str, fetch: Fetch, global: &str) -> Result<(), String> {
        self.loader.borrow_mut().fetch = Some(fetch);
        // a module that won't compile or load fails here, one that throws while it runs rejects its promise: both end
        // as a rejected promise kept as `global`, so the host watches one thing
        let loaded = self.run(|scope| {
            let m = compile_module(scope, src, url)?;
            m.instantiate_module(scope, resolve)?;
            let p = m.evaluate(scope)?;
            V8::set_global(scope, global, p)
        });
        match loaded {
            Ok(()) => Ok(()),
            Err(e) => self.run(|scope| {
                let r = v8::PromiseResolver::new(scope)?;
                let m = v8::String::new(scope, &format!("{url}: {e}"))?;
                let ex = v8::Exception::error(scope, m);
                r.reject(scope, ex)?;
                let p = r.get_promise(scope);
                V8::set_global(scope, global, p.into())
            }),
        }
    }

    fn time_limit(&mut self, limit: Duration) {
        self.watchdog.limit = limit;
    }

    fn collect(&mut self) {
        self.entered(|v8| v8.isolate.low_memory_notification());
    }

    fn heap(&mut self) -> String {
        let s = self.entered(|v8| v8.isolate.get_heap_statistics());
        format!(
            r#"{{"totalHeapSize":{},"usedHeapSize":{},"heapSizeLimit":{},"totalPhysicalSize":{},"mallocedMemory":{},"externalMemory":{},"nativeContexts":{}}}"#,
            s.total_heap_size(),
            s.used_heap_size(),
            s.heap_size_limit(),
            s.total_physical_size(),
            s.malloced_memory(),
            s.external_memory(),
            s.number_of_native_contexts()
        )
    }
}
