// The window's host calls (raea-page-host: the clipboard, links, notifications, the window, the live stage) where the
// app's modules look for them (src/lib/native.ts, chrome.ts, scheme.ts, detail/views/Play.tsx). v2's window page set this;
// retiring it left every native call in v3 doing nothing (11-24).
import { call } from "@raea/ui/wire"
;(globalThis as { __raea_engine?: unknown }).__raea_engine ??= { call }
