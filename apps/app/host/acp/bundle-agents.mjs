#!/usr/bin/env node
// The agent adapters an app build carries (host/acp/bundled.ts reads them): each of bundled.json's agents installed by
// npm into OUT/<id>, at the version the ACP registry lists today, with OUT/agents.json naming each one's script.
//
//   node host/acp/bundle-agents.mjs OUT [--os win32|darwin|linux] [--cpu x64|arm64] [--only ID,ID] [--registry FILE|URL]
//
// --os and --cpu pick another computer's binaries (an adapter's own program is an optional dependency for one
// platform): the Windows and Linux apps are built on a Mac. Run from the feed's folder by the app builds, after the
// host is bundled, with OUT = the folder host.mjs is in + /agents.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const flag = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined)
const out = args[0] && !args[0].startsWith("--") ? path.resolve(args[0]) : null
if (!out) {
  console.error("usage: bundle-agents.mjs OUT [--os OS] [--cpu CPU] [--only ID,ID] [--registry FILE|URL]")
  process.exit(2)
}
const os = flag("--os"), cpu = flag("--cpu"), only = flag("--only")?.split(",")
const from = flag("--registry") ?? "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json"

/** a package spec's name: "@scope/name@1.2.3" and "name@1.2.3" without the version */
const nameOf = (spec) => spec.replace(/(.)@[^@/]*$/, "$1")

const want = JSON.parse(readFileSync(path.join(here, "bundled.json"), "utf8")).agents
const registry = /^https?:/.test(from) ? await (await fetch(from)).json() : JSON.parse(readFileSync(from, "utf8"))
const made = {}
mkdirSync(out, { recursive: true })
for (const [id, opts] of Object.entries(want)) {
  if (only && !only.includes(id)) continue
  const spec = registry.agents.find((a) => a.id === id)?.distribution?.npx?.package
  if (!spec) throw new Error(`the ACP registry lists no npm package for ${id}`)
  const dir = path.join(out, id)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  // a package.json of its own, so npm installs here and not into a folder above
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: `raea-bundled-${id}`, private: true }))
  const npm = ["install", "--no-audit", "--no-fund", "--no-package-lock", "--loglevel=error", ...(opts.omit ? [`--omit=${opts.omit}`] : []), ...(os ? [`--os=${os}`] : []), ...(cpu ? [`--cpu=${cpu}`] : []), spec]
  console.error(`bundle-agents: ${id} = ${spec}${os ? ` for ${os} ${cpu ?? ""}` : ""}`)
  execFileSync("npm", npm, { cwd: dir, stdio: ["ignore", "inherit", "inherit"] })
  const pkgDir = path.join(dir, "node_modules", nameOf(spec))
  const pkg = JSON.parse(readFileSync(path.join(pkgDir, "package.json"), "utf8"))
  const bin = typeof pkg.bin === "string" ? pkg.bin : Object.values(pkg.bin ?? {})[0]
  if (!bin || !existsSync(path.join(pkgDir, bin))) throw new Error(`${spec} has no script to start (its package.json's bin)`)
  made[id] = { package: `${pkg.name}@${pkg.version}`, entry: path.relative(out, path.join(pkgDir, bin)).split(path.sep).join("/") }
}
writeFileSync(path.join(out, "agents.json"), JSON.stringify({ built: new Date().toISOString(), ...(os ? { os, cpu } : {}), agents: made }, null, 2))
console.error(`bundle-agents: ${Object.keys(made).join(", ")} in ${out}`)
