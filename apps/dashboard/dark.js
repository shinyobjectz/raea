// raea cloud's dashboard in the dark, on the web and in raea.app (Shane 11-23: "add light/dark system mode"; 11-24: the
// web too). One copy: raea.app's v3/dark.ts re-exports this file. Its stylesheets are
// written for a light page, partly in variables and partly in literal colours. darken() adds, straight after each rule
// with a literal colour, the same rule with its colours turned for a dark page, in @media (prefers-color-scheme: dark):
// the window's scheme, the system's or the one picked in Settings (raea-page-host scheme.rs). Straight after, so what
// the cascade decides stays decided the same way. Used at build (build.ts here, raea.app's build.mjs) on the page's
// stylesheets and at runtime on the <style>s the dashboard's modules add (scheme.js here, raea.app's has.ts). A colour's role says how it turns: ink inverts, a surface goes to
// the dark surface at its step, a shadow deepens, a tint keeps its hue, and what was dark already stays. A rule whose
// body says /* dark already */ is left alone: its colours were picked for a dark ground in both schemes (review.css .rv).
const DARK = "@media (prefers-color-scheme: dark)";
/** the palette's own variables, by hand: the dashboard's :root */
const VARS = {
    "--page": "#141416", "--card": "#1f1f22", "--col": "#1a1a1d", "--rail": "#101012", "--ink": "#f2f1ee", "--ink-2": "#c4c3c0", "--ink-3": "#98979c", "--ink-4": "#8a898e",
    "--line": "#323236", "--line-2": "#45454a", "--accent-ink": "#ff9a72", "--accent-soft": "#3a2219", "--brand": "#f2f1ee", "--brand-fill": "#f2f1ee", "--on-brand": "#141416", "--brand-ink": "#f2f1ee",
    "--ok": "#5fc994", "--ok-soft": "#16301f", "--bad": "#ff8a7a", "--bad-soft": "#3b1c19", "--warn": "#f0b44c",
    "--shadow": "0 1px 2px rgba(0,0,0,.3), 0 8px 20px -12px rgba(0,0,0,.6)", "--shadow-pop": "0 0 0 1px rgba(255,255,255,.08), 0 24px 48px -16px rgba(0,0,0,.8)",
};
function parse(c) {
    const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c)?.[1];
    if (hex) {
        const full = hex.length < 6 ? [...hex].map((x) => x + x).join("") : hex;
        const n = (i) => Number.parseInt(full.slice(i, i + 2), 16);
        return [n(0), n(2), n(4), full.length === 8 ? n(6) / 255 : 1];
    }
    const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(c);
    if (!m)
        return null;
    const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? Number.parseFloat(m[4]) / 100 : Number.parseFloat(m[4]);
    return [Number(m[1]), Number(m[2]), Number(m[3]), a];
}
const num = (n) => String(Math.round(n * 1000) / 1000);
const print = ([r, g, b, a]) => (a >= 1 ? `#${[r, g, b].map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")}` : `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${num(a)})`);
/** hue, saturation, lightness, each 0 to 1 */
function hsl([r, g, b]) {
    const [x, y, z] = [r / 255, g / 255, b / 255];
    const max = Math.max(x, y, z), min = Math.min(x, y, z), d = max - min, l = (max + min) / 2;
    if (!d)
        return [0, 0, l];
    const h = max === x ? ((y - z) / d + 6) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
    return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
function rgb(h, s, l, a) {
    const f = (n) => {
        const k = (n + h * 12) % 12;
        return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    };
    return [f(0), f(8), f(4), a];
}
/** a grey, warm or cool: no hue anyone would name */
const neutral = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) <= 26;
function turn(c, role) {
    const [h, s, l] = hsl(c);
    const a = c[3];
    if (role === "shadow") {
        // a ring drawn as a shadow is a hairline; a shadow proper is deeper on the dark
        if (neutral(c) && l < 0.4)
            return [0, 0, 0, Math.min(0.7, a * 2.2)];
        return turn(c, "surface");
    }
    if (role === "ink") {
        if (neutral(c))
            return l < 0.62 ? rgb(h, s * 0.3, Math.max(0.6, 0.95 - l * 0.6), a) : c;
        return l < 0.5 ? rgb(h, Math.min(s, 0.9), 0.68, a) : c;
    }
    if (neutral(c)) {
        // ink laid thin over the page (a hover, a hairline): light laid thin
        if (a < 0.35 && l < 0.4)
            return [255, 255, 255, Math.min(0.3, a * 1.4)];
        // frosted white: frosted dark (a thin highlight stays)
        if (a < 1)
            return l > 0.85 && a > 0.4 ? [26, 26, 29, a] : c;
        if (l >= 0.995)
            return [31, 31, 34, 1];
        if (l > 0.6)
            return rgb(h, Math.min(s, 0.05), Math.min(0.34, 0.075 + (1 - l) * 1.35), 1);
        // dark already (a tooltip, a toast): lifted off the page
        return l < 0.16 ? rgb(h, s, l + 0.1, 1) : c;
    }
    // a tint: its hue, dark
    return l > 0.85 && a > 0.5 ? rgb(h, Math.min(s, 0.45), 0.16, a) : c;
}
const COLOUR = /#[0-9a-f]{3,8}\b|rgba?\([^()]*\)/gi;
const NAMED = /\bwhite\b|\bblack\b/g;
const roleOf = (prop) => {
    if (/shadow$/.test(prop) || prop === "filter" || prop === "backdrop-filter")
        return "shadow";
    if (/^(color|fill|stroke|caret-color|-webkit-text-fill-color|text-decoration-color|text-decoration)$/.test(prop))
        return "ink";
    if (/^(background|border|outline|column-rule|accent-color)/.test(prop))
        return "surface";
    if (prop.startsWith("--"))
        return /ink|text|fg|mute|shadow/.test(prop) ? (prop.includes("shadow") ? "shadow" : "ink") : "surface";
    return null;
};
/** one declaration turned, or null when nothing in it changes */
export function turnDeclaration(prop, value) {
    if (VARS[prop])
        return VARS[prop];
    const role = roleOf(prop);
    // (a url can hold a "#" of its own)
    if (!role || /url\(/.test(value))
        return null;
    const out = value
        .replace(NAMED, (n) => (n === "white" ? "#ffffff" : "#000000"))
        .replace(COLOUR, (m) => {
        const c = parse(m);
        return c ? print(turn(c, role)) : m;
    });
    return changed(value, out) ? out : null;
}
/** the colours themselves differ (not only how they're written: #fff and #ffffff) */
function changed(a, b) {
    const list = (s) => [...s.replace(NAMED, (n) => (n === "white" ? "#ffffff" : "#000000")).matchAll(COLOUR)].map((m) => String(parse(m[0])));
    return list(a).join("|") !== list(b).join("|");
}
/** a block's declarations, split at top-level semicolons */
function declarations(body) {
    const out = [];
    let depth = 0;
    let from = 0;
    const take = (to) => {
        const d = body.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, "");
        const at = d.indexOf(":");
        if (at > 0)
            out.push([d.slice(0, at).trim().toLowerCase(), d.slice(at + 1).trim()]);
        from = to + 1;
    };
    for (let k = 0; k < body.length; k++) {
        const c = body[k];
        if (c === '"' || c === "'") {
            const close = body.indexOf(c, k + 1);
            k = close < 0 ? body.length : close;
        }
        else if (c === "(")
            depth++;
        else if (c === ")")
            depth--;
        else if (c === ";" && !depth)
            take(k);
    }
    take(body.length);
    return out;
}
function blockEnd(css, open) {
    let depth = 0;
    for (let k = open; k < css.length; k++) {
        const c = css[k];
        if (c === '"' || c === "'") {
            const close = css.indexOf(c, k + 1);
            k = close < 0 ? css.length : close;
        }
        else if (css.startsWith("/*", k)) {
            const end = css.indexOf("*/", k + 2);
            k = end < 0 ? css.length : end + 1;
        }
        else if (c === "{")
            depth++;
        else if (c === "}" && --depth === 0)
            return k + 1;
    }
    return css.length;
}
/** css with each rule's dark twin after it */
export function darken(css) {
    let out = "";
    let i = 0;
    while (i < css.length) {
        if (css.startsWith("/*", i)) {
            const end = css.indexOf("*/", i + 2);
            const to = end < 0 ? css.length : end + 2;
            out += css.slice(i, to);
            i = to;
            continue;
        }
        let j = i;
        let depth = 0;
        for (; j < css.length; j++) {
            const c = css[j];
            if (c === '"' || c === "'") {
                const close = css.indexOf(c, j + 1);
                j = close < 0 ? css.length : close;
            }
            else if (css.startsWith("/*", j)) {
                const end = css.indexOf("*/", j + 2);
                j = end < 0 ? css.length : end + 1;
            }
            else if (c === "(")
                depth++;
            else if (c === ")")
                depth--;
            else if (!depth && (c === "{" || c === ";" || c === "}"))
                break;
        }
        if (j >= css.length || css[j] !== "{") {
            out += css.slice(i, j + 1);
            i = j + 1;
            continue;
        }
        const prelude = css.slice(i, j);
        const end = blockEnd(css, j);
        const inner = css.slice(j + 1, end - 1);
        const at = /^\s*@([\w-]+)/.exec(prelude)?.[1];
        // (a rule with rules nested in it is left as written)
        if (at)
            out += ["media", "supports", "container", "layer"].includes(at) && !/prefers-color-scheme/.test(prelude) ? `${prelude}{${darken(inner)}}` : css.slice(i, end);
        else {
            out += css.slice(i, end);
            // a rule that says /* dark already */ was written for a dark ground (the review's stage): left as it is
            if (!inner.includes("{") && !/\/\*\s*dark already\s*\*\//.test(inner)) {
                const decls = declarations(inner);
                const turned = decls.flatMap(([p, v]) => {
                    const t = turnDeclaration(p, v);
                    return t === null ? [] : [`${p}:${t}`];
                });
                // what's filled with the ink is light in the dark: white words on it (written there, or by the rule under it)
                // are the ground's colour
                const fill = decls.findLast(([p]) => p === "background" || p === "background-color")?.[1] ?? "";
                const words = decls.findLast(([p]) => p === "color")?.[1];
                if (/^var\(--ink\s*[,)]/.test(fill) && (words === undefined || (/#fff\b|#ffffff\b|\bwhite\b/i.test(words) && !/--card/.test(words))))
                    turned.push("color:#141416");
                if (turned.length)
                    out += `${DARK}{${prelude.replace(/\/\*[\s\S]*?\*\//g, "").trim()}{${turned.join(";")}}}`;
            }
        }
        i = end;
    }
    return out;
}
