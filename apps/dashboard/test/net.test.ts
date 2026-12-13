// One contract, a transport per base (sdk/contract): the dashboard's modules reach the network only through
// transport.js (the web's fetch, or the desktop's raeaDesktop.fetch), so the same files run in the browser and in the
// app. No module calls fetch itself, and none imports Tauri's API: the desktop's own calls are raeaDesktop's.
import { expect, test } from "bun:test"

const root = new URL("../../../", import.meta.url).pathname
const git = (...args: string[]) => {
  const r = Bun.spawnSync(["git", "-C", root, ...args])
  if (r.exitCode > 1) throw new Error(`git ${args[0]}: ${r.stderr.toString().slice(0, 200)}`)
  return r.stdout.toString().split("\n").filter(Boolean)
}
// the transports, and what isn't the page: the guest's review link answers api() itself (its own base), the dev server
// and the builds run in Bun, the tests, and the vendored libraries
const OUTSIDE = [":!apps/dashboard/transport.js", ":!apps/dashboard/guest.js", ":!apps/dashboard/server.ts", ":!apps/dashboard/*build*.ts", ":!apps/dashboard/test", ":!apps/dashboard/**/*.test.*", ":!apps/dashboard/shared/vendor", ":!apps/dashboard/**/vendor"]
// known, each with why (the deck designer's own bundle can't import the page's modules)
const KNOWN = ["apps/dashboard/deck/export.tsx"] // reads a slide's picture by its link to embed it in the export, no API call

test("no dashboard module calls fetch outside the transports", () => {
  const hits = git("grep", "-n", "-I", "-E", "(^|[^A-Za-z0-9_.$])fetch\\(", "--", "apps/dashboard", ...OUTSIDE)
  expect(hits.filter((h) => !KNOWN.some((k) => h.startsWith(`${k}:`)))).toEqual([])
})

test("no dashboard module imports Tauri's API", () => {
  expect(git("grep", "-n", "-I", "-F", "@tauri-apps/api", "--", "apps/dashboard", ":!apps/dashboard/test/net.test.ts")).toEqual([])
})
