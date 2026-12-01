// From remocn (https://github.com/Remocn/remocn), MIT, (c) 2026 Remocn: see ../../CREDITS.md. Changed for raea: imports and fonts.
import { loadFont as load } from "raea/text";
export const fontFamily = "Plus Jakarta Sans";
export const loadFont = (..._: unknown[]) => ({ ...load("Plus Jakarta Sans"), waitUntilDone: () => Promise.resolve() });
