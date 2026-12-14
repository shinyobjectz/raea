# One JS engine: V8

Decided by Shane on 2026-12-10. Built on branch `engine-v8` (E1) and `engine-one` (E2) of the plan's engine lane.

## The decision

raea runs JavaScript on V8 and nothing else, through the `v8` crate (Deno's rusty_v8), on every platform. The one
seam stays: `raea_runtime_native::jsengine`'s `JsEngine` trait, which every host (appscreen, js, native, react) uses.
Its backend is `src/v8host.rs`.

## Why

- **The cloud rendered on an interpreter.** raea's JS layer was JavaScriptCore on Apple and QuickJS everywhere else.
  The render farm runs Linux, so every cloud render ran React on QuickJS, which has no JIT.
- **React re-enters for animation.** Until the engine lane's later phases move animation into Rust (curves, signals,
  one command buffer per frame), a frame can mean a React render. On an interpreter that is the slowest part of a
  frame.
- **iOS is no longer a focus.** The two engines were chosen in October 2026 to reach iOS, where an app may not JIT:
  JavaScriptCore is the system's engine there, and QuickJS was its stand-in elsewhere. raea had V8 before the 10-14
  merge and gave it up only for that. With iOS out of scope, the reason for two engines is gone.
- **Two engines meant two behaviours.** Each needed its own module loader, time limit, heap report and Intl
  (QuickJS had none, so raea shipped a FormatJS pack for it). V8 brings ICU, so Intl answers come from one place.

## What was removed

- JavaScriptCore's backend (`engine/runtime/native/src/jsengine/jsc.rs`, `src/jsc/`) and its `objc2` module loader.
- QuickJS's backend (`src/quickjs.rs`), the `rquickjs` crate, and the FormatJS Intl pack (`js/intl.pack`,
  `js/intl/`) that only QuickJS needed, with the `miniz_oxide` and `iana-time-zone` dependencies the pack's loader
  used. (Other crates still pull `objc2`, `miniz_oxide` and `iana-time-zone`; jsengine no longer does.)
- The `portable` feature in jsengine, js, native, blitz/host, rune and rune/js, and every user of it.
- `BEVY_TSX_ENGINE`, which picked an engine at run time, and the `Engine` enum with it: a host calls
  `raea_runtime_native::jsengine::start()`. ui-parity's `--engine` option went too.
- `RAEA_JSC_RELEASE_S`, `RAEA_JSC_EDEN` and the trait's `release_memory`, `collect_young` and `idle`, which gave
  JavaScriptCore's free pages back, ran its young collections and its GC timers between frames. V8's nearest call,
  its memory-pressure notification, is a full collection, not a page release, so calling it every few seconds would
  be a different (and costlier) thing under the old name; the steps went instead. The heap log (`RAEA_INSPECT`,
  `RAEA_JS_HEAP_S`) stays, on V8's heap statistics.
- The iOS target: `tools/bench/rerender/ios`, the `target_os = "ios"` branches in `engine/io/host/src/os`, `engine/io/trace`
  and `engine/runtime/view`, the "ios" answer of raea-runtime-native's `host.platform`, and the iPhone in the CLI's help.
- GodotJS's build scripts (`integrations/godot/tools/build`) now build GodotJS's V8 backend (no engine flag) in place of its
  JavaScriptCore and QuickJS-ng builds, and `raea setup godot` falls back to GodotJS's V8 editors. No V8 editor has
  been built here yet, and raea's own v0.1.1 editors predate the switch (docs/system/broken.tsv B037).

`tools/retired.sh` fails the gate when any of the removed names comes back in code or docs. Apart from the
files that check skips for every name (the changelogs, docs/system/broken.tsv), this file is the one place allowed to
name them.

## What would bring iOS back

iOS returns as a new base (a thin entry point in the plan's moon layout), not as a second engine inside the shared
crates. It needs:

1. a JS engine an iOS app may ship: V8 built jitless (V8's `--jitless` mode, interpreter only), or the system's
   JavaScriptCore behind the same `JsEngine` trait, in that base's own crate;
2. a measured case that the base is worth it: an iOS user or customer, and render times on a phone;
3. the iOS answers in `engine/io/host/src/os` (no dialogs, headless always) restored in that base, not as `cfg` branches in the
   shared crate;
4. a bench on a device, as `tools/bench/rerender/ios` was, run in CI or on a schedule.

The removed code is in git history at commit 48cf1b72 (the `engine-v8` branch's head, before E2).
