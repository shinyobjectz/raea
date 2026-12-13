// What raea.app ships for v3 (docs/app-v3.md phase 4), into one folder that tools/raea-app/build.sh copies into the
// bundle (RAEA_APP_PAGE=v3):
//   page/app.js, page/app.css    the window's page (v3/build.mjs, with no test key, route or probe), and the dashboard's
//                                static files beside it (its pictures and sprite; its fonts are in app.css)
//   out/worker.mjs               raea cloud's Worker for Node (host/local-cloud/build.mjs: needs a raea-platform
//                                checkout, RAEA_PLATFORM), read by the host's local cloud (local-cloud/serve.ts)
//   box.mjs, box-server.mjs,     raea cloud's box server (raea's sdk/cloud/server) bundled, and what keeps it on
//   loopback.mjs                 127.0.0.1 (local-cloud/box.ts): the computer a local workspace's agents work on
//   node v3/ship.mjs OUT
import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"

const app = path.resolve(import.meta.dirname, "..")
const repo = path.resolve(app, "../..")
const out = path.resolve(process.argv[2] ?? "")
if (!process.argv[2]) {
  console.error("usage: node v3/ship.mjs OUT")
  process.exit(2)
}
const run = (cmd, args, env = {}) => execFileSync(cmd, args, { cwd: app, stdio: "inherit", env: { ...process.env, ...env } })

rmSync(out, { recursive: true, force: true })
mkdirSync(path.join(out, "page"), { recursive: true })

// the page, with none of the checks' hooks (a test key would be baked in: never in a shipped build)
const none = { V3_TEST_KEY: "", V3_TEST_WS: "", V3_TEST_HASH: "", V3_TEST_READY: "", V3_PROBE: "", V3_CLICK: "" }
run(process.execPath, ["v3/build.mjs"], none)
// V3_TARGET=tauri: the page for the Tauri app's webview (v3/out-tauri, with the index.html the host serves)
const tauri = process.env.V3_TARGET === "tauri"
for (const f of tauri ? ["app.js", "app.css", "index.html"] : ["app.js", "app.css"]) cpSync(path.join(app, tauri ? "v3/out-tauri" : "v3/out", f), path.join(out, "page", f))
// the dashboard's static files, from the same folder build.mjs read its modules from (RAEA_PLATFORM's when it's set:
// until 11-25 these came from this checkout's own copy whatever the page was built from, a copy with no vblocal.js)
const cloud = process.env.V3_CLOUD ?? (process.env.RAEA_PLATFORM ? path.join(process.env.RAEA_PLATFORM, "apps/site/cloud/board-simple") : path.join(repo, "apps/site/cloud/board-simple"))
const dist = path.join(cloud, "dist")
if (!existsSync(dist)) throw new Error(`no built dashboard here (${dist}): v3's page is raea cloud's dashboard; run \`bun board-simple/build.ts\` in ${path.dirname(cloud)}`)
// a dist built before the source changed would ship yesterday's modules beside today's page
const stale = readdirSync(cloud).filter((f) => f.endsWith(".js") && existsSync(path.join(dist, f)) && !readFileSync(path.join(cloud, f)).equals(readFileSync(path.join(dist, f))))
if (stale.length) throw new Error(`the built dashboard (${dist}) is older than its source (${stale.slice(0, 5).join(", ")}): run \`bun board-simple/build.ts\` in ${path.dirname(cloud)}`)
// Ideate's voice is the account's plan (host/ideate/account.ts): a dashboard from before that would ask this computer
// for a voice it no longer has
if (existsSync(path.join(cloud, "vblocal.js"))) throw new Error(`the dashboard (${cloud}) still has vblocal.js: build from a raea-platform checkout where Ideate's voice is on a plan (voice-minutes)`)
cpSync(dist, path.join(out, "page"), { recursive: true, filter: (f) => !/\/(index\.html|_headers)$/.test(f) && !(f.endsWith(".js") && path.dirname(f) === dist) })

// the local cloud's Worker
run(process.execPath, ["host/local-cloud/build.mjs"])
mkdirSync(path.join(out, "out"), { recursive: true })
// what v3 needs of it, not on raea-platform's main yet (v3-desktop-review): RAEA_PLATFORM names a checkout that has it
const worker = readFileSync(path.join(app, "host/local-cloud/out/worker.mjs"), "utf8")
// (the guard on a chat update's content is only needed where the make relay reads it: readUpdate, which what's deployed
// reverted)
const needs = [["/v1/projects/shown", "raea show's projects"], ["VOICE_LOCAL", "Ideate on this computer"], ...(worker.includes("readUpdate") ? [["Array.isArray(x.content)", "an ACP agent's chat updates read without throwing"]] : [])]
for (const [need, why] of needs)
  if (!worker.includes(need)) throw new Error(`raea cloud's Worker (RAEA_PLATFORM=${process.env.RAEA_PLATFORM ?? "~/raea-platform"}) lacks ${why}: build it from raea-platform's desktop-0110`)
cpSync(path.join(app, "host/local-cloud/out/worker.mjs"), path.join(out, "out/worker.mjs"))

// the box server, bundled (its ws is CommonJS: the bundle gets a require of its own). box.mjs only imports it: its
// modules' own "run as a command" checks (agents.ts, offload.ts: import.meta.url against the script node ran) would
// all be true in a bundle node ran itself
const banner = "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);"
run("npx", ["esbuild", path.join(repo, "sdk/cloud/server/main.ts"), "--bundle", "--platform=node", "--format=esm", "--target=node24", "--log-level=warning", `--banner:js=${banner}`, `--outfile=${path.join(out, "box-server.mjs")}`])
writeFileSync(path.join(out, "box.mjs"), 'import "./box-server.mjs"\n')
cpSync(path.join(app, "host/local-cloud/loopback.mjs"), path.join(out, "loopback.mjs"))
// the live stage's page for a webview's app (host/stage): what the engine's page host runs beside the host
if (tauri) run(process.execPath, ["host/stage/build.mjs", path.join(out, "stage-page.js")])
console.log(`shipped v3 into ${out}`)
