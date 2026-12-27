# react

`raea-runtime-react` and its CLI, `raea`: the engine that runs [`raea`](../raea) compositions. React runs on
V8 inside Bevy; each frame's tree is read back and lowered to [`raea-runtime-render`](../../engine/runtime/render) rows, which Bevy draws.

    raea render EDIT.tsx -o OUT.mp4 | OUT.png | DIR   [--frame N | --at A,B]
    raea play EDIT.tsx           play live in a window (games take keyboard and pointer input)
    raea run SCRIPT.ts           run a script's default export inside the engine
    raea test FILE...            run bun:test-style files inside the engine
    raea types -o FILE.ts        write the native calls' TypeScript types

- `src/`: the engine (`motion.rs` and its modules; page, sound, live and export are engine/runtime/ crates); the `raea` binary is apps/cli (crate raea).
- `js/`: the JavaScript side of the bridge (bundles are made by raea-bundle's library: Rolldown, in process).
- `docs/game-export.md`: [exporting a game](docs/game-export.md) as a program that plays on its own.
- `bench/`: example games (`games/`), a render-vs-play corpus (`corpus/`), and timeline checks.

Build with `cargo build --release -p raea` from the repository root. Depends on [`engine/runtime/blitz/src/js/`](../../engine/runtime/blitz/src/js),
[`engine/runtime/render/`](../../engine/runtime/render), [`engine/io/media/`](../../engine/io/media), [`engine/runtime/native/`](../../engine/runtime/native), [`engine/runtime/native/src/modules/`](../../engine/runtime/native/src/modules).

Status: in use; the main way to render with raea.
