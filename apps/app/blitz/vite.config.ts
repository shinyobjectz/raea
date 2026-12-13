// The Blitz side's bundle config (v3/build.mjs builds the window's page on it; v2's blitz/entry.tsx is retired): as one IIFE for the Blitz page with every asset inlined
// (Geist's woff2 as data: URLs in style.css), React DOM swapped for @raea/ui's adapter and one React (parity's, which
// its reconciler is built against). `vite build -c blitz/vite.config.ts` writes blitz/out/{app.js,app.css}; with
// BLITZ_ENTRY=frame it writes the artifact frame's blitz/out/artifact.js beside them (blitz/frame.tsx), and
// blitz/static's artifact.html is copied in, the page an <iframe> loads there. The frame's own stylesheet is
// artifact.css, which that page links. (As app.css it replaced the app's, without the whiteboard editor's Excalidraw
// styles, and `ui-parity app` drew the editor from it.)
import path from "node:path"
import { defineConfig, mergeConfig } from "vite"
import base from "../vite.config.ts"

const repo = path.resolve(import.meta.dirname, "../../..")
const parity = path.join(repo, "sdk/ui/parity")
const mods = path.join(parity, "node_modules")
const frame = process.env.BLITZ_ENTRY === "frame"
// BLITZ_E2E=1: the smoke spec's build (blitz/e2e.ts stands in for parity's probe), in blitz/out-e2e
const e2e = !!process.env.BLITZ_E2E
// VITE_RAEA_DEVICE=1: the iPad app's build (src/host.ts DEVICE), in blitz/out-ipad
const ipad = process.env.VITE_RAEA_DEVICE === "1"

const config = mergeConfig(base, defineConfig({
  resolve: {
    alias: [
      { find: /^react-dom(\/client)?$/, replacement: path.join(parity, "probe/react-dom-bevy.ts") },
      { find: /^frame-probe$/, replacement: path.join(import.meta.dirname, e2e ? "frame-e2e.ts" : "no-e2e.ts") },
      { find: /^parity$/, replacement: e2e ? path.join(import.meta.dirname, "e2e.ts") : path.join(parity, "probe/bevy.ts") },
      { find: /^@raea\/ui\/(.*)$/, replacement: path.join(repo, "sdk/ui/src/$1.ts") },
      { find: /^@raea\/ui$/, replacement: path.join(repo, "sdk/ui/src/index.ts") },
      { find: /^(react|react-reconciler|scheduler)(\/.*)?$/, replacement: path.join(mods, "$1$2") },
    ],
  },
  define: { "process.env.NODE_ENV": '"production"' },
  publicDir: path.join(import.meta.dirname, "static"),
  build: {
    outDir: path.join(import.meta.dirname, e2e ? "out-e2e" : ipad ? "out-ipad" : "out"),
    emptyOutDir: !frame,
    assetsInlineLimit: () => true,
    cssCodeSplit: false,
    lib: frame
      ? { entry: path.join(import.meta.dirname, "frame.tsx"), formats: ["iife"], name: "artifact", fileName: () => "artifact.js", cssFileName: "artifact" }
      : // the window's page is v3's (v3/build.mjs names its entry on this config); v2's (entry.tsx) retired in phase 4
        undefined,
  },
}))
// the app's two pages give way to the one entry
delete config.build.rollupOptions.input
export default config
