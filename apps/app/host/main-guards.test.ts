import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { expect, test } from "vitest"

// The packaged app's host is one bundle (host.mjs) whose entry is node.ts. Inside it every module's import.meta.main is
// the bundle's, so a module that also runs as a script of its own (`if (import.meta.main) { ... }`) would run that
// script inside the desktop's host too. job.ts's did after LB6b: it parsed the host's --port as its job and threw at
// start, and the v0.1.1 apps ran with no host (11-11). Every script block but the entry's checks what was run.
const HOST = path.dirname(new URL(import.meta.url).pathname)

function modules(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === "node_modules" ? [] : modules(p)
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [p] : []
  })
}

test("only the host's entry runs on import.meta.main alone; any other script block checks it was the file run", () => {
  const bare = modules(HOST)
    .filter((f) => path.relative(HOST, f) !== "node.ts")
    .filter((f) => /if \(import\.meta\.main\)/.test(readFileSync(f, "utf8")))
    .map((f) => path.relative(HOST, f))
  expect(bare).toEqual([])
})
