// From remocn (https://github.com/Remocn/remocn), MIT, (c) 2026 Remocn: see ../../CREDITS.md. Changed for raea: imports and fonts.
import { loadFont as load } from "raea/text";
export const fontFamily = "Schibsted Grotesk";
export const loadFont = (..._: unknown[]) => ({ ...load("Schibsted Grotesk"), waitUntilDone: () => Promise.resolve() });
