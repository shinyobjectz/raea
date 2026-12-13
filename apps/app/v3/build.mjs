// Builds raea.app v3's page: raea cloud's dashboard (apps/site/cloud/board-simple) bundled with raea's page runtime
// for the window (docs/app-v3.md). `node v3/build.mjs` writes v3/out/app.js and v3/out/app.css.
//   The dashboard's index.html gives the page's markup (its body, before the module scripts) and its own <style>;
//   details.css, review.css and fonts.css come with it. Its modules import each other as "/x.js": read from its folder.
//   One file, an iife (the window's JS takes no top-level await).
//   V3_TEST_KEY / V3_TEST_WS: a key and workspace baked in, for headless checks only (never a shipped build).
import { build, mergeConfig } from "vite"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { darken } from "./dark.ts"
import { rewriteHas } from "./has.ts"
import { scopeCss } from "./scope.ts"
// v2's window build (React on @raea/ui's adapter, Tailwind, the icon sets): raea.app's own pages (places.tsx) need it
import blitz from "../blitz/vite.config.ts"
import path from "node:path"

const here = import.meta.dirname
const app = path.resolve(here, "..")
const repo = path.resolve(app, "../..")
// The dashboard's source: V3_CLOUD (a board-simple folder, built: its dist/), else RAEA_PLATFORM's (the raea-platform
// checkout the Worker is built from too, so the page and its API are one commit's), else this checkout's own copy
const cloud = process.env.V3_CLOUD ?? (process.env.RAEA_PLATFORM ? path.join(process.env.RAEA_PLATFORM, "apps/site/cloud/board-simple") : path.join(repo, "apps/site/cloud/board-simple"))
// V3_TARGET=tauri: the page for the Tauri app's webview (docs/app-tauri.md), in v3/out-tauri: React DOM itself, the
// dashboard's stylesheets as they are (a webview reads :has()), and the shell's calls in place of raea's window's
const tauri = process.env.V3_TARGET === "tauri"
const out = path.join(here, tauri ? "out-tauri" : "out")
const shell = path.join(app, "tauri")

const html = readFileSync(path.join(cloud, "index.html"), "utf8")
const style = html.slice(html.indexOf("<style>") + 7, html.indexOf("</style>"))
const body = html.slice(html.indexOf("<body>") + 6, html.indexOf('<script type="module" src="/app.js">'))
mkdirSync(out, { recursive: true })
const fonts = readFileSync(path.join(cloud, "dist/fonts/fonts.css"), "utf8")
// the dashboard's own stylesheets, as its index.html links them and in that order (fonts come from its build, above).
// Read from the page, not listed here: a list here missed working.css (11-25), and every working project on the
// desktop drew unstyled until 11-27
const linked = [...html.matchAll(/<link rel="stylesheet" href="\/([\w./-]+\.css)">/g)].map((m) => m[1]).filter((f) => f !== "fonts/fonts.css")
for (const want of ["details.css", "review.css"]) if (!linked.includes(want)) throw new Error(`v3: ${cloud}/index.html no longer links ${want}`)
// :has() rules made into data attributes the page sets (has.ts): Blitz's style parser drops :has()
const sheet = (tauri ? (css) => ({ css, rules: [] }) : rewriteHas)([fonts, darken(style), ...linked.map((f) => darken(readFileSync(path.join(cloud, f), "utf8"))), readFileSync(path.join(here, "desktop.css"), "utf8")].join("\n"))
writeFileSync(path.join(out, "app.css"), sheet.css)

const testWs = process.env.V3_TEST_WS ?? ""
// the app's own browser build (vite.config.ts: React DOM, Tailwind, the icon sets), its two pages giving way to the one entry
let base = blitz
if (tauri) {
  base = (await import("../vite.config.ts")).default
  if (typeof base === "function") base = await base({ command: "build", mode: "production" })
  base = mergeConfig(base, { define: { "process.env.NODE_ENV": '"production"' }, publicDir: false, build: { assetsInlineLimit: () => true, cssCodeSplit: false } })
  delete base.build.rollupOptions?.input
}
await build(mergeConfig(base, {
  configFile: false,
  logLevel: "warn",
  // the app's folder, where Tailwind looks for the classes places.tsx's views use
  root: app,
  publicDir: false,
  define: {
    __V3_HAS_RULES__: JSON.stringify(sheet.rules),
    __V3_TEST_KEY__: JSON.stringify(process.env.V3_TEST_KEY ?? ""),
    __V3_PROBE__: JSON.stringify(process.env.V3_PROBE ?? ""),
    __V3_CLICK__: JSON.stringify(process.env.V3_CLICK ?? ""),
    __V3_TEST_HASH__: JSON.stringify(process.env.V3_TEST_HASH ?? ""),
    __V3_TEST_READY__: JSON.stringify(process.env.V3_TEST_READY ?? ""),
    __V3_TEST_OPEN__: JSON.stringify(process.env.V3_TEST_OPEN ?? ""),
  },
  resolve: {
    alias: [
      ...(tauri
        ? [
            { find: "@raea/ui/dom-globals", replacement: path.join(shell, "empty.ts") },
            { find: "@raea/ui/wire", replacement: path.join(shell, "wire.ts") },
            { find: "@raea/ui/react", replacement: path.join(shell, "react.tsx") },
            { find: /^.*\/blitz\/globals$/, replacement: path.join(shell, "empty.ts") },
          ]
        : []),
      { find: "@raea/ui", replacement: path.join(repo, "sdk/ui/src") },
      { find: "three", replacement: path.join(cloud, "dist/vendor/three.module.min.js") },
    ],
  },
  plugins: [
    // V3_MODULES=FILE: every module the page's graph reaches, one path a line (what v2's shell can lose, phase 4)
    process.env.V3_MODULES && {
      name: "v3-modules",
      buildEnd() {
        writeFileSync(process.env.V3_MODULES, [...this.getModuleIds()].filter((m) => !m.startsWith("\0")).sort().join("\n"))
      },
    },
    {
      name: "v3",
      enforce: "pre",
      resolveId(id) {
        if (id === "virtual:v3-body") return "\0v3-body"
        // noVNC (a cloud computer's browser shown for a Google sign-in) awaits at its top level, which one iife file
        // can't hold: the window gets a stand-in that says so, and the rest of the dashboard builds
        if (id === "/novnc.js") return "\0v3-novnc"
        // the dashboard's own "/x.js" imports: its source, else what its build made (heads.js, vendor/), dots in the
        // name too ("/vendor/three.module.min.js", which vbviews.js imports since raea-platform #288)
        if (/^\/[a-z][\w./-]*\.(js|css)$/.test(id)) return [path.join(cloud, id), path.join(cloud, "dist", id)].find((f) => existsSync(f))
      },
      load(id) {
        if (id === "\0v3-novnc") return `export class RFB { constructor() { throw new Error("raea.app can't show a remote browser yet: open raea cloud in a browser for this sign-in") } }`
        if (id === "\0v3-body") return `export default ${JSON.stringify(body)}${testWs ? `; localStorage.setItem("board-ws", ${JSON.stringify(testWs)})` : ""}`
      },
    },
  ],
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "esnext",
    lib: { entry: path.join(here, "entry.ts"), formats: ["iife"], name: "raeaV3", fileName: () => "app.js", cssFileName: "places" },
    rollupOptions: { output: { codeSplitting: false } },
  },
}))
// what the dashboard styles bare that raea.app's pages use too, taken off inside them before their own rules: class names
// that are Tailwind's utilities (its .grid has 190 px columns, which hid the icon of every button laid out as a grid,
// 11-24) and elements (its aside is a sheet held off the window's right edge, so a post's accounts and caption were
// never seen; its header is a three-column grid with padding)
const CLASHES = [
  ".grid{grid-template-columns:none;gap:0}",
  ".grow{flex:1 1 auto}",
  "aside{position:static;inset:auto;width:auto;background:none;box-shadow:none;transform:none;transition:none;z-index:auto;display:block}",
  "header{display:block;grid-template-columns:none;align-items:normal;gap:0;padding:0}",
  "header h1{display:block;gap:0;letter-spacing:normal}",
].join("") + "\n"
// raea.app's pages' stylesheet (src/index.css and places.css), confined to their boxes (scope.ts), after the dashboard's
const placesCss = path.join(out, "places.css")
if (existsSync(placesCss)) {
  writeFileSync(path.join(out, "app.css"), `${sheet.css}\n/* raea.app's own pages (v3/places.tsx), confined to .dk-place */\n${scopeCss(CLASHES + readFileSync(placesCss, "utf8"), ".dk-place")}`)
  rmSync(placesCss)
}
// its fonts in the stylesheet itself: a font's url() in the window resolves as a file (not through the page's roots),
// so a relative or rooted one is never found, and a path on this Mac wouldn't be on another. 58 KB of woff2 in all
const fontDirs = [path.join(cloud, "dist/fonts"), path.join(app, "public")]
const css = readFileSync(path.join(out, "app.css"), "utf8").replace(/url\((['"]?)([^'")]*?([\w-]+\.woff2))\1\)/g, (m, _q, _u, name) => {
  const f = fontDirs.map((d) => path.join(d, name)).find((x) => existsSync(x))
  return f ? `url("data:font/woff2;base64,${readFileSync(f).toString("base64")}")` : m
})
writeFileSync(path.join(out, "app.css"), css)
// the webview's page: the dashboard's markup comes from the script (desktop.ts sets the body), as in the window
if (tauri) writeFileSync(path.join(out, "index.html"), `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>raea</title><link rel="stylesheet" href="/app.css"></head><body><script src="/app.js"></script></body></html>\n`)
console.log(`built ${path.relative(app, out)}/app.js`)
