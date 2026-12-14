# native

`raea-runtime-native`: raea's native calls on its JS engine, V8. TypeScript reaches Rust through one function,
`__raea_call(name, json)`; the names it can call live in the registry ([`engine/core/wire/src/calls/`](../../core/wire/src/calls)), each with the
TypeScript types of its arguments and answer, registered by whichever crate implements it. `raea types` writes the
types `raea` imports, so a call that doesn't exist or takes the wrong arguments fails to type-check.

It holds the host side of the engine (`src/host.rs`, over [`engine/runtime/native/src/jsengine/`](../jsengine)), the web shims bundles expect (`src/web/`: TextEncoder, URL,
AbortController, crypto, Blob, ...), and seeds the registry with the shell's native tools
([`engine/io/host/src/shell/`](../../io/host/src/shell): the filesystem, HTTP under a policy, SQLite, tar, HTML to Markdown).

[`engine/runtime/blitz/src/js/`](../blitz/src/js) and [`sdk/react/`](../../../sdk/react) depend on it.
