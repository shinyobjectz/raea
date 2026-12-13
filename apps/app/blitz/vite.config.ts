// The artifact frame's bundle config: `vite build -c blitz/vite.config.ts` writes blitz/out/artifact.js
// (blitz/frame.tsx) as one IIFE with every asset inlined, React DOM swapped for @raea/ui's adapter and one React
// (sdk/react/js's, which its reconciler is built against), and copies blitz/static's artifact.html in beside it, the
// page an <iframe> loads on the Blitz page. The frame's own stylesheet is artifact.css, which that page links.
import path from "node:path"
import { defineConfig, mergeConfig } from "vite"
import base from "../vite.config.ts"

const repo = path.resolve(import.meta.dirname, "../../..")
const mods = path.join(repo, "sdk/react/js/node_modules")

const config = mergeConfig(base, defineConfig({
  resolve: {
    alias: [
      { find: /^react-dom(\/client)?$/, replacement: path.join(repo, "sdk/ui/src/react-dom.ts") },
      { find: /^@raea\/ui\/(.*)$/, replacement: path.join(repo, "sdk/ui/src/$1.ts") },
      { find: /^@raea\/ui$/, replacement: path.join(repo, "sdk/ui/src/index.ts") },
      { find: /^(react|react-reconciler|scheduler)(\/.*)?$/, replacement: path.join(mods, "$1$2") },
    ],
  },
  define: { "process.env.NODE_ENV": '"production"' },
  publicDir: path.join(import.meta.dirname, "static"),
  build: {
    outDir: path.join(import.meta.dirname, "out"),
    emptyOutDir: false,
    assetsInlineLimit: () => true,
    cssCodeSplit: false,
    lib: { entry: path.join(import.meta.dirname, "frame.tsx"), formats: ["iife"], name: "artifact", fileName: () => "artifact.js", cssFileName: "artifact" },
  },
}))
// the app's two pages give way to the one entry
delete config.build.rollupOptions.input
export default config
