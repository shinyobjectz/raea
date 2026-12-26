// Builds raea.app v3's page for the Tauri app's webview (docs/app-tauri.md): raea cloud's dashboard
// (apps/dashboard) with raea.app's own pages, on React DOM, and the shell's calls in place of raea's window's.
// `node v3/build.mjs` writes v3/out/app.js, app.css and the index.html the host serves.
//   The dashboard's index.html gives the page's markup (its body, before the module scripts) and its own <style>;
//   details.css, review.css and fonts.css come with it. Its modules import each other as "/x.js": read from its folder.
//   One file, an iife.
import { build, mergeConfig } from "vite"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { darken } from "./dark.ts"
import { scopeCss } from "./scope.ts"
// the app's own browser build (React DOM, Tailwind, the icon sets): raea.app's own pages (places.tsx) need it
import viteConfig from "../vite.config.ts"
import path from "node:path"

const here = import.meta.dirname
const app = path.resolve(here, "..")
const repo = path.resolve(app, "../..")
// The dashboard's source: V3_CLOUD (a dashboard folder, built: its dist/), else this checkout's apps/dashboard
const cloud = process.env.V3_CLOUD ?? path.join(repo, "apps/dashboard")
const out = path.join(here, "out")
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
const sheet = [fonts, darken(style), ...linked.map((f) => darken(readFileSync(path.join(cloud, f), "utf8"))), readFileSync(path.join(here, "desktop.css"), "utf8")].join("\n")
writeFileSync(path.join(out, "app.css"), sheet)

// its two pages giving way to the one entry
let base = typeof viteConfig === "function" ? await viteConfig({ command: "build", mode: "production" }) : viteConfig
const app0 = mergeConfig(base, { define: { "process.env.NODE_ENV": '"production"' } })
base = mergeConfig(app0, { publicDir: false, build: { assetsInlineLimit: () => true, cssCodeSplit: false } })
delete base.build.rollupOptions?.input
await build(mergeConfig(base, {
  configFile: false,
  logLevel: "warn",
  // the app's folder, where Tailwind looks for the classes places.tsx's views use
  root: app,
  publicDir: false,
  resolve: {
    alias: [
      { find: "@raea/ui/dom-globals", replacement: path.join(shell, "empty.ts") },
      { find: "@raea/ui/wire", replacement: path.join(shell, "wire.ts") },
      { find: "@raea/ui/react", replacement: path.join(shell, "react.tsx") },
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
      resolveId(id, importer) {
        if (id === "virtual:v3-body") return "\0v3-body"
        // V3_STAND_INS=1, a gate's build from public raea, which keeps no picture (apps/app/.gitignore): a picture the
        // tree doesn't have is a grey square, generated here; a real build, with the pictures laid in, fails on one instead
        if (process.env.V3_STAND_INS && importer && /\.(png|jpe?g|webp|gif)$/.test(id) && !existsSync(path.resolve(path.dirname(importer), id))) return `\0v3-stand-in:${id}`
        // noVNC (a cloud computer's browser shown for a Google sign-in) awaits at its top level, which one iife file
        // can't hold: the window gets a stand-in that says so, and the rest of the dashboard builds
        if (id === "/novnc.js") return "\0v3-novnc"
        // the dashboard's own "/x.js" imports: its source, else what its build made (heads.js, vendor/), dots in the
        // name too ("/vendor/three.module.min.js", which vbviews.js imports since raea-platform #288)
        if (/^\/[a-z][\w./-]*\.(js|css)$/.test(id)) return [path.join(cloud, id), path.join(cloud, "dist", id)].find((f) => existsSync(f))
      },
      load(id) {
        if (id.startsWith("\0v3-stand-in:")) return `export default "data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="#888"/></svg>')}"`
        if (id === "\0v3-novnc") return `export class RFB { constructor() { throw new Error("raea.app can't show a remote browser yet: open raea cloud in a browser for this sign-in") } }`
        if (id === "\0v3-body") return `export default ${JSON.stringify(body)}`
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
// the frame an artifact or a plugin's view runs in (src/artifacts/SandboxFrame.tsx): a page of its own, sandboxed with no
// origin, so its script is a plain one (a module would need CORS)
await build(mergeConfig({ ...app0, build: {} }, {
  configFile: false,
  logLevel: "warn",
  root: app,
  publicDir: false,
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: false,
    target: "esnext",
    assetsInlineLimit: () => true,
    cssCodeSplit: false,
    lib: { entry: path.join(app, "src/artifacts/frame.ts"), formats: ["iife"], name: "raeaArtifact", fileName: () => "artifact.js", cssFileName: "artifact" },
    rollupOptions: { output: { codeSplitting: false } },
  },
}))
const frame = readFileSync(path.join(app, "artifact.html"), "utf8")
const dev = '<script type="module" src="/src/artifacts/frame.ts"></script>'
if (!frame.includes(dev)) throw new Error("v3: artifact.html no longer loads its frame the way this build replaces")
writeFileSync(path.join(out, "artifact.html"), frame.replace("</head>", '  <link rel="stylesheet" href="/artifact.css">\n  </head>').replace(dev, '<script src="/artifact.js"></script>'))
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
  writeFileSync(path.join(out, "app.css"), `${sheet}\n/* raea.app's own pages (v3/places.tsx), confined to .dk-place */\n${scopeCss(CLASHES + readFileSync(placesCss, "utf8"), ".dk-place")}`)
  rmSync(placesCss)
}
// its fonts in the stylesheet itself: a path on this Mac wouldn't be on another. 58 KB of woff2 in all
const fontDirs = [path.join(cloud, "dist/fonts"), path.join(app, "public")]
const css = readFileSync(path.join(out, "app.css"), "utf8").replace(/url\((['"]?)([^'")]*?([\w-]+\.woff2))\1\)/g, (m, _q, _u, name) => {
  const f = fontDirs.map((d) => path.join(d, name)).find((x) => existsSync(x))
  return f ? `url("data:font/woff2;base64,${readFileSync(f).toString("base64")}")` : m
})
writeFileSync(path.join(out, "app.css"), css)
// the webview's page: the dashboard's markup comes from the script (desktop.ts sets the body)
writeFileSync(path.join(out, "index.html"), `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>raea</title><link rel="stylesheet" href="/app.css"></head><body><script src="/app.js"></script></body></html>\n`)
// a page the app shows in a frame that isn't built is an empty frame, and nothing says so (it happened: artifact.html)
for (const [, page] of readFileSync(path.join(out, "app.js"), "utf8").matchAll(/src: ?"\/([\w-]+\.html)"/g))
  if (!existsSync(path.join(out, page))) throw new Error(`v3: the app shows /${page} in a frame, and this build doesn't make it`)
console.log(`built ${path.relative(app, out)}/app.js`)
