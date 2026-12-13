/// <reference types="vitest/config" />
import { cpSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import mdx from "@mdx-js/rollup"
import remarkGfm from "remark-gfm"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { FileSystemIconLoader } from "unplugin-icons/loaders"
import Icons from "unplugin-icons/vite"
import { defineConfig, type Plugin } from "vite"
import { host as feedHost } from "./host/server.ts"

// The feed's host (host/server.ts) on the dev server: the same routes a node serves on its own (host/node.ts).
function host(): Plugin {
  return {
    name: "raea-host",
    configureServer(server) {
      // the dev server's page has the fixtures (fixtures() below), so its host may make their Internal (projects.ts piecesDir)
      process.env.RAEA_FIXTURES ??= "1"
      const h = feedHost()
      server.middlewares.use((req, res, next) => void (h.handle(req, res) || next()))
      server.httpServer?.on("close", h.close)
      server.httpServer?.once("listening", () => {
        const a = server.httpServer?.address()
        if (a && typeof a === "object") h.listening(`http://localhost:${a.port}`)
      })
    },
  }
}

// Excalidraw's fonts served by the app (src/whiteboard/assets.ts points it at excalidraw-assets/): copied from the package
// when they're missing, so 13 MB of woff2 stays out of git. Always into the app's own public/, as solarIcons does: the
// Blitz build's publicDir is blitz/static, but the host serves the app's public/ in raea's window and in a release, so
// a release built from a clean tree (0.1.7's Windows and Linux apps, on a Sprite) shipped without them.
function excalidrawFonts(): Plugin {
  return {
    name: "raea-excalidraw-fonts",
    configResolved() {
      for (const dir of WEB ? ["web/public"] : ["public"]) {
        const to = path.join(import.meta.dirname, dir, "excalidraw-assets", "fonts")
        if (existsSync(to)) continue
        const from = path.join(import.meta.dirname, "node_modules", "@excalidraw", "excalidraw", "dist", "prod", "fonts")
        cpSync(from, to, { recursive: true })
      }
    },
  }
}

// The whole Solar line set for marks (ui/form/MarkField.tsx "All icons", ui/Mark.tsx draws a picked one from its svg):
// public/icons/solar-linear.json, {icons: {name: body}} with "-linear" dropped, written from the package when missing,
// so 1 MB stays out of git and out of the page bundle. Always into the app's own public/ (the Blitz build's publicDir is
// blitz/static, but the host serves the app's public/ in raea's window and in a release: host/node.ts ROOTS).
function solarIcons(): Plugin {
  return {
    name: "raea-solar-icons",
    configResolved() {
      for (const dir of WEB ? ["web/public"] : ["public"]) {
        const to = path.join(import.meta.dirname, dir, "icons", "solar-linear.json")
        if (existsSync(to)) continue
        const from = path.join(import.meta.dirname, "node_modules", "@iconify-json", "solar", "icons.json")
        const set = JSON.parse(readFileSync(from, "utf8")) as { icons: Record<string, { body: string }> }
        const icons: Record<string, string> = {}
        // two use a mask with an id, which would clash between marks on one page
        for (const [name, { body }] of Object.entries(set.icons)) if (name.endsWith("-linear") && !/\bid=/.test(body)) icons[name.slice(0, -7)] = body
        mkdirSync(path.dirname(to), { recursive: true })
        writeFileSync(to, JSON.stringify({ icons }))
      }
    },
  }
}

// The demo world (RAEA_DEMO=<folder>): world.json and briefs/<project>.brief from a folder outside the repo, in place of
// the fixtures (src/model/data.ts), with workspace.json naming the default workspace, so a demo of real client work keeps the clients' names and media out of git. Its
// media is served by pointing the host at the folder's media/ (RAEA_FEED_MEDIA). Unset, the fixtures it is; tests and
// e2e always run on the fixtures. An edit to the folder reloads the page.
function demo(): Plugin {
  const dir = process.env.RAEA_DEMO
  const id = "\0virtual:raea-demo"
  const media = dir && path.join(dir, "media")
  const TYPES: Record<string, string> = { ".mp4": "video/mp4", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".wav": "audio/wav", ".m4a": "audio/mp4" }
  return {
    name: "raea-demo",
    // the folder's media/ at /media/*, ahead of public/ (the built app's host does this through RAEA_FEED_MEDIA)
    configureServer(server) {
      if (!media) return
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url ?? "").split("?")[0])
        if (!url.startsWith("/media/")) return next()
        const file = path.join(media, path.normalize(url.slice("/media/".length)).replace(/^(\.\.[/\\])+/, ""))
        if (!file.startsWith(media) || !existsSync(file) || !statSync(file).isFile()) return next()
        const size = statSync(file).size
        res.setHeader("content-type", TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream")
        res.setHeader("accept-ranges", "bytes")
        res.setHeader("access-control-allow-origin", "*")
        const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "")
        if (m && (m[1] || m[2])) {
          const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
          const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
          res.writeHead(206, { "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 })
          return void createReadStream(file, { start, end }).pipe(res)
        }
        res.setHeader("content-length", size)
        createReadStream(file).pipe(res)
      })
    },
    resolveId: (s) => (s === "virtual:raea-demo" ? id : undefined),
    load(s) {
      if (s !== id) return
      if (!dir) return "export default null"
      const world = path.join(dir, "world.json")
      if (!existsSync(world)) throw new Error(`RAEA_DEMO=${dir} has no world.json`)
      this.addWatchFile(world)
      const briefs: Record<string, string> = {}
      const at = path.join(dir, "briefs")
      for (const f of existsSync(at) ? readdirSync(at) : []) {
        if (!f.endsWith(".brief")) continue
        this.addWatchFile(path.join(at, f))
        briefs[f.slice(0, -".brief".length)] = readFileSync(path.join(at, f), "utf8")
      }
      const ws = path.join(dir, "workspace.json")
      if (existsSync(ws)) this.addWatchFile(ws)
      const workspace = existsSync(ws) ? JSON.parse(readFileSync(ws, "utf8")) : undefined
      const w = JSON.parse(readFileSync(world, "utf8"))
      return `export default ${JSON.stringify({ world: w, now: w.now, workspace, briefs })}`
    },
  }
}

// The web build (VITE_RAEA_WEB=1, docs/app.feature AP3): no host of its own and none of public/media (the renders live on
// the nodes and in storage), so its public files are web/public's and it builds to dist-web/, which web/wrangler.jsonc
// serves at app.raea.io.
const WEB = process.env.VITE_RAEA_WEB === "1"
// The fixtures (src/model/fixtures.json: Ides, Pong, Reel and the tutorial, their agents, libraries and cards, in a
// workspace called Internal) are the dev server's, the tests' and the e2e builds' world, never a shipped app's (Shane
// 11-14: "there should be no longer a default anything. no internal no studio, its up to the user to set their
// workspace"). A build has them only when it asks: BLITZ_E2E=1 (the window's e2e build) or RAEA_FIXTURES=1 (E2E_NODE's
// `bun run build`). The window's, the web's and the release's builds have none.
function fixtures(): Plugin {
  return {
    name: "raea-fixtures",
    // __RAEA_SAMPLE_SESSIONS__: the sample's recorded chats are kept for the suite to open, as the dev server keeps
    // them (data.ts sampleAuthors); the window's e2e build turned them into authors, so its chat tests had none to open
    config: (_, { command }) => ({
      define: {
        __RAEA_FIXTURES__: JSON.stringify(command === "serve" || process.env.RAEA_FIXTURES === "1" || !!process.env.BLITZ_E2E),
        __RAEA_SAMPLE_SESSIONS__: JSON.stringify(command === "serve" || !!process.env.BLITZ_E2E),
      },
    }),
  }
}

export default defineConfig({
  // MDX runs before React so read items compile to components; Solar icons compile at build time, as on the site.
  plugins: [
    { enforce: "pre", ...mdx({ providerImportSource: undefined, remarkPlugins: [remarkGfm] }) },
    react({ include: /\.(mdx|tsx|ts)$/ }),
    tailwindcss(),
    excalidrawFonts(),
    solarIcons(),
    host(),
    demo(),
    fixtures(),
    // ~icons/brand/<name>: raea's own marks, compiled like Solar's
    Icons({
      compiler: "jsx",
      jsx: "react",
      scale: 1,
      customCollections: {
        // ~icons/brand/raea-lockup: the cat and the raea wordmark, from raea's content/logo
        brand: FileSystemIconLoader(path.resolve(import.meta.dirname, "src/brand")),
        // ~icons/lobe/<name>: each AI's own mark (LobeHub's icons, MIT), compiled to JSX so raea's window draws them
        lobe: FileSystemIconLoader(path.resolve(import.meta.dirname, "node_modules/@lobehub/icons-static-svg/icons")),
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      // @raea/video/*: the timeline SDK (raea sdk/timeline, read through src/timeline/sdk.ts) imports raea's effect table by it
      "@raea/video": path.resolve(import.meta.dirname, "../../sdk/video/src"),
      // raea/tone, for the kit's sounds (src/hardware): played on raea's mixer through the page's sound.fire
      "raea/tone": path.resolve(import.meta.dirname, "../../sdk/audio/src/tone.tsx"),
      // raea/tone's generated-sound handles
      "@raea/app/assets": path.resolve(import.meta.dirname, "../../sdk/app/src/assets.ts"),
      "@raea/app/clock": path.resolve(import.meta.dirname, "../../sdk/app/src/clock.tsx"),
      // @raea/math/*: raea's tone events (sdk/audio src/tone/events.ts, behind raea/tone) import its seeded rng by it
      "@raea/math": path.resolve(import.meta.dirname, "../../sdk/math/src"),
      // @raea/task: plans and tasks (raea sdk/task, docs/plan.feature): plan.ts read and edited by task id; ./react
      // before the package itself, so it isn't read as a path under index.ts
      "@raea/task/react": path.resolve(import.meta.dirname, "../../sdk/task/src/react.tsx"),
      "@raea/task": path.resolve(import.meta.dirname, "../../sdk/task/src/index.ts"),
    },
    // the SDK's files find their own React under sdk/*/node_modules: one React, the app's
    dedupe: ["react", "react-dom"],
  },
  // the artifact frame is sandboxed (origin "null"), so its module scripts need CORS
  server: { cors: true },
  preview: { cors: true },
  publicDir: WEB ? "web/public" : "public",
  build: { outDir: WEB ? "dist-web" : "dist", rollupOptions: { input: { main: "index.html", artifact: "artifact.html" } } },
  // the page's and the host's words as a Mac's, on whichever computer the tests run (src/lib/machine.ts)
  // 20 s a test: the ones that run git or start a process pass 5 s on a busy machine or a shared runner
  test: { testTimeout: 20_000, env: { VITE_RAEA_OS: "mac" }, include: ["src/**/*.test.ts", "host/**/*.test.ts", "v3/**/*.test.ts"] },
})
