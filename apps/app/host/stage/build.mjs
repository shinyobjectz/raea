// The stage's page (host/stage/page.ts) as the one script raea-page-host runs: host/stage/out/page.js, or OUT.
//   node host/stage/build.mjs [OUT]
import { execFileSync } from "node:child_process"
import path from "node:path"
const here = import.meta.dirname, app = path.resolve(here, "../.."), repo = path.resolve(app, "../..")
const out = process.argv[2] ?? path.join(here, "out/page.js")
execFileSync("npx", ["esbuild", path.join(here, "page.ts"), "--bundle", "--format=iife", "--target=es2020", "--log-level=warning", `--alias:@raea/ui/wire=${path.join(repo, "sdk/ui/src/wire.ts")}`, `--outfile=${out}`], { cwd: app, stdio: "inherit", shell: process.platform === "win32" })
console.log(`built ${path.relative(app, out)}`)
