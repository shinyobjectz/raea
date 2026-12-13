// Builds raea cloud's Worker for Node (host/local-cloud/run.ts): its source from a raea-platform checkout
// (RAEA_PLATFORM, default ~/raea-platform), Cloudflare's modules swapped for shims. Writes out/worker.mjs.
import { build } from "vite"
import { homedir } from "node:os"
import path from "node:path"

const here = import.meta.dirname
const platform = process.env.RAEA_PLATFORM ?? path.join(homedir(), "raea-platform")
const cloud = path.join(platform, "apps/site/cloud")
await build({
  configFile: false,
  logLevel: "warn",
  root: here,
  resolve: {
    alias: [
      { find: "cloudflare:workers", replacement: path.join(here, "shim-workers.ts") },
      { find: /^agents$/, replacement: path.join(here, "shim-agents.ts") },
    ],
  },
  ssr: { noExternal: true, target: "node" },
  build: {
    ssr: path.join(cloud, "src/index.ts"),
    outDir: path.join(here, "out"),
    emptyOutDir: true,
    minify: false,
    target: "node22",
    rollupOptions: { output: { entryFileNames: "worker.mjs", codeSplitting: false } },
  },
})
console.log("built host/local-cloud/out/worker.mjs")
