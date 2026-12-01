// From snapcn (https://github.com/shadcn-labs/snapcn), MIT, (c) 2026 Sri Nath: see ../../../../CREDITS.md. Changed for raea: imports, fonts, an environment stand-in.
import { loadFont as load } from "raea/text";
export const fontFamily = "Geist Mono";
export const loadFont = (..._: unknown[]) => ({ ...load("Geist Mono"), waitUntilDone: () => Promise.resolve() });
